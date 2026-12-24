import { request, writeKey } from '../connected/client'
import { execute, type Visit } from './visits'
export type GeoPoint = {lat:number;lng:number}
export type Boundary = { coordinateSystem:'GCJ-02';boundary:GeoPoint[];altitudeMeters:number|null;altitudeSource:string;enabled:boolean }
export type Fence = Boundary & { plotId:string;version:number;areaSquareMeters:number;areaMu:number }
export type Sample = GeoPoint & {at:string;ml:number|null}
export type Evaluation = { insideCount:number;segments:number;flowLiters:number|null;startedAt:string|null;endedAt:string|null;visit:Visit|null }
export const origin:GeoPoint={lat:27.088,lng:119.647}
const rad=Math.PI/180
export const validGeo = (p:GeoPoint)=>p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat)<=90 && Math.abs(p.lng)<=180
export const rounded=(p:GeoPoint)=>({lat:+p.lat.toFixed(7),lng:+p.lng.toFixed(7)})
export const centerOf=(ps:GeoPoint[])=>ps.length?{lat:ps.reduce((a,p)=>a+p.lat,0)/ps.length,lng:ps.reduce((a,p)=>a+p.lng,0)/ps.length}:origin
export const areaOf=(ps:GeoPoint[])=>Math.abs(ps.reduce((sum,p,i)=>{
  const q=ps[(i+1)%ps.length]
  return sum+rad*(q.lng-p.lng)*(Math.sin(p.lat*rad)+Math.sin(q.lat*rad))
},0))*6378137**2/2
function turn(a:GeoPoint,b:GeoPoint,p:GeoPoint){
  const x=(b.lng-a.lng)*(p.lat-a.lat)-(b.lat-a.lat)*(p.lng-a.lng)
  return Math.abs(x)<1e-15?0:Math.sign(x)
}
function onEdge(a:GeoPoint,b:GeoPoint,p:GeoPoint){
  return turn(a,b,p)===0&&(p.lat-a.lat)*(p.lat-b.lat)<=0&&(p.lng-a.lng)*(p.lng-b.lng)<=0
}
function crosses(a:GeoPoint,b:GeoPoint,c:GeoPoint,d:GeoPoint){
  return turn(a,b,c)*turn(a,b,d)<0 && turn(c,d,a)*turn(c,d,b)<0 || onEdge(a,b,c)||onEdge(a,b,d)||onEdge(c,d,a)||onEdge(c,d,b)
}
export function validate(ps:GeoPoint[]){
  if(ps.length<3||ps.length>128)return '请沿边界依次添加 3 至 128 个顶点。'
  if(!ps.every(validGeo))return '请检查经度、纬度范围。'
  if(new Set(ps.map(p=>[p.lng,p.lat].join(','))).size!==ps.length)return '顶点重复，请移除重复点。'
  for(let i=0;i<ps.length;i++){
    const a=ps[i],b=ps[(i+1)%ps.length],c=ps[(i+2)%ps.length]
    if(onEdge(a,b,c)||onEdge(b,c,a))return '相邻线段重叠，请调整顶点。'
    for(let j=i+2;j<ps.length;j++){
      if(i===0&&j===ps.length-1)continue
      if(crosses(a,b,ps[j],ps[(j+1)%ps.length]))return '地块边界自相交，请调整顶点顺序。'
    }
  }
  return areaOf(ps)>0?'':'围栏没有有效面积。'
}
export function contains(ps:GeoPoint[],p:GeoPoint){
  let inside=false
  for(let i=0,j=ps.length-1;i<ps.length;j=i++){
    const a=ps[i],b=ps[j]
    if(onEdge(a,b,p))return true
    if((a.lat>p.lat)!==(b.lat>p.lat)&&p.lng<(b.lng-a.lng)*(p.lat-a.lat)/(b.lat-a.lat)+a.lng)inside=!inside
  }
  return inside
}
export function evaluate(boundary:GeoPoint[],samples:Sample[]): Evaluation {
  const points=new Map<number,Sample>()
  for(const row of samples){
    const time=Date.parse(row.at),old=points.get(time)
    if(!validGeo(row)||!Number.isFinite(time)||(row.ml!==null&&(!Number.isSafeInteger(row.ml)||row.ml<0)))throw Error('请核对采样点、时间和出液量。')
    if(old&&(old.ml!==row.ml||old.lng!==row.lng||old.lat!==row.lat))throw Error('同一时刻存在不同读数。')
    points.set(time,row)
  }
  const result:Evaluation={insideCount:0,segments:0,startedAt:null,endedAt:null,flowLiters:null,visit:null}
  let lastInside=false,ml:number|null=0
  for(const [time,p] of [...points].sort(([a],[b])=>a-b)){
    if(!contains(boundary,p)){lastInside=false;continue}
    if(result.endedAt&&time-Date.parse(result.endedAt)>600000)throw Error('入栏采样间隔超过 10 分钟，请分次提交。')
    if(!lastInside)result.segments++
    result.insideCount++;result.startedAt??=p.at;result.endedAt=p.at
    ml=ml==null||p.ml==null?null:ml+p.ml
    lastInside=true
  }
  if(result.insideCount&&ml!==null)result.flowLiters=ml/1000
  return result
}
const route=(id:string)=>'/plots/'+encodeURIComponent(id)+'/fence'
const storage=(plot:string)=>'xq.fence.demo.v1.'+plot
function local(id:string):Fence|null{return JSON.parse(localStorage.getItem(storage(id))||'null')}
export async function readFence(id:string,identity?:string,signal?:AbortSignal){
  if(identity)return request<Fence|null>(route(id),{identity,signal})
  return local(id)
}
function current(id:string,version?:number){
  if(local(id)?.version!==version)throw Error('围栏已变更，请重新读取后再操作。')
}
export async function saveFence(id:string,body:Boundary,identity?:string,version?:number){
  const problem=validate(body.boundary)
  if(problem)throw Error(problem)
  if(body.altitudeMeters!==null&&(!Number.isFinite(body.altitudeMeters)||!body.altitudeSource.trim()))throw Error('请同时填写海拔数值和来源，未知时留空。')
  if(identity)return request<Fence>(route(id),{method:'PUT',body,identity,version,key:writeKey()})
  current(id,version)
  const areaSquareMeters=areaOf(body.boundary)
  const row={...body,version:(version||0)+1,areaSquareMeters,areaMu:areaSquareMeters*.0015,plotId:id}
  localStorage.setItem(storage(id),JSON.stringify(row))
  return row
}
export async function checkTrack(fence:Fence,points:Sample[],deviceId:string,eventId:string,report:boolean,identity?:string){
  if(!fence.enabled)throw Error('该围栏已停用。')
  const {plotId,version,coordinateSystem}=fence
  if(identity)return request<Evaluation>(route(plotId)+'/evaluate',{method:'POST',body:{points,deviceId,eventId,report,coordinateSystem},identity,version,key:writeKey()})
  current(plotId,version)
  const result=evaluate(fence.boundary,points)
  if(report){
    const {startedAt,endedAt,segments,flowLiters}=result
    if(!startedAt||!endedAt||startedAt===endedAt)throw Error('至少需要两个不同时刻的围栏内采样。')
    result.visit=await execute({role:'farmer'},{action:'report',body:{plotId,deviceId,eventId,startedAt,endedAt,segments,flowLiters,note:'电子围栏模拟测试'}},writeKey())??null
  }
  return result
}

// Intersect horizontal scanlines with the saved polygon to find a genuine interior
// interval, including concave fields. Samples are illustrative and opt-in only.
export function testRoute(ps:GeoPoint[]){
  const y=[...new Set(ps.map(p=>p.lat))].sort((a,b)=>a-b)
  let left=0,right=0,lat=0
  for(let j=1;j<y.length;j++){
    const mid=(y[j]+y[j-1])/2,x:number[]=[]
    ps.forEach((a,i)=>{
      const b=ps[(i+1)%ps.length]
      if((a.lat>mid)!==(b.lat>mid))x.push(a.lng+(mid-a.lat)*(b.lng-a.lng)/(b.lat-a.lat))
    })
    x.sort((a,b)=>a-b)
    for(let k=1;k<x.length;k+=2)if(x[k]-x[k-1]>right-left){
      left=x[k-1];right=x[k];lat=mid
    }
  }
  const dx=right-left
  return [Math.min(...ps.map(p=>p.lng))-dx*.12,left+dx*.15,left+dx*.5,left+dx*.85,Math.max(...ps.map(p=>p.lng))+dx*.12].map(lng=>rounded({lat,lng}))
}
