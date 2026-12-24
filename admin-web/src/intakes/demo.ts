import {demoStorage} from '../inputSales/demoStorage'
import {localDay} from '../inputSales/model'
import {checkInput,total,type Intake,type IntakeStore} from './model'

const key='xiangqiao-intake-v27'
const plots=['溪潭一号园','南坡葡萄园','溪潭二号园']
export const demoBuyer='福安产地收购站'
const day=localDay()
function sample():Intake[]{
 return ['巨峰','夏黑','阳光玫瑰','巨峰','夏黑','阳光玫瑰','巨峰'].map((variety,i)=>{
  const grams=[128500,186000,215500,96000,182500,354000,168000][i]
  const price=[860,925,1630,850,920,1650,860][i]
  const linked=i>0
  const time=new Date(Date.now()-i*24*60000-60000)
  return {
   orderNo:'FA-'+day.slice(2).replaceAll('-','')+'-'+String(18-i).padStart(3,'0'),id:'sample'+i,
   version:linked?2:1,crop:'葡萄',variety,grade:i===3?'二级':'一级',receivedAt:time.toISOString(),
   harvestDate:i===2?null:localDay(time),provinceCode:'35',buyerName:demoBuyer,
   netGrams:grams,unitPriceFenKg:price,amountFen:total(grams,price),status:linked?'linked':'pending',
   plotName:linked?plots[i%3]:null,activityId:linked?'sample-record-'+i:null
  }
 })
}
export function resetDemo(){demoStorage.removeItem(key)}
export function mockIntakes(isolated=false,tap=false):IntakeStore{
 let rows=sample()
 const read=():Intake[]=>isolated?rows:JSON.parse(demoStorage.getItem(key)||JSON.stringify(rows))
 const save=(data:Intake[])=>{rows=data;if(!isolated)demoStorage.setItem(key,JSON.stringify(data))}
 if(tap&&!read().some(t=>t.status==='pending')){
  const first=rows[0],id='tap-'+crypto.randomUUID()
  save([{...first,id,orderNo:first.orderNo+'-'+id.slice(4,10)},...read()])
 }
 function load(row:Intake,card:string){
  const found=read().find(a=>a.id===row.id)
  if(!found||found.status!=='pending'||found.version!==row.version||card!=='sample')throw Error('卡片或收购批次已变化，请刷新后核对。')
  return found
 }
 return {
  list:async()=>read(),
  async create(data){
    checkInput(data)
    if(read().some(t=>t.orderNo===data.orderNo))throw Error('收购批号已存在，请核对。')
    const row:Intake={...data,id:crypto.randomUUID(),buyerName:demoBuyer,amountFen:total(data.netGrams,data.unitPriceFenKg),version:1,activityId:null,plotName:null,status:'pending'}
    save([row,...read()]);return row
  },
  async match(row,token){
    const r=load(row,token)
    const candidates=r.provinceCode==='35'&&r.crop==='葡萄'?plots.slice(0,r.id==='sample0'||r.id.startsWith('tap-')?1:2):[]
    return {plots:candidates.map((name,i)=>({id:String(i),name,crop:r.crop}))}
  },
  async link(row,token,plot){
    const p=(await this.match(row,token,'test')).plots.find(v=>v.id===plot)
    if(!p)throw Error('请选择相符的地块。')
    const r=load(row,token)
    const linked:Intake={...r,version:r.version+1,status:'linked',activityId:crypto.randomUUID(),plotName:p.name}
    save(read().map(b=>b.id===r.id?linked:b));return linked
  },
  async draft(id){
    const intake=read().find(t=>t.id===id&&t.status==='linked')
    if(!intake)throw Error('请先关联真实的来源地块。')
    return {intake,provinceCode:intake.provinceCode,origin:'福建省福安市溪潭镇（示例）',sellerName:'示例种植户',missing:intake.harvestDate?[]:['采收日期'],status:'draft'}
  }
 }
}
