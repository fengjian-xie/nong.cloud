const api=require('../../utils/connection')
const session=require('../../utils/session')
const store=require('../../utils/input-sales')
const blankProduct=()=>({name:'',category:'',barcode:'',maker:'',spec:'',unit:'',price:'',stock:'',batch:'',expiresOn:'',art:''})
function empty(){
  return {seller:false,org:'',denied:false,busy:false,loading:false,error:'',info:'',reading:false,uncertain:false,
    view:'history',number:'',query:'',category:'全部',products:[],matches:0,catalogCount:0,cart:[],units:0,totalText:'¥0.00',
    product:blankProduct(),lookup:'',known:false,checked:false,orders:[],orderCount:0,hasNext:false,detail:null}
}
const headings={sell:'扫码记录',stock:'库存查询',inbound:'商品入库',checkout:'核对购货清单',history:'购货记录',receipt:'购买凭据'}
const eventKey=e=>e.currentTarget.dataset.key
Page({
  data:{...empty(),categories:store.categories,filters:['全部',...store.categories],
    tabs:[{id:'history',title:'购货记录'},{id:'inbound',title:'扫码入库'},{id:'stock',title:'库存'},{id:'sell',title:'扫码记录'}],
    fields:[{id:'name',label:'商品名称'},{id:'maker',label:'生产厂家'},{id:'spec',label:'规格'},
      {id:'unit',label:'销售单位'}].map(x=>({...x,max:store.limits[x.id]}))},
  onLoad(){this.revision=0;this.nfcEpoch=0},
  onShow(){
    const ctx=session.current()
    if(!store.access(ctx).read){
      this.clear()
      this.setData({denied:true,error:'请在工作台选择已开通的农资商、种植户或合作社身份。'})
      if(!ctx)wx.redirectTo({url:'/pages/login/login?tab=inputSales'})
      return
    }
    if(store.scope(ctx)===store.scope(this.ctx))return
    this.clear()
    this.ctx=ctx
    this.setData({seller:store.access(ctx).sell,org:ctx.identity.org||ctx.identity.label||'当前主体'})
    return this.switchView('history')
  },
  onHide(){this.stopReading()},
  onUnload(){this.revision++;this.stopReading();this.ctx=null;this.pending=null;this.catalog=[];this.receipts=new Map()},
  clear(){
    this.revision++
    this.stopReading()
    this.page=0
    this.orderFilter=''
    this.receipts=new Map()
    this.ctx=null
    this.pending=null
    this.catalog=[]
    this.setData(empty())
  },
  valid(revision=this.revision){
    if(revision!==this.revision)return false
    if(!store.current(this.ctx)){
      this.clear()
      this.setData({denied:true,error:'登录或身份已变更，请回到工作台重新进入。'})
      return false
    }
    return true
  },
  ready(){return !this.data.busy && !this.data.uncertain && this.valid()},
  show(view,values={}){
    this.stopReading()
    wx.setNavigationBarTitle({title:!this.data.seller&&view==='history'?'农资购买记录':headings[view]})
    this.setData({view,info:'',error:'',detail:null,...values})
    if(wx.pageScrollTo)wx.pageScrollTo({scrollTop:0,duration:0})
  },
  async load(fn){
    if(!this.ready())return
    const rev=++this.revision
    this.setData({loading:true,busy:true,error:''})
    try{await fn(rev)}catch(e){if(this.valid(rev))this.setData({error:e.message||'加载失败，请刷新。'})}
    finally{if(this.valid(rev))this.setData({loading:false,busy:false})}
  },
  tab(e){
    if(eventKey(e)==='inbound')return this.inbound(e)
    return this.switchView(eventKey(e))
  },
  switchView(view,message=''){
    if(!this.ready()||!['sell','stock','history'].includes(view)||(!this.data.seller&&view!=='history'))return
    if(view==='history'){
      this.receipts=new Map()
      this.show(view,{orders:[],number:this.orderFilter||'',hasNext:false,orderCount:0,info:message})
      this.page=0
      return this.moreOrders()
    }
    this.catalog=[]
    this.show(view,{products:[],matches:0,catalogCount:0,info:message,query:'',category:'全部'})
    return this.load(async rev=>{
      const catalog=await store.inventory(this.ctx)
      if(!this.valid(rev))return
      this.catalog=catalog
      const cart=this.data.cart.map(row=>{
        const newRow=catalog.find(p=>p.id===row.id)
        return newRow?{...newRow,quantity:row.quantity}:{...row,stock:0}
      })
      this.setCart(cart)
    })
  },
  refresh(){return this.switchView(this.data.view)},
  typeNumber(e){if(this.ready())this.setData({number:e.detail.value,error:''})},
  queryOrders(){
    if(!this.ready())return
    this.orderFilter=this.data.number.trim()
    return this.switchView('history')
  },
  allOrders(){
    if(!this.ready())return
    this.setData({number:''})
    this.orderFilter=''
    return this.switchView('history')
  },
  moreOrders(){
    return this.load(async rev=>{
      const part=await store.synced(this.ctx,this.page+1,this.orderFilter||'')
      if(!this.valid(rev))return
      for(const item of part.items){
        const old=this.receipts.get(item.id)
        if(!old || old.revision<=item.revision)this.receipts.set(item.id,item)
      }
      const orders=Array.from(this.receipts.values(),item=>({
        id:item.id,number:item.number,title:item.shopName,state:item.status,at:item.at,
        first:item.items[0].name,lines:item.items.length,totalText:item.totalText,linked:item.linked,canLink:item.canLink
      }))
      this.page++
      this.setData({orders,orderCount:part.total,hasNext:part.hasNext})
    })
  },
  receipt(e){
    if(!this.ready())return
    const row=this.receipts.get(eventKey(e))
    if(row)this.show('receipt',{detail:row})
  },
  filter(limit=20,exact=''){
    const {query,category,cart}=this.data
    const q=query.trim().toLowerCase()
    if(exact)this.exact=exact
    else if(this.exact!==query)this.exact=''
    const rows=this.catalog.filter(p=>(category==='全部'||category===p.category) &&
      (this.exact?p.barcode===this.exact:[p.name,p.maker,p.batch,p.spec,p.barcode].join(' ').toLowerCase().includes(q)))
    const products=rows.slice(0,limit).map(p=>{
      const item=cart.find(c=>c.id===p.id)
      return {...p,quantity:item?item.quantity:0,block:store.reason(p)}
    })
    this.setData({catalogCount:this.catalog.length,matches:rows.length,products})
  },
  more(){if(this.ready())this.filter(this.data.products.length+20)},
  search(e){
    if(!this.ready())return
    this.exact=''
    this.setData({query:e.detail.value,error:'',info:''})
    this.filter()
  },
  category(e){
    if(!this.ready())return
    this.setData({category:eventKey(e),info:'',error:''})
    this.filter()
  },
  scan(){
    if(!this.ready()||!this.data.seller)return
    if(!wx.scanCode)return this.setData({error:'设备不支持扫码，请手动输入商品条码。'})
    const rev=this.revision, view=this.data.view
    wx.scanCode({onlyFromCamera:true,scanType:['barCode','qrCode'],success:res=>{
      if(!this.valid(rev)||view!==this.data.view||!this.ready())return
      const value=(res.result||'').trim()
      if(!value || value.length>64 || /xqq?1-/i.test(value))return this.setData({error:'请扫描商品条码。'})
      if(view==='inbound')return this.lookup(value,true)
      this.setData({query:value,category:'全部',error:'',info:''})
      this.filter(20,value)
      const {matches,products}=this.data
      if(!matches)return this.setData({info:'库存中没有此条码，请核对或登记入库。'})
      if(matches>1)return this.setData({info:'同一条码有多个批次，请核对批号后选择。'})
      if(view==='sell' && !products[0].block)this.update(products[0].id,1)
    },fail:e=>{
      if(this.valid(rev)&&!String(e.errMsg).includes('cancel'))this.setData({error:'扫码失败，可手动输入商品条码。'})
    }})
  },
  setCart(items){
    const {lines,units,totalText}=store.summarize(items)
    this.setData({cart:lines,units,totalText})
    this.filter(Math.max(20,this.data.products.length))
  },
  step(e){this.update(eventKey(e),Number(e.currentTarget.dataset.diff))},
  update(id,diff){
    if(!this.ready()||!this.data.seller||!['sell','checkout'].includes(this.data.view)||![-1,1].includes(diff))return
    const cart=this.data.cart.slice(), row=cart.find(p=>p.id===id), p=this.catalog.find(r=>r.id===id)||row
    if(!p)return
    const quantity=(row?row.quantity:0)+diff
    if(diff>0&&(store.reason(p)||quantity>p.stock||quantity>1000000))return this.setData({error:'该批次库存不足。'})
    if(!row&&quantity>0&&cart.length>=100)return this.setData({error:'一张凭据最多 100 个批次，请分开登记。'})
    if(row)cart.splice(cart.indexOf(row),1,...(quantity>0?[{...row,quantity}]:[]))
    else if(quantity>0)cart.push({...p,quantity})
    try{
      this.setCart(cart)
      this.setData({error:'',info:''})
      if(!cart.length)this.resetOrder()
    }catch(e){this.setData({error:e.message})}
  },
  resetOrder(){
    this.stopReading()
    this.setData({cart:[],units:0,totalText:'¥0.00'})
    if(this.data.view==='checkout')this.show('sell')
    this.filter()
  },
  checkout(){
    if(!this.ready()||!this.data.seller||!this.data.cart.length||!this.catalog.length)return
    this.show('checkout')
  },
  back(){
    if(!this.ready())return
    const view=this.data.view
    if(view==='checkout')return this.show('sell')
    if(view==='inbound')return this.switchView('stock')
    if(view==='receipt')return this.switchView('history')
  },
  inbound(e){
    if(!this.ready()||!this.data.seller)return
    const selected=this.catalog.find(p=>p.id===eventKey(e))
    const barcode=selected?selected.barcode:(eventKey(e)==='inbound'?'':this.exact||'')
    this.show('inbound',{product:blankProduct(),lookup:barcode,known:false,checked:false,today:store.today()})
    if(barcode)return this.lookup(barcode,false)
    if(eventKey(e)==='inbound')this.scan()
  },
  typeCode(e){
    if(this.ready()&&!this.data.product.barcode)this.setData({lookup:e.detail.value,error:''})
  },
  searchCode(){return this.lookup(this.data.lookup,false)},
  lookup(code,scanned){
    if(!this.ready()||!this.data.seller||this.data.view!=='inbound')return
    const barcode=String(code||'').trim()
    const p=this.data.product
    if(p.barcode){
      if(p.barcode!==barcode)return this.setData({error:'请先登记当前商品，或选择换商品后再扫码。'})
      if(!scanned)return
      try {
        const number=store.count(Number(p.stock||0)+1)
        this.setData({product:{...p,stock:String(number)},checked:false,error:'',info:'已累计 '+number+' 件，请确认均为同批次。'})
      }catch(e){this.setData({error:e.message})}
      return
    }
    this.setData({lookup:barcode,info:''})
    return this.load(async rev=>{
      const match=await store.catalog(this.ctx,barcode)
      if(!this.valid(rev))return
      this.setData({known:!!match,checked:false,product:{...blankProduct(),...(match||{}),barcode,stock:'1'},
        info:match?'已匹配商品资料，请按实物核对批号和有效期。':'首次入库，请补全商品资料。下次扫码可自动带出。'})
    })
  },
  replace(){
    if(!this.ready()||this.data.view!=='inbound')return
    const rev=this.revision
    wx.showModal({title:'更换商品？',content:'当前尚未登记，已输入的资料和数量会清空。',success:r=>{
      if(r.confirm&&this.valid(rev)&&this.ready()&&this.data.view==='inbound'){
        this.show('inbound',{product:blankProduct(),lookup:'',known:false,checked:false,today:store.today()})
        this.scan()
      }
    }})
  },
  checkBatch(e){
    if(this.ready())this.setData({checked:e.detail.value.includes('verified'),error:''})
  },
  clearDate(){if(this.ready())this.setData({product:{...this.data.product,expiresOn:''},checked:false})},
  edit(e){
    if(!this.ready())return
    if(this.data.view!=='inbound')return
    const target='product',key=eventKey(e)
    if(!Object.prototype.hasOwnProperty.call(this.data[target],key))return
    const value=key==='category'?store.categories[Number(e.detail.value)]:e.detail.value
    this.setData({[target]:{...this.data[target],[key]:value},checked:false,error:''})
  },
  stopReading(){
    this.nfcEpoch++
    const active=this.reader
    this.reader=null
    if(!active)return
    active.stop()
    this.setData({reading:false})
  },
  selected(row,rev){
    return this.valid(rev) && this.data.seller && this.data.view==='receipt' &&
      this.data.detail && this.data.detail.id===row.id && this.data.detail.revision===row.revision &&
      this.receipts.get(row.id)===row && row.canLink
  },
  readCard(){
    const rev=this.revision, row=this.data.detail && this.receipts.get(this.data.detail.id)
    if(!row||!this.ready()||this.reader||!this.selected(row,rev))return
    const epoch=++this.nfcEpoch
    wx.showModal({
      title:'请先征得购货人同意',
      content:'核对单号 '+row.number+'，'+row.items[0].name+' 等 '+row.items.length+' 项。碰卡后将仅关联这张凭据。',
      confirmText:'已获同意',cancelText:'取消',confirmColor:'#233821',
      success:r=>{
        if(r.confirm && epoch===this.nfcEpoch && this.selected(row,rev) && !this.reader)this.listen(row,rev)
      }
    })
  },
  listen(row,rev){
    const active=store.createReader((message,token)=>{
      if(active!==this.reader||!this.selected(row,rev))return
      this.stopReading()
      if(message)return this.setData({error:message})
      return this.attach(row,token,rev)
    })
    this.reader=active
    this.setData({reading:true,error:'',info:''})
    active.start()
  },
  async attach(row,token,rev){
    if(!this.selected(row,rev))return
    this.setData({busy:true})
    try{
      await store.link(this.ctx,row,token,api.key())
      if(!this.selected(row,rev))return
      this.setData({busy:false})
      return this.switchView('history','凭据 '+row.number+' 已关联购货人。')
    }catch(e){
      if(!this.selected(row,rev))return
      this.setData({busy:false})
      if(e.status===400||e.status===422)return this.setData({error:'未能关联。请核对卡片状态及所属服务中心。'})
      return this.switchView('history',e.status===409?'凭据状态已更新，请重新核对原单。':'关联结果尚未确认，请核对原单状态。')
    }
  },
  submit(){
    if(!this.ready()||!this.data.seller||this.data.reading||!['inbound','checkout'].includes(this.data.view))return
    const adding=this.data.view==='inbound',rev=this.revision,key=api.key()
    let body
    try{
      body=adding?store.inbound(this.data.product):store.capture(this.data.cart,key)
      if(adding){
        if(!this.data.checked)throw Error('请对照实物核对批号、有效期和数量。')
        const match=this.catalog.find(p=>p.barcode===body.barcode&&p.batch===body.batch)
        if(match)body.art=match.art||''
      }
    }
    catch(e){this.setData({error:e.message});return}
    const content=adding?body.name+' · 批号 '+body.batch+'，'+(body.expiresOn?'有效至 '+body.expiresOn:'未标注有效期')+'，入库 '+body.stock+body.unit+'。':
      this.data.cart.length+' 个批次，共 '+this.data.units+' 件，合计 '+this.data.totalText+'。只记录本次购货，不改动库存，已有原单请勿重复登记。'
    this.setData({busy:true,error:''})
    wx.showModal({title:adding?'确认入库？':'保存购货清单？',content,confirmText:'确认登记',confirmColor:'#233821',
      success:r=>{
        if(!this.valid(rev))return
        if(!r.confirm)return this.setData({busy:false})
        this.pending={body,key,kind:adding?'products':'capture'}
        return this.commit()
      },fail:()=>{if(this.valid(rev))this.setData({busy:false,error:'请重新确认。'})}})
  },
  retry(){if(this.valid()&&!this.data.busy&&this.pending&&this.data.uncertain)return this.commit()},
  async commit(){
    const rev=++this.revision,{body,key,kind}=this.pending
    this.setData({busy:true,error:''})
    try{
      const result=await store.write(this.ctx,kind,body,key)
      if(!this.valid(rev))return
      if(!result || (kind==='products'?!result.id:result.orderNo!==body.orderNo || result.revision!==body.revision ||
         result.shopId!==this.ctx.identity.subjectId))throw new Error('未收到完整回执。')
      const detail=kind==='capture'?store.tillReceipt(result,true):null
      this.pending=null
      this.setData({busy:false,uncertain:false})
      if(kind==='products')return this.switchView('stock',body.name+' 已入库 '+body.stock+body.unit+'，请核对最新库存。')
      this.resetOrder()
      this.orderFilter=''
      this.receipts=new Map([[detail.id,detail]])
      this.page=0
      this.show('receipt',{detail,number:'',info:'扫码购货记录已保存。'})
    }catch(e){
      if(!this.valid(rev))return
      if(e.status>=400&&e.status<500&&e.status!==408){
        this.pending=null
        this.setData({busy:false,uncertain:false,error:e.message||'登记失败，请重新核对。'})
        if(e.status===409&&kind==='capture')return this.switchView('history','单号已存在，请核对原单。')
      }else this.setData({busy:false,uncertain:true,error:'尚未收到有效回执，请重试原单，勿重复登记。'})
    }
  },
  workspace(){wx.switchTab({url:'/pages/workspace/workspace'})}
})
