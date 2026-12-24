import { checkDemoTracker } from './trackers'
import { request, writeKey, listPath, pageRows, type Page } from '../connected/client'

export type VisitRole = 'farmer' | 'cooperative' | 'family' | 'team' | 'protection' | 'admin'
export type FieldScope = { role: VisitRole; identity?: string }
export type Outcome = 'recorded' | 'unknown' | 'passage'
export type Phase = Outcome | 'pending' | 'assigned' | 'blocked'
export type Product = { name: string; amount: number; unit: 'g' | 'mL'; waterLiters: number; batch: string }
export type Action = 'consent' | 'assign' | 'voice' | 'resolve' | 'reopen'
export type Handler = { id: string; name: string; role: string }
export type Visit = {
  id: string; version: number; plotId: string; plotName: string; deviceId: string
  startedAt: string; endedAt: string; segments: number; flowLiters: number | null
  status: Phase; reason: string; consent: boolean; assigneeId: string | null; assigneeName: string | null
  source: 'device' | 'voice' | 'manual'; note: string; products: Product[]
  history: {at: string; action: string}[]; actions: Action[]
}
export type Report = Pick<Visit, 'plotId' | 'deviceId' | 'startedAt' | 'endedAt' | 'segments' | 'flowLiters' | 'note'> & { eventId: string }
export type Command =
  | { action: 'report'; body: Report }
  | { action: 'consent'; body: {enabled: boolean} }
  | { action: 'assign'; body: {assigneeId: string} }
  | { action: 'reopen'; body: {note: string} }
  | { action: 'resolve' | 'voice'; body: {outcome: Outcome; note: string; products: Product[]} }

export const phaseName: Record<Phase, string> = { pending: '待指派', assigned: '待回访', recorded: '已记录', unknown: '保留未知', passage: '非喷洒', blocked: '待授权' }
export const sourceName = { device: '设备线索', voice: '语音整理', manual: '人工回访' }
export const roleName: Record<VisitRole, string> = {farmer:'种植户', admin:'中心管理员', team:'农服队', family:'家庭代办', cooperative:'合作社', protection:'植保团队'}
export const closed = (row: Visit) => ['recorded','unknown','passage'].includes(row.status)
export const priority = (row: Visit) => {
  if (closed(row)) return row.status === 'unknown' ? 3 : 4
  if (row.status === 'blocked') return 1
  return row.flowLiters === null || row.source === 'voice' ? 0 : 2
}
export const demoKey = 'xq.field.visits.demo.v1'
const handlers: Handler[] = [
  { id: 'team', role: 'team', name: '赛岐农服队' },
  { id: 'family', role: 'family', name: '林晓' },
  { id: 'cooperative', role: 'cooperative', name: '赛岐农服合作社' },
  { id: 'protection', role: 'protection', name: '福安植保队' },
]
const plots = Array.from({length: 5}, (_, i) => ({ id: 'demo-plot-' + (i+1), name: '葡萄园0' + (i+1) + '号地' }))
type LocalVisit = Visit & { eventId: string; originalNote?: string }
const base = '/field-visits'
function seed(): LocalVisit[] {
  return plots.map((plot, i) => {
    const status = (['assigned', 'recorded', 'passage', 'pending', 'blocked'] as const)[i]
    const startedAt = '2026-08-2'+(9-i)+'T08:10:00+08:00'
    const endedAt = '2026-08-2'+(9-i)+'T08:36:00+08:00'
    const history = [{ at: endedAt, action: '收到设备线索' }]
    if (i !== 4 && i !== 2) history.push({ at: endedAt, action: '种植户同意共享本次作业' })
    if (!i) history.push({ at: endedAt, action: '指派给赛岐农服队' })
    if (i === 1) history.push({ at: endedAt, action: '经口述核实并归档' })
    if (i === 2) history.push({ at: endedAt, action: '未出液，作为路过记录' })
    return {
      id: 'visit-demo-0'+(i+1), eventId: 'demo-0'+(i+1), version: history.length,
      plotId: plot.id, plotName: plot.name, deviceId: 'XQ-F0'+(i+1), startedAt, endedAt,
      segments: [3,2,1,4,2][i], flowLiters: [12.6,15,0,null,5][i],
      status, consent: i !== 4 && i !== 2, assigneeId: !i ? handlers[0].id : null, assigneeName: !i ? handlers[0].name : null,
      source: i === 1 ? 'voice' : 'device', reason: ['出液已检测，作业内容待核实','已根据口述整理','无出液，未派单','流量缺失，请核实是否喷洒','等待地块持有人授权'][i],
      note: ['有农资购买凭据，实际使用情况待确认。','已按当天台账核对产品和用量。','','',''][i],
      products: i === 1 ? [{name:'样品甲（示例）', amount: 1, unit:'g', waterLiters:15, batch:'1'}] : [],
      history, actions: [],
    }
  })
}
function read() {
  const raw = localStorage.getItem(demoKey)
  if (!raw) return seed()
  const rows = JSON.parse(raw) as LocalVisit[]
  if (!Array.isArray(rows)) throw new Error('本机示例记录格式异常，请检查浏览器存储。')
  return rows
}
function forRole(row: LocalVisit, role: VisitRole): Visit | undefined {
  // 本机五块示例地属于种植户。合作社在本机示例中以受委托的身份访问。
  const owner = role === 'farmer', admin = role === 'admin', assigned = row.assigneeId === role
  if (!owner && !(row.consent && (admin || assigned))) return undefined
  const actions: Action[] = []
  if (owner && (row.consent || row.status==='blocked')) actions.push('consent')
  if (row.consent && ['pending','assigned'].includes(row.status)) {
    if (owner || admin) actions.push('assign','voice')
    if (owner || assigned) actions.push('resolve')
  }
  if ((owner || admin) && closed(row)) actions.push('reopen')
  const history = owner || admin ? row.history : row.history.map(({at,action}) => ({
    at, action:action.startsWith('收到设备线索')?'收到设备线索':action.split('｜')[0].replace(/更正原因 · .*/, '提出更正'),
  }))
  const visible = { ...row, actions, history }
  delete visible.originalNote
  return visible
}
function localWrite(role: VisitRole, cmd: Command, row?: Visit) {
  const rows = read(), at = new Date().toISOString()
  if (cmd.action === 'report') {
    const body = cmd.body
    const plot = plots.find(p => p.id === body.plotId)
    if (!plot || !['farmer','admin'].includes(role)) throw new Error('当前身份无权上报此地块。')
    const duplicate = rows.find(r => r.plotId === plot.id && r.deviceId === body.deviceId && r.eventId === body.eventId)
    if (duplicate) {
      if (duplicate.flowLiters!==body.flowLiters || duplicate.segments!==body.segments ||
          Date.parse(duplicate.startedAt)!==Date.parse(body.startedAt) || Date.parse(duplicate.endedAt)!==Date.parse(body.endedAt) ||
          (duplicate.originalNote??duplicate.note)!==body.note) throw new Error('该设备事件已存在，原始线索不同，请核对事件编号。')
      return forRole(duplicate, role)
    }
    if (!(Date.parse(body.startedAt)<Date.parse(body.endedAt))) throw new Error('结束时间须晚于开始时间。')
    if (!Number.isSafeInteger(body.segments)||body.segments<1) throw new Error('归并段数应为正整数。')
    if (body.flowLiters!==null && !(body.flowLiters>=0&&body.flowLiters<1e12)) throw new Error('请核对出液量。')
    checkDemoTracker(body.plotId,body.deviceId,body.flowLiters)
    const noFlow = body.flowLiters === 0
    const created: LocalVisit = {
      ...body, originalNote:body.note, version: 1, id: writeKey(), plotName: plot.name, source:'device', consent:false, status: noFlow ? 'passage' : 'blocked',
      reason: noFlow ? '无出液，未派单' : '等待地块持有人授权', assigneeId:null, assigneeName:null,
      products:[], history:[{at,action:'收到设备线索 · '+(body.note || '无补充说明')}], actions:[],
    }
    const rule = !noFlow && localRules().find(r => r.enabled && r.plotId===body.plotId && r.deviceId===body.deviceId)
    if (rule) {
      created.assigneeId = rule.assigneeId
      created.assigneeName = rule.assigneeName
      created.reason='经持有人授权自动委托'
      created.status='assigned'
      created.consent=true
      created.history[0].action+=' · 自动委托给'+rule.assigneeName+'（规则版本 '+rule.version+'）'
    }
    localStorage.setItem(demoKey, JSON.stringify([created, ...rows]))
    return forRole(created, role)
  }
  const target = rows.find(r => r.id === row?.id)
  if (!target || !forRole(target, role)?.actions.includes(cmd.action)) throw new Error('当前身份无法操作此记录，请刷新。')
  if (target.version !== row?.version) throw new Error('记录已被修改，请刷新后核对。')
  let message: string
  const previous = [target.note, ...target.products.map(p => '桶'+p.batch+' '+p.name+' '+p.amount+p.unit+'，水 '+p.waterLiters+' L')].filter(Boolean).join(' · ')
  if (cmd.action === 'consent') {
    target.consent = cmd.body.enabled
    if (target.consent) {
      target.status = 'pending'
      message = '同意共享本次作业'
    } else {
      target.assigneeId = target.assigneeName = null
      target.status = 'blocked'
      message = '撤回授权并解除指派'
    }
  } else if (cmd.action === 'assign') {
    const to = handlers.find(h => h.id === cmd.body.assigneeId)
    if (!to || target.assigneeId === to.id) throw new Error('请选择一位新的负责人。')
    message = (target.assigneeId ? '改派给' : '指派给') + to.name
    target.assigneeId = to.id
    target.assigneeName = to.name
    target.status = 'assigned'
  } else if (cmd.action === 'reopen') {
    target.status = target.consent ? 'pending' : 'blocked'
    target.assigneeId = target.assigneeName = null
    target.source = 'manual'
    target.note = cmd.body.note
    target.products = []
    message = '提出更正｜更正原因 · ' + cmd.body.note + (previous ? '｜原记录 · ' + previous : '')
  } else {
    const {outcome, note, products} = cmd.body
    if (outcome === 'recorded' && !products.length) throw new Error('请补齐实际产品与用量。')
    if (products.length>100 || (outcome!=='recorded'&&products.length>0)) throw new Error('请核对产品明细和回访结果。')
    const water=new Map<string,number>()
    for (const item of products) {
      if (!item.batch.trim()||!item.name.trim()||!(item.amount>0&&item.amount<1e12&&item.waterLiters>0&&item.waterLiters<1e12)) throw new Error('请核对产品名称、用量和加水量。')
      if (water.has(item.batch)&&water.get(item.batch)!==item.waterLiters) throw new Error('同一桶的加水量应一致。')
      water.set(item.batch,item.waterLiters)
    }
    if (cmd.action !== 'voice' || outcome !== 'unknown') target.status = outcome
    target.note = note
    target.source = cmd.action === 'voice' ? 'voice' : 'manual'
    target.products = outcome === 'recorded' ? products : []
    const summary=products.map(p=>'桶'+p.batch+' '+p.name+' '+p.amount+p.unit+'，水 '+p.waterLiters+' L')
    message = sourceName[target.source] + ' · ' + (closed(target) ? phaseName[outcome] : '信息不足，继续核对') + '｜' + [note,...summary].join(' · ')
  }
  target.reason = message.split('｜')[0]
  target.version++
  target.history.push({at, action: roleName[role] + ' · ' + message})
  localStorage.setItem(demoKey, JSON.stringify(rows))
  return forRole(target, role)
}

export async function listVisits({role,identity}: FieldScope, page: number, signal: AbortSignal) {
  if (identity) {
    const result = await request<Page<Visit>>(listPath(base, page), {identity,signal})
    pageRows(result)
    return result
  }
  const visible = read().map(r => forRole(r, role)).filter((r):r is Visit => Boolean(r))
  return { items:visible.slice((page-1)*20,page*20), total:visible.length, page, size:20, hasNext:visible.length>page*20 }
}
export async function getVisit({role,identity}: FieldScope, id:string, signal:AbortSignal) {
  if (identity) return request<Visit>(base+'/'+encodeURIComponent(id), { identity,signal })
  const row = read().find(r => r.id === id)
  const data = row && forRole(row,role)
  if (!data) throw new Error('当前身份无权访问。')
  return data
}
export async function getHandlers({role,identity}: FieldScope, signal:AbortSignal) {
  if (identity) return request<Handler[]>(base+'/handlers', {identity,signal})
  return ['farmer','admin'].includes(role) ? handlers : []
}
export async function getPlots({role,identity}: FieldScope, signal:AbortSignal, reportable=false) {
  if (!identity) return ['farmer','admin'].includes(role) ? plots : []
  const all: {id:string;name:string;subjectId?:string}[] = []
  for (let page = 1; ; page++) {
    const result = await request<Page<{id:string;name:string;status:string;subjectId?:string}>>(listPath('/plots',page,100), {identity,signal})
    pageRows(result)
    all.push(...result.items.filter(p=>!reportable || p.status==='verified' || p.status==='pending'))
    if (!result.hasNext) return all
    if (result.page !== page || !result.items.length) throw new Error('地块分页异常，请重新加载。')
  }
}
export async function execute(scope:FieldScope, cmd: Command, key:string, row?:Visit) {
  if (!scope.identity) return localWrite(scope.role,cmd,row)
  const path = cmd.action === 'report' ? base : base+'/'+encodeURIComponent(row!.id)+'/'+cmd.action
  return request<Visit>(path,{ method: 'POST', body:cmd.body, key, identity:scope.identity, version:cmd.action==='report'?undefined:row!.version })
}

export type Rule = {id:string;version:number;enabled:boolean;plotId:string;plotName:string;deviceId:string;assigneeId:string;assigneeName:string|null}
const ruleKey=demoKey+'.rules'
function localRules():Rule[] { return JSON.parse(localStorage.getItem(ruleKey)||'[]') }
export async function getRules(scope:FieldScope, signal:AbortSignal) {
  if (scope.identity) return request<Rule[]>(base+'/rules',{identity:scope.identity,signal})
  if (scope.role!=='farmer') throw new Error('仅地块持有人可管理自动委托。')
  return localRules()
}
export async function saveRule(scope:FieldScope, body:Pick<Rule,'plotId'|'deviceId'|'assigneeId'|'enabled'>, key:string, version?:number){
  if (scope.identity) return request<Rule>(base+'/rules',{method:'POST',body,identity:scope.identity,key,version})
  const rules=localRules()
  const current=rules.find(r=>r.plotId===body.plotId && r.deviceId===body.deviceId)
  const plot=plots.find(p=>p.id===body.plotId)
  const handler=handlers.find(h=>h.id===body.assigneeId)
  if (scope.role!=='farmer'||!plot||!handler||!body.deviceId.trim()) throw new Error('请核对持有人、地块、设备与负责人。')
  if (current?.version!==version||(!current&&!body.enabled)) throw new Error('自动委托已变更，请重新打开。')
  const next={...body,id:current?.id||writeKey(),version:(version||0)+1,plotName:plot.name,assigneeName:handler.name}
  localStorage.setItem(ruleKey,JSON.stringify([next,...rules.filter(r=>r.id!==next.id)]))
  return next
}
