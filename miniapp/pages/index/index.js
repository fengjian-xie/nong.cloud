const delivery=require('../../utils/delivery')
const visits=require('../../utils/field-visits')
const session = require('../../utils/session')
const connection = require('../../utils/connection')
const catalog = require('../../utils/catalog')
const tasks = [
 ['地块','核对地块名称、位置和种植面积，再关联本季作物。'],
 ['种植','选好地块，记录作业日期、农资用量和操作人员。'],
 ['农机','确认机具、作业地块和时间，完工后核对实际面积。'],
 ['采收','按地块和采收日编批次，过磅后可在下方记录收货。'],
 ['分级','按等级分别称重，核对各级产出与损耗。'],
 ['冷链','记录入库批次、库位、入库时间和实测温度。'],
 ['配送','核对发货批次、件数和收货方，留存签收回单。'],
 ['对账','用同一批次匹配过磅单和签收回单，核对净重与单价。']
].map(([name, guide]) => ({name, guide, icon:'/assets/'+name+'.png'}))
const directory=require('../../utils/services')
Page({
 openService:directory.open,
 openServices(){wx.navigateTo({url:'/pages/services/services'})},
 data:{serviceMenu:directory.entries,pendingCount:0,online:false,showVisits:true,cardBack:false, cardAction:"打开我的农事卡", tasks, active:'', guide:'', editing:false, batch:'', weight:'', draft:'', kg:''},
 onShow() {
  const ctx = session.current()
  const cardAction = connection.enabled() || (ctx && catalog.hasCards(ctx.identity.role))
   ? '打开我的农事卡' : ctx ? '切换身份查看农事卡' : '登录查看我的农事卡'
  this.setData({cardAction,online:connection.enabled(),showVisits:!ctx || visits.canUse(ctx)})
 },
 openDelivery(){delivery.open()},
 openVisits(){
  const ctx=session.current()
  if(ctx&&!visits.canUse(ctx))return wx.showModal({title:'请切换身份',content:'当前身份未开通作业权限，可在工作台切换身份。',showCancel:false,success:()=>this.goWorkspace()})
  visits.open()
 },
 openCards() {
  if (connection.enabled()) return wx.navigateTo({url:'/pages/connected/connected?module=cards'})
  const ctx = session.current()
  if (!ctx) return wx.navigateTo({url:'/pages/login/login?tab=cards'})
  if (!catalog.hasCards(ctx.identity.role)) return this.goWorkspace()
  wx.navigateTo({url:'/pages/cards/cards'})
 },
 flipCard() { this.setData({ cardBack: !this.data.cardBack }) },
 choose(e) {
  const task=tasks[e.currentTarget.dataset.index]
  this.setData({active:this.data.active===task.name?'':task.name, guide:task.guide})
 },
 edit(){this.setData({editing:!this.data.editing,draft:'',kg:''})},
 changeBatch(e){this.setData({draft:e.detail.value})},
 changeWeight(e){this.setData({kg:e.detail.value})},
 save(){
  const batch=this.data.draft.trim(), kg=this.data.kg.trim()
  if(!batch || !/^\d+(\.\d+)?$/.test(kg) || Number(kg)<=0 || !Number.isFinite(Number(kg))) {
   wx.showToast({title:'请填写批次和有效净重',icon:'none'})
   return
  }
  this.setData({batch,weight:kg,editing:false})
 },

 goWorkspace() { wx.switchTab({ url: '/pages/workspace/workspace' }) },
 goFarm() { wx.switchTab({ url: '/pages/farm/farm' }) },
 goApplication() { wx.navigateTo({ url: '/pages/module/module?id=application' }) },
 about() { wx.showModal({ title: '乡桥农业', content: '平台主体：乡桥农业有限公司。福安运营主体：福安市乡桥农事综合服务有限公司。首期计划在赛岐镇狮子头村开展500亩葡萄样板；为规划，不代表已完成。', showCancel: false }) }
})
