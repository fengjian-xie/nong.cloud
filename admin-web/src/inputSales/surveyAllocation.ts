import {localDay,shopApi,ticketId,type Ticket} from './model'
import {demoStore} from './demo'
import type {Intake} from '../intakes/model'

export const inputs={seedFen:'种苗费',fertilizerFen:'肥料费',pesticideFen:'农药费',otherInputsFen:'其他投入品'}
export const metrics={actualAreaMu:'实际面积（亩）',yieldKg:'产量（千克）',...inputs,laborFen:'人工成本',rentFen:'土地成本',otherFen:'其他成本',outputFen:'产值'}
export type Metric=keyof typeof metrics
export const keys=Object.keys(metrics) as Metric[]
export type Input=keyof typeof inputs
export type Source={
 id:string;shopName:string;orderNo:string;lineId:string;revision:number;day:string;name:string;spec:string;unit:string
 quantity:number;returnedQuantity:number;netQuantity:number;netFen:number|null
}
export type Allocation={line:Source;category:Input;used:number;allocatedFen:number}
export type Basis={year:number;crop:string;revision:number;rows:Allocation[]}
export const purchaseStore=(identity:string,demo:boolean)=>demo?demoStore():shopApi(identity,'',true)

function dateIn(time:string,year:number){
 const date=new Date(time)
 if(!Number.isFinite(date.valueOf())||!/(?:Z|[+-]\d\d:\d\d)$/.test(time))return
 const day=localDay(date)
 if(day.startsWith(year+'-'))return day
}
export function receipts(tickets:Ticket[],year:number){
 const latest=new Map<string,Ticket>()
 for(const t of tickets){
  const id=ticketId(t),prev=latest.get(id)
  if(!Number.isSafeInteger(t.revision)||t.revision<1)throw Error('凭据版本异常')
  if(prev?.revision===t.revision&&JSON.stringify(prev)!==JSON.stringify(t))throw Error('同一凭据版本有冲突')
  if(!prev||t.revision>prev.revision)latest.set(id,t)
 }
 const lines:Source[]=[]
 for(const t of latest.values()){
  const day=dateIn(t.completedAt,year)
  if(!day||t.linked!==true||!['completed','partially_returned'].includes(t.status))continue
  const seen=new Set<string>()
  for(const item of t.items){
   const {name,spec,unit,quantity,returnedQuantity,amountFen,returnedFen,lineId}=item
   if(!lineId||seen.has(lineId))throw Error('购入凭据行号异常')
   seen.add(lineId)
   if(!Number.isSafeInteger(quantity)||!Number.isSafeInteger(returnedQuantity)||quantity<=returnedQuantity||returnedQuantity<0)continue
   const netQuantity=quantity-returnedQuantity
   const refund=returnedQuantity===0?0:returnedFen
   const netFen=amountFen!=null&&refund!=null&&Number.isSafeInteger(amountFen)&&Number.isSafeInteger(refund)&&refund>=0&&amountFen>=refund?amountFen-refund:null
   lines.push({id:JSON.stringify([t.shopId,t.orderNo,lineId]),shopName:t.shopName,orderNo:t.orderNo,lineId,revision:t.revision,day,
     name,spec,unit,quantity,returnedQuantity,netQuantity,netFen})
  }
 }
 return lines.sort((a,b)=>b.day.localeCompare(a.day))
}
export function deliveries(items:Intake[],year:number,crop:string){
 const latest=new Map<string,Intake>()
 for(const item of items)if((latest.get(item.id)?.version??0)<item.version)latest.set(item.id,item)
 const name=crop.trim().toLowerCase()
 return [...latest.values()].filter(t=>t.status==='linked'&&t.activityId&&dateIn(t.receivedAt,year)
  &&Number.isSafeInteger(t.netGrams)&&t.netGrams>0&&[t.crop,t.variety].some(v=>v.trim().toLowerCase()===name))
  .sort((a,b)=>Date.parse(b.receivedAt)-Date.parse(a.receivedAt))
}

// Work with integer thousandths of a package and integer fen. A large product
// of the two can exceed Number.MAX_SAFE_INTEGER even for valid receipt lines.
function scaled(raw:string,places:number){
 if(!/^\d+(?:\.\d+)?$/.test(raw))return NaN
 const [whole,fraction='']=raw.split('.')
 if(fraction.length>places)return NaN
 const n=Number(whole+fraction.padEnd(places,'0'))
 return Number.isSafeInteger(n)?n:NaN
}
export function allocate(line:Source,raw:string,category:string,prior:Allocation[]):Allocation{
 if(line.netFen===null)throw Error('凭据金额或退货金额缺失，核实后手动填报。')
 if(!Object.hasOwn(inputs,category))throw Error('请指定费用分类。')
 if(prior.some(a=>a.line.id===line.id))throw Error('本行已计入，如需调整请先移除。')
 const used=scaled(raw,3),base=line.netQuantity*1000
 if(!Number.isSafeInteger(used)||used<1||used>base)throw Error('实际用量应大于零且不超过净购数量，最多三位小数。')
 const allocatedFen=Number((BigInt(line.netFen)*BigInt(used)+BigInt(base/2))/BigInt(base))
 return {line,used:used/1000,category:category as Input,allocatedFen}
}
export function currentAllocations(rows:Allocation[],tickets:Ticket[],year:number){
 const now=new Map(receipts(tickets,year).map(row=>[row.id,row]))
 return rows.every(x=>JSON.stringify(now.get(x.line.id))===JSON.stringify(x.line))
}
export function share(rows:Allocation[],key:Metric){
 const items=rows.filter(a=>a.category===key)
 return items.length?items.reduce((sum,a)=>sum+a.allocatedFen,0):null
}
export function readCost(key:Metric,text:string,rows:Allocation[]){
 const allocated=share(rows,key)
 if(!text&&allocated===null)throw Error('请填写'+metrics[key]+'，未知金额请先核实。')
 const cost=(text?scaled(text,2):0)+(allocated??0)
 if(!Number.isSafeInteger(cost)||cost<0||cost>1e12)throw Error('请核对'+metrics[key]+'的合计金额，最多两位小数。')
 return cost
}
export function reportValues(form:FormData,rows:Allocation[]){
 const output:Record<string,number>={}
 for(const k of keys){
  const raw=String(form.get(k)??'').trim()
  if(k.endsWith('Fen'))output[k]=readCost(k,raw,rows)
  else{
   const n=scaled(raw,3)/1000
   if(!Number.isFinite(n)||n<(k==='actualAreaMu'?0.001:0)||n>(k==='actualAreaMu'?1e9:1e12))throw Error('请核对'+metrics[k]+'，最多三位小数。')
   output[k]=n
  }
 }
 return output
}
export function downloadBasis(basis:Basis,demo:boolean){
 const {year,crop,revision,rows}=basis
 const lines=rows.map(({line,category,used,allocatedFen})=>{
  const {day,shopName,orderNo,lineId,name,spec,unit,netQuantity,returnedQuantity,netFen}=line
  return {day,shopName,orderNo,lineId,revision:line.revision,name,spec,unit,netQuantity,returnedQuantity,netFen,used,category:inputs[category],allocatedFen}
 })
 const data={year,crop,revision,demo,用途:'本人留存，不纳入调查导出。按净购金额与实际用量比例逐行四舍五入至分。',lines}
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
 link.download=(demo?'模拟-':'')+'个人分摊依据-'+year+'-第'+revision+'版.json'
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),2000)
}
