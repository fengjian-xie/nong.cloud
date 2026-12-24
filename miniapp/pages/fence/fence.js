const geo=require('../../utils/plot-fence')
const visits=require('../../utils/field-visits')
const session=require('../../utils/session')
const api=require('../../utils/connection')
const decimal=text=>/^-?\d+(\.\d+)?$/.test(text.trim())?Number(text):NaN
const native=p=>({latitude:p.lat,longitude:p.lng})
function viewport(points){
 if(!points.length)return {center:geo.origin,zoom:17}
 const lats=points.map(p=>p.lat),lngs=points.map(p=>p.lng)
 const north=Math.max(...lats),south=Math.min(...lats),west=Math.min(...lngs),east=Math.max(...lngs)
 const center={lat:(north+south)/2,lng:(west+east)/2}
 const span=Math.max(east-west,(north-south)/Math.max(.01,Math.cos(center.lat*Math.PI/180)),.0001)
 return {center,zoom:Math.max(3,Math.min(19,Math.floor(Math.log2(220/span))))}
}
function geometry(boundary,track,tracking,saved) {
 let problem='',area=null
 if(boundary.length>=3) {
  try{area=saved||geo.measure(boundary)}catch(e){problem=e.message}
 }
 const points=boundary.map(native),samples=track.map(native)
 const polygons=area?[{points,strokeColor:'#204D2D',strokeWidth:3,fillColor:'#4E8D563F'}]:[]
 const polyline=[]
 if(!area&&points.length>1)polyline.push({points,color:'#9F441D',width:3})
 if(samples.length>1)polyline.push({points:samples,color:'#DA5F24',width:4})
 const circles=[...points,...samples].map((p,i)=>({...p,color:'#FFFFFFFF',strokeWidth:2,fillColor:i>=points.length?'#D45720FF':'#214E30FF',radius:2}))
 const coordinates=(tracking?track:boundary).map((p,i)=>({id:i+1,text:p.lng.toFixed(7)+' , '+p.lat.toFixed(7),flow:p.ml==null?'未知':p.ml+' mL'}))
 return {boundary,track,tracking,problem,polygons,polyline,circles,coordinates,areaText:area?Number(area.areaSquareMeters).toFixed(2):'—',muText:area?Number(area.areaMu).toFixed(3):'—'}
}
function fresh() {
 return {...geometry([],[],false),...viewport([]),version:null,enabled:true,dirty:false,satellite:false,altitude:'',altitudeSource:'',device:visits.trackerDefault,ml:'',
  lng:'',lat:'',expanded:false,result:null,reported:false,ready:false,notice:'',error:''}
}
Page({
 data:{...fresh(),writable:false,gridOnly:!!wx.isWebPreview,busy:false,plots:[],names:[],plotIndex:-1,plotId:'',demo:false,blocked:false,org:''},
 onLoad(opts){this.requested=opts&&opts.plotId;this.requestedDevice=opts&&opts.deviceId;this.seq=0},
 onShow(){
  const ctx=session.current()
  if(!ctx){this.deny();return wx.redirectTo({url:'/pages/login/login?tab=fence'})}
  if(!visits.canReadFence(ctx))return this.deny()
  if(visits.scope(ctx)===visits.scope(this.ctx) && this.data.ready)return
  this.ctx=ctx
  this.setData({...fresh(),plots:[],names:[],plotId:'',plotIndex:-1,writable:visits.canWriteFence(ctx),demo:ctx.mode==='demo',org:ctx.identity.org,blocked:false,busy:false})
  return this.run(async seq=>{
   const plots=await visits.choices(ctx,'plots')
   if(!this.valid(seq))return
   this.setData({plots,names:plots.map(p=>p.name)})
   const index=this.requested?plots.findIndex(p=>p.id===this.requested):0
   if(!plots[index])return this.setData({error:this.requested?'未找到该地块或权限已变更。':'暂无可管理地块，请先登记地块。'})
   await this.fetchPlot(index,seq)
  })
 },
 onUnload(){this.seq++},
 deny(){
  this.ctx=null;this.seq++;this.pending=null
  this.setData({...fresh(),plots:[],names:[],org:'',blocked:true,busy:false,error:'仅地块持有人或本中心管理员可管理围栏。'})
 },
 valid(seq) {
  if(seq!==this.seq)return false
  if(!this.ctx||visits.scope(session.current())!==visits.scope(this.ctx)){this.deny();return false}
  return true
 },
 async run(fn){
  if(this.data.busy||!this.valid(this.seq))return
  const seq=++this.seq
  this.setData({busy:true,error:'',notice:''})
  try {await fn(seq)}
  catch(e){
   if(!this.valid(seq))return
   if(e.status===403||e.status===404)return this.deny()
   this.setData({error:e.status===409?'围栏或身份已变化，请重新读取后核对。':e.message||'操作失败，请重试。'})
  }finally{if(this.valid(seq))this.setData({busy:false})}
 },
 async fetchPlot(index,seq) {
  const plot=this.data.plots[index]
  if(!plot)return
  this.setData({...fresh(),plotIndex:index,plotId:plot.id})
  const row=await geo.read(this.ctx,plot.id)
  if(this.valid(seq))this.show(row)
 },
 show(row,notice=''){
  const boundary=row?row.boundary:[]
  this.pending=null
  this.setData({...fresh(),...geometry(boundary,[],false,row),...viewport(boundary),ready:true,version:row?row.version:null,notice,
   device:this.data.plotId===this.requested&&this.requestedDevice||visits.trackerDefault,enabled:row?row.enabled:true,altitude:row&&row.altitudeMeters!=null?String(row.altitudeMeters):'',altitudeSource:row&&row.altitudeSource||''})
 },
 confirm(title,content,fn){
  const seq=this.seq
  wx.showModal({title,content,success:r=>{if(r.confirm && this.valid(seq))fn()}})
 },
 choose(e) {
  const index=e?Number(e.detail.value):this.data.plotIndex
  const load=()=>this.run(seq=>this.fetchPlot(index,seq))
  if(this.data.dirty||this.data.track.length)return this.confirm('放弃未保存的内容？','将重新读取地块围栏，当前改动和模拟轨迹不会保留。',load)
  return load()
 },
 reload(){if(!this.data.plots.length){this.ctx=null;return this.onShow()}return this.choose()},
 baseMap(){this.setData({satellite:!this.data.satellite})},
 zoomBy(e){this.setData({zoom:Math.min(20,Math.max(3,this.data.zoom+Number(e.currentTarget.dataset.by)))})},
 fit(){this.setData(viewport([...this.data.boundary,...this.data.track]))},
 expand(){this.setData({expanded:!this.data.expanded})},
 edit(e) {
  const key=e.currentTarget.dataset.key
  if(this.data.busy||!this.valid(this.seq))return
  const update={[key]:e.detail.value,error:'',notice:''}
  if(['altitude','altitudeSource'].includes(key))update.dirty=true
  if(key==='device')update.result=null
  this.setData(update)
 },
 toggle(){if(this.data.writable && !this.data.busy && !this.data.tracking)this.setData({enabled:!this.data.enabled,dirty:true,error:'',notice:''})},
 tap(e) {
  if(!e.detail || !Number.isFinite(e.detail.longitude) || !Number.isFinite(e.detail.latitude))return
  this.append({lng:Number(e.detail.longitude.toFixed(7)),lat:Number(e.detail.latitude.toFixed(7))})
 },
 appendManual(){
  if(this.append({lat:decimal(this.data.lat),lng:decimal(this.data.lng)}))this.setData({lat:'',lng:'',...viewport([...this.data.boundary,...this.data.track])})
 },
 append(p){
  if((!this.data.writable&&!this.data.tracking)||!this.valid(this.seq)||!this.data.ready||this.data.busy||this.data.reported)return false
  try{
   geo.validatePoint(p)
   const {tracking,boundary,track,ml}=this.data
   if(tracking) {
    const amount=ml.trim()===''?null:decimal(ml)
    if(amount!==null && (!Number.isSafeInteger(amount)||amount<0||amount>999999999999999))throw new Error('出液增量请输入非负整数，未知留空。')
    this.redraw(boundary,[...track,{...p,ml:amount}])
   }else{
    if(boundary.length>=128)throw new Error('围栏最多 128 个顶点。')
    if(boundary.some(q=>q.lat===p.lat && q.lng===p.lng))throw new Error('该顶点已存在，末点会自动连回起点。')
    this.redraw([...boundary,p],track)
   }
   return true
  }catch(e){this.setData({error:e.message});return false}
 },
 redraw(boundary,track){
  const tracking=this.data.tracking
  if(tracking){
   const time=Date.now()
   track=track.map((p,i)=>({...p,at:new Date(time-(track.length-i-1)*60000).toISOString()}))
   this.eventId=api.key()
  }
  this.setData({...geometry(boundary,track,tracking),error:'',dirty:!tracking,notice:'',result:null,reported:false})
 },
 undo(){
  if((!this.data.writable&&!this.data.tracking)||this.data.busy||!this.valid(this.seq)||this.data.reported)return
  const {boundary,track,tracking}=this.data
  this.redraw(tracking?boundary:boundary.slice(0,-1),tracking?track.slice(0,-1):track)
 },
 clear(){
  if(this.data.busy||!this.valid(this.seq))return
  if(this.data.tracking)return this.redraw(this.data.boundary,[])
  if(!this.data.writable)return
  this.confirm('清空当前边界？','已保存的围栏会保留，重新绘制并保存后才会替换。',()=>this.redraw([],[]))
 },
 requestKey(data) {
  const fingerprint=JSON.stringify([this.data.plotId,this.data.version,data])
  if(!this.pending || this.pending.fingerprint!==fingerprint)this.pending={fingerprint,key:api.key()}
  return this.pending.key
 },
 save() {
  const {plotId,ready,dirty,boundary,altitude,altitudeSource,enabled,tracking,version}=this.data
  if(!ready||tracking||!dirty||!this.data.writable)return
  const body={coordinateSystem:geo.system,boundary,enabled,altitudeMeters:altitude.trim()===''?null:decimal(altitude),altitudeSource:altitudeSource.trim()}
  return this.run(async seq=>{
   const row=await geo.save(this.ctx,plotId,body,version,this.requestKey(body))
   if(this.valid(seq))this.show(row,(this.data.demo?'本机演示':'数据库')+'已保存，围栏'+(row.enabled?'已启用。':'已停用。'))
  })
 },
 mode(){
  const {version,dirty,ready,enabled,busy,tracking,boundary}=this.data
  if(!version||dirty||!enabled||busy||!ready||!this.valid(this.seq))return
  this.setData({...geometry(boundary,[],!tracking),ml:'',expanded:false,result:null,reported:false,error:'',notice:''})
 },
 test(){return this.evaluate(false)},
 submitTrack(){
  const {result,reported}=this.data
  if(!this.data.writable||!result||reported||result.insideCount<2)return
  this.confirm('提交模拟作业线索？','将按围栏内采样创建一条'+(this.data.demo?'本机演示':'联调数据库')+'记录，并按已生效的回访授权处理。',()=>this.evaluate(true))
 },
 evaluate(report) {
  const {ready,enabled,tracking,plotId,version,track,device}=this.data
  if(!ready||!enabled||!tracking||!track.length)return
  const body={coordinateSystem:geo.system,points:track,deviceId:device.trim(),eventId:this.eventId,report}
  return this.run(async seq=>{
   const result=await geo.evaluate(this.ctx,plotId,body,version,this.requestKey(body))
   if(!this.valid(seq))return
   const accessible=result.visit && (this.ctx.identity.role!=='center_admin'||result.visit.consent)
   this.setData({result:{...result,flow:result.flowLiters==null?'未知':result.flowLiters+' L',
    interval:result.startedAt?visits.stamp(result.startedAt)+' – '+visits.stamp(result.endedAt):'没有入栏采样',
    visitId:accessible?result.visit.id:''},reported:!!result.visit,notice:report?(result.visit?'模拟线索已提交。':'没有符合条件的线索。'):''})
   this.pending=null
  })
 },
 openVisit(){if(this.valid(this.seq)&&this.data.result&&this.data.result.visitId)visits.open(this.data.result.visitId)},
 workspace(){wx.switchTab({url:'/pages/workspace/workspace'})}
})
