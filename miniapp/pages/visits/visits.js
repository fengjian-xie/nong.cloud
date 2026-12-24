const visits = require('../../utils/field-visits')
const session = require('../../utils/session')
const api = require('../../utils/connection')
const catalog = require('../../utils/catalog')
const awaitingReview = row => row.consent && ['pending','assigned'].includes(row.status)
const states = Object.keys(visits.labels)
let rowKey=0
const emptyRow = () => ({ key:++rowKey, name:'', amount:'', unit:'g' })
const emptyBucket = () => ({ key:++rowKey, water:'', rows:[emptyRow()] })
const asNumber = value => /^\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : NaN
const views = {list:'农事记录',trackers:'定位器',rules:'自动委托',detail:'回访详情',device:'模拟设备上报',resolve:'回访补录',voice:'语音回访整理',assign:'指派回访',reopen:'更正记录'}
function fresh() {
 return {trackerRows:[],trackerCards:[],trackerIndex:0,plotLabels:[],cardLabels:[],cardChoices:[],cardIndex:0,
  trackerWritable:false,trackerChanged:false,activeTracker:null,rows:[],manual:[],rules:[],focus:null,handlers:[],plots:[],records:[],buckets:[],note:'',outcome:'unknown',handler:'',voiceConfirmed:false,
  stats:[],count:0,form:{},error:'',notice:'',busy:false,blocked:false }
}
Page({
 data: {
  ...fresh(),view:'list',filter:'all',org:'',role:'',recordAllowed:false,fenceAllowed:false,ruleAllowed:false,deviceAllowed:false,demo:false,search:'',status:0,
  statusLabels:['全部状态',...states.map(id=>visits.labels[id])],
  outcomes:[{id:'unknown',label:'保留未知'},{id:'recorded',label:'已核实'},{id:'passage',label:'未喷洒'}]
 },
 onLoad(query) {
  this.entryQuery=query||{}
  this.seq=0
 },
 onShow() {
  const ctx=session.current()
  if (!ctx) {
   this.deny('请先登录。')
   return wx.redirectTo({url:this.entryQuery.view==='trackers'?'/pages/login/login?tab=trackers':this.entryQuery.view==='rules'?'/pages/login/login?tab=rules':'/pages/login/login?tab=visits'})
  }
  if (!visits.canUse(ctx)) return this.deny()
  if(this.entryQuery.view==='trackers' && !visits.canReadFence(ctx))return this.deny('当前身份无权管理定位器，请切换身份。')
  if(this.entryQuery.view==='rules' && !visits.canDelegate(ctx))return this.deny('只有地块持有人可设置自动委托，请切换身份。')
  const changed=visits.scope(ctx)!==visits.scope(this.ctx)
  this.ctx=ctx
  if (changed) {
   this.pending=null
   this.all=[]
   this.setData({...fresh(),view:'list',org:ctx.identity.org,role:ctx.identity.label,deviceAllowed:visits.canSubmit(ctx),demo:ctx.mode==='demo',
    fenceAllowed:visits.canReadFence(ctx),ruleAllowed:visits.canDelegate(ctx),recordAllowed:ctx.mode==='demo' ? catalog.hasCards(ctx.identity.role) : (ctx.permissions||[]).includes('records.read'),
    filter:['records','todo'].includes(this.entryQuery.view)?this.entryQuery.view:'all',status:0,search:''})
  }
  const route=this.entryQuery
  this.entryQuery={}
  if (route.view==='trackers')return this.openTrackers()
  if (route.view==='rules' && visits.canDelegate(ctx))return this.rules()
  if (route.id) return this.loadDetail(route.id)
  if (route.view==='device' && visits.canSubmit(ctx)) return this.device()
  if (!changed && this.data.focus) return this.loadDetail(this.data.focus.id)
  return this.refresh()
 },
 onHide(){ this.seq++ },
 onUnload(){ this.seq++ },
 deny(msg) {
  this.ctx=null
  this.all=[]
  this.pending=null
  this.seq++
  this.setData({...fresh(),org:'',role:'',blocked:true,error:msg||'请使用有作业权限的身份。'})
 },
 valid(seq) {
  if(seq!==this.seq)return false
  if(!this.ctx || visits.scope(this.ctx)!==visits.scope(session.current())) { this.deny('身份已变化，请返回工作台重新查看。');return false }
  return true
 },
 selectView(view,data) {
  wx.setNavigationBarTitle({title:views[view]})
  this.setData({view,busy:false,error:'',notice:'',...data})
  if(wx.pageScrollTo)wx.pageScrollTo({scrollTop:0,duration:0})
 },
 async load(fn) {
  if(!this.valid(this.seq))return
  const seq=++this.seq
  this.setData({busy:true,error:''})
  try {await fn(seq)}
  catch(e){
   if(!this.valid(seq))return
   if(e.status===401 || e.status===403 || e.status===404 || e.status===409) {
    this.all=[]
    this.selectView('list',{...fresh(),error:e.message+' 请刷新列表。'})
   } else this.setData({error:e.message||'读取失败，请重试。'})
  } finally { if(this.valid(seq))this.setData({busy:false}) }
 },
 refresh() {
  this.all=[]
  this.selectView('list',{...fresh()})
  return this.load(async seq=>{
   const rows=await visits.list(this.ctx)
   if(!this.valid(seq))return
   this.all=rows
   const records=this.ctx.mode==='demo' && catalog.hasCards(this.ctx.identity.role)
    ? session.read('farm-card-journal-v1',{finished:[]}).finished.map(r=>({id:r.id,operation:r.operation,plot:r.plot,interval:visits.stamp(r.start)+' – '+visits.stamp(r.end)})) : []
   this.setData({records,stats:[
    {id:'all',label:'全部线索',count:rows.length},
    {id:'todo',label:'授权待核',count:rows.filter(awaitingReview).length},
    {id:'alert',label:'需关注',count:rows.filter(visits.exception).length},
    {id:'records',label:'作业记录',count:rows.filter(visits.completed).length+records.length}
   ]})
   this.apply()
  })
 },
 apply() {
  if(!this.valid(this.seq))return
  const {filter,status,search}=this.data
  const predicate={all:()=>true,todo:awaitingReview,alert:visits.exception,records:visits.completed}[filter]
  const keyword=search.trim().toLowerCase()
  const rows=this.all.filter(r=>predicate(r) && (!status || r.status===states[status-1]) &&
    [r.plotName,r.deviceId,r.assigneeName,r.id].join(' ').toLowerCase().includes(keyword))
  const manual=filter==='records' && !status ? this.data.records.filter(r=>[r.operation,r.plot].join(' ').toLowerCase().includes(keyword)):[]
  this.setData({rows:rows.slice(0,20).map(visits.display),count:rows.length,manual})
  this.filtered=rows
 },
 more() {
  if(!this.valid(this.seq)||!this.filtered)return
  this.setData({rows:this.filtered.slice(0,this.data.rows.length+20).map(visits.display)})
 },
 search(e){this.setData({search:e.detail.value});this.apply()},
 statusChanged(e){this.setData({status:Number(e.detail.value)});this.apply()},
 filter(e){this.setData({filter:e.currentTarget.dataset.id,status:0,search:''});this.apply()},
 open(e){return this.loadDetail(e.currentTarget.dataset.id)},
 loadDetail(id) {
  return this.load(async seq=>{
   const row=await visits.detail(this.ctx,id)
   if(this.valid(seq))this.showRow(row)
  })
 },
 showRow(row,notice='') {
  this.selectView('detail',{...fresh(),focus:visits.display(row),notice})
 },
 back() {
  if(this.data.focus && this.data.view!=='detail') return this.loadDetail(this.data.focus.id)
  return this.refresh()
 },
 workspace(){wx.switchTab({url:'/pages/workspace/workspace'})},
 openFence(){
  if(this.valid(this.seq)&&visits.canReadFence(this.ctx))wx.navigateTo({url:'/pages/fence/fence'})
 },
 records(){
  if(!this.valid(this.seq))return
  wx.navigateTo({url:this.data.demo?'/pages/cards/cards?manual=1':'/pages/connected/connected?module=records'})
 },
 openTrackers() {
  if(this.data.busy||!this.valid(this.seq)||!visits.canReadFence(this.ctx))return
  const previous=this.data.view==='device'?this.data.form:{}
  return this.load(async seq=>{
   const plots=await visits.choices(this.ctx,'plots')
   if(!this.valid(seq))return
   this.selectView('trackers',{...fresh(),plots,plotLabels:plots.map(p=>p.name),trackerWritable:visits.canWriteFence(this.ctx),busy:true})
   const index=Math.max(0,plots.findIndex(p=>p.id===previous.plotId))
   if(plots.length)await this.loadTrackers(index,seq,previous.deviceId)
  })
 },
 async loadTrackers(index,seq,deviceId){
  const plot=this.data.plots[index]
  if(!plot)return
  this.setData({trackerIndex:index,trackerRows:[],trackerCards:[],form:{},notice:'',error:''})
  const [rows,cards]=await Promise.all([visits.trackers(this.ctx,plot.id),visits.trackerCards(this.ctx,plot)])
  if(!this.valid(seq))return
  this.setData({trackerRows:rows,trackerCards:cards})
  const selected=deviceId?rows.find(r=>r.deviceId===deviceId):rows[0]
  this.showTracker(selected,deviceId)
 },
 changeTrackerPlot(e){
  const index=Number(e.detail.value)
  if(this.data.busy||index===this.data.trackerIndex)return
  return this.load(seq=>this.loadTrackers(index,seq))
 },
 showTracker(row,deviceId,notice=''){
  const {plots,trackerIndex,trackerCards,trackerRows}=this.data
  if(!plots[trackerIndex])return
  const plotId=plots[trackerIndex].id
  const form=row?{...row}:{plotId,deviceId:deviceId||(trackerRows.length?'':visits.trackerDefault),toolName:'背负式电动喷雾器',cardId:null,flowSensor:false,enabled:true,version:null}
  const cards=[{id:null,name:'暂不关联农事卡'},...trackerCards]
  if(form.cardId&&!cards.some(c=>c.id===form.cardId))cards.push({id:form.cardId,name:'原关联不可用，请重新选择'})
  this.setData({form,battery:form.tagBatteryPct==null?'未知':form.tagBatteryPct+'%',batteryLow:form.tagBatteryPct!=null&&form.tagBatteryPct<=20,
   lastSeen:form.lastSeenAt?visits.stamp(form.lastSeenAt):'未上报',cardChoices:cards,cardLabels:cards.map(c=>c.name),cardIndex:cards.findIndex(c=>c.id===form.cardId),trackerChanged:!row,notice,error:''})
 },
 selectTracker(e){
  if(!this.valid(this.seq)||this.data.busy)return
  const id=e.currentTarget.dataset.id
  this.showTracker(this.data.trackerRows.find(r=>r.deviceId===id))
 },
 trackerEdit(e){
  if(!this.valid(this.seq)||this.data.busy||!this.data.trackerWritable)return
  const key=e.currentTarget.dataset.key,form={...this.data.form}
  let cardIndex=this.data.cardIndex
  if(key==='flowSensor'||key==='enabled')form[key]=!form[key]
  if(key==='deviceId'&&!form.version)form.deviceId=e.detail.value
  if(key==='toolName')form.toolName=e.detail.value
  if(key==='cardId'){
   cardIndex=Number(e.detail.value)
   if(!this.data.cardChoices[cardIndex])return
   form.cardId=this.data.cardChoices[cardIndex].id
  }
  this.setData({form,cardIndex,trackerChanged:true,notice:'',error:''})
 },
 submitTracker(){
  if(!this.valid(this.seq)||this.data.busy||!this.data.trackerWritable)return
  const {form,trackerRows,trackerCards}=this.data
  const {plotId,version,cardId,enabled,flowSensor}=form
  if(!plotId)return
  const deviceId=form.deviceId.trim()
  if(!version&&trackerRows.some(r=>r.deviceId===deviceId))return this.setData({error:'该编号已登记，请在上方选择对应定位器再编辑。'})
  if(cardId&&!trackerCards.some(c=>c.id===cardId))return this.setData({error:'请解除失效关联或选择有效农事卡。'})
  const body={toolName:form.toolName.trim(),enabled,cardId,flowSensor}
  const fingerprint=JSON.stringify(['tracker',plotId,deviceId,body,version])
  if(!this.pending || this.pending.fingerprint!==fingerprint)this.pending={fingerprint,key:api.key()}
  return this.load(async seq=>{
   const row=await visits.saveTracker(this.ctx,plotId,deviceId,body,version,this.pending.key)
   if(!this.valid(seq))return
   this.pending=null
   this.setData({trackerRows:[row,...trackerRows.filter(r=>r.deviceId!==row.deviceId)]})
   this.showTracker(row,null,(this.data.demo?'本机演示':'数据库')+'已保存。'+(row.enabled?'此地块已启用该定位器。':'已停用，不再接收新上报。'))
   if(wx.pageScrollTo)wx.pageScrollTo({scrollTop:0,duration:0})
  })
 },
 trackerFence(){
  const f=this.data.form
  if(this.valid(this.seq)&&visits.canReadFence(this.ctx)&&f.version&&!this.data.trackerChanged)
   wx.navigateTo({url:'/pages/fence/fence?plotId='+encodeURIComponent(f.plotId)+'&deviceId='+encodeURIComponent(f.deviceId)})
 },
 rules(){
  if(this.data.busy||!visits.canDelegate(this.ctx))return
  const previous=['device','trackers'].includes(this.data.view) ? this.data.form : {}
  return this.load(async seq=>{
   const [plots,rules,people]=await Promise.all([visits.choices(this.ctx,'plots'),visits.rules(this.ctx),visits.choices(this.ctx,'handlers')])
   if(!this.valid(seq))return
   const handlers=people.filter(h=>h.id!==this.ctx.identity.id).map(h=>({...h,roleName:catalog.roleNames[h.role]||h.role}))
   this.selectView('rules',{plots,rules,handlers,handler:'',focus:null,form:{plotId:previous.plotId || (plots.length===1?plots[0].id:''),deviceId:previous.deviceId||visits.trackerDefault}})
  })
 },
 confirmRule(e){
  if(!this.valid(this.seq)||this.data.busy)return
  const {rules,form,handler,handlers,plots}=this.data, id=e.currentTarget.dataset.id
  const enabled=!id
  const old=rules.find(r=>enabled?(r.plotId===form.plotId && r.deviceId===form.deviceId.trim()):r.id===id)
  const target=enabled ? form : old
  const plot=target && plots.find(p=>p.id===target.plotId)
  const person=handlers.find(h=>h.id===handler)
  if(!plot || !target.deviceId.trim() || (enabled && !person))return this.setData({error:'请核对地块、设备和回访人。'})
  const body={plotId:plot.id,deviceId:target.deviceId.trim(),enabled}
  if(enabled)body.assigneeId=person.id
  const seq=this.seq
  wx.showModal({title:enabled?'本人同意自动委托？':'关闭后续自动委托？',
   content:plot.name+' · '+body.deviceId+'。'+(enabled?'今后有出液或流量未知的线索自动授权给'+person.name+'，可随时关闭。':'今后改为逐条授权。')+'已有线索不变，可在详情单独撤回。',
   success:r=>{if(r.confirm && this.valid(seq))this.writeRule(body,old && old.version)}})
 },
 writeRule(body,version) {
  const fingerprint=JSON.stringify(['rule',body,version])
  if(!this.pending || this.pending.fingerprint!==fingerprint)this.pending={fingerprint,key:api.key()}
  return this.load(async seq=>{
   const row=await visits.saveRule(this.ctx,body,version,this.pending.key)
   if(!this.valid(seq))return
   this.pending=null
   this.selectView('rules',{rules:[row,...this.data.rules.filter(r=>r.id!==row.id)],notice:body.enabled?'自动委托已开启，仅对新线索生效。':'自动委托已关闭，已有线索授权不变。',handler:''})
  })
 },
 async device(){
  if(this.data.busy||!visits.canSubmit(this.ctx))return
  return this.load(async seq=>{
   const previous=['rules','trackers'].includes(this.data.view)?this.data.form:{}
   const plots=await visits.choices(this.ctx,'plots')
   if(!this.valid(seq))return
   const plotId=previous.plotId||(plots.length===1?plots[0].id:''),deviceId=previous.deviceId||visits.trackerDefault
   const trackerRows=plotId&&visits.canReadFence(this.ctx)?await visits.trackers(this.ctx,plotId):[]
   if(!this.valid(seq))return
   this.selectView('device',{plots,focus:null,trackerRows,activeTracker:trackerRows.find(t=>t.deviceId===deviceId)||null,form:{plotId,deviceId,flow:'',segments:'1',minutes:'15',eventId:api.key(),end:visits.stamp(new Date()),note:''}})
  })
 },
 pickPlot(e){
  const plotId=e.currentTarget.dataset.id
  if(this.data.busy||!this.valid(this.seq))return
  if(this.data.view!=='device'||!visits.canReadFence(this.ctx))return this.setData({form:{...this.data.form,plotId}})
  return this.load(async seq=>{
   const trackerRows=await visits.trackers(this.ctx,plotId)
   if(!this.valid(seq))return
   this.setData({trackerRows,form:{...this.data.form,plotId}})
   this.syncDevice(this.data.form.deviceId)
  })
 },
 syncDevice(deviceId){
  const activeTracker=this.data.trackerRows.find(t=>t.deviceId===deviceId.trim())||null
  const form={...this.data.form,deviceId}
  if(activeTracker&&!activeTracker.flowSensor)form.flow=''
  this.setData({form,activeTracker,error:''})
 },
 deviceEdit(e){
  const key=e.currentTarget.dataset.key
  if(key==='deviceId'&&this.data.view==='device')return this.syncDevice(e.detail.value)
  this.setData({form:{...this.data.form,[key]:e.detail.value},error:''})
 },
 submitDevice() {
  const f=this.data.form
  const m=f.end.trim().match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/)
  const end=m && new Date(+m[1],+m[2]-1,+m[3],+m[4],+m[5])
  const minutes=asNumber(f.minutes)
  if(!end || visits.stamp(end)!==f.end.trim() || !Number.isInteger(minutes) || minutes<1 || !Number.isFinite(new Date(+end-minutes*60000).getTime()))return this.setData({error:'请核对结束时间和作业时长。'})
  return this.write('device',{plotId:f.plotId,deviceId:f.deviceId.trim(),flowLiters:f.flow.trim()===''?null:asNumber(f.flow),
   segments:asNumber(f.segments),eventId:f.eventId.trim(),note:f.note,startedAt:new Date(+end-minutes*60000).toISOString(),endedAt:end.toISOString()})
 },
 consent() {
  const focus=this.data.focus
  if (!focus || !focus.permit.consent || this.data.busy)return
  const enabled=!focus.consent, seq=this.seq
  wx.showModal({title:enabled?'同意本次回访？':'撤回本次授权？',
   content:enabled?'仅限本条线索。您或本中心可指定一位回访人查看地块和作业信息。随时可以撤回。':'原回访人将失去访问权限并解除指派。已保存的历史仍可追溯。',
   success:result=>{if(result.confirm && this.valid(seq) && this.data.focus===focus)this.write('consent',{enabled})}})
 },
 begin(e) {
  const view=e.currentTarget.dataset.action
  const focus=this.data.focus
  if (!focus || this.data.busy || !this.valid(this.seq) || !focus.permit[view])return
  if(view==='assign') return this.load(async seq=>{
   const people=await visits.choices(this.ctx,'handlers')
   if(!this.valid(seq))return
   const handlers=people.filter(h=>h.id!==this.ctx.identity.id && h.id!==focus.assigneeId).map(h=>({...h,roleName:catalog.roleNames[h.role]||h.role}))
   this.selectView(view,{handlers,handler:''})
  })
  this.selectView(view,{outcome:'unknown',buckets:[emptyBucket()],note:'',voiceConfirmed:false})
 },
 handler(e){this.setData({handler:e.currentTarget.dataset.id})},
 assign(){return this.write('assign',{assigneeId:this.data.handler})},
 note(e){this.setData({note:e.detail.value,error:''})},
 acknowledge(){this.setData({voiceConfirmed:!this.data.voiceConfirmed})},
 outcome(e){this.setData({outcome:e.currentTarget.dataset.id,error:''})},
 addBucket(){this.setData({buckets:[...this.data.buckets,emptyBucket()]})},
 adjust(e) {
  const {bucket,product,key}=e.currentTarget.dataset
  const buckets=this.data.buckets.slice(), group=buckets[+bucket]
  if(!group)return
  if(key==='removeBucket')buckets.splice(+bucket,1)
  if(key==='water')group.water=e.detail.value
  if(key==='addProduct')group.rows.push(emptyRow())
  if(key==='removeProduct')group.rows.splice(+product,1)
  if(key==='name' || key==='amount')group.rows[+product][key]=e.detail.value
  if(key==='unit')group.rows[+product].unit=group.rows[+product].unit==='g'?'mL':'g'
  this.setData({buckets,error:''})
 },
 submit() {
  const {view,outcome,buckets,note,voiceConfirmed}=this.data
  if(view==='reopen')return this.write(view,{note})
  if(view==='voice' && !voiceConfirmed)return this.setData({error:'请先核对语音回访授权。'})
  const products=outcome==='recorded' ? buckets.flatMap((b,i)=>b.rows.map(p=>({
   batch:'第'+(i+1)+'桶',waterLiters:asNumber(b.water),name:p.name.trim(),amount:asNumber(p.amount),unit:p.unit
  }))) : []
  return this.write(view,{outcome,note,products})
 },
 write(action,body) {
  if(this.data.busy || !this.valid(this.seq))return
  const row=this.data.focus
  const fingerprint=JSON.stringify([row && row.id,row && row.version,action,body])
  if(!this.pending || this.pending.fingerprint!==fingerprint)this.pending={fingerprint,key:api.key()}
  return this.load(async seq=>{
   const updated=await visits.write(this.ctx,row,action,body,this.pending.key)
   if(!this.valid(seq))return
   this.pending=null
   let notice=this.data.demo?'本机演示已保存':'服务端已保存'
   if(action==='voice' && body.outcome==='unknown')notice+='，信息不足，仍需回访。'
   if(this.ctx.identity.role==='center_admin' && !updated.consent) {
    await this.refresh()
    return this.setData({notice:'模拟上报已提交，授权前仅地块持有人可见。'})
   }
   this.showRow(updated,notice)
  })
 }
})
