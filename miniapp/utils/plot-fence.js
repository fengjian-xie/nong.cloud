// 与服务端使用同一 GCJ-02 单环约定。面积按球面估算，线上以保存返回值为准。
const session=require('./session')
const api=require('./connection')
const visits=require('./field-visits')
const system='GCJ-02'
const origin={lat:27.088,lng:119.647}
const rad=Math.PI/180
function validatePoint(p) {
 if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat)>90 || Math.abs(p.lng)>180)throw new Error('请核对纬度（±90）和经度（±180）。')
}
function side(a,b,p){
 const x=b.lng-a.lng, y=b.lat-a.lat, u=p.lng-a.lng, v=p.lat-a.lat
 const cross=x*v-y*u
 return Math.abs(cross)<=1e-14*(Math.abs(x)+Math.abs(y)+Math.abs(u)+Math.abs(v))?0:Math.sign(cross)
}
function between(a,b,p) {return (a.lng-p.lng)*(b.lng-p.lng)<=0 && (a.lat-p.lat)*(b.lat-p.lat)<=0}
function crosses(a,b,c,d) {
 const m=side(a,b,c), n=side(a,b,d), x=side(c,d,a), y=side(c,d,b)
 return m*n<0 && x*y<0 || !m&&between(a,b,c) || !n&&between(a,b,d) || !x&&between(c,d,a) || !y&&between(c,d,b)
}
function measure(points) {
 const n=points.length
 if(n<3 || n>128)throw new Error('请沿地块边缘依次选择 3 到 128 个点。')
 points.forEach(validatePoint)
 if(new Set(points.map(p=>p.lat+','+p.lng)).size!==n)throw new Error('顶点重复，末点自动连回起点。')
 let sum=0
 const ref=Math.sin(points[0].lat*rad)
 for(let i=0;i<n;i++){
  const a=points[i],b=points[(i+1)%n],c=points[(i+2)%n]
  if(Math.abs(b.lng-a.lng)>=180)throw new Error('地块不可跨越日界线。')
  if(!side(a,b,c)&&!between(a,c,b))throw new Error('边界折返重叠，请撤销后重选。')
  for(let j=i+2;j<n;j++){
   if(!i && j===n-1)continue
   if(crosses(a,b,points[j],points[(j+1)%n]))throw new Error('边界交叉或重叠，请撤销后重选。')
  }
  sum+=(b.lng-a.lng)*rad*(Math.sin(a.lat*rad)-ref+Math.sin(b.lat*rad)-ref)
 }
 const areaSquareMeters=Number((Math.abs(sum)*6378137*6378137/2).toFixed(4))
 if(areaSquareMeters<=0)throw new Error('围栏面积过小，请重新选点。')
 return {areaSquareMeters,areaMu:Number((areaSquareMeters*0.0015).toFixed(6))}
}
function inside(ring,p) {
 let hit=false, a=ring[ring.length-1]
 for(const b of ring){
  const s=side(a,b,p)
  if(!s && between(a,b,p))return true
  if((a.lat>p.lat)!==(b.lat>p.lat) && (a.lat>p.lat ? s<0 : s>0))hit=!hit
  a=b
 }
 return hit
}
function analyze(ring,points) {
 const times=new Map()
 for(const p of points) {
  validatePoint(p)
  const t=Date.parse(p.at), prev=times.get(t)
  if(!Number.isFinite(t) || (p.ml!==null && (!Number.isSafeInteger(p.ml)||p.ml<0||p.ml>999999999999999)))throw new Error('请核对采样时间及毫升增量。')
  if(prev && (prev.lat!==p.lat || prev.lng!==p.lng || prev.ml!==p.ml))throw new Error('同一时刻存在不同的采样。')
  times.set(t,p)
 }
 let insideCount=0, segments=0, flow=0, missing=false, lastHit=false, start=null,end=null
 for(const t of [...times.keys()].sort((a,b)=>a-b)){
  const p=times.get(t)
  if(!inside(ring,p)){lastHit=false;continue}
  if(end!=null && t-end>600000)throw new Error('相邻入栏采样相隔超过 10 分钟，请分次提交。')
  if(!lastHit)segments++
  lastHit=true
  if(start==null)start=t
  end=t
  insideCount++
  if(p.ml==null)missing=true
  else flow+=p.ml
 }
 return {insideCount,segments,flowLiters:missing||!insideCount?null:flow/1000,
  startedAt:start==null?null:new Date(start).toISOString(), endedAt:end==null?null:new Date(end).toISOString(), visit:null}
}
const key=id=>'plot-fence-v1:'+id
const path=id=>'/plots/'+encodeURIComponent(id)+'/fence'
function authorize(ctx,write=false) {
 if (!(write?visits.canWriteFence(ctx):visits.canReadFence(ctx)) || visits.scope(session.current())!==visits.scope(ctx)) throw new Error('请切换为地块持有人或本中心管理员。')
}
async function request(ctx,id,suffix,options) {
 authorize(ctx)
 const result=await api.request(path(id)+suffix,{...options,identity:ctx.identity.id})
 authorize(ctx)
 return result
}
async function read(ctx,id) {
 authorize(ctx)
 if (ctx.mode!=='demo')return request(ctx,id,'',{})
 const choices=await visits.choices(ctx,'plots')
 authorize(ctx)
 if (!choices.some(p=>p.id===id))throw new Error('当前身份无权查看这块地。')
 return session.read(key(id),null)
}
async function save(ctx,id,body,version,requestId) {
 authorize(ctx,true)
 if(body.coordinateSystem!==system||typeof body.enabled!=='boolean')throw new Error('请核对坐标系和启用状态。')
 const area=measure(body.boundary)
 if(body.altitudeMeters!=null && (!Number.isFinite(body.altitudeMeters) || !body.altitudeSource.trim()))throw new Error('填写海拔时，请同时注明测量或资料来源。')
 if(body.altitudeMeters!=null && (body.altitudeMeters< -12000 || body.altitudeMeters>100000 || +body.altitudeMeters.toFixed(6)!==body.altitudeMeters))throw new Error('请核对海拔，最多 6 位小数。')
 if(body.altitudeSource.length>200)throw new Error('海拔来源最多 200 字。')
 if(ctx.mode!=='demo'){
  const opts={method:'PUT',body,key:requestId}
  if(version!=null)opts.version=version
  return request(ctx,id,'',opts)
 }
 const old=await read(ctx,id)
 authorize(ctx)
 if(old?version!==old.version:version!=null)throw Object.assign(new Error('围栏已变化，请重新读取。'),{status:409})
 const result={...body,...area,plotId:id,version:old?old.version+1:1}
 session.save(key(id),result)
 return result
}
async function evaluate(ctx,id,body,version,requestId) {
 authorize(ctx,body.report)
 if(body.coordinateSystem!==system||!body.points.length||body.points.length>10000 || !body.deviceId || !body.eventId)throw new Error('请核对坐标、设备及采样点。')
 if(ctx.mode!=='demo')return request(ctx,id,'/evaluate',{method:'POST',body,key:requestId,version})
 const fence=await read(ctx,id)
 authorize(ctx)
 if(!fence || !fence.enabled || version!==fence.version)throw new Error('围栏已变化或停用，请重新读取。')
 if(body.report)visits.checkDemoSignal(id,body.deviceId,body.points.some(p=>p.ml!=null))
 const result=analyze(fence.boundary,body.points)
 if(body.report&&result.insideCount>1){
  const {startedAt,endedAt,flowLiters,segments}=result
  result.visit=await visits.write(ctx,null,'device',{plotId:id,deviceId:body.deviceId,eventId:body.eventId,startedAt,endedAt,flowLiters,segments,note:'围栏模拟轨迹'},requestId)
 }
 return result
}
module.exports={read,save,evaluate,measure,analyze,validatePoint,system,origin}
