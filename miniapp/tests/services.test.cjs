const test=require('node:test')
const assert=require('node:assert/strict')
const api=require('../utils/connection')
const session=require('../utils/session')
const service=require('../utils/services')
const store=new Map(),calls=[]
global.wx={
 getStorageSync:key=>store.get(key)??'',setStorageSync:(k,v)=>store.set(k,v),removeStorageSync:k=>store.delete(k),
 getStorageInfoSync:()=>({keys:[...store.keys()]}),setNavigationBarTitle(){},showModal:r=>calls.push(r),
 navigateTo:r=>calls.push(r),redirectTo:r=>calls.push(r),switchTab:r=>calls.push(r)
}
function page(name='services'){
 let def;global.Page=o=>{def=o}
 const file=require.resolve('../pages/'+name+'/'+name)
 delete require.cache[file];require(file);delete global.Page
 return {...def,data:structuredClone(def.data),setData(patch){Object.assign(this.data,patch)}}
}
const event=id=>({currentTarget:{dataset:{id}}})
const form={product:'葡萄',grade:'一级',price:'7.50',quantityKg:'1.253',days:7,contact:''}
test.beforeEach(()=>{store.clear();calls.length=0})
test('首页、工作台、独立目录共用七项服务，供销在独立分组',async()=>{
 const list=page()
 list.onLoad({});await list.onShow()
 assert.equal(list.data.directory,true)
 assert.equal(calls.length,0)
 const names=['农事记录','农事记录卡','农服嘀嘀','云农场','农产品状态一览图','农业生产要素一览图','农事作业标准']
 for(const p of [list,page('index'),page('workspace'),page('connected')])assert.deepEqual(p.data.serviceMenu.map(x=>x.title),names)
 for(const entry of list.data.serviceMenu)list.openService(event(entry.id))
 assert.deepEqual(calls.map(x=>x.url),['/pages/visits/visits','/pages/cards/cards',...['dispatch','farm','crops','factors','standards'].map(v=>'/pages/services/services?view='+v)])
 page('index').openService(event('supply'))
 assert.equal(calls.at(-1).url,'/pages/services/services?view=supply')
})
test('公众号六条服务子路径登录后只返回白名单入口，不接受串入的对象参数',async()=>{
 for(const view of ['farm','dispatch','factors','crops','standards','supply']){
  store.clear()
  const p=page();p.onLoad({view,id:'other'});await p.onShow()
  assert.equal(calls.at(-1).url,'/pages/login/login?tab=service-'+view)
  const login=page('login')
  login.onLoad({tab:'service-'+view})
  login.acknowledge({detail:{value:['demo']}})
  login.enter()
  assert.equal(calls.at(-1).url,'/pages/services/services?view='+view)
  const returned=page();returned.onLoad({view});await returned.onShow()
  assert.equal(returned.data.error,'');returned.onUnload()
 }
 for(const view of ['__proto__','https://x','farm&view=other']){
  const p=page();p.onLoad({view});await p.onShow()
  assert.ok(p.data.denied)
 }
 session.login('buyer')
 const p=page();p.onLoad({view:'factors'});await p.onShow()
 assert.ok(p.data.denied);assert.deepEqual(p.data.plots,[])
})
test('作业核对项只存本机当前身份，换身份不能清除旧身份的核对结果',async()=>{
 const farmer=session.login('farmer-team')
 const p=page();p.onLoad({view:'standards'});await p.onShow()
 p.tick(event('1'));assert.equal(p.data.done,1)
 p.reset()
 const other=session.switchIdentity(farmer.account.identities[1].id)
 calls.at(-1).success({confirm:true})
 assert.ok(p.data.denied)
 assert.equal(service.checks(other).done,0)
 const again=session.switchIdentity(farmer.identity.id)
 assert.equal(service.checks(again).done,1)
})
test('一览图分母仅为当前筛选出的授权地块，设备未登记时不造数据',async()=>{
 session.login('farmer-team')
 const p=page();p.onLoad({view:'factors'});await p.onShow()
 assert.equal(p.data.plots.length,5)
 p.search({detail:{value:'01'}})
 assert.equal(p.data.chart[0].count,1)
 await p.devices(event(p.data.plots[0].id))
 assert.deepEqual(p.data.trackers,[])
 assert.deepEqual(service.chart([],'crops'),[])
 assert.deepEqual(service.chart([{crop:'桃'},{crop:'桃'},{crop:'葡萄'}],'crops').map(y=>y.width),[66.7,33.3])
})
test('供销共享按身份决定供应和求购，跨身份可见，只有发布者可下架，失效行隐藏联系方式',async()=>{
 const ctx=session.login('farmer-team')
 const original=service.payload(ctx,form)
 assert.equal(original.contact,null)
 assert.equal(original.unitPriceFenKg,750)
 const body=service.payload(ctx,{...form,contact:'xqdemo@local'})
 assert.equal(body.kind,'supply')
 const row=await service.write(ctx,null,body,'example-id')
 await service.write(ctx,null,body,'example-id')
 const buyer=session.login('buyer')
 assert.equal(service.payload(buyer,form).kind,'demand')
 const shared=await service.listings(buyer,'supply',1)
 assert.equal(shared.total,1)
 assert.equal(shared.rows[0].mine,false)
 assert.equal(service.listing(shared.rows[0]).contact,'xqdemo@local')
 await assert.rejects(service.write(buyer,shared.rows[0],{},'another-key'),/无权/)
 assert.equal(service.listing({...row,expiresAt:new Date(0).toISOString()}).contact,null)
 const same=session.login('farmer-team')
 const mine=await service.listings(same,'mine',1)
 await service.write(same,mine.rows[0],{},'withdraw-key')
 assert.equal((await service.listings(same,'all',1)).total,0)
 const withdrawn=(await service.listings(same,'mine',1)).rows[0]
 assert.equal(withdrawn.contact,null)
 assert.equal(withdrawn.status,'withdrawn')
})
test('数量单价、个人信息和日期限制在提交前核对',()=>{
 const ctx=session.login('farmer-team')
 for(const invalid of [{quantityKg:'0'},{quantityKg:'0.1234'},{quantityKg:'1000001'},{price:'3.333'},{days:0},{days:91},{grade:'地址详情'},{contact:'<script>'},{contact:'x'.repeat(81)}]){
  assert.throws(()=>service.payload(ctx,{...form,...invalid}))
 }
 assert.equal(service.payload(ctx,{...form,price:''}).unitPriceFenKg,null)
})
test('联网供销分页与下架传当前身份、版本和幂等，待办缺项与零值不展示，读取失败不假定清零',async()=>{
 const ctx={mode:'backend',account:{id:'a'},identity:{id:'i',role:'buyer'},permissions:['trade.read','trade.buy']}
 const orig=[api.context,session.current,api.request]
 api.context=session.current=()=>ctx
 const p=page('connected');p.setData({context:ctx})
 api.request=async(path,opts)=>{calls.push({path,opts});if(path==='/work-summary')return {delivery:2,disputes:0};return []}
 try{
  await service.listings(ctx,'mine',2)
  assert.equal(calls.at(-1).path,'/supply-listings?page=2&size=20&mine=true')
  await service.write(ctx,{id:'a/b',version:3,availableActions:['withdraw']},{},'key-a')
  assert.deepEqual(calls.at(-1),{path:'/supply-listings/a%2Fb/withdraw',opts:{identity:'i',method:'POST',body:{},version:3,key:'key-a'}})
  await service.workSummary(p,ctx,()=>true)
  assert.deepEqual(p.data.workItems,[{id:'delivery',title:'交付待办',count:2}])
  p.openWork(event('delivery'))
  assert.equal(calls.at(-1).url,'/pages/delivery/delivery?focus=todo')
  api.request=async()=>{throw new Error('Unavailable')}
  await service.workSummary(p,ctx,()=>true)
  assert.deepEqual(p.data.workItems,[])
  assert.match(p.data.workError,/无法读取/)
  assert.throws(()=>service.workRows({records:null}))
  assert.deepEqual(service.workRows({}),[])
 }finally{[api.context,session.current,api.request]=orig}
})
