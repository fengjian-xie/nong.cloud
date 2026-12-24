// NFC is scoped to one selected receipt and to this foreground page only.
const api=require('../../utils/connection')
const session=require('../../utils/session')
const store=require('../../utils/input-sales')
function clean(){
  return {stage:'list',mode:'nfc',org:'',input:'',filter:'',rows:[],more:false,detail:null,
    loading:false,notice:'',agreed:false,refreshOnly:false}
}
function summary(row) {
  const names=row.items.slice(0,2).map(line=>line.name+' × '+line.quantity)
  return {id:row.id,number:row.number,at:row.at,total:row.totalText,status:row.status,
    contents:names.join('、')+(row.items.length>2?' 等 '+row.items.length+' 项':'')}
}
Page({
  data:clean(),
  onLoad(){this.epoch=0},
  onShow(){
    const ctx=session.current()
    this.reset()
    if(!ctx){
      this.setData({stage:'blocked',notice:'请先登录门店账号。'})
      return wx.redirectTo({url:'/pages/login/login?tab=storeTap'})
    }
    if(!store.access(ctx).sell)return this.deny()
    this.ctx=ctx
    this.setData({org:ctx.identity.org||'当前门店'})
    return this.reload()
  },
  onHide(){this.reset()},
  onUnload(){this.reset(false)},
  stop(){
    const reader=this.reader
    this.reader=null
    if(reader)reader.stop()
  },
  reset(render=true){
    this.epoch++
    this.stop()
    this.ctx=null
    this.target=null
    this.pending=new Map()
    this.page=0
    if(render)this.setData(clean())
  },
  deny(){
    this.reset()
    this.setData({stage:'blocked',notice:'请切换到已获授权的农资门店身份。'})
  },
  valid(epoch){
    if(epoch!==this.epoch)return false
    if(!store.current(this.ctx)||!store.access(this.ctx).sell){this.deny();return false}
    return true
  },
  view(stage,values={}){
    this.setData({stage,notice:'',refreshOnly:false,loading:false,...values})
    if(wx.pageScrollTo)wx.pageScrollTo({scrollTop:0,duration:0})
  },
  edit(e){
    if(this.data.loading||this.data.stage!=='list')return
    const value=e.detail.value
    if(/xqq?1-/i.test(value)){
      this.setData({input:'',notice:'请输入有效的原单号。'})
      return ''
    }
    this.setData({input:value,notice:''})
  },
  search(){
    if(this.data.loading||this.data.stage!=='list'||(!this.data.input&&this.data.notice))return
    return this.reload(this.data.input.trim())
  },
  all(){return this.reload()},
  reload(number=''){
    if(!this.valid(this.epoch)||this.data.stage==='linking')return
    this.epoch++
    this.stop()
    this.target=null
    this.pending=new Map()
    this.page=0
    this.view('list',{input:number,filter:number,rows:[],more:false,detail:null,agreed:false})
    return this.next()
  },
  async next(){
    if(this.data.stage!=='list'||this.data.loading||!this.valid(this.epoch))return
    const epoch=++this.epoch, before=this.pending.size
    this.setData({loading:true,notice:''})
    try{
      // Read additional pages when recent receipts are already linked.
      let more=true, scanned=0
      while(more && scanned++<4 && this.pending.size===before){
        const page=await store.synced(this.ctx,this.page+1,this.data.filter)
        if(!this.valid(epoch))return
        for(const row of page.items){
          if(row.canLink)this.pending.set(row.id,row)
          else this.pending.delete(row.id)
        }
        this.page++
        more=page.hasNext
      }
      const rows=Array.from(this.pending.values(),summary)
      this.setData({rows,more,loading:false})
    }catch(e){
      if(this.valid(epoch))this.setData({loading:false,notice:e.message||'暂时无法读取凭据，请重试。'})
    }
  },
  choose(e){
    if(this.data.stage!=='list'||this.data.loading||!this.valid(this.epoch))return
    const row=this.pending.get(e.currentTarget.dataset.id)
    if(!row||!row.canLink)return
    this.target=row
    this.view('review',{detail:row,agreed:false})
  },
  consent(e){
    if(this.data.stage==='review'&&!this.data.loading&&this.valid(this.epoch)){
      this.setData({agreed:e.detail.value.includes('consent'),notice:''})
    }
  },
  locked(epoch,row){
    return this.valid(epoch) && row && row===this.target && row.canLink &&
      this.data.detail && this.data.detail.id===row.id && this.data.detail.revision===row.revision
  },
  start(){return this.begin('nfc')},
  scan(){return this.begin('qr')},
  retry(){return this.begin(this.data.mode)},
  async begin(mode){
    const row=this.target, {stage,loading,agreed,refreshOnly}=this.data
    if(!['review','failed'].includes(stage)||loading||refreshOnly||!this.locked(this.epoch,row))return
    if(!agreed)return this.setData({notice:'请先征得持卡人同意。'})
    const epoch=++this.epoch
    this.stop()
    this.view('checking',{mode})
    try{
      const result=await store.synced(this.ctx,1,row.number)
      if(!this.locked(epoch,row))return
      const live=result.items[0]
      if(result.items.length!==1||result.hasNext||!live.canLink||
          live.id!==row.id||live.revision!==row.revision||JSON.stringify(live)!==JSON.stringify(row)){
        return this.view('failed',{refreshOnly:true,agreed:false,notice:'原单已更新、归户或不再可用，请重新选择。'})
      }
      this.view('reading')
      if(mode==='qr')return this.camera(row,epoch)
      const reader=store.createReader((message,token)=>{
        if(reader!==this.reader||!this.locked(epoch,row)||this.data.stage!=='reading')return
        this.stop()
        if(message)return this.view('failed',{notice:message})
        return this.attach(row,token,epoch)
      })
      this.reader=reader
      reader.start()
    }catch(e){
      if(this.locked(epoch,row))this.view('failed',{notice:'暂时无法核对原单，请检查网络后重试。'})
    }
  },
  camera(row,epoch){
    const active=()=>this.locked(epoch,row)&&this.data.stage==='reading'&&this.data.mode==='qr'
    const error=()=>{if(active())this.view('failed',{notice:'相机暂时不可用，请核对相机权限后重试。'})}
    try{
      wx.scanCode({onlyFromCamera:true,scanType:['qrCode'],success:res=>{
        if(!active())return
        let token
        try{token=store.qrToken(res.result)}
        catch(e){return this.view('failed',{notice:'未识别到乡桥卡背码，请核对卡片并重试。'})}
        return this.attach(row,token,epoch)
      },fail:e=>{
        if(!active())return
        if(String(e&&e.errMsg).includes('cancel'))return this.cancel()
        error()
      }})
    }catch(e){error()}
  },
  cancel(){
    if(!['checking','reading','failed'].includes(this.data.stage)||this.data.refreshOnly||!this.valid(this.epoch))return
    this.epoch++
    this.stop()
    this.view('review',{agreed:false,notice:'已取消本次操作。'})
  },
  async attach(row,token,epoch){
    if(!this.locked(epoch,row))return
    this.view('linking')
    try{
      await store.link(this.ctx,row,token,api.key())
      if(!this.locked(epoch,row))return
      this.pending.delete(row.id)
      this.target=null
      this.view('success',{agreed:false,rows:[]})
    }catch(e){
      if(!this.locked(epoch,row))return
      if(e.status===400||e.status===422)return this.view('failed',{notice:'卡片不可用，请核对所属服务中心、卡片状态和绑定信息。'})
      const notice=e.status===409?'原单状态已变化，请刷新后核对归属。':'关联结果尚未确认，请先返回列表核对这张凭据。'
      this.view('failed',{notice,refreshOnly:true,agreed:false})
    }
  },
  workspace(){wx.switchTab({url:'/pages/workspace/workspace'})}
})
