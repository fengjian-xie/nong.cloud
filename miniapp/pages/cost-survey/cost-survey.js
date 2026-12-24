const api=require('../../utils/connection')
const session=require('../../utils/session')
const survey=require('../../utils/cost-survey')
const initial=()=>({stage:'list',org:'',center:'',rows:[],more:false,busy:false,notice:'',selected:null,
  form:null,years:[],yearIndex:1,agree:false,assist:false,locked:false,conflict:false})
const keyOf=e=>e.currentTarget.dataset.key
function notice(e){
  if(e.status===403)return '当前身份无法查看或办理，请回工作台核对。'
  if(e.status===404)return '档案或服务暂不可用，请联系服务中心。'
  if(e.status===409)return '该年度与品种已登记，或档案已有变化。请返回列表刷新核对。'
  if(e.status===400||e.status===422)return '资料未获确认，请核对年度、品种、乡镇和种植面积。'
  return '暂未取得结果，请检查网络并重试。'
}
Page({
  data:initial(),
  onLoad(){this.epoch=0},
  onShow(){
    this.reset()
    const ctx=session.current()
    if(!ctx)return wx.redirectTo({url:'/pages/login/login?tab=costSurvey'})
    if(!survey.current(ctx))return this.block()
    this.ctx=ctx
    this.setData({org:ctx.identity.org||'本主体',center:ctx.identity.centerName||'本服务中心'})
    return this.reload()
  },
  onHide(){this.reset()},
  onUnload(){this.reset(false)},
  reset(render=true){
    this.epoch++
    this.ctx=null
    this.job=null
    this.page=0
    this.rows=new Map()
    if(render)this.setData(initial())
  },
  block(){
    this.reset()
    this.setData({stage:'blocked',notice:'请用种植户或合作社身份查看本主体的调查档案。'})
  },
  active(epoch=this.epoch){
    if(epoch!==this.epoch)return false
    if(!survey.current(this.ctx)){this.block();return false}
    return true
  },
  ready(stage){return this.data.stage===stage&&!this.data.busy&&this.active()},
  view(stage,data={}){
    this.setData({stage,busy:false,notice:'',locked:false,conflict:false,...data})
    if(wx.pageScrollTo)wx.pageScrollTo({scrollTop:0,duration:0})
  },
  workspace(){wx.switchTab({url:'/pages/workspace/workspace'})},
  reload(){
    if(this.data.busy||!this.active())return
    this.job=null
    this.page=0
    this.rows.clear()
    this.view('list',{rows:[],more:false,form:null,selected:null,agree:false,assist:false})
    return this.more()
  },
  async more(){
    if(!this.ready('list')||(this.page&&!this.data.more))return
    const epoch=++this.epoch
    this.setData({busy:true,notice:''})
    try{
      const result=await survey.list(this.ctx,this.page+1)
      if(!this.active(epoch))return
      for(const r of result.items){
        const old=this.rows.get(r.id)
        if(!old||r.version>=old.version)this.rows.set(r.id,r)
      }
      this.page++
      const rows=Array.from(this.rows.values(),r=>({id:r.id,label:r.label,crop:r.crop,year:r.year,
        town:r.town,area:r.area,closed:r.closed,assist:r.assist,review:r.report?r.report.label:''}))
      this.setData({rows,busy:false,more:result.more})
    }catch(e){if(this.active(epoch))this.setData({notice:notice(e),busy:false})}
  },
  choose(e){
    if(!this.ready('list'))return
    const item=this.rows.get(keyOf(e))
    if(item)this.view('detail',{selected:item})
  },
  add(){
    if(!this.ready('list')||!this.page)return
    const year=survey.year(),years=Array.from({length:year-1998},(_,n)=>year+1-n)
    this.job=null
    this.view('form',{years,yearIndex:1,form:{year,town:'',crop:'',areaMu:''},agree:false,assist:false})
  },
  edit(e){
    if(!this.ready('form')||this.data.locked)return
    const key=keyOf(e),value=e.detail.value
    if(!['town','crop','year','areaMu'].includes(key))return
    if(/xqq?1-|[0-9]{7,}/i.test(value)&&['town','crop'].includes(key)){
      this.setData({notice:'请勿填写个人信息或卡片标识。'})
      return this.data.form[key]
    }
    const change={notice:'',form:{...this.data.form,[key]:value}}
    if(key==='year'){
      const n=Number(value)
      if(!this.data.years[n])return
      change.yearIndex=n
      change.form.year=this.data.years[n]
    }
    if(this.data.form[key]!==change.form[key]){
      change.agree=false
      change.assist=false
      this.job=null
    }
    this.setData(change)
  },
  consent(e){
    if(!this.ready('form')||this.data.locked)return
    const values=e.detail.value
    this.job=null
    this.setData({agree:values.includes('agree'),assist:values.includes('assist'),notice:''})
  },
  askWithdraw(){
    if(!this.ready('detail')||!this.data.selected||this.data.selected.closed)return
    this.job=null
    this.view('withdraw')
  },
  cancel(){
    if(this.data.locked||this.data.busy||!this.active())return
    if(this.data.stage==='withdraw')return this.view('detail')
    if(this.data.stage==='form')this.view('list',{form:null,agree:false,assist:false})
  },
  async submit(){
    const {stage,form,agree,assist,selected,conflict}=this.data
    if(!['form','withdraw'].includes(stage)||!this.ready(stage)||conflict)return
    if(stage==='form'){
      let entry
      try{entry=survey.payload(form,agree,assist)}catch(e){return this.setData({notice:e.message})}
      for(const p of this.rows.values()){
        if(p.year===entry.year&&p.crop.toLowerCase()===entry.crop.toLowerCase())
          return this.setData({notice:'该年度已登记此品种，撤回后也不能重复登记。'})
      }
      if(!this.job)this.job={form,agree,assist,key:api.key()}
    }else{
      const row=selected&&this.rows.get(selected.id)
      if(!row||row.closed||row.version!==selected.version)return
      if(!this.job)this.job={row,key:api.key()}
    }
    const epoch=++this.epoch,job=this.job
    this.setData({busy:true,notice:''})
    try{
      const row=job.row?await survey.withdraw(this.ctx,job.row,job.key):
        await survey.register(this.ctx,job.form,job.agree,job.assist,job.key)
      if(!this.active(epoch))return
      this.job=null
      this.rows.set(row.id,row)
      this.view('detail',{selected:row,form:null,agree:false,assist:false,
        notice:row.closed?'已撤回参与。':'已登记参与意愿，是否入选由主管部门确认。'})
    }catch(e){
      if(!this.active(epoch))return
      const unknown=!e.status||e.status>=500
      const conflict=e.status===409
      this.setData({busy:false,conflict,locked:unknown||conflict,notice:unknown?
        '结果尚未确认。请重试原请求，或返回列表刷新核对。':notice(e)})
    }
  }
})
