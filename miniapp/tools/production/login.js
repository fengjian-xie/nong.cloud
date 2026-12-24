const api=require('../../utils/connection')
const visits=require('../../utils/field-visits')
const delivery=require('../../utils/delivery')
const sales=require('../../utils/input-sales')
const originBuy=require('../../utils/origin-buy')
const survey=require('../../utils/cost-survey')
const targets={
 ...require('../../utils/county').destinations,
 costSurvey:{title:'成本调查',url:survey.route,allowed:survey.allowed},
 originBuy:{title:'产地收购与交售',url:originBuy.route,allowed:ctx=>originBuy.access(ctx).read},
 storeTap:{title:'门店碰卡',url:sales.tapRoute,allowed:ctx=>sales.access(ctx).sell},
 inputSales:{title:'农资销售与凭据',url:sales.route,allowed:ctx=>sales.access(ctx).read},
 ...require('../../utils/services').destinations,
 delivery:{title:'产地交付',url:delivery.route,allowed:ctx=>delivery.access(ctx).read},
 trackers:{title:'定位器',url:visits.route+'?view=trackers',allowed:visits.canReadFence},
 visits:{title:'农事记录',url:visits.route,allowed:visits.canUse},
 rules:{title:'自动委托',url:visits.route+'?view=rules',allowed:visits.canDelegate},
 fence:{title:'地块划界',url:'/pages/fence/fence',allowed:visits.canReadFence},
 cards:{title:'农事记录卡',url:'/pages/connected/connected?module=cards',allowed:c=>c.permissions.includes('cards.read')},
 tickets:{title:'帮助与反馈',url:'/pages/connected/connected?module=tickets',allowed:c=>c.permissions.includes('help.create')},
 messages:{title:'消息',url:'/pages/connected/connected?module=messages',allowed:c=>c.permissions.includes('messages.read')}
}
Page({
 data:{target:'工作台',busy:false,error:''},
 onLoad(query){
  const key=query&&query.tab
  this.target=typeof key==='string'&&Object.prototype.hasOwnProperty.call(targets,key)?targets[key]:null
  if(this.target)this.setData({target:this.target.title})
 },
 async login(){
  if(this.data.busy)return
  this.setData({busy:true,error:''})
  try{
   const context=await api.wechatLogin()
   if(!this.target)return this.workspace()
   if(!this.target.allowed(context))return this.setData({error:'当前身份无权进入「'+this.target.title+'」，请在工作台切换身份。',canSwitch:true})
   wx.redirectTo({url:this.target.url})
  }catch(e){
   const message=e.errorCode==='XQ-WECHAT-503'?'微信认证尚未配置或暂不可用，请联系服务中心核对微信登录配置。':e.errorCode==='XQ-WECHAT-403'?'微信账号尚未绑定，请联系服务中心核验身份。':e.message
   this.setData({error:message||'微信登录失败，请稍后重试。'})
  }finally{this.setData({busy:false})}
 },
 workspace(){wx.switchTab({url:'/pages/workspace/workspace'})},
 home(){wx.switchTab({url:'/pages/index/index'})}
})
