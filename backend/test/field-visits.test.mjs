import {test,before} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'

const base=process.env.XQ_TEST_API||'http://127.0.0.1:8080/api/v1'
const password=process.env.XQ_TEST_PASSWORD
if (!/^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/.test(base)||!password) throw new Error('仅限本机测试环境')
const endpoint='/field-visits'
const ownerId='identity-farmer', handlerId='identity-provider'
let owner,admin,outsider,handler
async function call(path,token,body,version,key=randomUUID()) {
  const headers=token?{Authorization:'Bearer '+token}:{}
  if (body!==undefined) Object.assign(headers,{'Content-Type':'application/json','Idempotency-Key':key})
  if (version!==undefined) headers['If-Match']=String(version)
  const response=await fetch(base+path,{method:body===undefined?'GET':path.endsWith('/fence')||/^\/plots\/[^/]+\/trackers\/[^/]+$/.test(path)?'PUT':'POST',headers,body:JSON.stringify(body)})
  const json=await response.json()
  return {status:response.status,...json}
}
async function ok(...args) {
  const result=await call(...args)
  assert.equal(result.status,200,result.message)
  assert.equal(result.code,0)
  return result.data
}
async function rejected(status,...args) {
  const result=await call(...args)
  assert.equal(result.status,status,result.message)
  assert.equal(result.data,null)
}
before(async()=>{
  async function login(username,identity) {
    const {token}=await ok('/auth/password/login',null,{username,password})
    await ok('/identities/'+identity+'/switch',token,{})
    return token
  }
  owner=await login('farmer.local',ownerId)
  admin=await login('admin.local','identity-admin')
  outsider=await login('other.local','identity-other')
  handler=await login('provider.local',handlerId)
})
const report=(override={})=>({
  deviceId:'test-'+randomUUID(),plotId:'plot-local-001',eventId:randomUUID(),
  startedAt:'2026-08-15T07:12:00+08:00',endedAt:'2026-08-15T07:28:00+08:00',
  segments:3,flowLiters:12.6,note:'仅有购买线索',...override,
})
const url=({id})=>endpoint+'/'+id
const act=(row,action,actor,body,key)=>ok(url(row)+'/'+action,actor,body,row.version,key)
const authorized=async()=>act(await ok(endpoint,owner,report()),'consent',owner,{enabled:true})
const unknown={outcome:'unknown',products:[],note:'  现在还没核对过。\n回头查下。  '}
const products=[
  {name:'示例甲',amount:1,unit:'g',waterLiters:10,batch:'1'},
  {name:'示例乙',amount:2,unit:'mL',waterLiters:10,batch:'1'},
  {name:'示例甲',amount:3,unit:'g',waterLiters:8,batch:'2'},
]

test('线索去重、来源固定、未授权隔离、仅限同中心服务身份',async()=>{
  const body=report({consent:true,status:'recorded',subjectId:'subject-other',assigneeId:handlerId})
  const key=randomUUID()
  const first=await ok(endpoint,owner,body,undefined,key)
  assert.deepEqual(await ok(endpoint,owner,body,undefined,key),first)
  assert.deepEqual(await ok(endpoint,owner,body),first)
  assert.equal(first.status,'blocked')
  assert.equal(first.assigneeId,null)
  assert.equal(first.source,'device')
  assert.deepEqual(first.products,[])
  assert.deepEqual(first.actions,['consent'])
  assert.equal(first.history.length,1)
  await rejected(409,endpoint,owner,{...body,flowLiters:8.4})
  await rejected(409,endpoint,owner,{...body,eventId:randomUUID()},undefined,key)
  await rejected(403,endpoint,handler,report())
  await rejected(404,endpoint,outsider,report())
  for(const token of [handler,outsider,admin]) {
    await rejected(404,url(first),token)
    assert(!(await ok(endpoint+'?size=100',token)).items.some(row=>row.id===first.id))
  }
  const submitted=await ok(endpoint,admin,report())
  assert.deepEqual(submitted.actions,[])
  await rejected(404,url(submitted),admin)
  assert.equal((await ok(url(submitted),owner)).status,'blocked')
  const directory=await ok(endpoint+'/handlers',owner)
  assert(directory.some(entry=>entry.id===handlerId))
  assert(directory.every(entry=>Object.keys(entry).sort().join(',')==='id,name,role'))
  await rejected(403,endpoint+'/handlers',handler)
  await rejected(428,url(first)+'/consent',owner,{enabled:true})
  await rejected(422,endpoint+'?size=101',owner)
  const page=await ok(endpoint+'?page=1&size=1',owner)
  assert.equal(page.items.length,1)
  assert.equal(page.hasNext,true)
})
test('流量缺失和零分流不同，无效时间和数值回滚',async()=>{
  const omitted=await ok(endpoint,owner,report({flowLiters:undefined}))
  assert.equal(omitted.flowLiters,null)
  assert.equal(omitted.status,'blocked')
  const zero=await ok(endpoint,owner,report({flowLiters:0}))
  assert.equal(zero.status,'passage')
  assert(!zero.actions.includes('assign'))
  await rejected(403,url(zero)+'/assign',owner,{assigneeId:handlerId},zero.version)
  for (const patch of [{segments:0},{segments:1.1},{flowLiters:-1},{flowLiters:'0'},
    {startedAt:'2026-08-15T07:12:00'},{endedAt:'2026-08-14T06:00:00Z'},{deviceId:''}])
    await rejected(422,endpoint,owner,report(patch))
})
test('并发指派只能一个成功，改派和撤销即时撤回，旧幂等键不可重读', async()=>{
  let row=await authorized()
  assert.deepEqual((await ok(url(row),admin)).actions.sort(),['assign','voice'])
  await rejected(403,url(row)+'/consent',admin,{enabled:false},row.version)
  for (const id of [ownerId,'identity-other','identity-admin'])
    await rejected(422,url(row)+'/assign',owner,{assigneeId:id},row.version)
  const race=await Promise.all([owner,admin].map(actor=>call(url(row)+'/assign',actor,{assigneeId:handlerId},row.version)))
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
  row=race.find(r=>r.status===200).data
  assert.deepEqual((await ok(url(row),handler)).actions,['resolve'])
  await rejected(403,url(row)+'/voice',handler,unknown,row.version)
  row=await act(row,'assign',owner,{assigneeId:'identity-farmer-team'})
  await rejected(404,url(row),handler)
  row=await act(row,'assign',admin,{assigneeId:handlerId})
  const key=randomUUID(),before=row.version
  row=await act(row,'resolve',handler,unknown,key)
  assert.equal(row.status,'unknown')
  row=await act(row,'consent',owner,{enabled:false})
  assert.equal(row.status,'blocked')
  assert.equal(row.assigneeId,null)
  await rejected(404,url(row),admin)
  await rejected(404,url(row),handler)
  await rejected(404,url(row)+'/resolve',handler,unknown,before,key)
})
test('语音不确定不关闭，口述原文、多桶、多产品、更正版本和重新指派',async()=>{
  let row=await authorized()
  row=await act(row,'voice',admin,unknown)
  assert.equal(row.status,'pending')
  assert.equal(row.note,unknown.note)
  row=await act(row,'assign',owner,{assigneeId:handlerId})
  row=await act(row,'voice',admin,unknown)
  assert.equal(row.status,'assigned')
  assert.equal(row.source,'voice')
  assert.equal(row.assigneeId,handlerId)
  const saved={outcome:'recorded',note:'  按原始记录逐桶确认。  ',products}
  for(const patch of [{products:[]},{note:''},{outcome:'unknown'},{outcome:'passage'},
    {products:[{...products[0],unit:'kg'}]},{products:[{...products[0],batch:''}]},
    {products:[products[0],{...products[1],waterLiters:20}]}])
    await rejected(422,url(row)+'/resolve',owner,{...saved,...patch},row.version)
  await rejected(403,url(row)+'/resolve',admin,saved,row.version)
  row=await act(row,'resolve',handler,saved)
  assert.equal(row.note,saved.note)
  assert.deepEqual(row.products,products)
  assert.equal(row.status,'recorded')
  await rejected(403,url(row)+'/reopen',handler,{note:'更正'},row.version)
  assert(!JSON.stringify(row.history).includes('示例甲'))
  const before=(await ok(url(row),owner)).history
  assert(before.at(-1).action.includes(saved.note))
  assert(before.at(-1).action.includes('示例甲'))
  row=await act(row,'reopen',admin,{note:'请核对原始信息'})
  assert.equal(row.status,'pending')
  assert.equal(row.assigneeId,null)
  assert.deepEqual(row.history.slice(0,-1),before)
  assert.equal(row.history.length,row.version)
  await rejected(404,url(row),handler)
})
test('持续授权按主体、地块、设备精确匹配，仅影响未来并保留零出液排除',async()=>{
  const path=endpoint+'/rules',row=await ok(endpoint,owner,report())
  const rule={deviceId:row.deviceId,plotId:row.plotId,assigneeId:handlerId,enabled:true}
  await rejected(403,path,admin,rule)
  await rejected(403,path,handler)
  await rejected(404,path,outsider,rule)
  await rejected(422,path,owner,{...rule,assigneeId:ownerId})
  const created=await ok(path,owner,rule)
  assert.equal(created.enabled,true)
  assert.equal(created.version,1)
  assert((await ok(path,owner)).some(item=>item.id===created.id))
  assert(!(await ok(path,outsider)).some(item=>item.id===created.id))
  await rejected(428,path,owner,rule)
  assert.equal((await ok(url(row),owner)).status,'blocked')
  assert.equal((await ok(endpoint,owner,report())).status,'blocked')
  const next=await ok(endpoint,owner,report({deviceId:row.deviceId}))
  assert.equal(next.status,'assigned')
  assert.equal(next.assigneeId,handlerId)
  assert.equal((await ok(url(next),handler)).consent,true)
  const zero=await ok(endpoint,owner,report({deviceId:row.deviceId,flowLiters:0}))
  assert.equal(zero.status,'passage')
  assert.equal(zero.assigneeId,null)
  const disabled=await ok(path,owner,{...rule,enabled:false},created.version)
  assert.equal(disabled.version,2)
  await rejected(409,path,owner,rule,created.version)
  assert.equal((await ok(endpoint,owner,report({deviceId:row.deviceId}))).status,'blocked')
  assert.equal((await ok(url(next),handler)).status,'assigned')
})

const point=(lat,lng)=>({lat,lng})
const boundary=[point(27,119),point(27,119.001),point(27.001,119.001),point(27.001,119)]
const fence={coordinateSystem:'GCJ-02',boundary,enabled:true,altitudeMeters:104.38,altitudeSource:'现场手测'}
const newPlot=async()=>{
  const plot=await ok('/plots',owner,{name:'围栏联调-'+randomUUID(),areaMu:1,crop:'葡萄',address:'联调测试地址'})
  const path='/plots/'+plot.id+'/fence'
  return {plot,path,evaluate:path+'/evaluate'}
}
const sample=(minute,ml,position=point(27.0005,119.0005))=>({
  ...position,at:new Date(Date.UTC(2026,8,12,5,minute)).toISOString(),ml,
})
const trace=(points,override={})=>({
  coordinateSystem:'GCJ-02',deviceId:'trace-'+randomUUID(),eventId:randomUUID(),report:true,points,...override,
})

test('围栏仅限持有人和本中心管理员，独立版本，面积由服务端重算且不覆盖地块',async()=>{
  const {plot,path,evaluate}=await newPlot()
  assert.equal(await ok(path,owner),null)
  await rejected(401,path,null)
  await rejected(403,path,handler)
  await rejected(404,path,outsider)
  await rejected(404,path,outsider,fence)
  await rejected(409,evaluate,owner,trace([sample(0,1)]))
  await rejected(409,path,owner,fence,1)
  const body={...fence,boundary:[...boundary,boundary[0]],areaSquareMeters:1,areaMu:2,enabled:true}
  const key=randomUUID()
  const saved=await ok(path,owner,body,undefined,key)
  assert.equal(saved.plotId,plot.id)
  assert.deepEqual(saved.boundary,boundary)
  assert.equal(saved.version,1)
  assert.equal(saved.altitudeMeters,104.38)
  assert.equal(saved.altitudeSource,fence.altitudeSource)
  const rad=Math.PI/180
  assert(Math.abs(saved.areaSquareMeters-6378137**2*rad*.001*(Math.sin(27.001*rad)-Math.sin(27*rad)))<.0001)
  assert(Math.abs(saved.areaMu-saved.areaSquareMeters*.0015)<.0000001)
  assert.equal((await ok('/plots/'+plot.id,owner)).areaMu,1)
  assert.deepEqual(await ok(path,admin),saved)
  await rejected(428,path,owner,fence)
  const disabled=await ok(path,admin,{...fence,enabled:false,altitudeSource:'',altitudeMeters:null},1)
  assert.equal(disabled.version,2)
  assert.equal(disabled.altitudeMeters,null)
  assert.deepEqual(await ok(path,owner,body,undefined,key),saved)
  assert.deepEqual(await ok(path,owner),disabled)
  await rejected(409,evaluate,owner,trace([sample(0,1)]),2)
  await rejected(409,path,owner,fence,1)
  const race=await Promise.all([admin,owner].map(token=>call(path,token,fence,2)))
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
  await rejected(409,evaluate,owner,trace([sample(0,1)]),2)
  await rejected(404,evaluate,outsider,trace([sample(0,1)]),3)
  await rejected(403,evaluate,handler,trace([sample(0,1)]),3)
})

test('围栏拒绝自交、折返、重复、退化、超限顶点与无来源海拔',async()=>{
  const {path}=await newPlot(), [a,b,c,d]=boundary
  const vertices=n=>Array.from({length:n},(_,i)=>point(27+.001*Math.cos(i*2*Math.PI/n),119+.001*Math.sin(i*2*Math.PI/n)))
  for(const coords of [
    [a,b],[a,b,a],[a,c,b,d],[a,b,c,b,d],[a,b,point(27,119.0005),d],
    [a,b,point(27,119.002)],[a,b,point('27.01',119.01)],[a,b,point(91,119)],
    [a,b,point(27.001,-181)],vertices(129),
  ]) await rejected(422,path,owner,{...fence,boundary:coords})
  for(const patch of [
    {altitudeMeters:-12001},{altitudeMeters:1.0000001},{altitudeSource:'  '},
    {altitudeSource:'测'.repeat(201)},{coordinateSystem:'WGS84'},{enabled:'false'},
  ]) await rejected(422,path,owner,{...fence,...patch})
  assert.equal(await ok(path,owner),null)
  const saved=await ok(path,admin,{...fence,boundary:vertices(128)})
  assert.equal(saved.boundary.length,128)
})

test('轨迹按时排序，边界入栏，相同点去重，出栏再入合并，超时和矛盾采样拒绝',async()=>{
  const {path,evaluate}=await newPlot()
  await ok(path,owner,fence)
  const first=sample(0,124,boundary[0]),last=sample(11,1000,point(27.0005,119.001))
  const outside=sample(5,7000,point(27.0005,119.002)),second=sample(1,125,point(27,119.0005))
  const input=trace([last,first,outside,second,first],{report:false})
  const result=await ok(evaluate,owner,input,1)
  assert.deepEqual(result,{insideCount:3,segments:2,flowLiters:1.249,startedAt:'2026-09-12T05:00:00Z',endedAt:'2026-09-12T05:11:00Z',visit:null})
  const none=await ok(evaluate,owner,trace([outside]))
  assert.deepEqual(none,{insideCount:0,segments:0,flowLiters:null,startedAt:null,endedAt:null,visit:null})
  assert.equal((await ok(evaluate,owner,trace([first,first]))).visit,null)
  for(const points of [
    [],[last,first],[first,{...first,ml:125}],[first,{...first,lng:119.002}],
    [{...first,at:'2026-01-12'}],[sample(1,-2)],[sample(1,1.1)],[sample(1,'1')],
    [sample(1,0,point(27,181))],Array(10001).fill(first),
  ]) await rejected(422,evaluate,owner,trace(points))
  await rejected(422,evaluate,owner,{...input,coordinateSystem:'WGS84'})
})

test('围栏仅显式上报才生成线索，事件重复不重派，精确经纬度不透露给受托人',async()=>{
  const {plot,path,evaluate}=await newPlot()
  const input=trace([sample(1,45),sample(5,0),sample(8,500)])
  await ok(path,owner,fence)
  const preview=await ok(evaluate,owner,{...input,report:false})
  assert.equal(preview.visit,null)
  await ok(endpoint+'/rules',owner,{plotId:plot.id,deviceId:input.deviceId,assigneeId:handlerId,enabled:true})
  const key=randomUUID()
  const value=await ok(evaluate,admin,input,1,key)
  assert.equal(value.visit.status,'assigned')
  assert.equal(value.visit.assigneeId,handlerId)
  assert.equal(value.visit.flowLiters,.545)
  assert.equal(value.visit.segments,1)
  assert.equal(value.visit.plotId,plot.id)
  assert.deepEqual(await ok(evaluate,admin,input,1,key),value)
  const duplicate=await ok(evaluate,owner,{...input,points:[...input.points].reverse()})
  assert.equal(duplicate.visit.id,value.visit.id)
  const visible=await ok(url(value.visit),handler)
  assert.doesNotMatch(JSON.stringify(visible),/"boundary"|"points"|"lat"|"lng"|119\.0005/)
  await rejected(403,path,handler)
  await rejected(409,evaluate,owner,{...input,points:[sample(1,45),sample(5,0,point(27.0002,119.0004)),sample(8,500)]})
  await ok(path,owner,fence,1)
  await rejected(409,evaluate,owner,input,2)
  await act(value.visit,'consent',owner,{enabled:false})
  await rejected(404,evaluate,admin,input,1,key)
})
test('凹多边形、零流量与未知流量分流，持续时间为空时不上报',async()=>{
  const {path,evaluate}=await newPlot()
  const [a,b,c,d]=boundary
  const inset=point(27.0005,119.0005)
  await ok(path,owner,{...fence,boundary:[a,b,c,inset,d].reverse()})
  const skip=sample(1,400,point(27.0008,119.0005))
  const first=sample(2,0,inset),end=sample(4,0,point(27.0001,119.0005))
  const single=await ok(evaluate,owner,trace([skip,first]))
  assert.equal(single.insideCount,1)
  assert.equal(single.visit,null)
  const zero=await ok(evaluate,owner,trace([skip,first,end]))
  assert.equal(zero.flowLiters,0)
  assert.equal(zero.visit.status,'passage')
  const unknown=await ok(evaluate,owner,trace([skip,first,{...end,ml:null}]))
  assert.equal(unknown.flowLiters,null)
  assert.equal(unknown.visit.status,'blocked')
  assert.equal(unknown.visit.flowLiters,null)
  await rejected(422,evaluate,owner,trace([first,end],{eventId:''}))
})

const deviceRoute='/device/trackers/report'
const tracker={toolName:'试验喷雾器',cardId:null,flowSensor:true,enabled:true}
const bindings=plot=>'/plots/'+plot.id+'/trackers'
const trackerPath=(plot,device)=>bindings(plot)+'/'+encodeURIComponent(device)
const devicePointBatch=(override={})=>({
  eventId:randomUUID(),coordinateSystem:'GCJ-02',points:[sample(1,100),sample(2,300)],...override,
})
async function createTracker(params={}) {
  const {plot,path,evaluate}=await newPlot()
  const deviceId='TR-'+randomUUID(),register=trackerPath(plot,deviceId)
  await ok(path,owner,fence)
  const body={...tracker,...params}
  await ok(register,owner,body)
  return {plot,path,evaluate,deviceId,register,body,credential:register+'/credential'}
}

test('定位器关联只允许地块持有人和本中心管理员，农事卡关联不代表授权',async()=>{
  const {plot}=await newPlot()
  const deviceId='test:_.'+randomUUID(),path=trackerPath(plot,deviceId),key=randomUUID()
  assert.deepEqual(await ok(bindings(plot),owner),[])
  await rejected(403,bindings(plot),handler)
  await rejected(404,bindings(plot),outsider)
  await rejected(403,path,handler,tracker)
  await rejected(404,path,outsider,tracker)
  await rejected(409,path,owner,tracker,1)
  await rejected(422,trackerPath(plot,'!abc'),owner,tracker)
  for(const patch of [{toolName:' '},{cardId:'unknown'},{flowSensor:1},{enabled:null}])
    await rejected(422,path,owner,{...tracker,...patch})
  const cards=await ok('/cards?size=100',admin)
  const selected=cards.items.find(c=>c.subjectId===plot.subjectId&&c.status==='active')
  assert(selected)
  const body={...tracker,cardId:selected.id}
  const saved=await ok(path,owner,body,undefined,key)
  assert.equal(saved.cardId,selected.id)
  assert.equal(saved.version,1)
  assert.equal(saved.deviceId,deviceId)
  assert.equal(saved.plotId,plot.id)
  assert.deepEqual(await ok(path,owner,body,undefined,key),saved)
  assert.deepEqual(await ok(bindings(plot),admin),[saved])
  assert.doesNotMatch(JSON.stringify(saved),/"cardNumber"|"device_uuid"|"configuration"|"subjectId"/)
  const row=await ok(endpoint,owner,report({plotId:plot.id,deviceId}))
  assert.equal(row.status,'blocked')
  assert.equal(row.consent,false)
  await rejected(428,path,owner,tracker)
  const race=await Promise.all([owner,admin].map(t=>call(path,t,tracker,1)))
  assert.deepEqual(race.map(o=>o.status).sort(),[200,409])
  const updated=await ok(bindings(plot),owner)
  assert.equal(updated.length,1)
  assert.equal(updated[0].cardId,null)
  assert.equal(updated[0].version,2)
})
test('同一定位器允许同主体多地块，跨主体并发仅一方启用，全部停用后可移交',async()=>{
  const {plot}=await newPlot()
  const second=(await newPlot()).plot
  const other=await ok('/plots',outsider,{name:'跨中心测试地块',areaMu:1,crop:'葡萄',address:'测试'})
  const device='SHARED-'+randomUUID(),a=trackerPath(plot,device),b=trackerPath(other,device)
  await rejected(422,b,outsider,{...tracker,cardId:'card-local-001'})
  const race=await Promise.all([call(a,owner,tracker),call(b,outsider,tracker)])
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
  const stopped={...tracker,enabled:false}
  if(race[1].status===200){
    await ok(b,outsider,stopped,1)
    await ok(a,owner,tracker)
  }
  const multi=trackerPath(second,device)
  await ok(multi,admin,tracker)
  await ok(a,owner,stopped,1)
  const version=race[1].status===200?2:undefined
  await rejected(409,b,outsider,tracker,version)
  await ok(multi,owner,stopped,1)
  assert.equal((await ok(b,outsider,tracker,version)).enabled,true)
  await rejected(409,a,owner,tracker,2)
})
test('定位器停用阻止直填和围栏新上报，不丢旧证据，未接传感器时流量须留空',async()=>{
  const {plot,deviceId,register,evaluate,body}=await createTracker({flowSensor:false})
  const input=report({plotId:plot.id,deviceId,flowLiters:null})
  const prior=await ok(endpoint,owner,input)
  for(const flowLiters of [0,1]) await rejected(422,endpoint,owner,{...input,eventId:randomUUID(),flowLiters})
  await rejected(422,evaluate,owner,trace([sample(1,0),sample(2,null)],{deviceId}))
  await ok(register,owner,{...body,enabled:false},1)
  assert.equal((await ok(endpoint,owner,input)).id,prior.id)
  await rejected(409,endpoint,owner,{...input,eventId:randomUUID()})
  await rejected(409,evaluate,owner,trace([sample(1,null),sample(2,null)],{deviceId}))
  assert.equal((await ok(url(prior),owner)).id,prior.id)
  assert.equal((await ok(endpoint,owner,report({plotId:plot.id}))).status,'blocked')
})
test('设备凭证仅中心可签发，轮换、撤销、停用和幂等重放均不泄露旧凭证',async()=>{
  const {credential,register}=await createTracker()
  const issue={enabled:true,validDays:30},key=randomUUID()
  await rejected(403,credential,owner)
  await rejected(403,credential,handler,issue)
  await rejected(403,credential,owner,issue)
  assert.equal(await ok(credential,admin),null)
  for(const validDays of [0,1.5,366,'10']) await rejected(422,credential,admin,{...issue,validDays})
  const first=await ok(credential,admin,issue,undefined,key)
  assert(/^xqt_[\w-]{43}$/.test(first.token))
  assert.equal(first.enabled,true)
  assert.equal(first.version,1)
  assert(!('token' in (await ok(credential,admin))))
  assert.equal((await ok(credential,admin,issue,undefined,key)).token,null)
  await rejected(428,credential,admin,issue)
  await rejected(409,credential,admin,issue,2)
  await rejected(401,'/users/me',first.token)
  await rejected(401,deviceRoute,admin,devicePointBatch())
  const next=await ok(credential,admin,issue,1)
  assert(next.token!==first.token)
  await rejected(401,deviceRoute,first.token,devicePointBatch())
  await ok(register,owner,{...tracker,enabled:false},1)
  assert.equal((await ok(credential,admin)).enabled,false)
  await rejected(401,deviceRoute,next.token,devicePointBatch())
  await rejected(409,credential,admin,issue,2)
  await ok(register,owner,tracker,2)
  await rejected(401,deviceRoute,next.token,devicePointBatch())
  const fresh=await ok(credential,admin,issue,2)
  const disabled=await ok(credential,admin,{enabled:false},3)
  assert.equal(disabled.token,null)
  assert.equal(disabled.enabled,false)
  await rejected(401,deviceRoute,fresh.token,devicePointBatch())
})
test('设备直报只返回判定汇总，重复事件不产生新线索，授权范围不可由客户端改写',async()=>{
  const {plot,credential,deviceId,path}=await createTracker()
  const {token}=await ok(credential,admin,{enabled:true,validDays:1})
  const data=devicePointBatch()
  for(const extra of [{deviceId:'wrong'},{plotId:'wrong'},{assigneeId:handlerId},{consent:true}])
    await rejected(422,deviceRoute,token,{...data,...extra})
  await ok(endpoint+'/rules',owner,{enabled:true,deviceId,plotId:plot.id,assigneeId:handlerId})
  const race=await Promise.all([1,2].map(()=>ok(deviceRoute,token,data)))
  assert.deepEqual(race.map(r=>r.duplicate).sort(),[false,true])
  assert.deepEqual(Object.keys(race[0]).sort(),['duplicate','endedAt','eventId','flowLiters','insideCount','reported','segments','startedAt'])
  assert.equal(race[0].reported,true)
  assert.equal(race[0].flowLiters,.4)
  const visible=(await ok(endpoint+'?size=100',handler)).items.filter(r=>r.plotId===plot.id)
  assert.equal(visible.length,1)
  assert.equal(visible[0].deviceId,deviceId)
  await rejected(409,deviceRoute,token,{...data,points:[sample(1,100),sample(2,400)]})
  await rejected(409,endpoint,owner,report({eventId:data.eventId,plotId:plot.id,deviceId}))
  const single=await ok(deviceRoute,token,devicePointBatch({points:[sample(2,0)]}))
  assert.equal(single.reported,false)
  await ok(path,owner,{...fence,enabled:false},1)
  assert.equal((await ok(deviceRoute,token,{...data,points:[...data.points].reverse()})).duplicate,true)
  await rejected(409,deviceRoute,token,devicePointBatch())
})
test('独立心跳记录标签电量，重放不刷新时间，设备发点也更新在线信息',async()=>{
  const {plot,credential}=await createTracker()
  const {token}=await ok(credential,admin,{enabled:true,validDays:7})
  const beat='/device/trackers/heartbeat'
  const initial=(await ok(bindings(plot),owner))[0]
  assert.equal(initial.lastSeenAt,null)
  assert.equal(initial.tagBatteryPct,null)
  const body={eventId:randomUUID(),tagBatteryPct:0}
  await rejected(401,beat,admin,body)
  for(const tagBatteryPct of [-1,101,16.5,'23']) await rejected(422,beat,token,{...body,tagBatteryPct})
  const seen=await ok(beat,token,body)
  assert.equal(seen.duplicate,false)
  assert.equal(seen.tagBatteryPct,0)
  assert(Number.isFinite(Date.parse(seen.lastSeenAt)))
  assert.deepEqual(await ok(beat,token,body),{...seen,duplicate:true})
  await rejected(409,beat,token,{...body,tagBatteryPct:9})
  const track=devicePointBatch({tagBatteryPct:87})
  await ok(deviceRoute,token,track)
  assert.equal((await ok(deviceRoute,token,track)).duplicate,true)
  await rejected(409,deviceRoute,token,{...track,tagBatteryPct:99})
  const live=(await ok(bindings(plot),admin))[0]
  assert.equal(live.tagBatteryPct,87)
  assert(Date.parse(live.lastSeenAt)>=Date.parse(seen.lastSeenAt))
  assert.equal(live.version,initial.version)
  assert.equal((await ok(beat,token,{eventId:randomUUID()})).tagBatteryPct,null)
  await ok(credential,admin,{enabled:false},1)
  await rejected(401,beat,token,{eventId:randomUUID()})
})

test('待办计数严格依照已授权的最新回访版本，撤回后原经办与管理员同时移除',async()=>{
  const summary=token=>ok('/work-summary',token)
  await rejected(401,'/work-summary',null)
  const [beforeOwner,beforeHandler,beforeAdmin,beforeOther]=await Promise.all([owner,handler,admin,outsider].map(summary))
  assert.deepEqual(Object.keys(beforeHandler).sort(),['didi','records'])
  assert.deepEqual(Object.keys(beforeAdmin).sort(),['disputes','receivables','records'])
  const blocked=await ok(endpoint,owner,report())
  assert.equal((await summary(owner)).records,beforeOwner.records)
  const pending=await act(blocked,'consent',owner,{enabled:true})
  assert.equal((await summary(owner)).records,beforeOwner.records+1)
  assert.equal((await summary(admin)).records,beforeAdmin.records+1)
  assert.equal((await summary(handler)).records,beforeHandler.records)
  const assigned=await act(pending,'assign',owner,{assigneeId:handlerId})
  assert.equal((await summary(handler)).records,beforeHandler.records+1)
  assert.deepEqual(await summary(outsider),beforeOther)
  await act(assigned,'consent',owner,{enabled:false})
  assert.deepEqual(await summary(handler),beforeHandler)
  assert.deepEqual(await summary(admin),beforeAdmin)
  assert.deepEqual(await summary(owner),beforeOwner)
})
test('成效统计只计本中心管理员可见、当前已同意的作业，按创建而非作业时间，撤回即移除',async()=>{
  const path='/impact-summary',impact=()=>ok(path+'?days=7',admin)
  await rejected(401,path,null)
  for(const user of [owner,handler,outsider]) await rejected(403,path,user)
  for(const days of ['0','1','31','7.0','','90&days=7']) await rejected(422,path+'?days='+days,admin)
  assert.equal((await ok(path,admin)).days,30)
  assert.equal((await ok(path+'?days=90',admin)).days,90)
  const baseline=await impact()
  assert.deepEqual(Object.keys(baseline).sort(),['accepted','days','disputed','documented','orders','unknown','unresolved','visits'])
  const blocked=await ok(endpoint,owner,report({startedAt:'2001-01-01T00:00:00Z',endedAt:'2001-01-01T00:10:00Z'}))
  assert.deepEqual(await impact(),baseline)
  const pending=await act(blocked,'consent',owner,{enabled:true})
  assert.deepEqual(await impact(),{...baseline,visits:baseline.visits+1,unresolved:baseline.unresolved+1})
  const uncertain=await act(pending,'resolve',owner,unknown)
  assert.deepEqual(await impact(),{...baseline,visits:baseline.visits+1,unknown:baseline.unknown+1})
  const reopened=await act(uncertain,'reopen',owner,{note:'核实后补记'})
  const documented=await act(reopened,'resolve',owner,{outcome:'recorded',products,note:'核对原话和各桶信息'})
  assert.deepEqual(await impact(),{...baseline,visits:baseline.visits+1,documented:baseline.documented+1})
  await act(documented,'consent',owner,{enabled:false})
  assert.deepEqual(await impact(),baseline)
})
