const visits=require('../../utils/field-visits')
const session = require('../../utils/session')
const catalog = require('../../utils/catalog')
const connection = require('../../utils/connection')

// 与旧卡片的演示事件分开存储，避免设备样例被记作手机填报。
const ledger = 'farm-card-journal-v1'
const operations = ['施肥', '修剪', '疏果', '灌溉', '采收', '除草']
function readJournal() {
 return session.read(ledger, { current: null, finished: [] })
}
function timestamp(time) {
 const date = new Date(time)
 const two = n => (n < 10 ? '0' : '') + n
 return date.getFullYear() + '.' + two(date.getMonth()+1) + '.' + two(date.getDate()) + ' ' + two(date.getHours()) + ':' + two(date.getMinutes())
}
function summary(entry) {
 const start = timestamp(entry.start)
 const end = timestamp(entry.end)
 const minutes = Math.floor((entry.end - entry.start) / 60000)
 const hours = Math.floor(minutes / 60)
 return {
  id:entry.id, operation:entry.operation, plot:entry.plot,
  interval: start + ' – ' + (start.slice(0,10) === end.slice(0,10) ? end.slice(11) : end),
  duration: minutes === 0 ? '不足 1 分钟' : (hours ? hours + ' 小时 ' : '') + (minutes%60 ? minutes%60 + ' 分钟' : '')
 }
}
function journalView(journal) {
 return {
  current: journal.current, since: journal.current ? timestamp(journal.current.start) : '',
  records: journal.finished.map(summary), operation:'', plot:'', error:''
 }
}
Page({
 data: { manual:false, visitSummary:{count:0,first:null}, cardBack:false, context:null, operations, current:null, since:'', operation:'', plot:'', records:[], error:'' },
 onLoad(query){if(query && query.manual==='1')this.setData({manual:true})},
 toggleManual() { this.setData({manual:!this.data.manual, error:''}) },
 openVisit(){visits.open(this.data.visitSummary.first && this.data.visitSummary.first.id)},
 openVisits(){visits.open()},
 flipCard() { this.setData({ cardBack: !this.data.cardBack }) },
 onShow() {
  const context = session.current()
  if (!context) {
   this.deny()
   return wx.redirectTo({url:'/pages/login/login?tab=cards'})
  }
  if (connection.enabled()) return (context.permissions||[]).includes('cards.read') ? wx.redirectTo({url:'/pages/connected/connected?module=cards'}) : this.deny()
  if (!catalog.hasCards(context.identity.role)) return this.deny()
  this.setData({context,visitSummary:visits.summary(visits.demoList(context)), ...journalView(readJournal())})
 },
 deny() {
  this.setData({context:null, visitSummary:{count:0,first:null},current:null, records:[], since:'', operation:'', plot:'', error:'请在工作台选择已绑定农事卡的身份。'})
 },
 authorized() {
  const ctx = session.current(), original = this.data.context
  return ctx && original && ctx.mode === 'demo' && ctx.loginId === original.loginId &&
   ctx.account.id === original.account.id && ctx.identity.id === original.identity.id && catalog.hasCards(ctx.identity.role)
 },
 choose(e) {
  const operation = e.currentTarget.dataset.operation
  if (!this.data.current && operations.includes(operation)) this.setData({operation, error:''})
 },
 changePlot(e) {
  if (!this.data.current) this.setData({plot:e.detail.value.slice(0,30)})
 },
 persist(next) {
  try { session.save(ledger, next) }
  catch (_) { return this.setData({error:'本机保存失败，请检查可用空间后重试。'}) }
  this.setData(journalView(next))
 },
 start() {
  if (!this.authorized()) return this.deny()
  const journal = readJournal()
  if (journal.current) return this.setData(journalView(journal))
  const { operation, plot } = this.data
  if (!operations.includes(operation)) return this.setData({error:'请先选一项作业。'})
  const start = Date.now()
  const current = {id:start + '-' + journal.finished.length, operation, plot:plot.trim(), start}
  this.persist({current, finished: journal.finished})
 },
 finish() {
  if (!this.authorized()) return this.deny()
  const journal = readJournal(), current = journal.current
  if (!current || !this.data.current || this.data.current.id !== current.id) return this.setData(journalView(journal))
  const end = Date.now()
  if (end < current.start) return this.setData({error:'当前时间早于开工时间，请核对手机时间。'})
  this.persist({current:null, finished:[{ ...current, end }, ...journal.finished]})
 },
 back() { wx.switchTab({ url:'/pages/workspace/workspace' }) }
})
