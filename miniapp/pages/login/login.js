const visits=require('../../utils/field-visits')
const catalog=require('../../utils/catalog')
const session=require('../../utils/session')
const connection=require('../../utils/connection')

// 公众号入口只接受固定标识。外部地址、地块号和回访编号不随登录继续传递。
const delivery=require('../../utils/delivery')
const survey=require('../../utils/cost-survey')
const destinations={
 ...require('../../utils/county').destinations,
 costSurvey:{title:'成本调查',url:survey.route,allowed:survey.allowed},
 ...require('../../utils/services').destinations,
 delivery:{title:'产地交付',url:delivery.route,allowed:ctx=>delivery.access(ctx).read},
 trackers:{title:'定位器',url:visits.route+'?view=trackers',allowed:visits.canReadFence},
 visits:{title:'农事记录',url:visits.route,allowed:visits.canUse},
 rules:{title:'自动委托',url:visits.route+'?view=rules',allowed:visits.canDelegate},
 fence:{title:'地块划界',url:'/pages/fence/fence',allowed:visits.canReadFence},
 cards:{title:'农事记录卡',url:'/pages/cards/cards',backendUrl:'/pages/connected/connected?module=cards',
  allowed:ctx=>ctx.mode==='demo'?catalog.hasCards(ctx.identity.role):(ctx.permissions||[]).includes('cards.read')}
}
const tabs={workspace:'/pages/workspace/workspace',me:'/pages/me/me',message:'/pages/message/message',farm:'/pages/farm/farm'}
const owns=(group,key)=>typeof key==='string' && Object.prototype.hasOwnProperty.call(group,key)
Page({
 data:{accounts:catalog.accounts.map(a=>({id:a.id,name:a.name,roles:a.identities.map(i=>i.label).join(' / ')})),
  selected:'farmer-team',acknowledged:false,tab:'workspace',target:'',backend:false,username:'',password:'',busy:false,error:''},
 onLoad(query){
  const tab=query&&query.tab
  const entry=owns(destinations,tab)?destinations[tab]:null
  this.setData({backend:connection.enabled(),tab:entry||owns(tabs,tab)?tab:'workspace',target:entry?entry.title:''})
 },
 backendMode(){connection.useBackend();this.setData({backend:true,error:''})},
 async demoMode(){
  if(this.data.busy)return
  try{await connection.logout();connection.useDemo();this.setData({backend:false,error:'',password:''})}
  catch(e){this.setData({error:e.message})}
 },
 credential(e){this.setData({[e.currentTarget.dataset.field]:e.detail.value})},
 complete(ctx){
  const tab=this.data.tab, backend=ctx.mode==='backend'
  if(owns(destinations,tab)){
   const entry=destinations[tab]
   if(entry.allowed(ctx))return wx.redirectTo({url:backend&&entry.backendUrl?entry.backendUrl:entry.url})
   return wx.showModal({title:'当前身份无权访问',content:'请到工作台切换有「'+entry.title+'」权限的身份。',showCancel:false,
    confirmText:'去工作台',success:()=>wx.switchTab({url:tabs.workspace})})
  }
  if(backend)return wx.redirectTo({url:'/pages/connected/connected'})
  wx.switchTab({url:owns(tabs,tab)?tabs[tab]:tabs.workspace})
 },
 async authenticate(login){
  if(this.data.busy)return
  this.setData({busy:true,error:''})
  try{
   const ctx=await login()
   this.setData({password:''})
   this.complete(ctx)
  }catch(e){this.setData({error:e.message})}
  finally{this.setData({busy:false})}
 },
 serverLogin(){return this.authenticate(()=>connection.login(this.data.username,this.data.password))},
 wechatLogin(){return this.authenticate(()=>connection.wechatLogin())},
 choose(e){this.setData({selected:e.currentTarget.dataset.id})},
 acknowledge(e){this.setData({acknowledged:e.detail.value.length>0})},
 enter(){
  if(!this.data.acknowledged)return wx.showToast({title:'请先确认演示说明',icon:'none'})
  this.complete(session.login(this.data.selected))
 }
})
