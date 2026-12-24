const test=require('node:test'), assert=require('node:assert/strict')
const delivery=require('../utils/delivery')
const session=require('../utils/session')
const api=require('../utils/connection')
const store=new Map(), calls=[]
global.wx={getStorageSync:k=>store.get(k)??'',setStorageSync:(k,v)=>store.set(k,v),removeStorageSync:k=>store.delete(k),getStorageInfoSync:()=>({keys:[...store.keys()]}),
 navigateTo:o=>calls.push(o),redirectTo:o=>calls.push(o),switchTab:o=>calls.push(o),setNavigationBarTitle(){},showModal:o=>calls.push(o)}
test.beforeEach(()=>{store.clear();calls.length=0})
function page(){
 let def
 global.Page=o=>{def=o}
 const script=require.resolve('../pages/delivery/delivery')
 delete require.cache[script];require(script);delete global.Page
 return {...def,data:structuredClone(def.data),setData(update){Object.assign(this.data,update)}}
}
const event=(dataset,value)=>({currentTarget:{dataset},detail:{value}})
test('交付入口未登录重定向，身份变化后旧确认框失效，供货方和买方可执行动作分开',async()=>{
 const p=page()
 p.onLoad();await p.onShow()
 assert.equal(calls.at(-1).url,'/pages/login/login?tab=delivery')
 session.login('farmer-team')
 await p.onShow()
 const row=p.data.rows.find(r=>r.status==='reserved')
 assert.ok(row.availableActions.includes('seller-confirm'))
 p.select(event({id:row.id}))
 p.begin(event({action:'seller-confirm'}))
 for(const [key,value] of [['packingSpec','5 kg/箱'],['packageCount','2'],['note','已备货']])p.edit(event({key},value))
 p.submit()
 session.login('buyer')
 calls.at(-1).success({confirm:true})
 assert.equal(p.data.denied,true)
 await p.onShow()
 assert.deepEqual(p.data.rows.find(r=>r.id===row.id).availableActions,['cancel'])
 const received=p.data.rows.find(r=>r.status==='dispatched')
 p.select(event({id:received.id}))
 p.begin(event({action:'accept'}))
 p.edit(event({key:'receivedKg'},'9.76'))
 p.edit(event({key:'note'},'到货少重'))
 p.begin(event({action:'dispute'}))
 assert.equal(p.data.view,'dispute')
 assert.deepEqual([p.data.form.receivedKg,p.data.form.note],['9.76','到货少重'])
 assert.equal(p.data.difference,'少收 0.24 kg')
})
test('演示跨身份交付从采收分级到下单、备货、发运、验收，取消释放库存',async()=>{
 let seller=session.login('farmer-team')
 const plot=(await delivery.list(seller,'plots'))[0]
 const body=delivery.payload('batch',{plotId:plot.id,grade:'一级',quantityKg:'30.125',price:'11.55'})
 assert.equal(body.unitPriceFenKg,1155)
 const batch=await delivery.write(seller,'batch',null,body)
 let buyer=session.login('buyer')
 const reserve=delivery.payload('reserve',{quantityKg:'10'},batch)
 const created=await delivery.write(buyer,'reserve',batch,reserve)
 await assert.rejects(delivery.write(buyer,'reserve',batch,reserve),{status:409})
 seller=session.login('farmer-team')
 const order=(await delivery.list(seller,'orders')).find(r=>r.id===created.id)
 const ready=await delivery.write(seller,'seller-confirm',order,{note:'装箱',packingSpec:'5 kg',packageCount:2})
 assert.equal(ready.status,'seller_confirmed')
 const sent=await delivery.write(seller,'dispatch',ready,{note:'交接',carrier:'自提',trackingNo:'XQ-101'})
 await assert.rejects(delivery.write(seller,'accept',sent,{receivedKg:10,note:'签收'}),/无权/)
 buyer=session.login('buyer')
 const current=(await delivery.list(buyer,'orders')).find(r=>r.id===created.id)
 assert.throws(()=>delivery.payload('accept',{receivedKg:'9.9',note:'少收'},current),/异常/)
 const accepted=await delivery.write(buyer,'accept',current,delivery.payload('accept',{receivedKg:'10',note:'签收'},current))
 assert.equal(accepted.history.length,3)
 const latest=(await delivery.list(buyer,'batches')).find(r=>r.id===batch.id)
 assert.deepEqual([latest.availableKg,latest.soldKg,latest.reservedKg],[20.125,10,0])
 const second=await delivery.write(buyer,'reserve',latest,reserve)
 const open=(await delivery.list(buyer,'orders')).find(r=>r.id===second.id)
 await delivery.write(buyer,'cancel',open,{note:'取消'})
 assert.equal((await delivery.list(buyer,'batches')).find(r=>r.id===batch.id).availableKg,20.125)
})
test('联网交付按服务端可用动作、身份和版本提交，管理员不能代签',async()=>{
 const ctx={mode:'backend',identity:{id:'buyer'},account:{id:'a'},permissions:['trade.read','trade.buy']}
 const oldCurrent=session.current,oldRequest=api.request
 session.current=()=>ctx
 api.request=async (path,opts)=>{calls.push({path,opts});return []}
 try{
  const body={note:'短重',receivedKg:9.76},row={id:'d/1',version:4,availableActions:['dispute']}
  await delivery.write(ctx,'dispute',row,body,'example-key')
  assert.deepEqual(calls[0],{path:'/deliveries/d%2F1/dispute',opts:{identity:'buyer',method:'POST',version:4,key:'example-key',body}})
  ctx.permissions=['trade.manage']
  await assert.rejects(delivery.write(ctx,'dispute',row,body,'example-key'),/无权/)
 }finally{session.current=oldCurrent;api.request=oldRequest}
})

test('读取交付单期间退到后台，返回时可重新读取并忽略旧请求',async()=>{
 session.login('buyer')
 const oldList=delivery.list
 let resolve
 try{
  delivery.list=()=>new Promise(r=>{resolve=r})
  const p=page()
  p.onLoad()
  const pending=p.onShow()
  assert.ok(p.data.busy)
  p.onHide()
  delivery.list=oldList
  await p.onShow()
  const ids=p.data.rows.map(row=>row.id)
  assert.ok(ids.length>0)
  resolve([])
  await pending
  assert.deepEqual(p.data.rows.map(row=>row.id),ids)
  assert.equal(p.data.busy,false)
 }finally{delivery.list=oldList}
})
test('联网待收款逐页应用服务端筛选，详情、刷新不逐单读取，返回全部恢复普通查询',async()=>{
 const ctx={mode:'backend',account:{id:'u'},identity:{id:'i'},permissions:['trade.read','stock.write']}
 const old=[api.request,session.current]
 const urls=[]
 session.current=()=>ctx
 const row=id=>({id,batchId:'batch',product:'葡萄',status:'accepted',availableActions:[],grade:'特级',quantityKg:10})
 api.request=async(path,opts)=>{
  urls.push(path)
  assert.equal(opts.identity,'i')
  if(path==='/deliveries?page=1&size=100')return [row('a'),row('b'),row('paid')]
  const number=path.includes('page=1')?1:2
  return {items:[row(number===1?'a':'b')],total:2,page:number,size:100,hasNext:number===1}
 }
 try{
  const p=page()
  p.onLoad({focus:'receivables'})
  await p.onShow()
  assert.deepEqual(p.data.rows.map(r=>r.id),['a','b'])
  const due=['/deliveries?page=1&size=100&outstanding=true','/deliveries?page=2&size=100&outstanding=true']
  assert.deepEqual(urls,due)
  p.select(event({id:'a'}))
  assert.deepEqual(urls,due)
  await p.back()
  await p.refreshPage()
  assert.deepEqual(urls,[...due,...due,...due])
  assert.equal(p.data.showReceivables,true)
  await p.allOrders()
  assert.equal(p.data.showReceivables,false)
  assert.equal(p.data.rows.length,3)
  assert.equal(urls.at(-1),'/deliveries?page=1&size=100')
  ctx.permissions=['trade.read','trade.buy']
  await assert.rejects(delivery.list(ctx,'orders',true),/仅供货方/)
 }finally{[api.request,session.current]=old}
})
