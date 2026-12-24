// 田间作业与回访。接口遵循 contracts/field-visits.md，演示库不参与联网读写。
const session = require('./session')
const api = require('./connection')
const catalog = require('./catalog')
const route = '/pages/visits/visits'
const endpoint = '/field-visits'
const labels = { pending:'待指派', assigned:'待回访', recorded:'已记录', unknown:'保留未知', passage:'已排除', blocked:'待本人授权' }
const sources = {device:'设备线索',voice:'语音回访',manual:'人工回访'}
const handlers = ['family','cooperative','team','protection']
const owners = ['farmer','cooperative','center_admin']
const canUse = ctx => !!ctx && owners.concat(handlers).includes(ctx.identity.role)
const canSubmit = ctx => canUse(ctx) && owners.includes(ctx.identity.role)
const canReadFence = ctx => canSubmit(ctx) && (ctx.mode==='demo' || (ctx.permissions||[]).includes('plots.read'))
const canWriteFence = ctx => canReadFence(ctx) && (ctx.mode==='demo' || (ctx.permissions||[]).includes('plots.write'))
const scope = ctx => ctx && [ctx.mode,ctx.loginId,ctx.account.id,ctx.identity.id,ctx.identity.centerId].join('|')
const canDelegate = ctx => canUse(ctx) && ['farmer','cooperative'].includes(ctx.identity.role)
const completed = row => ['recorded','unknown','passage'].includes(row.status)
const needsAttention = row => !completed(row) || row.status === 'unknown'
const exception = row => row.status === 'unknown' || (row.flowLiters == null && !completed(row)) || row.status === 'blocked'
const two = n => (n < 10 ? '0' : '') + n
function stamp(iso) {
 const time = new Date(iso)
 return isNaN(time.getTime()) ? '时间待核实' : [time.getFullYear(),two(time.getMonth()+1),two(time.getDate())].join('-') + ' ' + two(time.getHours()) + ':' + two(time.getMinutes())
}
function display(row) {
 const start = stamp(row.startedAt), end = stamp(row.endedAt)
 return Object.assign({},row,{
  label:labels[row.status] || row.status, sourceText:sources[row.source] || '来源待核对',
  flowText:row.flowLiters == null ? '流量未知' : row.flowLiters + ' L',
  timeText:start + ' – ' + (end.slice(0,10) === start.slice(0,10) ? end.slice(11) : end),
  logs:(row.history || []).map(h=>({at:stamp(h.at),action:h.action})),
  permit:(row.actions || []).reduce((obj,a)=>{obj[a]=true;return obj},{}),
  products:row.products || []
 })
}
function summary(rows) {
 const sorted = rows.filter(needsAttention)
 return {count:sorted.length, first:sorted.length ? display(sorted[0]) : null}
}
function requireActor(ctx) {
 if (!canUse(ctx) || scope(session.current())!==scope(ctx)) throw new Error('当前身份已变化或无作业权限，请返回工作台。')
}
function error(message,status) { return Object.assign(new Error(message),{status}) }
function validateResult(body) {
 if (!['recorded','unknown','passage'].includes(body.outcome) || !body.note.trim()) throw new Error('请填写回访原话或现场核实说明。')
 if (body.outcome !== 'recorded') {
  if (body.products.length) throw new Error('未确认的产品信息请保留在原话中。')
  return
 }
 if (!body.products.length) throw new Error('请补全每桶产品，无法确认可选“保留未知”。')
 const water = new Map()
 for (const p of body.products) {
  if (!p.name.trim() || !p.batch || !['g','mL'].includes(p.unit) || !Number.isFinite(p.amount) || p.amount <= 0 || !Number.isFinite(p.waterLiters) || p.waterLiters <= 0) throw new Error('请逐桶填写实际加水量、产品名和实际用量，数量须大于零。')
  if (water.has(p.batch) && water.get(p.batch)!==p.waterLiters) throw new Error('同一桶的加水量应一致。')
  water.set(p.batch,p.waterLiters)
 }
}
function validateDevice(body) {
 if (!body.plotId || !body.deviceId.trim() || !body.eventId.trim()) throw new Error('请选择地块，填写设备和事件编号。')
 if (!Number.isInteger(body.segments) || body.segments < 1) throw new Error('轨迹段数必须是正整数。')
 if (body.flowLiters !== null && (!Number.isFinite(body.flowLiters) || body.flowLiters < 0)) throw new Error('请输入非负流量，未知请留空。')
 if (!(Date.parse(body.endedAt)>Date.parse(body.startedAt))) throw new Error('请核对起止时间。')
}

// 本机模拟仅在演示账号间按指定身份分享，合作社自有地与农户委托地分开。
const demoOwners = catalog.accounts.flatMap(a=>a.identities.filter(i=>owners.includes(i.role)).map(i=>({
 id:i.id, key:'xiangqiao-demo:'+a.id+':'+i.id+':visits-v1', name:i.org.replace('（示例）','')
})))
const demoHandlers = catalog.accounts.flatMap(a=>a.identities.filter(i=>handlers.includes(i.role)).map(i=>({
 id:i.id,name:i.org.replace('（示例）',''),role:i.role
})))
const primary = 'grower-lin:farmer'
function demoPlots(owner) {
 return Array.from({length:owner.id === primary ? 5 : 1},(_,i)=>({
  id:owner.id+'-plot-'+(i+1),name:(owner.id===primary ? '赛岐葡萄园' : owner.name)+' · '+two(i+1)+' 号地'
 }))
}
function seed(owner) {
 if (owner.id!==primary) return []
 return demoPlots(owner).map((plot,i)=>{
  const status=['assigned','recorded','passage','pending','blocked'][i]
  const endedAt = '2026-08-2'+(6-i)+'T07:46:00+08:00'
  const first = demoHandlers.find(h=>h.role==='team')
  return {id:'FV-0'+(i+1),version:1,plotId:plot.id,plotName:plot.name,deviceId:'喷雾器 0'+(i+1),
   startedAt:endedAt.replace('07:46','07:12'), endedAt, segments:[3,2,1,2,1][i], flowLiters:[12.6,10,0,null,8][i],
   status,reason:['多段轨迹已合并，等待核实是否作业。','已按农户原话整理。','设备未出液，已自动排除。','未收到流量数据，需人工核实。','仅地块持有人可授权。'][i],
   consent:!['blocked','passage'].includes(status), assigneeId:i===0?first.id:null, assigneeName:i===0?first.name:null,
   source:i===1?'voice':'device', note:i===1?'示例口述，已核对一桶用量。':i===3?'曾有购买记录，实际施用待核实。':'',
   products:i===1?[{batch:'第1桶',name:'示例产品',amount:5,unit:'g',waterLiters:10}]:[],
   history:[{at:endedAt,action:['已指派农服队','语音回访整理完成','设备未出液，自动排除','已授权，等待指派','设备线索已合并'][i]}]
  }
 })
}
function library(owner) {
 const data=wx.getStorageSync(owner.key)
 return data ? JSON.parse(JSON.stringify(data)) : seed(owner)
}
function publicRow(item, own) {
 const row = Object.assign({},item,{actions:[]})
 delete row.revisions
 delete row.initialNote
 if (own && (row.status==='blocked' || row.consent)) row.actions.push('consent')
 if (row.consent && !completed(row)) {
  if (own) row.actions.push('assign','voice')
  row.actions.push('resolve')
 }
 if (own && completed(row)) row.actions.push('reopen')
 return row
}
function visible(row,id,owner) {
 return owner.id===id || (row.consent && row.assigneeId===id && row.status!=='blocked')
}
function demoList(ctx) {
 requireActor(ctx)
 if (ctx.mode !=='demo') throw new Error('联网账号不可访问演示线索。')
 return demoOwners.flatMap(owner=>library(owner).filter(row=>visible(row,ctx.identity.id,owner)).map(row=>publicRow(row,owner.id===ctx.identity.id)))
}
function readRules(owner) {
 const items=wx.getStorageSync(owner.key+':rules')
 return items ? JSON.parse(JSON.stringify(items)) : []
}
async function rules(ctx) {
 requireActor(ctx)
 if (!canDelegate(ctx)) throw error('自动委托只能由地块持有人管理。',403)
 return ctx.mode==='demo' ? readRules(demoOwners.find(o=>o.id===ctx.identity.id)) : get(ctx,endpoint+'/rules')
}
async function saveRule(ctx,body,version,key) {
 requireActor(ctx)
 if (!canDelegate(ctx)) throw error('自动委托只能由地块持有人管理。',403)
 if (!body.plotId || !body.deviceId.trim() || (body.enabled && !body.assigneeId)) throw new Error('请确认地块、设备和负责人。')
 if(ctx.mode!=='demo'){
  const opts={method:'POST',body,key:key||api.key(),identity:ctx.identity.id}
  if(version!=null)opts.version=version
  const result=await api.request(endpoint+'/rules',opts)
  requireActor(ctx)
  return result
 }
 const owner=demoOwners.find(o=>o.id===ctx.identity.id)
 const all=readRules(owner), plot=demoPlots(owner).find(p=>p.id===body.plotId)
 if(!plot)throw error('无权管理此地块。',403)
 const old=all.find(r=>r.plotId===body.plotId && r.deviceId===body.deviceId)
 if(old ? old.version!==version : !body.enabled || version!=null)throw error('授权规则已变化，请刷新后重新核对。',409)
 const handler=demoHandlers.find(h=>h.id===(body.enabled?body.assigneeId:old.assigneeId) && h.id!==ctx.identity.id)
 if(!handler)throw new Error('请重新选择一位回访人。')
 const rule={id:old?old.id:api.key(),plotId:plot.id,plotName:plot.name,assigneeId:handler.id,assigneeName:handler.name,
  enabled:body.enabled,deviceId:body.deviceId,version:old?old.version+1:1}
 wx.setStorageSync(owner.key+':rules',[rule,...all.filter(r=>r.id!==rule.id)])
 return rule
}
// 定位器台账按地块归属管理。仅关联已有的有效农事卡，不改变卡片或回访权限。
const trackerDefault='XQ-F01'
const trackerPath=id=>'/plots/'+encodeURIComponent(id)+'/trackers'
const trackerStorage=id=>'plot-trackers-v1:'+id
const trackerPattern=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/
function checkTrackerAccess(ctx,write=false) {
 requireActor(ctx)
 if(!(write?canWriteFence(ctx):canReadFence(ctx)))throw error('仅地块持有人和本中心管理员可管理定位器。',403)
}
function demoTrackerPlot(ctx,id) {
 const owner=demoOwners.find(o=>o.id===ctx.identity.id)
 if(!owner||!demoPlots(owner).some(p=>p.id===id))throw error('地块不属于当前身份。',403)
}
function demoCards(ctx){
 return catalog.hasCards(ctx.identity.role)?[{id:'sample-'+ctx.identity.id,name:'我的农事卡 · 本机样卡'}]:[]
}
async function trackerCards(ctx,plot){
 checkTrackerAccess(ctx)
 if(ctx.mode==='demo'){demoTrackerPlot(ctx,plot.id);return demoCards(ctx)}
 if(!(ctx.permissions||[]).includes('cards.read') || !plot.subjectId)return []
 const rows=await paged(ctx,'/cards')
 return rows.filter(c=>c.status==='active' && c.subjectId===plot.subjectId).map(c=>({id:c.id,name:'农事卡 · '+c.id}))
}
async function trackers(ctx,plotId){
 checkTrackerAccess(ctx)
 if(ctx.mode!=='demo')return get(ctx,trackerPath(plotId))
 demoTrackerPlot(ctx,plotId)
 return session.read(trackerStorage(plotId),[]).map(row=>({...row}))
}
async function saveTracker(ctx,plotId,deviceId,body,version,key) {
 checkTrackerAccess(ctx,true)
 if(!plotId||!trackerPattern.test(deviceId))throw new Error('设备编号须以字母或数字开头，可含 _ . : - ，最长 128 字符。')
 if(!body.toolName.trim()||body.toolName.length>120 || typeof body.enabled!=='boolean'||typeof body.flowSensor!=='boolean')throw new Error('请核对农具名称、流量计及启用状态。')
 if(ctx.mode!=='demo'){
  const opts={method:'PUT',body,key:key||api.key(),identity:ctx.identity.id}
  if(version!=null)opts.version=version
  const result=await api.request(trackerPath(plotId)+'/'+encodeURIComponent(deviceId),opts)
  checkTrackerAccess(ctx,true)
  return result
 }
 demoTrackerPlot(ctx,plotId)
 if(body.cardId!==null&&!demoCards(ctx).some(c=>c.id===body.cardId))throw new Error('请选择当前主体的有效农事卡。')
 const items=session.read(trackerStorage(plotId),[])
 const old=items.find(row=>row.deviceId===deviceId)
 if(old ? old.version!==version : version!=null)throw error('定位器资料已变化，请刷新。',409)
 const row={plotId,deviceId,...body,version:old?old.version+1:1,lastSeenAt:old?old.lastSeenAt:null,tagBatteryPct:old?old.tagBatteryPct:null}
 session.save(trackerStorage(plotId),[row,...items.filter(r=>r.deviceId!==deviceId)])
 return row
}
function checkDemoSignal(plotId,deviceId,hasFlow){
 const row=session.read(trackerStorage(plotId),[]).find(t=>t.deviceId===deviceId)
 if(row&&!row.enabled)throw new Error('此地块的定位器已停用，请先启用。')
 if(row&&!row.flowSensor&&hasFlow)throw new Error('此定位器未配流量计，出液量须留空。')
}
function demoWrite(ctx,source,action,body) {
 const actor=ctx.identity.id
 if (action==='device') {
  const own=demoOwners.find(o=>o.id===actor)
  const plot=own && demoPlots(own).find(p=>p.id===body.plotId)
  if (!plot) throw error('地块不属于当前身份。',403)
  const all=library(own)
  const old=all.find(r=>r.plotId===body.plotId && r.deviceId===body.deviceId && r.eventId===body.eventId)
  if (old) {
   if (['startedAt','endedAt','segments','flowLiters'].some(k=>old[k]!==body[k]) || old.initialNote!==(body.note||'')) throw error('同一设备事件已登记，原始线索不可覆盖。',409)
   return publicRow(old,true)
  }
  checkDemoSignal(body.plotId,body.deviceId,body.flowLiters!=null)
  const passage=body.flowLiters===0
  const row=Object.assign({},body,{initialNote:body.note||'',id:'FV-'+api.key(),plotName:plot.name,version:1,source:'device',consent:false,
   assigneeId:null,assigneeName:null,products:[],history:[{at:new Date().toISOString(),action:'收到模拟设备线索'}],
   status:passage?'passage':'blocked',reason:passage?'设备未出液，已自动排除。':'设备上报仅作线索，等待持有人授权。'})
  const delegate=!passage && readRules(own).find(r=>r.enabled && r.plotId===body.plotId && r.deviceId===body.deviceId)
  if(delegate && demoHandlers.some(h=>h.id===delegate.assigneeId)) {
   Object.assign(row,{assigneeId:delegate.assigneeId,assigneeName:delegate.assigneeName,consent:true,status:'assigned',reason:'已依据持续授权自动指派给'+delegate.assigneeName})
   row.history[0].action=row.reason
  }
  wx.setStorageSync(own.key,[row,...all])
  return publicRow(row,true)
 }
 for (const owner of demoOwners) {
  const all=library(owner)
  const row=all.find(r=>r.id===source.id && visible(r,actor,owner))
  if (!row) continue
  const own=actor===owner.id
  if (row.version!==source.version) throw error('记录已有变化，请刷新详情后重新确认。',409)
  if (!publicRow(row,own).actions.includes(action)) throw error('无权操作此记录。',403)
  const previous=Object.assign({},row)
  delete previous.revisions
  let log
  if (action==='consent') {
   row.consent=body.enabled
   row.assigneeId=null
   row.assigneeName=null
   row.status=row.consent?'pending':'blocked'
   log=row.consent?'本人已授权，等待指派':'已撤回授权，原负责人失去访问权'
  } else if (action==='assign') {
   const h=demoHandlers.find(h=>h.id===body.assigneeId && h.id!==actor)
   if (!h) throw new Error('请选择一位回访人。')
   row.assigneeId=h.id
   row.assigneeName=h.name
   row.status='assigned'
   log='已指派给'+h.name
  } else if (action==='reopen') {
   row.status=row.consent?'pending':'blocked'
   row.products=[]
   row.assigneeName=null
   row.assigneeId=null
   row.note=body.note
   row.source='manual'
   log='提出更正，保留旧版本'
  } else {
   row.source=action==='voice'?'voice':'manual'
   row.note=body.note
   row.products=body.products
   const awaiting=action==='voice' && body.outcome==='unknown'
   row.status=awaiting?(row.assigneeId?'assigned':'pending'):body.outcome
   log=sources[row.source]+' · '+(awaiting?'信息不足，继续待核':labels[row.status])
  }
  row.revisions=[...(row.revisions||[]),previous]
  row.reason=log
  row.version++
  row.history=[...row.history,{at:new Date().toISOString(),action:log}]
  wx.setStorageSync(owner.key,all)
  return publicRow(row,own)
 }
 throw error('线索不存在或授权已撤回。',404)
}

async function get(ctx,path) {
 requireActor(ctx)
 const data=await api.request(path,{identity:ctx.identity.id})
 requireActor(ctx)
 return data
}
async function paged(ctx,path) {
 const output=[]
 let page=1
 for (;;) {
  const result=await get(ctx,api.listPath(path,page,100))
  const rows=api.pageRows(result)
  output.push(...rows)
  if (!result.hasNext) break
  if (result.page!==page || !rows.length) throw new Error('分页结果有误，请刷新。')
  page++
 }
 return output
}
async function list(ctx) {
 requireActor(ctx)
 return ctx.mode==='demo' ? demoList(ctx) : paged(ctx,endpoint)
}
async function detail(ctx,id) {
 requireActor(ctx)
 if (ctx.mode!=='demo') return get(ctx,endpoint+'/'+encodeURIComponent(id))
 const row=demoList(ctx).find(r=>r.id===id)
 if (!row) throw error('线索不存在或授权已撤回。',404)
 return row
}
async function choices(ctx,kind) {
 requireActor(ctx)
 if (!canSubmit(ctx)) throw error('当前身份无权查询。',403)
 if (ctx.mode!=='demo') return kind==='plots' ? paged(ctx,'/plots') : get(ctx,endpoint+'/handlers')
 return kind==='plots' ? demoPlots(demoOwners.find(o=>o.id===ctx.identity.id)) : demoHandlers.filter(h=>h.id!==ctx.identity.id)
}
async function write(ctx,row,action,body,key) {
 requireActor(ctx)
 if (action==='device') {
  if (!canSubmit(ctx)) throw error('当前身份无权上报设备。',403)
  validateDevice(body)
 } else if (!row || !row.actions.includes(action)) throw error('请刷新当前记录确认权限。',403)
 if (action==='resolve'||action==='voice') validateResult(body)
 if (action==='reopen' && !body.note.trim()) throw new Error('请填写需要更正的内容。')
 if (action==='consent' && typeof body.enabled!=='boolean') throw new Error('请确认授权范围。')
 if (action==='assign' && !body.assigneeId) throw new Error('请选择回访人。')
 if (ctx.mode==='demo') return demoWrite(ctx,row,action,body)
 const path=action==='device' ? endpoint : endpoint+'/'+encodeURIComponent(row.id)+'/'+action
 const options={method:'POST',body,key:key||api.key(),identity:ctx.identity.id}
 if (action!=='device') options.version=row.version
 const result=await api.request(path,options)
 requireActor(ctx)
 return result
}
function open(id) {
 const ctx=session.current()
 if (!ctx) return wx.navigateTo({url:'/pages/login/login?tab=visits'})
 if (!canUse(ctx)) return wx.switchTab({url:'/pages/workspace/workspace'})
 wx.navigateTo({url:route+(id?'?id='+encodeURIComponent(id):'')})
}
module.exports={trackers,trackerCards,trackerDefault,saveTracker,checkDemoSignal,canReadFence,canWriteFence,canDelegate,rules,saveRule,route,labels,sources,scope,canUse,canSubmit,completed,exception,needsAttention,summary,display,demoList,stamp,list,detail,choices,write,open}
