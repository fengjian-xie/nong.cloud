const service=require('../../utils/services')
const api=require('../../utils/connection')
const session=require('../../utils/session')
const visits=require('../../utils/field-visits')
const delivery=require('../../utils/delivery')
const hints={
 dispatch:'按地块发出需求，服务方接单，完工后由委托方验收。',
 farm:'按授权查看地块与最近一次已记录的作业。',
 crops:'按地块查看种植作物和记录进度。成熟度需现场确认。',
 factors:'按地块核对面积、农具、定位器和流量计。',
 standards:'根据登记与回访字段逐项核对。项目清单仅供自查，具体要求以双方采用的标准为准。',
 supply:'本中心供需信息。发布后不锁库存，达成约定再办理交付。'
}
const tabs=[{id:'all',label:'全部'},{id:'supply',label:'供应'},{id:'demand',label:'求购'},{id:'mine',label:'我的发布'}]
const days=[1,7,30,60,90]
const form=()=>({product:'',grade:'',quantityKg:'',price:'',days:7,contact:''})
const initial=()=>({error:'',notice:'',denied:false,busy:false,org:'',local:false,delivery:false,publish:'',chart:[],plots:[],trackers:[],activePlot:'',keyword:'',
 standards:[],checks:[],done:0,partial:false,requests:null,orders:null,rows:[],number:1,total:0,hasNext:false,filter:'all',creating:false,form:form(),dayIndex:1})
Page({
 openCounty:require('../../utils/county').open,
 openService:service.open,
 data:{directory:false,serviceMenu:service.entries,...initial(),tabs,days:days.map(d=>d+' 天'),title:'农事服务',hint:'',view:''},
 onLoad(q){
  this.seq=0
  const id=q&&q.view
  if(id===undefined){wx.setNavigationBarTitle({title:'全部农事服务'});return this.setData({directory:true})}
  if(typeof id!=='string'||!Object.prototype.hasOwnProperty.call(service.titles,id))return
  this.setData({view:id,title:service.titles[id],hint:hints[id]})
  wx.setNavigationBarTitle({title:service.titles[id]})
 },
 onShow(){
  if(this.data.directory){this.ctx=session.current();return this.setData(service.navigation(this.ctx))}
  const ctx=session.current(),view=this.data.view
  if(!view)return this.deny('该入口不存在，请从首页进入。')
  if(!ctx){this.deny('请先登录。');return wx.redirectTo({url:'/pages/login/login?tab=service-'+view})}
  if(!service.allowed(ctx,view))return this.deny('当前身份无权查看「'+this.data.title+'」。请在工作台切换身份。')
  const changed=visits.scope(ctx)!==visits.scope(this.ctx)
  this.ctx=ctx
  if(changed){
   this.plots=[]
   this.pending=null
   this.setData({...initial(),org:ctx.identity.org,canRecord:visits.canUse(ctx),canPlot:ctx.mode==='demo'?visits.canReadFence(ctx):(ctx.permissions||[]).includes('plots.read'),local:ctx.mode==='demo',delivery:delivery.access(ctx).read,publish:service.listingKind(ctx)})
  }
  return this.refresh()
 },
 onHide(){this.seq++;clearTimeout(this.timer);this.plots=[];this.setData({busy:false,rows:[],chart:[],plots:[],trackers:[],activePlot:'',standards:[]})},
 onUnload(){this.seq++;clearTimeout(this.timer)},
 deny(error){this.seq++;this.ctx=null;this.plots=[];this.pending=null;clearTimeout(this.timer);this.setData({...initial(),denied:true,error})},
 valid(seq){
  if(seq!==this.seq)return false
  if(this.ctx&&visits.scope(this.ctx)===visits.scope(session.current()))return true
  this.deny('身份已变化，请从工作台重新进入。')
  return false
 },
 async run(work){
  if(this.data.busy||!this.valid(this.seq))return
  const seq=++this.seq
  this.setData({busy:true,error:'',notice:''})
  try{await work(seq)}catch(e){
   if(!this.valid(seq))return
   if([401,403].includes(e.status))return this.deny('登录或权限已变化，请返回工作台重新进入。')
   this.setData({error:e.message||'读取失败，请重试。'})
  }finally{if(this.valid(seq))this.setData({busy:false})}
 },
 refresh(){
  const view=this.data.view
  if(view==='supply')return this.showPage(this.data.filter,this.data.number)
  if(view==='standards')this.setData(service.checks(this.ctx))
  return this.run(async seq=>{
   const data=await service.load(this.ctx,view)
   if(!this.valid(seq))return
   this.plots=service.plotRows(data)
   this.setData({standards:data.standards||[],partial:!!data.partial,requests:data.requests==null?null:data.requests,orders:data.orders==null?null:data.orders,
    trackers:[],activePlot:''})
   this.filterPlots()
  })
 },
 filterPlots(){
  const q=this.data.keyword.trim().toLowerCase()
  const plots=(this.plots||[]).filter(p=>[p.name,p.crop].join(' ').toLowerCase().includes(q))
  this.setData({plots,chart:service.chart(plots,this.data.view)})
 },
 search(e){if(!this.valid(this.seq))return;this.setData({keyword:e.detail.value});this.filterPlots()},
 devices(e){
  const id=e.currentTarget.dataset.id
  if(this.data.view!=='factors'||!this.data.plots.some(p=>p.id===id))return
  if(this.data.activePlot===id){this.setData({activePlot:'',trackers:[]});return}
  return this.run(async seq=>{
   const trackers=await visits.trackers(this.ctx,id)
   if(!this.valid(seq))return
   this.setData({activePlot:id,trackers:trackers.map(t=>({...t,last:t.lastSeenAt?visits.stamp(t.lastSeenAt):'未上报',battery:t.tagBatteryPct==null?'未知':t.tagBatteryPct+'%'}))})
  })
 },
 tick(e){
  if(!this.valid(this.seq))return
  const toggle=e.currentTarget.dataset.id
  const checked=this.data.checks.filter(c=>c.id===toggle?!c.done:c.done).map(c=>c.id)
  this.setData(service.checks(this.ctx,checked))
 },
 reset(){
  const seq=this.seq
  wx.showModal({title:'重新核对？',content:'将清空当前身份在本机勾选的项目。',success:r=>{
   if(r.confirm&&this.valid(seq))this.setData(service.checks(this.ctx,[]))
  }})
 },
 showPage(filter,number){
  if(!tabs.some(t=>t.id===filter)||!Number.isInteger(number)||number<1)return
  return this.run(seq=>this.readPage(seq,filter,number))
 },
 async readPage(seq,filter,number,notice=''){
  clearTimeout(this.timer)
  this.setData({rows:[],total:0,hasNext:false,number,filter,notice})
  const result=await service.listings(this.ctx,filter,number)
  if(!this.valid(seq))return
  const rows=result.rows.map(service.listing)
  this.setData({...result,rows})
  this.expire()
 },
 expire(){
  clearTimeout(this.timer)
  const deadlines=this.data.rows.filter(r=>r.status==='active').map(r=>Date.parse(r.expiresAt)).filter(Number.isFinite)
  if(!deadlines.length)return
  this.timer=setTimeout(()=>{
   if(!this.valid(this.seq))return
   this.setData({rows:this.data.rows.map(service.listing)})
   this.expire()
  },Math.min(2147483000,Math.max(50,Math.min(...deadlines)-Date.now()+50)))
 },
 filter(e){return this.showPage(e.currentTarget.dataset.id,1)},
 previous(){return this.showPage(this.data.filter,this.data.number-1)},
 next(){if(this.data.hasNext)return this.showPage(this.data.filter,this.data.number+1)},
 toggle(){
  if(this.data.busy||!this.data.publish)return
  this.setData({creating:!this.data.creating,error:'',notice:''})
 },
 edit(e){this.setData({form:{...this.data.form,[e.currentTarget.dataset.key]:e.detail.value},error:''})},
 day(e){const dayIndex=Number(e.detail.value);this.setData({dayIndex,form:{...this.data.form,days:days[dayIndex]}})},
 submit(){
  if(!this.valid(this.seq)||this.data.busy)return
  const input=JSON.stringify(this.data.form)
  if(!this.pending||this.pending.input!==input){
   try{this.pending={input,body:service.payload(this.ctx,this.data.form),key:api.key()}}
   catch(e){this.setData({error:e.message});return}
  }
  const seq=this.seq,{body,key}=this.pending
  const content=body.product+' · '+body.grade+' · '+body.quantityKg+' kg。'+(body.contact?'将展示联系方式 '+body.contact+'，仅本中心有供销权限的人可见，到期或下架后隐藏。':'不展示联系方式。')
  wx.showModal({title:body.kind==='supply'?'确认发布供应？':'确认发布求购？',content,success:r=>{
   if(r.confirm&&this.valid(seq)&&input===JSON.stringify(this.data.form))this.commit(null,body,key)
  }})
 },
 withdraw(e){
  const row=this.data.rows.find(r=>r.id===e.currentTarget.dataset.id&&r.withdraw),seq=this.seq
  if(!row||this.data.busy)return
  const key=this.withdrawKey&&this.withdrawKey.row===row?this.withdrawKey.key:api.key()
  this.withdrawKey={row,key}
  wx.showModal({title:'下架这条信息？',content:row.product+' · '+row.grade+'。下架后将从共享列表移除。',success:r=>{
   if(r.confirm&&this.valid(seq))this.commit(row,{},key)
  }})
 },
 commit(row,body,key){
  return this.run(async seq=>{
   await service.write(this.ctx,row,body,key)
   if(!this.valid(seq))return
   this.pending=null;this.withdrawKey=null
   this.setData({creating:false,form:form(),dayIndex:1})
   return this.readPage(seq,row?this.data.filter:'mine',1,row?'已下架。':'已发布，可在“我的发布”中下架。')
  })
 },
 go(e){
  if(!this.valid(this.seq))return
  const id=e.currentTarget.dataset.id
  if(id==='delivery')return delivery.open()
  if(id==='records'||id==='standards')return service.open(e)
  if(this.data.local&&id==='farm')return wx.switchTab({url:'/pages/farm/farm'})
  if(!['requests','orders','plots'].includes(id))return
  if(this.data.local)return wx.navigateTo({url:'/pages/module/module?id='+(id==='plots'?'plots':'services')})
  wx.navigateTo({url:'/pages/connected/connected?module='+id})
 },
 workspace(){wx.switchTab({url:'/pages/workspace/workspace'})}
})
