const orders=require('../../utils/origin-buy')
const session=require('../../utils/session')
const api=require('../../utils/connection')
const cards=require('../../utils/input-sales')
const key=e=>e.currentTarget.dataset.key
const state=()=>({stage:'list',org:'',buyer:false,canReadRecord:false,filter:'linked',rows:[],more:false,
  busy:false,notice:'',detail:null,agreed:false,form:null,estimate:'',today:'',frozen:false,
  plots:[],plotId:'',preview:null,activity:null,confirmed:false,mode:''})
const summaries=(all,filter)=>Array.from(all.values()).filter(r=>r.status===filter)
function error(e,fallback){
  if(e.status===403)return '当前身份没有对应的权限，请回工作台核对。'
  if(e.status===404)return '暂未找到对应记录或服务尚未开通，请刷新核对。'
  if(e.status===409)return '批号重复或记录已更新，请先刷新核对原单。'
  if(e.status===400||e.status===422)return fallback
  return '暂未获得有效结果，请检查网络后刷新。'
}
Page({
  data:state(),
  onLoad(){this.epoch=0},
  onShow(){
    this.reset()
    const ctx=session.current()
    if(!ctx){
      this.setData({stage:'blocked',notice:'请先登录。'})
      return wx.redirectTo({url:'/pages/login/login?tab=originBuy'})
    }
    if(!orders.current(ctx))return this.block()
    this.ctx=ctx
    const buyer=orders.access(ctx).buyer
    wx.setNavigationBarTitle({title:buyer?'产地收购':'我的交售'})
    this.setData({buyer,org:ctx.identity.org||ctx.identity.centerName||'乡桥农业',
      canReadRecord:!buyer&&(ctx.permissions||[]).includes('records.read'),filter:buyer?'pending':'linked'})
    return this.reload()
  },
  onHide(){this.reset()},
  onUnload(){this.reset(false)},
  stop(){
    const reader=this.reader
    this.reader=null
    if(reader)reader.stop()
    this.confirmPlot=null
    clearTimeout(this.expires)
    this.expires=null
  },
  reset(render=true){
    this.epoch++
    this.stop()
    this.ctx=null
    this.row=null
    this.page=0
    this.draftOrder=null
    this.cache=new Map()
    if(render)this.setData(state())
  },
  block(){
    this.reset()
    this.setData({stage:'blocked',notice:'请切换到收购商、农户或合作社身份。'})
  },
  active(epoch=this.epoch){
    if(epoch!==this.epoch)return false
    if(!orders.current(this.ctx)){this.block();return false}
    return true
  },
  ready(...stages){
    return !this.data.busy&&stages.includes(this.data.stage)&&this.active()
  },
  view(stage,properties={}){
    this.setData({stage,busy:false,notice:'',...properties})
    if(wx.pageScrollTo)wx.pageScrollTo({scrollTop:0,duration:0})
  },
  workspace(){wx.switchTab({url:'/pages/workspace/workspace'})},
  reload(){
    if(!this.active()||this.data.busy)return
    this.epoch++
    this.stop()
    this.cache=new Map()
    this.row=this.draftOrder=null
    this.page=0
    this.view('list',{detail:null,rows:[],more:false,agreed:false,plots:[],plotId:'',preview:null,
      activity:null,form:null,frozen:false,confirmed:false})
    return this.more()
  },
  async more(){
    if(!this.ready('list'))return
    const epoch=++this.epoch,filter=this.data.filter
    this.setData({busy:true,notice:''})
    try{
      let more=true,loops=0,rows=[]
      do{
        const page=await orders.list(this.ctx,this.page+1)
        if(!this.active(epoch))return
        for(const row of page.items){
          const prev=this.cache.get(row.id)
          if(!prev||prev.version<=row.version)this.cache.set(row.id,row)
        }
        this.page++
        more=page.more
        rows=summaries(this.cache,filter)
      }while(more&&++loops<4&&!rows.length)
      this.setData({busy:false,rows,more})
    }catch(e){if(this.active(epoch))this.setData({busy:false,notice:error(e,'无法读取收购单，请刷新。')})}
  },
  filter(e){
    if(!this.ready('list')||!this.data.buyer||!['linked','pending'].includes(key(e)))return
    const filter=key(e),rows=summaries(this.cache,filter)
    this.setData({filter,rows,notice:''})
    if(!rows.length&&this.data.more)return this.more()
  },
  choose(e){
    if(!this.ready('list'))return
    const row=this.cache.get(key(e))
    if(!row||row.status!==this.data.filter||(!this.data.buyer&&!row.linked))return
    this.showOrder(row)
  },
  showOrder(row,notice=''){
    this.epoch++
    this.stop()
    this.row=row
    this.view(row.linked?'history':'review',{detail:row,notice,plots:[],plotId:'',agreed:false,confirmed:false,
      preview:null,activity:null,form:null,frozen:false,filter:row.status})
  },
  newBatch(){
    if(!this.ready('list')||!this.data.buyer)return
    const form=orders.blank()
    this.view('form',{form,today:form.date,estimate:'未录价',frozen:false})
  },
  edit(e){
    if(!this.ready('form')||!this.data.buyer)return
    const k=key(e)
    if(!Object.prototype.hasOwnProperty.call(orders.limits,k)&&!['price','kg','date','time','harvestDate'].includes(k))return
    const value=e.detail.value
    if(/xqq?1-/i.test(value)){this.setData({notice:'请勿填写卡片标识。'});return ''}
    const form={...this.data.form,[k]:value}
    this.setData({form,estimate:orders.estimate(form),notice:''})
  },
  province(e){
    if(!this.ready('form'))return
    const info=e.detail,first=String((info.code||[])[0]||'')
    if(!/^\d{2}(\d{4})?$/.test(first)||!(info.value||[])[0])return this.setData({notice:'未能识别省份，请重新选择。'})
    this.setData({form:{...this.data.form,provinceCode:first.slice(0,2),provinceName:info.value[0]},notice:''})
  },
  clearDate(){if(this.ready('form'))this.setData({form:{...this.data.form,harvestDate:''}})},
  prepare(){
    if(!this.ready('form')||!this.data.buyer)return
    try{
      const body=orders.payload(this.data.form)
      this.draftOrder={body,key:api.key()}
      this.view('verify')
    }catch(e){this.setData({notice:e.message})}
  },
  change(){
    if(!this.ready('verify')||this.data.frozen)return
    this.draftOrder=null
    this.view('form')
  },
  async save(){
    if(!this.ready('verify')||!this.data.buyer||!this.draftOrder)return
    const epoch=++this.epoch,job=this.draftOrder
    this.setData({busy:true,notice:''})
    try{
      const row=await orders.create(this.ctx,job.body,job.key)
      if(!this.active(epoch))return
      this.draftOrder=null
      this.showOrder(row,'收购单已登记。请与交售人核对本批货物。')
    }catch(e){
      if(!this.active(epoch))return
      const uncertain=!e.status||e.status>=500
      this.setData({busy:false,frozen:uncertain,notice:uncertain?
        '登记结果未确认。请重试同一批次，或返回列表核对后再登记。':
        error(e,'请检查收购批号、作物、数量、产地和日期。')})
    }
  },
  consent(e){
    if(this.ready('review')&&this.data.buyer)this.setData({agreed:e.detail.value.includes('ok'),notice:''})
  },
  locked(epoch,row){
    return this.active(epoch)&&this.data.buyer&&row&&row===this.row&&!row.linked&&
      this.data.detail&&this.data.detail.id===row.id&&this.data.detail.version===row.version
  },
  tap(){return this.read('nfc')},
  scan(){return this.read('qr')},
  read(mode){
    const row=this.row
    if(!this.ready('review')||!this.locked(this.epoch,row))return
    if(!this.data.agreed)return this.setData({notice:'请先告知用途并征得交售人同意。'})
    const epoch=++this.epoch
    this.stop()
    this.view('reading',{mode})
    const active=()=>this.locked(epoch,row)&&this.data.stage==='reading'
    if(mode==='qr'){
      const fail=e=>{
        if(!active())return
        if(String(e&&e.errMsg).includes('cancel'))return this.cancel()
        this.showOrder(row,'相机暂不可用，请检查相机权限。')
      }
      try{
        wx.scanCode({onlyFromCamera:true,scanType:['qrCode'],fail,success:res=>{
          if(!active())return
          let token
          try{token=cards.qrToken(res.result)}
          catch(e){return this.showOrder(row,'请扫描乡桥农事卡背面的专用二维码。')}
          return this.match(epoch,row,token)
        }})
      }catch(e){fail(e)}
      return
    }
    const reader=cards.createReader((message,token)=>{
      if(reader!==this.reader||!active())return
      this.stop()
      if(message)return this.showOrder(row,message)
      return this.match(epoch,row,token)
    })
    this.reader=reader
    reader.start()
  },
  async match(epoch,row,token){
    if(!this.locked(epoch,row)||this.data.stage!=='reading'||!this.data.agreed)return
    this.view('matching')
    try{
      const result=await orders.match(this.ctx,row,token,api.key(),true)
      if(!this.locked(epoch,row))return
      if(!result.plots.length)return this.showOrder(row,'没有与本批作物相符的已核验地块。请核对农事卡、作物名称或地块核验状态。')
      this.confirmPlot=result.confirm
      this.expires=setTimeout(()=>{
        if(this.locked(epoch,row)&&this.data.stage==='plots')this.showOrder(row,'核对已超时，请重新读卡。')
      },120000)
      this.view('plots',{plots:result.plots,plotId:''})
    }catch(e){
      if(this.locked(epoch,row))this.showOrder(row,error(e,'请检查农事卡状态、服务中心和本批作物。'))
    }
  },
  cancel(){
    if(this.ready('reading','matching','plots'))this.showOrder(this.row,'已取消本次关联。')
  },
  choosePlot(e){
    if(!this.ready('plots')||!this.data.plots.some(p=>p.id===key(e)))return
    this.setData({plotId:key(e),notice:''})
  },
  async link(){
    const row=this.row
    if(!this.ready('plots')||!this.data.agreed||!this.locked(this.epoch,row)||!this.confirmPlot)return
    const plotId=this.data.plotId
    if(!this.data.plots.some(p=>p.id===plotId))return this.setData({notice:'请与交售人核对并选中来源地块。'})
    const epoch=++this.epoch,confirm=this.confirmPlot
    this.stop()
    this.setData({busy:true,notice:''})
    try{
      const linked=await confirm(plotId)
      if(!this.locked(epoch,row))return
      this.showOrder(linked)
      this.setData({confirmed:true})
    }catch(e){
      if(!this.locked(epoch,row))return
      this.view('check',{notice:'本次关联未获确认。请先刷新原单，核对是否已经同步。',agreed:false,plots:[],plotId:''})
    }
  },
  async draft(){
    if(!this.ready('history')||!this.row||!this.row.linked)return
    const epoch=++this.epoch
    this.setData({busy:true,notice:''})
    try{
      const preview=await orders.draft(this.ctx,this.row)
      if(this.active(epoch))this.view('draft',{preview})
    }catch(e){if(this.active(epoch))this.setData({busy:false,notice:error(e,'无法获取这批货物的备料草稿。')})}
  },
  async record(){
    if(!this.ready('history')||!this.data.canReadRecord||!this.row||!this.row.linked)return
    const epoch=++this.epoch
    this.setData({busy:true,notice:''})
    try{
      const activity=await orders.activity(this.ctx,this.row)
      if(this.active(epoch))this.view('activity',{activity})
    }catch(e){if(this.active(epoch))this.setData({busy:false,notice:error(e,'无法查看本批交售记录。')})}
  },
  back(){
    if(this.ready('draft','activity'))this.showOrder(this.row)
  }
})
