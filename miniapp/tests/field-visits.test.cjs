const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('fs'),path=require('path')
const store=new Map(), calls=[]
global.wx={
 getStorageSync:k=>store.get(k)??'',setStorageSync:(k,v)=>store.set(k,v),removeStorageSync:k=>store.delete(k),
 getStorageInfoSync:()=>({keys:[...store.keys()]}),setNavigationBarTitle(){},showModal(opts){calls.push(opts)},
 navigateTo(opts){calls.push(opts)},switchTab(opts){calls.push(opts)}
}
const session=require('../utils/session')
const visits=require('../utils/field-visits')
const connection=require('../utils/connection')
function page(name='visits') {
 let def
 const id=require.resolve('../pages/'+name+'/'+name+'.js')
 global.Page=options=>{def=options}
 delete require.cache[id]
 require(id)
 delete global.Page
 return {...def,data:structuredClone(def.data),setData(update){Object.assign(this.data,update)}}
}
const event=(dataset,value)=>({currentTarget:{dataset},detail:{value}})
test.beforeEach(()=>{store.clear();calls.length=0})
const demoDevice=(plotId,eventId,flowLiters=null)=>({
 plotId,eventId,deviceId:'DEVICE-01',startedAt:'2026-08-23T01:15:00Z',endedAt:'2026-08-23T01:17:00Z',segments:3,flowLiters,note:'仅购买记录'
})
test('小程序、预览及源码包均注册作业中心和依赖',()=>{
 assert.ok(require('../app.json').pages.includes('pages/visits/visits'))
 for (const file of ['preview/server.cjs','tools/export-preview.cjs','tools/package-prototype.cjs']){
  assert.match(fs.readFileSync(path.resolve(__dirname,'..',file),'utf8'),/field-visits/)
 }
})
test('五条起始样例支持异常与状态取交集、搜索、记录和卡片直达', async()=>{
 const ctx=session.login('farmer-team')
 const p=page()
 p.onLoad({})
 await p.onShow()
 assert.deepEqual(p.data.stats.map(t=>t.count),[5,2,2,2])
 assert.equal(p.data.stats[1].label,'授权待核')
 assert.equal(p.data.rows[0].flowText,'12.6 L')
 p.filter(event({id:'alert'}))
 assert.deepEqual(p.data.rows.map(r=>r.status),['pending','blocked'])
 p.statusChanged(event({},1))
 assert.equal(p.data.rows.length,1)
 p.search(event({},'02 号'))
 assert.equal(p.data.rows.length,0)
 const cards=page('cards')
 cards.onShow()
 cards.openVisit()
 assert.equal(calls.at(-1).url,visits.route+'?id=FV-01')
 const messages=page('message')
 messages.onShow()
 messages.open(event({id:messages.data.messages[0].id}))
 messages.related()
 assert.equal(calls.at(-1).url,visits.route+'?id=FV-01')
 session.switchIdentity(ctx.account.identities[2].id)
 await p.onShow()
 assert.equal(p.data.blocked,true)
 assert.deepEqual(p.data.rows,[])
})
test('自动委托只匹配本人地块和设备，事件去重，零流量排除，关闭不影响旧委托',async()=>{
 const ctx=session.login('farmer-team')
 const [{id:plotId}]=await visits.choices(ctx,'plots')
 const who=(await visits.choices(ctx,'handlers')).find(h=>h.role==='team')
 const data={plotId,deviceId:'DEVICE-01',assigneeId:who.id,enabled:true}
 const rule=await visits.saveRule(ctx,data)
 await assert.rejects(visits.saveRule(ctx,data),{status:409})
 const body=demoDevice(plotId,'one')
 const first=await visits.write(ctx,null,'device',body)
 assert.equal(first.status,'assigned')
 assert.equal(first.assigneeId,who.id)
 assert.equal(first.flowLiters,null)
 assert.equal((await visits.write(ctx,null,'device',body)).id,first.id)
 await assert.rejects(visits.write(ctx,null,'device',{...body,flowLiters:1}),{status:409})
 const skipped=await visits.write(ctx,null,'device',demoDevice(plotId,'zero',0))
 assert.equal(skipped.status,'passage')
 assert.equal(skipped.assigneeId,null)
 const other=await visits.write(ctx,null,'device',{...body,deviceId:'different'})
 assert.equal(other.status,'blocked')
 await visits.saveRule(ctx,{plotId,deviceId:data.deviceId,enabled:false},rule.version)
 assert.equal((await visits.write(ctx,null,'device',demoDevice(plotId,'two',15))).status,'blocked')
 const team=session.switchIdentity(who.id)
 assert.equal((await visits.detail(team,first.id)).actions.join(),'resolve')
 await assert.rejects(visits.rules(team),{status:403})
 await assert.rejects(visits.detail(team,skipped.id),{status:404})
 await assert.rejects(visits.write(team,null,'device',body),{status:403})
})
test('改派及撤销立即切断旧身份访问，过期版本和未指派主体不能写',async()=>{
 let ctx=session.login('farmer-team')
 const blocked=await visits.detail(ctx,'FV-05')
 const pending=await visits.write(ctx,blocked,'consent',{enabled:true})
 const people=await visits.choices(ctx,'handlers')
 const family=people.find(h=>h.role==='family'),coop=people.find(h=>h.role==='cooperative')
 const assigned=await visits.write(ctx,pending,'assign',{assigneeId:family.id})
 await assert.rejects(visits.write(ctx,pending,'assign',{assigneeId:coop.id}),{status:409})
 const other=session.login('family-farmer')
 const visible=await visits.detail(other,assigned.id)
 await assert.rejects(visits.write(other,visible,'consent',{enabled:false}),{status:403})
 ctx=session.login('farmer-team')
 const moved=await visits.write(ctx,assigned,'assign',{assigneeId:coop.id})
 await assert.rejects(visits.detail(session.login('family-farmer'),moved.id),{status:404})
 const agent=session.login('cooperative-supplier')
 assert.equal((await visits.detail(agent,moved.id)).actions.join(),'resolve')
 const revoked=await visits.write(session.login('farmer-team'),moved,'consent',{enabled:false})
 assert.equal(revoked.status,'blocked')
 assert.equal(revoked.assigneeId,null)
 await assert.rejects(visits.detail(session.login('cooperative-supplier'),moved.id),{status:404})
})
test('语音须获同意；信息不足不结单；分桶多产品保留原话和来源，更正后可重新处理', async()=>{
 const ctx=session.login('farmer-team')
 const p=page()
 p.onLoad({id:'FV-01'})
 await p.onShow()
 p.begin(event({action:'voice'}))
 p.note(event({},' 只记得路过 '))
 await p.submit()
 assert.match(p.data.error,/授权/)
 p.acknowledge()
 await p.submit()
 assert.equal(p.data.focus.source,'voice')
 assert.equal(p.data.focus.note,' 只记得路过 ')
 assert.equal(p.data.focus.status,'assigned')
 assert.deepEqual(p.data.focus.products,[])
 p.begin(event({action:'resolve'}))
 p.note(event({},'农户补充说明'))
 p.outcome(event({id:'recorded'}))
 await p.submit()
 assert.ok(p.data.error)
 const edit=(bucket,product,key,value)=>p.adjust(event({bucket,product,key},value))
 edit(0,0,'addProduct')
 p.addBucket()
 for(const [b,count] of [[0,2],[1,1]]){
  edit(b,0,'water',String(8+b))
  for(let i=0;i<count;i++) {
   edit(b,i,'name','产品'+i)
   edit(b,i,'amount','1.2')
   if(i)edit(b,i,'unit')
  }
 }
 await p.submit()
 assert.equal(p.data.focus.status,'recorded')
 assert.equal(p.data.focus.source,'manual')
 assert.deepEqual(p.data.focus.products.map(q=>[q.batch,q.waterLiters,q.unit]),[['第1桶',8,'g'],['第1桶',8,'mL'],['第2桶',9,'g']])
 const record=await visits.detail(ctx,'FV-01')
 assert.equal(record.history.length,3)
 p.begin(event({action:'reopen'}))
 p.note(event({},'核对桶数'))
 await p.submit()
 assert.equal(p.data.focus.status,'pending')
 assert.equal(p.data.focus.history.length,4)
 assert.equal(p.data.focus.assigneeId,null)
})
test('手机确认框打开后切换账号，授权操作失效',async()=>{
 session.login('farmer-team')
 const p=page()
 p.onLoad({id:'FV-05'})
 await p.onShow()
 p.consent()
 session.login('buyer')
 calls.at(-1).success({confirm:true})
 assert.equal(p.data.blocked,true)
 assert.equal((await visits.detail(session.login('farmer-team'),'FV-05')).status,'blocked')
})
test('联网按页查询，身份、版本和幂等键随接口传递，联网错误不回落演示',async()=>{
 const ctx={mode:'backend',identity:{id:'i',role:'farmer'},account:{id:'a'}}
 const oldCurrent=session.current, oldRequest=connection.request
 session.current=()=>ctx
 connection.request=async (path,options)=>{
  calls.push({path,options})
  if(path.includes('?page=')){
   const page=Number(path.match(/page=(\d+)/)[1])
   return {items:[{id:'row-'+page}],total:2,page,size:100,hasNext:page===1}
  }
  return {id:'v'}
 }
 try {
  assert.deepEqual((await visits.list(ctx)).map(r=>r.id),['row-1','row-2'])
  const row={id:'id/1',actions:['consent'],version:3}
  await visits.write(ctx,row,'consent',{enabled:true},'retry-1')
  assert.deepEqual(calls.at(-1),{path:'/field-visits/id%2F1/consent',options:{method:'POST',body:{enabled:true},key:'retry-1',identity:'i',version:3}})
  const body={plotId:'p',deviceId:'d',assigneeId:'a',enabled:true}
  await visits.saveRule(ctx,body,undefined,'retry-2')
  assert.equal('version' in calls.at(-1).options,false)
  await visits.saveRule(ctx,{...body,enabled:false},4,'retry-3')
  assert.equal(calls.at(-1).options.version,4)
  connection.request=async()=>{throw new Error('服务不可用')}
  await assert.rejects(visits.list(ctx),/服务不可用/)
  assert.equal(store.size,0)
 } finally {session.current=oldCurrent;connection.request=oldRequest}
})
test('定位器绑定有效卡与地块，未装流量计保留未知，停用阻止新上报',async()=>{
 const ctx=session.login('farmer-team')
 const plot=(await visits.choices(ctx,'plots'))[0]
 const card=(await visits.trackerCards(ctx,plot))[0]
 const body={toolName:'背负式电动喷雾器',flowSensor:false,enabled:true,cardId:card.id}
 await assert.rejects(visits.saveTracker(ctx,plot.id,'not/a/path',body),/编号/)
 await assert.rejects(visits.saveTracker(ctx,plot.id,'DEVICE-01',{...body,cardId:'other'}),/有效/)
 const saved=await visits.saveTracker(ctx,plot.id,'DEVICE-01',body)
 assert.equal(saved.version,1)
 assert.equal(saved.tagBatteryPct,null)
 await assert.rejects(visits.saveTracker(ctx,plot.id,'DEVICE-01',body),{status:409})
 const report=demoDevice(plot.id,'sample',0)
 await assert.rejects(visits.write(ctx,null,'device',report),/流量计/)
 const first=await visits.write(ctx,null,'device',{...report,flowLiters:null})
 assert.equal(first.flowLiters,null)
 const disabled=await visits.saveTracker(ctx,plot.id,'DEVICE-01',{...body,enabled:false},saved.version)
 await assert.rejects(visits.write(ctx,null,'device',{...report,eventId:'new'}),/停用/)
 await visits.saveTracker(ctx,plot.id,'DEVICE-01',{...body,flowSensor:true},disabled.version)
 assert.equal((await visits.write(ctx,null,'device',{...report,eventId:'enabled'})).status,'passage')
 const team=session.switchIdentity(ctx.account.identities[1].id)
 await assert.rejects(visits.trackers(team,plot.id),{status:403})
})
test('定位器页面按地块打开，展示电量、最近上报和低电量提示，测试实体不继承演示绑定',async()=>{
 session.login('farmer-team')
 const p=page()
 p.onLoad({view:'trackers'})
 await p.onShow()
 assert.equal(p.data.form.deviceId,'XQ-F01')
 assert.equal(p.data.form.toolName,'背负式电动喷雾器')
 p.trackerEdit(event({key:'cardId'},1))
 await p.submitTracker()
 assert.ok(p.data.form.cardId)
 assert.equal(p.data.battery,'未知')
 p.showTracker({...p.data.form,tagBatteryPct:0,lastSeenAt:'2026-08-26T01:00:00Z'})
 assert.equal(p.data.battery,'0%')
 assert.equal(p.data.batteryLow,true)
 assert.match(p.data.lastSeen,/2026-/)
 p.showTracker({...p.data.form,tagBatteryPct:21})
 assert.equal(p.data.batteryLow,false)
 await p.changeTrackerPlot(event({},1))
 assert.equal(p.data.form.version,null)
 assert.equal(p.data.form.cardId,null)
})
test('联网定位器仅当前主体有效卡可选，携带身份、版本和幂等，编码设备标识',async()=>{
 const ctx={mode:'backend',identity:{id:'i',role:'farmer'},account:{id:'a'},permissions:['plots.read','plots.write','cards.read']}
 const oldCurrent=session.current, oldRequest=connection.request
 session.current=()=>ctx
 connection.request=async (path,opts)=>{
  calls.push({path,opts})
  if(path.startsWith('/cards'))return [{id:'a',subjectId:'s',status:'active'},{id:'b',subjectId:'o',status:'active'},{id:'c',subjectId:'s',status:'lost'}]
  return []
 }
 try{
  assert.deepEqual((await visits.trackerCards(ctx,{subjectId:'s'})).map(r=>r.id),['a'])
  const body={toolName:'喷雾器',enabled:true,cardId:'a',flowSensor:false}
  await visits.saveTracker(ctx,'p','XQ:01',body,undefined,'initial')
  assert.equal('version' in calls.at(-1).opts,false)
  await visits.saveTracker(ctx,'p','XQ:01',body,1,'update')
  assert.deepEqual(calls.at(-1),{path:'/plots/p/trackers/XQ%3A01',opts:{body,method:'PUT',version:1,identity:'i',key:'update'}})
 }finally{session.current=oldCurrent;connection.request=oldRequest}
})
