export type Query = {year:number;crop:string}
export type Annual = {
  year:number; approvedCount:number; actualAreaMu:number|null; totalFen:string|null; yieldKg:number|null; outputFen:string|null
  deliveryCount:number; deliveryGrams:string|null; pricedGrams:string|null; deliveryFen:string|null; sellerCount:number
}
export type Reserve = {
  subjectName:string; town:string; areaMu:number; status:'candidate'|'recommended'|'confirmed'
  kind:'farmer'|'cooperative'; hasDelivery:boolean; hasInputs:boolean
}
export type Summary = Query & {countyCode:string;centerName:string;years:Annual[];reserve:Reserve[]}
export type City = Query & {
  area:string|null;outputTons:string|null;valueWan:string|null;households:string|null;towns:string|null
  costPerMu:string|null;marketPrice:string|null;netIncome:string|null;source:string;basis:string
}
export const csvHeader='年度,品种,种植面积亩,总产量吨,总产值万元,涉及农户数,主要生产乡镇,每亩成本元,市场均价元每公斤,种植户户均净收益元,来源,统计口径'
export const currentYear=Number(new Date(Date.now()+8*3600000).toISOString().slice(0,4))
export const yearsOf=(end:number)=>[end-2,end-1,end]
export const validCrop=(v:string)=>!v.startsWith('-')&&/^[\p{Script=Han}a-zA-Z0-9（）()·._ -]{1,40}$/u.test(v)&&!/[0-9]{7,}|xqq?1-/i.test(v)
export function template(q:Query){
  if(!validCrop(q.crop))throw Error('品种无效')
  return '\uFEFF'+[csvHeader,...yearsOf(q.year).map(year=>[year,q.crop,...Array(10).fill('')].join(','))].join('\r\n')+'\r\n'
}
function cells(line:string,n:number){
  const cols:string[]=[]
  let field='',quoted=false,afterQuote=false
  const fail=()=>{throw Error('第 '+n+' 行的引号或分隔符不完整。')}
  for(let i=0;i<line.length;i++){
    const ch=line[i]
    if(quoted){
      if(ch!=='"')field+=ch
      else if(line[i+1]==='"'){field+='"';i++}
      else{quoted=false;afterQuote=true}
    }else if(ch===','){cols.push(field.trim());field='';afterQuote=false}
    else if(ch==='"'&&!field&&!afterQuote)quoted=true
    else if(ch==='"'||afterQuote)fail()
    else field+=ch
  }
  if(quoted)fail()
  cols.push(field.trim())
  return cols
}
const unsafe=/[\p{Cc}\p{Cf}]|^[-+=@]|https?:|xqq?1-|[0-9]{7,}|[0-9][\d -]{9,}[0-9]|姓名|电话|联系方式|手机号|身份证|卡号|联络人|联系人|@/iu
export function readCity(text:string,q:Query):City[]{
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(s=>s.trim())
  if(!lines.length||JSON.stringify(cells(lines[0],1))!==JSON.stringify(csvHeader.split(',')))throw Error('请使用市级汇总模板，保持 12 列的名称和顺序。')
  if(lines.length<2||lines.length>4)throw Error('请导入本品种近三年的 1 至 3 行汇总数据。')
  const seen=new Set<number>()
  return lines.slice(1).map((line,index)=>{
    const n=index+2,values=cells(line,n)
    const [date,crop,area,outputTons,valueWan,households,towns,costPerMu,marketPrice,netIncome,source,basis]=values
    function bad(msg:string):never{throw Error('第 '+n+' 行'+msg+'。')}
    if(values.length!==12)bad('列数有误，请用英文逗号分隔')
    const year=Number(date)
    if(!/^[0-9]{4}$/.test(date)||!yearsOf(q.year).includes(year)||crop!==q.crop)bad('必须与当前品种、三年范围一致')
    if(seen.has(year))bad('年度重复，请保留一行')
    seen.add(year)
    if(!source||!basis)bad('请补充来源和统计口径')
    if([source,basis,towns].some(s=>unsafe.test(s)||s.length>240))bad('请移除个人信息、公式、链接或超长说明')
    if(households&&!/^\d{1,12}$/.test(households))bad('农户数应为非负整数')
    if([area,outputTons,valueWan,costPerMu,marketPrice].some(v=>v&&!/^\d{1,12}(?:\.\d{1,6})?$/.test(v))||
      netIncome&&!/^-?\d{1,12}(?:\.\d{1,6})?$/.test(netIncome))bad('数值格式错误，未知值请留空，只有净收益可为负')
    return {year,crop,area:area||null,outputTons:outputTons||null,valueWan:valueWan||null,households:households||null,
      towns:towns||null,costPerMu:costPerMu||null,marketPrice:marketPrice||null,netIncome:netIncome||null,source,basis}
  }).sort((a,b)=>a.year-b.year)
}
export function validate(data:Summary,q:Query){
  const bad=()=>{throw Error('返回的调查数据与当前条件不一致，请刷新核对。')}
  if(!data||data.year!==q.year||data.crop!==q.crop||!Array.isArray(data.years)||!Array.isArray(data.reserve)
     ||typeof data.countyCode!=='string'||typeof data.centerName!=='string')bad()
  const years=new Set<number>()
  for(const r of data.years){
    if(!yearsOf(q.year).includes(r.year)||years.has(r.year))bad()
    years.add(r.year)
    if([r.totalFen,r.outputFen,r.pricedGrams,r.deliveryGrams,r.deliveryFen].some(n=>n!==null&&(typeof n!=='string'||!/^\d{1,48}$/.test(n))))bad()
    if([r.deliveryCount,r.approvedCount,r.sellerCount].some(n=>!Number.isSafeInteger(n)||n<0))bad()
    if([r.actualAreaMu,r.yieldKg].some(n=>n!==null&&(!Number.isFinite(n)||n<0)))bad()
    if(r.pricedGrams!==null&&r.deliveryGrams!==null&&BigInt(r.pricedGrams)>BigInt(r.deliveryGrams))bad()
  }
  for(const m of data.reserve){
    if(!['farmer','cooperative'].includes(m.kind)||!['candidate','recommended','confirmed'].includes(m.status)
     ||typeof m.hasDelivery!=='boolean'||typeof m.hasInputs!=='boolean'||!Number.isFinite(m.areaMu)||m.areaMu<=0
     ||typeof m.town!=='string'||typeof m.subjectName!=='string')bad()
  }
  return data
}
export function format(value?:string|number|null){
  if(value==null||value==='')return '—'
  const [whole,decimal]=String(value).split('.')
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(decimal?'.'+decimal:'')
}
function ratio(n:bigint,d:bigint){
  if(d<=0n)return '—'
  const fen=(n+d/2n)/d
  return format(fen/100n+'')+'.'+String(fen%100n).padStart(2,'0')
}
export function costMu(a?:Annual){
  if(!a?.approvedCount||!a.actualAreaMu||a.totalFen===null)return '—'
  const units=Math.round(a.actualAreaMu*1000)
  return Number.isSafeInteger(units)?ratio(BigInt(a.totalFen)*1000n,BigInt(units)):'—'
}
export function salePrice(a?:Annual){
  if(!a?.deliveryCount||a.deliveryFen==null||a.pricedGrams==null)return '—'
  return ratio(BigInt(a.deliveryFen)*1000n,BigInt(a.pricedGrams))
}
export const comparable=(a?:City,b?:City)=>!!a&&!!b&&a.year===b.year+1&&a.basis===b.basis&&a.crop===b.crop
export function changeBy(a:City|undefined,b:City|undefined,k:'costPerMu'|'marketPrice'|'netIncome'){
  if(!comparable(a,b)||a?.[k]==null||b?.[k]==null)return null
  function micro(text:string){
    const [whole,frac='']=text.split('.')
    return BigInt(whole+frac.padEnd(6,'0'))
  }
  const diff=micro(a[k])-micro(b[k]),abs=diff<0n?-diff:diff
  const tail=String(abs%1000000n).padStart(6,'0').replace(/0+$/,'')
  return (diff>0n?'+':diff<0n?'-':'')+format(String(abs/1000000n))+(tail?'.'+tail:'')
}
export function reserveExport(data:Summary,demo:boolean){
  const rows=data.reserve.map(({status,kind,hasDelivery,hasInputs})=>({status,kind,hasDelivery,hasInputs}))
  rows.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))
  return {schema:'xiangqiao.reserve.v1',preview:true,demo,year:data.year,crop:data.crop,
    note:'自愿储备情况，仅供授权内部核对，不能据此认定代表性。',rows}
}
export function overviewExport(data:Summary,city:City[],demo:boolean){
  const platform=data.years.map(a=>({
    year:a.year,approvedCount:a.approvedCount,actualAreaMu:a.actualAreaMu,totalFen:a.totalFen,yieldKg:a.yieldKg,outputFen:a.outputFen,
    deliveryCount:a.deliveryCount,deliveryGrams:a.deliveryGrams,pricedGrams:a.pricedGrams,deliveryFen:a.deliveryFen,sellerCount:a.sellerCount,
  }))
  return {schema:'xiangqiao.local-cost.v1',preview:true,demo,year:data.year,crop:data.crop,countyCode:data.countyCode,
    note:'市级汇总来自本机导入，须核对统计口径。平台数据仅覆盖本中心的交售与审核样本。未外发。',
    units:{area:'亩',outputTons:'吨',valueWan:'万元',marketPrice:'元/千克',costPerMu:'元/亩',netIncome:'元/户',Fen:'分',Grams:'克'},
    city:city.map(({year,crop,area,outputTons,valueWan,households,towns,costPerMu,marketPrice,netIncome,source,basis})=>
      ({year,crop,area,outputTons,valueWan,households,towns,costPerMu,marketPrice,netIncome,source,basis})),
    platform,reserveCount:data.reserve.length,farmerEvidence:missingEvidence(data.reserve)}
}
export function saveFile(filename:string,body:unknown){
 const a=document.createElement('a'),csv=filename.endsWith('.csv')
 a.href=URL.createObjectURL(new Blob([csv?String(body):JSON.stringify(body,null,2)],{type:csv?'text/csv;charset=utf-8':'application/json'}))
 a.download=filename
 a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
export function synthetic(q:Query):Summary{
 const sample=q.crop==='葡萄'
 return {...q,countyCode:'350981',centerName:'福安演示中心',
 years:yearsOf(q.year).map((year,i)=>sample?{
  year,approvedCount:[5,6,7][i],actualAreaMu:[43,52,61][i],totalFen:['12900000','15860000','19520000'][i],
  yieldKg:[64500,80700,91500][i],outputFen:['48375000','56490000','73200000'][i],
  deliveryCount:[31,39,45][i],deliveryGrams:['31600000','42900000','51400000'][i],
  pricedGrams:['31000000','42550000','50000000'][i],deliveryFen:['25110000','33189000','42250000'][i],sellerCount:8+i,
 }:{year,approvedCount:0,actualAreaMu:null,totalFen:null,yieldKg:null,outputFen:null,deliveryCount:0,
 deliveryGrams:null,pricedGrams:null,deliveryFen:null,sellerCount:0}),
 reserve:sample?Array.from({length:10},(_,i)=>({
  subjectName:'模拟主体 '+String(i+1).padStart(2,'0'),town:['示例甲镇','示例乙乡','示例丙镇'][i%3],
  areaMu:[6,8,15,9][i%4],kind:i===2?'cooperative':'farmer',status:i<7?'confirmed':i===7?'recommended':'candidate',
  hasDelivery:i!==9&&i!==8,hasInputs:i%3!==0})):[]}
}

const cityFields=['year','crop','area','outputTons','valueWan','households','towns','costPerMu','marketPrice','netIncome','source','basis'] as const
export function recoverCity(text:string,data:Summary,demo:boolean){
  let obj:unknown
  try{obj=JSON.parse(text.replace(/^\uFEFF/,''))}catch{throw Error('请选择本页导出的 JSON 备查稿。')}
  const doc=obj as Record<string,unknown>
  if(!doc||doc.schema!=='xiangqiao.local-cost.v1'||doc.preview!==true||doc.demo!==demo||doc.countyCode!==data.countyCode||
    doc.year!==data.year||doc.crop!==data.crop||!Array.isArray(doc.city)||!doc.city.length||doc.city.length>3)
    throw Error('请使用同地区、同年度、同品种且含市级资料的备查稿。模拟与正式资料不可混用。')
  const records=doc.city.map((line:unknown)=>{
    const item=line as Record<string,unknown>
    if(!item||typeof item.year!=='number'||Object.keys(item).some(k=>!cityFields.some(field=>field===k)))
      throw Error('备查稿市级字段不完整或含额外明细。')
    return cityFields.map(key=>{
      const v=item[key]
      if((v!==null&&typeof v!=='string'&&key!=='year')||/[\r\n]/.test(String(v)))throw Error('备查稿含无效字段。')
      return '"'+String(v??'').replaceAll('"','""')+'"'
    }).join(',')
  })
  // Revalidate only city summaries. Never restore platform records or names from disk.
  return readCity([csvHeader,...records].join('\n'),data)
}
export function missingEvidence(rows:Reserve[]){
 const farms=rows.filter(p=>p.kind==='farmer')
 const absentInputs=farms.filter(p=>!p.hasInputs).length
 const absentDelivery=farms.filter(p=>!p.hasDelivery).length
 const absentBoth=farms.filter(p=>!p.hasInputs&&!p.hasDelivery).length
 return {absentInputs,absentDelivery,absentBoth,unique:absentInputs+absentDelivery-absentBoth}
}
