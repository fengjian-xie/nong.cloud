const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const session=require('../utils/session')
const visits=require('../utils/field-visits')
const api=require('../utils/connection')
const geo=require('../utils/plot-fence')
const store=new Map(), calls=[]
global.wx={
 getStorageSync:k=>store.get(k)??'',setStorageSync:(k,v)=>store.set(k,v),removeStorageSync:k=>store.delete(k),
 getStorageInfoSync:()=>({keys:[...store.keys()]}),setNavigationBarTitle(){},showModal(opts){calls.push(opts)},
 navigateTo(opts){calls.push(opts)},switchTab(opts){calls.push(opts)}
}
const ring=[{lat:27.088,lng:119.647},{lat:27.088,lng:119.648},{lat:27.089,lng:119.648},{lat:27.089,lng:119.647}]
const body={coordinateSystem:'GCJ-02',enabled:true,boundary:ring,altitudeMeters:38,altitudeSource:'示例'}
const sample=(minute,point,ml)=>({...point,at:new Date(Date.UTC(2026,0,1,0,minute)).toISOString(),ml})
const samples=[sample(0,ring[0],700),sample(1,{lat:27.081,lng:119.65},800),sample(2,{lat:27.0885,lng:119.6475},700)]
const event=(key,value)=>({currentTarget:{dataset:{key}},detail:{value}})
function page() {
 let def
 global.Page=o=>{def=o}
 const script=require.resolve('../pages/fence/fence')
 delete require.cache[script];require(script);delete global.Page
 return {...def,data:structuredClone(def.data),setData(update){Object.assign(this.data,update)}}
}
test.beforeEach(()=>{store.clear();calls.length=0})
test('围栏路由、原生地图及导出依赖齐全，WXML 表达式使用原生符号',()=>{
 const root=path.resolve(__dirname,'..')
 const config=require('../app.json')
 assert.ok(config.pages.includes('pages/fence/fence'))
 const read=file=>fs.readFileSync(path.resolve(root,file),'utf8')
 for(const file of ['preview/server.cjs','tools/export-preview.cjs','tools/package-prototype.cjs'])assert.match(read(file),/plot-fence/)
 for(const route of config.pages)assert.doesNotMatch(read(route+'.wxml'),/{{[^}]*?&(amp|lt|gt);/)
 assert.match(read('pages/fence/fence.wxml'),/<map .*bindtap="tap"/)
 const runtime=read('preview/runtime.js')
 assert.match(runtime,/tag==='map'/)
 assert.match(runtime,/\['4329','4331'\]\.includes\(location.port\)/)
})
test('边界顺逆时针面积相等，拦截自交、重复点、折返、过少和过多的顶点',()=>{
 const area=geo.measure(ring)
 assert.ok(area.areaSquareMeters>11000&&area.areaSquareMeters<11100)
 assert.deepEqual(geo.measure(ring.slice().reverse()),area)
 for (const bad of [
  [ring[0],ring[2],ring[1],ring[3]],[...ring,ring[0]],ring.slice(2),
  [...ring,{lat:27.0885,lng:119.647},{lat:27.08875,lng:119.647}],
  [...ring,{lat:92,lng:119.647}],new Array(129).fill(ring[0])
 ])assert.throws(()=>geo.measure(bad))
})
test('入栏边界算内，重复去重，分段汇总不计外部出液，流量未知与无出液分开',()=>{
 const r=geo.analyze(ring,[samples[2],samples[1],samples[0],samples[2]])
 assert.deepEqual([r.insideCount,r.segments,r.flowLiters],[2,2,1.4])
 assert.equal(geo.analyze(ring,[...samples,sample(4,ring[3],null)]).flowLiters,null)
 assert.equal(geo.analyze(ring,[sample(1,ring[0],0)]).flowLiters,0)
 assert.equal(geo.analyze(ring,[samples[1]]).startedAt,null)
 assert.throws(()=>geo.analyze(ring,[...samples,sample(2,ring[3],1)]),/同一时刻/)
 assert.throws(()=>geo.analyze(ring,[...samples,sample(13,ring[3],1)]),/10 分钟/)
})
test('演示围栏按持有人隔离，版本冲突和停用围栏拒绝测试，授权后入栏线索自动指派',async()=>{
 const ctx=session.login('farmer-team')
 const plot=(await visits.choices(ctx,'plots'))[0].id
 assert.equal(await geo.read(ctx,plot),null)
 await assert.rejects(geo.save(ctx,plot,{...body,altitudeSource:''}),/海拔/)
 await assert.rejects(geo.save(ctx,plot,{...body,coordinateSystem:'WGS-84'}),/坐标系/)
 const saved=await geo.save(ctx,plot,body)
 assert.deepEqual(await geo.read(ctx,plot),saved)
 await assert.rejects(geo.save(ctx,plot,body),{status:409})
 const handler=(await visits.choices(ctx,'handlers')).find(h=>h.role==='team')
 await visits.saveRule(ctx,{deviceId:'Q',plotId:plot,assigneeId:handler.id,enabled:true})
 const data={coordinateSystem:'GCJ-02',points:samples,deviceId:'Q',eventId:'E',report:false}
 assert.equal((await geo.evaluate(ctx,plot,data,1)).visit,null)
 const result=await geo.evaluate(ctx,plot,{...data,report:true},1)
 assert.equal(result.visit.status,'assigned')
 assert.equal(result.visit.flowLiters,1.4)
 const disabled=await geo.save(ctx,plot,{...body,enabled:false},saved.version)
 await assert.rejects(geo.evaluate(ctx,plot,data,disabled.version),/停用/)
 const agent=session.switchIdentity(handler.id)
 assert.equal((await visits.detail(agent,result.visit.id)).flowLiters,1.4)
 await assert.rejects(geo.read(agent,plot),/持有人/)
 await assert.rejects(geo.save(ctx,plot,body,2),/持有人/)
 const coop=session.login('cooperative-supplier')
 await assert.rejects(geo.read(coop,plot),/无权/)
})
test('手机点绘、撤销、手工点、清除重开及模拟轨迹提交可从作业中心追溯',async()=>{
 session.login('farmer-team')
 const p=page()
 p.onLoad({})
 await p.onShow()
 const tap=q=>p.tap({detail:{latitude:q.lat,longitude:q.lng}})
 ring.forEach(tap)
 p.undo()
 assert.equal(p.data.boundary.length,3)
 p.edit(event('lng',String(ring[3].lng)))
 p.edit(event('lat',String(ring[3].lat)))
 p.appendManual()
 await p.save()
 assert.equal(p.data.version,1)
 p.clear();calls.at(-1).success({confirm:true})
 assert.equal(p.data.boundary.length,0)
 p.reload();calls.at(-1).success({confirm:true})
 await new Promise(r=>setImmediate(r))
 assert.equal(p.data.boundary.length,4)
 p.mode()
 p.edit(event('ml','700'))
 samples.forEach(tap)
 await p.test()
 assert.equal(p.data.result.flowLiters,1.4)
 assert.equal(p.data.result.visitId,'')
 p.submitTrack()
 calls.at(-1).success({confirm:true})
 await new Promise(r=>setImmediate(r))
 assert.equal(p.data.result.visit.status,'blocked')
 p.openVisit()
 assert.equal(calls.at(-1).url,visits.route+'?id='+p.data.result.visitId)
 session.login('buyer')
 await p.onShow()
 assert.equal(p.data.blocked,true)
 assert.deepEqual(p.data.boundary,[])
})
test('联网围栏首次保存省略版本，修改和试算按持有人带上版本及幂等键',async()=>{
 const ctx={mode:'backend',permissions:['plots.read','plots.write'],identity:{id:'i',role:'farmer'},account:{id:'a'}}
 const oldCurrent=session.current, oldRequest=api.request
 session.current=()=>ctx
 api.request=async (path,opts)=>{calls.push({path,opts});return null}
 try {
  assert.equal(await geo.read(ctx,'p/q'),null)
  assert.equal(calls[0].path,'/plots/p%2Fq/fence')
  await geo.save(ctx,'p',body,null,'initial')
  assert.equal('version' in calls.at(-1).opts,false)
  await geo.save(ctx,'p',body,1,'next')
  assert.deepEqual(calls.at(-1).opts,{version:1,key:'next',identity:'i',body,method:'PUT'})
  const payload={coordinateSystem:'GCJ-02',points:samples,deviceId:'D',eventId:'E',report:false}
  await geo.evaluate(ctx,'p',payload,2,'evaluate')
  assert.deepEqual(calls.at(-1),{path:'/plots/p/fence/evaluate',opts:{version:2,key:'evaluate',identity:'i',body:payload,method:'POST'}})
  assert.equal(store.size,0)
 }finally{session.current=oldCurrent;api.request=oldRequest}
})
