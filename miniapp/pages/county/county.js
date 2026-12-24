const api=require('../../utils/connection')
const session=require('../../utils/session')
const county=require('../../utils/county')
const hints={
  training:'查看本中心培训。报名按主体计算，同一门课一个主体占一个名额。',
  repair:'选择设备类型，说明型号和故障。提交后可在这里查看办理进度。',
  rankings:'仅显示本中心各类年度前十，按北京时间统计。没有记录的类别保留为空。',
  finance:'请选择合作机构并核对授权范围。'
}
const financeActions={accept:'接收',reject:'退回申请',complete:'登记对接完成',cancel:'撤回申请'}
const nameOf=(view,id)=>view==='finance'?financeActions[id]:county.actionLabels[id]||'报名与签到'
const titles={training:'开设培训',repair:'提交报修',finance:'登记意向'}
const state=()=>({stage:'list',org:'',center:'',admin:false,view:'',title:'',hint:'',busy:false,notice:'',error:'',
  list:[],page:1,more:false,total:0,loaded:false,addTitle:'',selected:null,actions:[],action:'',actionText:'',
  person:null,people:[],rosterPage:1,morePeople:false,showAttend:false,form:{},today:'',devices:county.devices,
  partner:false,partners:[],partnerNames:[],yearIndex:0,years:[],boards:[],index:0,locked:false,conflict:false})
const get=e=>e.currentTarget.dataset.id
function message(e){
  if(e.status===403)return '当前身份无权办理，请返回工作台核对。'
  if(e.status===404)return '暂时找不到记录或服务尚未开通。'
  if(e.status===409)return '记录已更新或操作条件已改变，请刷新核对后再办理。'
  if(e.status===400||e.status===422)return '请核对资料长度、时间和办理条件，勿填写私人信息。'
  return '数据暂时无法确认，请检查网络后重试。'
}
function actionList(ctx,view,row){
  return county.actions(ctx,view,row).map(id=>({id,label:nameOf(view,id),
    secondary:['leave','cancel','reject','close'].includes(id)}))
}
Page({
  data:state(),
  onLoad(query){
    this.epoch=0
    this.item=county.entries.find(x=>x.id===(query&&query.view))
  },
  onShow(){
    this.reset()
    const ctx=session.current(),item=this.item
    if(!item)return this.block()
    if(!ctx)return wx.redirectTo({url:'/pages/login/login?tab=county-'+item.id})
    if(!county.current(ctx,item.id))return this.block()
    this.ctx=ctx
    const view=item.id,admin=county.admin(ctx),today=county.beijing()
    wx.setNavigationBarTitle({title:item.title})
    this.setData({view,title:item.title,admin,org:ctx.identity.org||'本主体',center:ctx.identity.centerName||'本服务中心',
      years:Array.from({length:today.year-1999},(_,i)=>today.year-i),today:today.date,
      addTitle:(view==='training'?admin:view==='repair'&&!admin)?titles[view]:'',hint:hints[view]})
    return this.reload()
  },
  onHide(){this.reset()},
  onUnload(){this.reset(false)},
  reset(render=true){
    this.epoch++
    this.job=null
    this.row=null
    this.ctx=null
    if(render)this.setData(state())
  },
  block(){
    this.reset()
    this.setData({stage:'blocked',error:'此入口不可用，请在工作台核对当前身份。'})
  },
  active(epoch=this.epoch){
    if(epoch!==this.epoch)return false
    if(!this.item||!county.current(this.ctx,this.item.id)){this.block();return false}
    return true
  },
  ready(...stages){return !this.data.busy&&stages.includes(this.data.stage)&&this.active()},
  show(stage,data={}){
    this.setData({stage,busy:false,notice:'',error:'',locked:false,conflict:false,...data})
    if(wx.pageScrollTo)wx.pageScrollTo({scrollTop:0,duration:0})
  },
  workspace(){wx.switchTab({url:'/pages/workspace/workspace'})},
  reload(){return this.load(this.data.page)},
  prev(){if(this.data.page>1&&this.ready('list'))return this.load(this.data.page-1)},
  next(){if(this.data.more&&this.ready('list'))return this.load(this.data.page+1)},
  async load(page){
    if(this.data.busy||!this.active())return
    const epoch=++this.epoch,{view,years,yearIndex}=this.data
    this.job=this.row=null
    this.show('list',{page,busy:true,loaded:false,list:[],total:0,more:false,selected:null,people:[],person:null,
      form:{},action:'',actions:[],boards:[]})
    try{
      if(view==='rankings'){
        const boards=await county.ranking(this.ctx,years[yearIndex])
        if(this.active(epoch))this.setData({busy:false,boards,loaded:true})
        return
      }
      if(view==='finance'){
        const orgs=await county.partners(this.ctx)
        if(!this.active(epoch))return
        const {partner,items}=orgs,admin=this.data.admin
        this.ctx={...this.ctx,partner,partners:items}
        this.setData({partner,partners:items,partnerNames:items.map(v=>v.name),
          addTitle:!admin&&!partner&&items.length?titles.finance:'',
          hint:admin?'仅可查看本中心申请和对接进度。':partner?'仅显示申请人授权转交给本机构的资料，请按约定办理。':
            items.length?'选择一家合作机构后，单独授权转交本次资料。平台不向申请人收费。':'暂无已开通的合作机构。您仍可查看历史申请。'})
      }
      const result=await county.list(this.ctx,view,page)
      if(!this.active(epoch))return
      this.setData({list:result.items,total:result.total,more:result.more,busy:false,loaded:true})
    }catch(e){if(this.active(epoch))this.setData({busy:false,error:message(e)})}
  },
  year(e){
    if(!this.ready('list')||this.data.view!=='rankings')return
    const yearIndex=Number(e.detail.value)
    if(!this.data.years[yearIndex])return
    this.setData({yearIndex})
    return this.reload()
  },
  board(e){
    if(!this.ready('list')||this.data.view!=='rankings')return
    const index=Number(get(e))
    if(this.data.boards[index])this.setData({index})
  },
  open(e){
    if(!this.ready('list'))return
    const row=this.data.list.find(v=>v.id===get(e))
    if(row)this.detail(row)
  },
  detail(row,notice=''){
    this.job=null
    this.row=row
    this.show('detail',{selected:row,notice,actions:actionList(this.ctx,this.data.view,row),form:{},
      action:'',person:null,people:[]})
  },
  add(){
    if(!this.ready('list')||!this.data.loaded||!this.data.addTitle)return
    this.job=this.row=null
    this.show('form',{form:{title:'',detail:'',date:'',time:'',capacity:'',location:'',amount:'',partnerId:'',partnerName:'',consent:false},action:''})
  },
  institution(e){
    if(!this.ready('form')||this.data.view!=='finance'||this.data.locked)return
    const item=this.data.partners[Number(e.detail.value)]
    if(item){
      this.job=null
      this.setData({form:{...this.data.form,partnerId:item.id,partnerName:item.name,consent:false},error:''})
    }
  },
  consent(e){
    if(!this.ready('form')||this.data.view!=='finance'||this.data.locked||!this.data.form.partnerId)return
    this.job=null
    this.setData({form:{...this.data.form,consent:e.detail.value.includes('ok')},error:''})
  },
  edit(e){
    if(!this.ready('form','confirm')||this.data.locked)return
    const k=get(e),v=e.detail.value
    if(this.data.stage==='confirm'?k!=='note':!['title','detail','amount','date','time','capacity','location'].includes(k))return
    const value=k==='title'&&this.data.view==='repair'?county.devices[Number(v)]:v
    if(typeof value!=='string')return
    this.job=null
    const form={...this.data.form,[k]:value}
    if(this.data.view==='finance'&&this.data.stage==='form'&&this.data.form[k]!==value)form.consent=false
    this.setData({form,error:''})
  },
  async roster(page,notice=''){
    if(!this.ready('detail','roster')||this.data.view!=='training'||!this.data.admin||!this.row)return
    const epoch=++this.epoch
    this.show('roster',{busy:true,rosterPage:page,people:[],morePeople:false,notice})
    try{
      const result=await county.roster(this.ctx,this.row,page)
      if(this.active(epoch))this.setData({busy:false,people:result.items,morePeople:result.more,
        showAttend:this.row.status==='open'&&Date.parse(this.row.startsAt)<=Date.now()})
    }catch(e){if(this.active(epoch))this.setData({busy:false,error:message(e)})}
  },
  rosterNext(){if(this.data.morePeople)return this.roster(this.data.rosterPage+1)},
  rosterPrev(){if(this.data.rosterPage>1)return this.roster(this.data.rosterPage-1)},
  rosterRefresh(){return this.roster(this.data.rosterPage)},
  attend(e){
    if(!this.ready('roster')||!this.data.showAttend)return
    const person=this.data.people.find(v=>v.id===get(e)&&!v.attended)
    if(person)this.confirm('attend',person)
  },
  select(e){
    if(!this.ready('detail'))return
    const action=get(e)
    if(!this.data.actions.some(a=>a.id===action))return
    if(action==='roster')return this.roster(1)
    this.confirm(action)
  },
  confirm(action,person=null){
    this.job=null
    this.show('confirm',{action,person,actionText:nameOf(this.data.view,action),form:{note:''}})
  },
  back(){
    if(!this.ready('detail','confirm','form','roster')||this.data.locked)return
    if(this.data.stage==='confirm'||this.data.stage==='roster'){
      const showList=this.data.action==='attend'
      this.detail(this.row)
      if(showList)return this.roster(this.data.rosterPage)
      return
    }
    return this.reload()
  },
  async save(){
    if(!this.ready('form','confirm')||this.data.conflict)return
    const {form,action,view,person,stage}=this.data
    const row=stage==='confirm'?this.row:null
    if(!this.job){
      try{
        if(row)county.decision(this.ctx,view,row,action,form.note,person)
        else county.build(this.ctx,view,form)
      }catch(e){return this.setData({error:e.message})}
      this.job={row,action,form,person,key:api.key()}
    }
    const epoch=++this.epoch,job=this.job
    this.setData({busy:true,error:''})
    try{
      const next=await county.write(this.ctx,view,job)
      if(!this.active(epoch))return
      const text=action==='attend'?'已登记出席。':action?'办理进度已更新。':view==='finance'?'已按本次授权转交所选机构。':'已登记。'
      this.detail(next,text)
      if(action==='attend')return this.roster(this.data.rosterPage,text)
    }catch(e){
      if(!this.active(epoch))return
      const unknown=!e.status||e.status>=500,conflict=e.status===409
      this.setData({busy:false,locked:unknown||conflict,conflict,
        error:unknown?'结果未确认，请重试同一请求或返回列表刷新核对。':message(e)})
    }
  }
})
