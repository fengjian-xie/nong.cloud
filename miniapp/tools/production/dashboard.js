const api=require('../../utils/connection')
const visits=require('../../utils/field-visits')
const delivery=require('../../utils/delivery')
const routes=[]
const modules=[
 ['plots','地块档案','plots.read'],['records','农事填报','records.read'],['cards','我的农事卡','cards.read'],
 ['cardRequests','办卡与补卡','cards.request'],['requests','服务需求','services.'],['orders','服务工单','services.'],
 ['stock','库存批次','trade.read'],['trades','采购与交接','trade.read'],['memberships','会员申请','membership.read'],
 ['messages','我的消息','messages.read'],['applications','添加身份','application.create'],['tickets','帮助与反馈','help.create']
]
for(const [id,name,scope] of modules)routes.push([id,name,'/pages/connected/connected?module='+id,
 ctx=>ctx.permissions.some(p=>scope.endsWith('.')?p.startsWith(scope):p===scope)])
function entries(ctx,profile){
 if(!ctx)return []
 return routes.filter(([id,name,url,can])=>can(ctx)&&(!profile||['cards','cardRequests','messages','applications','tickets'].includes(id))).map(([id,name,url])=>({id,name,url}))
}
const directory=require('../../utils/services')
const sales=require('../../utils/input-sales')
const originBuy=require('../../utils/origin-buy')
Page({
 openCounty:require('../../utils/county').open,
 openSurvey:require('../../utils/cost-survey').open,
 openOrigin:originBuy.open,
 openTap:sales.openTap,
 openSales(){if(!this.data.busy&&sales.current(this.data.context))wx.navigateTo({url:sales.route})},
 openService:directory.open,openWork:directory.openWork,
 openServices(){wx.navigateTo({url:'/pages/services/services'})},
 data:{...directory.navigation(null),workItems:[],workError:"",pendingCount:0,context:null,entries:[],busy:false,cardBack:false,error:''},
 onShow(){this.setData({showDirectory:this.route==='pages/workspace/workspace'});return this.refresh()},
 onHide(){this.version=(this.version||0)+1},
 switchChanged(){return this.refresh()},
 async refresh(){
  const version=this.version=(this.version||0)+1
  this.setData({...directory.navigation(null),workItems:[],workError:"",busy:true,error:'',context:null,entries:[]})
  try{
   const ctx=await api.refresh()
   if(this.version!==version)return
   if(ctx&&this.data.showDirectory)directory.workSummary(this,ctx,()=>version===this.version)
   this.setData({...directory.navigation(ctx),context:ctx,entries:entries(ctx,this.route==='pages/me/me')})
  }catch(e){if(this.version===version)this.setData({error:e.message})}
  finally{if(this.version===version)this.setData({busy:false})}
 },
 open(e){
  const target=this.data.entries.find(entry=>entry.id===e.currentTarget.dataset.id)
  if(target&&!this.data.busy)wx.navigateTo({url:target.url})
 },
 login(){wx.navigateTo({url:'/pages/login/login'})},
 cards(){wx.navigateTo({url:'/pages/cards/cards'})},
 delivery(){delivery.open()},
 visits(){wx.navigateTo({url:visits.route})},
 flipCard(){this.setData({cardBack:!this.data.cardBack})},
 workspace(){wx.switchTab({url:'/pages/workspace/workspace'})},
 async logout(){
  if(this.data.busy)return
  this.setData({busy:true,error:''})
  try{await api.logout();this.setData({context:null,entries:[]});wx.reLaunch({url:'/pages/index/index'})}
  catch(e){this.setData({error:e.message})}
  finally{this.setData({busy:false})}
 }
})
