const {between}=require('./modules.cjs')
function cut(text,from,to,replacement=''){return text.replace(between(text,from,to),replacement)}
function visitsJs(js){
 js=cut(js,"   const records=this.ctx.mode===","   this.setData({records,stats:","   const records=[]\n")
 js=cut(js,' async device(){',' consent() {',` pickPlot(e){this.setData({form:{...this.data.form,plotId:e.currentTarget.dataset.id}})},
 deviceEdit(e){this.setData({form:{...this.data.form,[e.currentTarget.dataset.key]:e.detail.value},error:''})},\n`)
 js=cut(js,"   if(this.ctx.identity.role==='center_admin' && !updated.consent)",'   this.showRow(updated,notice)')
 return js.replace("device:'模拟设备上报',",'').replace('deviceAllowed:false,demo:false,','')
  .replace("deviceAllowed:visits.canSubmit(ctx),demo:ctx.mode==='demo',",'')
  .replace("ctx.mode==='demo' ? catalog.hasCards(ctx.identity.role) : ",'')
  .replace(/^  if \(route.view==='device'.*$/m,'')
  .replace("this.data.demo?'/pages/cards/cards?manual=1':",'')
  .replace("(this.data.demo?'本机演示':'数据库')+","")
  .replace("this.data.demo?'本机演示已保存':'服务端已保存'","'已保存'")
}
function visitsWxml(wxml){
 return cut(wxml,`  <block wx:elif="{{view === 'device'}}">`,`  <block wx:elif="{{view === 'assign'}}">`)
  .replace(/<button[^>]+bindtap="device"[^>]*>[^<]*<\/button>/g,'')
  .replace("{{demo ? '本机演示' : '数据库联调'}}",'田间服务')
  .replace("{{demo ? '手动登记' : '农事填报'}}",'农事填报')
  .replace("{{demo ? '，以及本机手动记录' : ''}}",'')
  .replaceAll('语音回访模拟','口述回访整理')
  .replace("{{demo ? '保存演示记录' : '提交回访记录'}}",'提交回访记录')
}
function fenceJs(js){
 return cut(js," mode(){"," workspace(){")
  .replace('demo:false,','').replace("demo:ctx.mode==='demo',",'')
  .replace("(this.data.demo?'本机演示':'数据库')+","")
  .replace('当前改动和模拟轨迹不会保留','当前改动不会保留')
}
function fenceWxml(wxml){
 return cut(wxml,'    <button wx:if="{{version}}" class="secondary" bindtap="mode"','  </block>\n  <view wx:elif="{{error}}"',
  '    <view class="fp-hint">保存后生效，停用保留边界和历史记录。</view>\n   </block>\n')
  .replace("{{demo?'本机演示':'数据库联调'}}",'电子围栏')
  .replace("tracking ? '点击地图模拟行进路线，每个点间隔 1 分钟。' : ",'')
}
function connectedJs(js){
 return js.replace('此模块尚未接入数据库，不能跳到不相关业务或展示演示草稿。','该业务暂未开放。')
 .replace('确认写入本地数据库','确认提交').replace('数据库记录','已登记')
}
function connectedWxml(wxml){
 return wxml.replace('乡桥数据库工作台','乡桥工作台').replace(/真实本地接口联调。[^<]*/,'仅显示当前身份获授权的业务。')
 .replace('本版仅支持福安联调；请联系中心补充。','请联系中心补充。')
 .replace('提交到数据库','确认提交').replace('刷新数据库记录','刷新记录')
 .replace('收费方案待付款，不模拟支付成功。','收费方案需另行付款。')
 .replace('暂无云端记录，不使用模拟成功代替。','暂无记录。')
 .replace('本地联调不收款。','暂未开通线上支付。')
}
module.exports={visitsJs,visitsWxml,fenceJs,fenceWxml,connectedJs,connectedWxml}
