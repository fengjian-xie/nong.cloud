import { listPath, pageRows, request, type Page } from '../connected/client'

export type TrackerSettings = {
  toolName:string; cardId:string|null; flowSensor:boolean; enabled:boolean
}
export type Tracker = TrackerSettings & { plotId:string; deviceId:string; version:number; lastSeenAt?:string|null; tagBatteryPct?:number|null }
export type TrackerPlot = { id:string; name:string; subjectId?:string }
type Card = { id:string; status:string; subjectId:string }
export const devicePattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/
const keyFor = (plot:string)=>'xq.field.trackers.demo.v1.'+plot
const endpoint = (plot:string)=>'/plots/'+encodeURIComponent(plot)+'/trackers'
const demoCards = ['XQ-C0001']
function demoRows(plot:string):Tracker[] {
  const data:Tracker[]=JSON.parse(localStorage.getItem(keyFor(plot))||'[]')
  if (!Array.isArray(data) || data.some(row=>row.plotId!==plot || typeof row.enabled!=='boolean')) throw new Error('本机定位器数据异常，请检查浏览器存储。')
  return data
}

export function checkDemoTracker(plot:string,device:string,flowLiters:number|null) {
  const tracker=demoRows(plot).find(row=>row.deviceId===device)
  if(!tracker)return
  if(!tracker.enabled)throw new Error('该地块的定位器已停用，不能上报新作业。')
  if(!tracker.flowSensor&&flowLiters!==null)throw new Error('该定位器未配流量计，请将出液量留空或选择缺失。')
}

export async function listTrackers(plotId:string,identity?:string,signal?:AbortSignal):Promise<Tracker[]> {
  if(!identity)return demoRows(plotId)
  const rows=await request<Tracker[]>(endpoint(plotId),{identity,signal})
  if(!Array.isArray(rows)||rows.some(r=>r.plotId!==plotId))throw new Error('定位器清单与当前地块不一致。')
  return rows
}

export async function availableCards(plot:TrackerPlot,identity:string|undefined,signal:AbortSignal) {
  if(!identity)return demoCards
  if(!plot.subjectId)return []
  const ids:string[]=[]
  for(let page=1;;page++){
    const result=await request<Page<Card>>(listPath('/cards',page,100),{identity,signal})
    pageRows(result)
    ids.push(...result.items.filter(c=>c.subjectId===plot.subjectId&&c.status==='active').map(c=>c.id))
    if(!result.hasNext)return ids
    if(result.page!==page||!result.items.length)throw new Error('读取卡片分页失败。')
  }
}

export async function saveTracker(plotId:string,deviceId:string,body:TrackerSettings,key:string,version?:number,identity?:string):Promise<Tracker> {
  if(!devicePattern.test(deviceId))throw new Error('设备号请以字母或数字开头，可含下划线、点、冒号和短横线，最多 128 位。')
  if(!body.toolName.trim()||body.toolName.length>120)throw new Error('请填写农具名称，最多 120 字。')
  if(identity){
    const path=endpoint(plotId)+'/'+encodeURIComponent(deviceId)
    const row=await request<Tracker>(path,{method:'PUT',body,key,version,identity})
    if(row?.plotId!==plotId||row.deviceId!==deviceId)throw new Error('服务端返回的设备不匹配，请刷新核对。')
    return row
  }
  if(!/^demo-plot-[1-5]$/.test(plotId))throw new Error('请选择可管理的示例地块。')
  if(body.cardId&&!demoCards.includes(body.cardId))throw new Error('只能关联本主体有效的农事卡。')
  const rows=demoRows(plotId)
  const previous=rows.find(r=>r.deviceId===deviceId)
  if(previous?.version!==version)throw new Error('定位器关联已变更，请刷新后核对。')
  const next={...body,plotId,deviceId,version:(version??0)+1}
  localStorage.setItem(keyFor(plotId),JSON.stringify([next,...rows.filter(row=>row!==previous)]))
  return next
}
