const delivery=require('../../utils/delivery')
const visits=require('../../utils/field-visits')
const session = require('../../utils/session'), catalog = require('../../utils/catalog'), business=require('../../utils/business-groups')
const directory=require('../../utils/services')
Page({
 openService:directory.open,
 openServices(){wx.navigateTo({url:'/pages/services/services'})},
 data: {serviceMenu:directory.entries,pendingCount:0, visitSummary:null,context: null, groups: [], cards: false },
 onShow() { if(require('../../utils/connection').enabled())return wx.redirectTo({url:'/pages/connected/connected'}); this.refresh() },
 refresh() {
  const context = session.current()
  if (!context) { this.setData({ context: null,pendingCount:0, groups: [], cards: false }); return }
  const role = context.identity.role, groups=business.groups(catalog.modules(role))
  const visitSummary=visits.canUse(context)?visits.summary(visits.demoList(context)):null
  this.setData({ context, visitSummary,pendingCount:visitSummary?visitSummary.count:0, deliveryAllowed:delivery.access(context).read, groups, cards: catalog.hasCards(role), headline: role === 'farmer' ? '安心种好地，记录有人帮。' : '协同好每一项农事。' })
 },
 login() { wx.navigateTo({ url: '/pages/login/login?tab=workspace' }) }, switchChanged() { this.refresh() },
 openModule(e) { const id=e.currentTarget.dataset.id, context=session.current(); if(!context||!catalog.moduleById(context.identity.role,id))return this.refresh(); wx.navigateTo({ url:business.route(id) }) },
 openVisits(){visits.open()},
 openDelivery(){delivery.open()},
 openCards() { wx.navigateTo({ url: '/pages/cards/cards' }) }, goFarm() { wx.switchTab({ url: '/pages/farm/farm' }) }, help() { wx.navigateTo({ url: '/pages/help/help' }) }
})
