const delivery=require('../../utils/delivery')
const api=require('../../utils/connection')
const session=require('../../utils/session')
const titles={orders:'产地交付',batches:'采收批次',detail:'交付详情',batch:'登记采收批次',reserve:'创建交付单',...delivery.actions}
const filters=[['all','全部'],['todo','待我处理'],['dispatched','待签收'],['disputed','有异常'],['accepted','已签收'],['cancelled','已取消']].map(([id,label])=>({id,label}))
function clear(){
 return {showReceivables:false,rows:[],count:0,plots:[],plotNames:[],index:0,form:{},focus:null,error:'',notice:'',busy:false,denied:false,org:'',access:{},stats:[],difference:'待核对'}
}
function difference(actual,expected){
 if(actual==null||String(actual).trim()===''||!Number.isFinite(Number(actual)))return '待核对'
 const diff=Math.round((Number(actual)-Number(expected))*1000)/1000
 return diff===0?'相符 · 0 kg':(diff>0?'多收 ':'少收 ')+Math.abs(diff)+' kg'
}
Page({
 data:{...clear(),view:'orders',title:'产地交付',filter:'all',filters,keyword:'',steps:['下单','备货','发运','签收'],local:false},
 onLoad(q){this.seq=0;this.initialFilter=q&&['todo','disputed','receivables'].includes(q.focus)?q.focus:'all'},
 onShow(){
  const ctx=session.current()
  if(!ctx){this.deny();return wx.redirectTo({url:'/pages/login/login?tab=delivery'})}
  if(!delivery.access(ctx).read)return this.deny()
  if(delivery.scope(ctx)!==delivery.scope(this.ctx)){
   this.pending=null
   this.setData({...clear(),filter:'all',keyword:'',org:ctx.identity.org,access:delivery.access(ctx),local:ctx.mode==='demo'})
  }
  this.ctx=ctx
  return this.orders()
 },
 onHide(){this.seq++;if(this.data.busy)this.setData({busy:false})},
 onUnload(){this.seq++},
 deny(){this.seq++;this.ctx=null;this.pending=null;this.items=[];this.setData({...clear(),denied:true,error:'请切换为供货方、采购方或有监管权限的身份。'})},
 valid(seq){
  if(seq!==this.seq)return false
  if(!this.ctx||delivery.scope(session.current())!==delivery.scope(this.ctx)){this.deny();return false}
  return true
 },
 view(name,data={}){
  wx.setNavigationBarTitle({title:titles[name]})
  this.setData({view:name,title:titles[name],error:'',notice:'',form:{},focus:null,...data})
  if(wx.pageScrollTo)wx.pageScrollTo({scrollTop:0,duration:0})
 },
 async run(fn){
  if(this.data.busy || !this.valid(this.seq))return
  const seq=++this.seq
  this.setData({busy:true,error:'',notice:''})
  try{await fn(seq)}catch(e){
   if(!this.valid(seq))return
   if([403,404,409,428].includes(e.status)&&this.data.view!=='batches'){
    this.items=[]
    this.view('orders',{rows:[],stats:[],count:0,error:e.message+' 请刷新后重新核对。'})
   }else this.setData({error:e.message||'请求失败，请重试。'})
  }finally{if(this.valid(seq))this.setData({busy:false})}
 },
 async refresh(seq,kind,notice=''){
  const items=await delivery.list(this.ctx,kind,this.data.showReceivables)
  if(!this.valid(seq))return
  this.items=items
  const stats=kind==='orders'&&!this.data.showReceivables?[{label:'待备货',id:'reserved'},{label:'待发运',id:'seller_confirmed'},{label:'待签收',id:'dispatched'},{label:'有异常',id:'disputed'}]
   .map(x=>({...x,count:items.filter(r=>r.status===x.id).length})):[]
  this.view(kind,{stats,notice})
  this.apply()
 },
 list(kind){
  if(this.data.busy)return
  this.items=[]
  const filter=kind==='orders'?(this.initialFilter||(this.data.showReceivables?'receivables':'all')):'all'
  this.initialFilter=null
  this.view(kind,{rows:[],count:0,keyword:'',filter:filter==='receivables'?'all':filter,showReceivables:filter==='receivables',stats:[]})
  return this.run(seq=>this.refresh(seq,kind))
 },
 orders(){return this.list('orders')},
 allOrders(){if(this.data.busy)return;this.initialFilter='all';return this.orders()},
 batches(){return this.list('batches')},
 refreshPage(){return this.list(this.data.view)},
 apply(limit=20){
  if(!this.valid(this.seq))return
  const {keyword,filter,view}=this.data
  const q=keyword.trim().toLowerCase()
  const items=this.items.filter(row=>(view==='batches'||filter==='all'||(filter==='todo'?(row.availableActions||[]).some(a=>a!=='cancel'):filter===row.status))&&
   [row.product,row.id,row.batchId,row.trackingNo,row.sellerName,row.buyerName,row.plotName,row.grade].join(' ').toLowerCase().includes(q))
  this.setData({count:items.length,rows:items.slice(0,limit).map(delivery.display)})
 },
 more(){this.apply(this.data.rows.length+20)},
 filter(e){this.setData({filter:e.currentTarget.dataset.id});this.apply()},
 search(e){this.setData({keyword:e.detail.value});this.apply()},
 batch(){
  return this.run(async seq=>{
   const plots=await delivery.list(this.ctx,'plots')
   if(!this.valid(seq))return
   this.view('batch',{plots,plotNames:['请选择已核验地块',...plots.map(p=>p.name+' · '+p.crop)],index:0,form:{plotId:'',grade:'',price:'',quantityKg:''}})
  })
 },
 plot(e){
  const index=Number(e.detail.value),plot=this.data.plots[index-1]
  this.setData({index,form:{...this.data.form,plotId:plot?plot.id:''}})
 },
 detail(row){
  const focus=delivery.display(row)
  this.view('detail',{focus,difference:difference(focus.receivedKg,focus.quantityKg)})
 },
 select(e){
  if(this.data.busy||!this.valid(this.seq))return
  const item=this.items.find(r=>r.id===e.currentTarget.dataset.id)
  if(!item)return
  if(this.data.view==='orders')return this.detail(item)
  if(this.data.access.buy&&Number(item.availableKg)>0)this.view('reserve',{focus:delivery.display(item),form:{quantityKg:''}})
 },
 begin(e){
  const action=e.currentTarget.dataset.action,focus=this.data.focus
  if(!focus||!this.valid(this.seq)||!focus.buttons.some(b=>b.id===action))return
  if(this.data.view==='accept'&&action==='dispute')return this.view(action,{focus,difference:this.data.difference,form:this.data.form})
  this.view(action,{focus,difference:'待核对',form:{packingSpec:'',packageCount:'',carrier:'',trackingNo:'',receivedKg:'',note:''}})
 },
 edit(e){
  const key=e.currentTarget.dataset.key
  const form={...this.data.form,[key]:e.detail.value}
  this.setData({form,error:'',difference:key==='receivedKg'?difference(form.receivedKg,this.data.focus.quantityKg):this.data.difference})
 },
 submit(){
  if(!this.valid(this.seq)||this.data.busy)return
  const {view,form,focus}=this.data,seq=this.seq
  let body
  try{body=delivery.payload(view,form,focus)}
  catch(e){this.setData({error:e.message});return}
  const target=view==='batch'?this.data.plotNames[this.data.index]:focus.product+' · '+focus.grade
  const info=view==='reserve'||view==='batch'?body.quantityKg+' kg':view==='accept'||view==='dispute'?this.data.difference:body.note
  wx.showModal({title:titles[view]+'？',content:target+' · '+info+'。'+(this.data.local?'仅写入本机样例。':'确认后将更新业务记录。'),success:r=>{
   if(r.confirm&&this.valid(seq)&&this.data.view===view)this.commit(view,focus,body)
  }})
 },
 commit(view,focus,body){
  const fingerprint=JSON.stringify([delivery.scope(this.ctx),view,focus&&focus.id,focus&&focus.version,body])
  if(!this.pending||this.pending.fingerprint!==fingerprint)this.pending={fingerprint,key:api.key()}
  return this.run(async seq=>{
   const result=await delivery.write(this.ctx,view,focus,body,this.pending.key)
   if(!this.valid(seq))return
   this.pending=null
   if(view==='reserve'||view==='batch'){
    const kind=view==='batch'?'batches':'orders'
    this.items=[]
    this.view(kind,{rows:[],filter:'all',keyword:'',stats:[],count:0,notice:'已保存。'})
    return this.refresh(seq,kind,view==='batch'?'采收批次已登记。':'已创建交付单，待供货方备货。')
   }
   this.detail(result)
   this.setData({notice:titles[view]+'已保存。'})
  })
 },
 back(){
  if(this.data.view==='reserve'||this.data.view==='batch')return this.batches()
  if(this.data.focus&&this.data.view!=='detail')return this.detail(this.data.focus)
  return this.orders()
 },
 workspace(){wx.switchTab({url:'/pages/workspace/workspace'})},
 membership(){wx.navigateTo({url:'/pages/connected/connected?module=memberships'})}
})
