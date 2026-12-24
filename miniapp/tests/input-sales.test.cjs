const test=require('node:test'), assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const path=require('node:path')
const session=require('../utils/session')
const api=require('../utils/connection')
const sales=require('../utils/input-sales')
const product={id:'a',barcode:'00123',name:'农用工具',category:'农具',spec:'12 cm',unit:'把',price:0.1,stock:4,
  maker:'供货方甲',batch:'T1',expiresOn:'2099-12-31'}
const second={...product,id:'b',batch:'T2',price:0.2}
const receipt={shopId:'supplier',shopName:'农资站',orderNo:'A1',revision:2,status:'completed',linked:true,memberRef:'must-be-hidden',
  completedAt:'2026-12-25T00:00:00Z',grossFen:30,netFen:30,returnedFen:0,
  items:[{...product,lineId:'1',quantity:3,returnedQuantity:0,unitPriceFen:10,amountFen:30,returnedFen:0}]}
const pageOf=(items,page=1,hasNext=false)=>({items,total:items.length,page,size:100,hasNext})
const role=(role,id=role)=>({mode:'backend',account:{id:'A'},identity:{role,id,centerId:'C',subjectId:id,org:'门店'}})
const key=(key,diff=1)=>({currentTarget:{dataset:{key,diff}}})
const input=(key_,value)=>({...key(key_),detail:{value}})
const card='XQ1-'+'a'.repeat(48)
const tag=text=>({type:Uint8Array.of(84).buffer,payload:Uint8Array.from([2,101,110,...Buffer.from(text)]).buffer})
function page(){
  let def
  global.Page=d=>{def=d}
  const file=require.resolve('../pages/input-sales/input-sales.js')
  delete require.cache[file]
  require(file)
  const page={...def,data:structuredClone(def.data),setData(values){Object.assign(this.data,values)}}
  page.onLoad()
  return page
}
let ctx,requests,modal,scanner,urls,respond
test.beforeEach(()=>{
  ctx=role('supplier');requests=[];modal=null;scanner=null;urls=[]
  session.current=()=>ctx
  respond=async url=>url.startsWith('/input-sales/products?')?pageOf([product]):pageOf([receipt])
  api.request=async (url,opts)=>{requests.push({url,opts});return respond(url,opts)}
  global.wx={setNavigationBarTitle(){},switchTab:o=>urls.push(o.url),redirectTo:o=>urls.push(o.url),
    showModal:o=>{modal=o},scanCode:o=>{scanner=o}}
})
test('未登录走白名单登录，其他身份禁止看库存、写单或读取凭据',async()=>{
  const p=page()
  ctx=null;p.onShow()
  assert.deepEqual(urls,['/pages/login/login?tab=inputSales'])
  for(const roleName of ['buyer','team','center_admin','family']){
    ctx=role(roleName);await p.onShow()
    assert.equal(p.data.denied,true)
    await assert.rejects(sales.synced(ctx,1),/无权/)
    await assert.rejects(sales.write(ctx,'capture',{},'new-key-1'),/无权/)
  }
  assert.equal(requests.length,0)
})
test('种植户和合作社只查关联凭据，门店私有字段不展示',async()=>{
  for(const roleName of ['farmer','cooperative']){
    ctx=role(roleName)
    const p=page();await p.onShow()
    assert.equal(p.data.view,'history')
    assert.equal(p.data.orders.length,1)
    p.receipt(key(p.data.orders[0].id))
    assert.equal(p.data.detail.canLink,false)
    assert.doesNotMatch(JSON.stringify(p.data),/memberRef|must-be-hidden/)
    assert.equal(p.data.detail.totalText,'¥0.30')
    await p.switchView('stock')
    await assert.rejects(sales.catalog(ctx,product.barcode),/无权/)
    await assert.rejects(sales.inventory(ctx),/无权/)
    await assert.rejects(sales.write(ctx,'capture',{},'new-key-1'),/无权/)
  }
  assert.throws(()=>sales.tillReceipt({...receipt,linked:false},false),/未关联/)
  assert.deepEqual(requests.map(r=>r.url),Array(2).fill('/input-sync/receipts?page=1&size=100'))
})
test('库存扫描跨页查同码多批，不自动选批或出售过期商品',async()=>{
  respond=async url=>url.includes('/receipts?')?pageOf([]):url.includes('page=1&')?pageOf([product],1,true):pageOf([second,{...product,id:'expired',barcode:'expired',expiresOn:'1999-01-01'}],2)
  const p=page();await p.onShow();await p.switchView('sell')
  assert.equal(p.data.catalogCount,3)
  p.scan()
  assert.equal(scanner.onlyFromCamera,true)
  scanner.success({result:'00123'})
  assert.equal(p.data.matches,2)
  assert.match(p.data.info,/多个批次/)
  assert.equal(p.data.units,0)
  p.step(key('b'));p.step(key('a'))
  assert.equal(p.data.totalText,'¥0.30')
  p.step(key('a',-1));assert.equal(p.data.totalText,'¥0.20')
  p.update('expired',1)
  assert.equal(p.data.units,1)
  assert.ok(requests.every(r=>r.opts.identity===ctx.identity.id))
})
test('扫码入库由门店货盘补全商品，重复扫码仅增加件数，旧批次和效期不可继承',async()=>{
  respond=async url=>url.includes('/receipts?')?pageOf([]):url.includes('/catalog?')?{found:true,product}:url.endsWith('/products')?product:pageOf([product])
  const p=page();await p.onShow();p.tab(key('inbound'))
  await scanner.success({result:'00123'})
  assert.equal(requests.at(-1).url,'/input-sales/catalog?barcode=00123')
  assert.equal(p.data.product.name,product.name)
  assert.equal(p.data.product.price,'0.10')
  assert.equal(p.data.product.stock,'1')
  assert.equal(p.data.product.batch,'')
  assert.equal(p.data.product.expiresOn,'')
  assert.equal(p.data.product.id,undefined)
  p.scan();await scanner.success({result:'00123'})
  assert.equal(p.data.product.stock,'2')
  p.scan();await scanner.success({result:'ABC'})
  assert.equal(p.data.product.barcode,'00123')
  assert.match(p.data.error,/登记当前商品/)
  p.edit(input('batch','新批次'));p.edit(input('expiresOn','2099-12-01'));p.submit()
  assert.equal(modal,null)
  p.checkBatch({detail:{value:['verified']}})
  p.submit()
  assert.match(modal.content,/新批次/)
  await modal.success({confirm:true})
  const writes=requests.filter(r=>r.opts.method==='POST')
  assert.equal(writes.length,1)
  assert.deepEqual([writes[0].opts.body.stock,writes[0].opts.body.batch,writes[0].opts.body.price],[2,'新批次',0.1])
  assert.equal(p.data.view,'stock')
  assert.match(p.data.info,/已入库/)
})
test('未知条码需首次登记，网络失败不退化为未知档案，条码入参正确编码',async()=>{
  const p=page();await p.onShow();p.inbound(key('new'))
  respond=async()=>{throw Error('断网')}
  await p.lookup('00+1&2',false)
  assert.equal(requests.at(-1).url,'/input-sales/catalog?barcode=00%2B1%262')
  assert.equal(p.data.product.barcode,'')
  assert.equal(p.data.error,'断网')
  respond=async()=>({found:false})
  await p.lookup('00+1&2',false)
  assert.equal(p.data.product.barcode,'00+1&2')
  assert.equal(p.data.product.name,'')
  p.submit()
  assert.equal(modal,null)
  assert.match(p.data.error,/商品名称/)
  await assert.rejects(sales.catalog(ctx,card),/条形码/)
  assert.equal(requests.length,3)
})
test('有效期、数量和金额校验。缺少单价显示未提供，不伪造零元',()=>{
  const item={...product,quantity:3}
  assert.equal(sales.inbound(product).price,0.1)
  for(const invalid of ['2026-02-29','1999-09-09','invalid'])assert.throws(()=>sales.inbound({...product,expiresOn:invalid}),/有效期/)
  for(const invalid of [0,-1,'1.1','01',1000001])assert.throws(()=>sales.inbound({...product,stock:invalid}),/整数/)
  for(const invalid of [0.001,-1,'1e10',0,1000001])assert.throws(()=>sales.inbound({...product,price:invalid}),/单价|金额/)
  assert.throws(()=>sales.capture([item,item],'K'),/批次/)
  assert.throws(()=>sales.capture([{...item,expiresOn:'2020-01-01'}],'K'),/过期/)
  assert.equal(sales.capture([item],'K').netFen,30)
  assert.equal(sales.capture([{...item,price:null}],'K').grossFen,null)
  assert.equal(sales.inbound({...product,price:''}).price,null)
  assert.equal(sales.summarize([{...item,price:null}]).totalText,'未提供')
})
test('部分退货按原单读取折后金额，整退、作废和已关联不提供碰卡操作',()=>{
  const part={...receipt,status:'partially_returned',linked:false,returnedFen:8,grossFen:24,netFen:16,
    items:[{...receipt.items[0],amountFen:24,returnedQuantity:1,returnedFen:8}]}
  const row=sales.tillReceipt(part,true)
  assert.equal(row.items[0].unitPrice,'¥0.10')
  assert.equal(row.items[0].subtotal,'¥0.24')
  assert.equal(row.totalText,'¥0.16')
  assert.equal(row.canLink,true)
  assert.equal(row.retained,2)
  assert.equal(sales.tillReceipt({...part,netFen:null},true).totalText,'未提供')
  for(const status of ['returned','voided'])assert.equal(sales.tillReceipt({...part,status},true).canLink,false)
  assert.equal(sales.tillReceipt(receipt,true).canLink,false)
})
test('按完整单号查询，接口未开通时不假装没有数据；拒绝其他门店凭据',async()=>{
  const p=page()
  respond=async()=>{throw Object.assign(Error('missing'),{status:404})}
  await p.onShow()
  assert.match(p.data.error,/尚未开放/)
  p.typeNumber({detail:{value:'AB/C'}})
  respond=async()=>pageOf([{...receipt,orderNo:'AB/C'}])
  await p.queryOrders()
  assert.equal(requests.at(-1).url,'/input-sync/receipts?page=1&size=100&orderNo=AB%2FC')
  assert.equal(p.data.orders[0].number,'AB/C')
  respond=async()=>pageOf([{...receipt,shopId:'elsewhere'}])
  await p.allOrders()
  assert.equal(p.data.orders.length,0)
  assert.match(p.data.error,/不一致/)
  await assert.rejects(sales.synced(ctx,1,card),/原单号/)
})
test('扫码补录网络中断重试原单，金额以分保存，不发起付款请求或扣库存',async()=>{
  const p=page();await p.onShow();await p.switchView('sell')
  p.scan();scanner.success({result:'00123'});p.step(key('a'));p.step(key('a'))
  assert.equal(p.data.units,3)
  p.checkout()
  let attempts=0
  respond=async (url,opts)=>{
    if(++attempts===1)throw Error('timeout')
    return {...receipt,...opts.body,linked:false}
  }
  p.submit();await modal.success({confirm:true})
  assert.equal(p.data.uncertain,true)
  p.back();p.update('a',1)
  assert.equal(p.data.view,'checkout')
  await p.retry()
  const [one,two]=requests.filter(r=>r.opts.method==='POST')
  assert.equal(one.opts.key,two.opts.key)
  assert.equal(one.opts.body.orderNo,two.opts.body.orderNo)
  assert.equal(one.opts.body.netFen,30)
  assert.equal(one.opts.body.items[0].unitPriceFen,10)
  assert.equal(one.opts.body.items[0].amountFen,30)
  assert.equal(one.url,'/input-sync/receipts')
  assert.doesNotMatch(JSON.stringify(one.opts.body),/payment|cardToken/)
  assert.equal(p.data.view,'receipt')
  assert.equal(p.data.units,0)
  assert.equal(p.data.detail.totalText,'¥0.30')
  assert.equal(p.pending,null)
  assert.ok(requests.every(r=>r.url.startsWith('/input-sync/receipts')||r.url.startsWith('/input-sales/products?')))
})
function adapter(){
  const status={stopped:0,started:0}
  wx.getNFCAdapter=()=>({onDiscovered(fn){status.found=fn},offDiscovered(){},
    startDiscovery(){status.started++},stopDiscovery(){status.stopped++}})
  return status
}
async function unlinkedPage(){
  respond=async()=>pageOf([{...receipt,linked:false}, {...receipt,orderNo:'A2',linked:false}])
  const p=page()
  await p.onShow()
  p.receipt(key(p.data.orders[0].id))
  return p
}
test('征得同意后只对选中凭据碰卡，重复发现仅一次关联，前端不缓存卡标识',async()=>{
  const state=adapter(),p=await unlinkedPage()
  p.readCard()
  assert.equal(state.started,0)
  assert.match(modal.content,/A1/)
  modal.success({confirm:false})
  assert.equal(state.started,0)
  p.readCard();modal.success({confirm:true})
  assert.equal(p.data.reading,true)
  respond=async url=>url.endsWith('/link')?{linked:true}:pageOf([receipt])
  const result=state.found({messages:[tag(card)]})
  await state.found({messages:[tag(card)]})
  await result
  assert.equal(state.stopped,1)
  assert.equal(p.data.reading,false)
  const post=requests.filter(x=>x.opts.method==='POST')
  assert.equal(post.length,1)
  assert.equal(post[0].url,'/input-sync/link')
  assert.deepEqual(post[0].opts.body,{orderNo:'A1',revision:2,cardToken:card})
  assert.equal(post[0].opts.identity,'supplier')
  assert.ok(post[0].opts.key)
  assert.equal(p.data.view,'history')
  assert.equal(p.data.orders[0].linked,true)
  assert.ok(!JSON.stringify(p).includes(card))
})
test('拒绝 UID、错标类型、双卡和无效 NDEF；取消、切页、身份变化后不关联',async()=>{
  assert.equal(sales.ndefToken([{records:[tag(card)]}]),card)
  for(const invalid of [[],[tag('uid')],[tag(card),tag(card)],[{...tag(card),type:Uint8Array.of(85).buffer}]])assert.throws(()=>sales.ndefToken(invalid))
  for(const stop of [p=>p.onHide(), p=>p.stopReading(),p=>p.back(),p=>{ctx=role('farmer')}]){
    ctx=role('supplier')
    const state=adapter(),p=await unlinkedPage()
    p.readCard();modal.success({confirm:true})
    await stop(p);await state.found({messages:[tag(card)]})
    assert.equal(state.stopped,1)
    assert.equal(p.data.reading,false)
    assert.ok(!requests.some(r=>r.opts.method==='POST'))
  }
})
test('关联遇原单版本冲突须重新核对，不重放读卡',async()=>{
  const state=adapter(),p=await unlinkedPage()
  p.readCard();modal.success({confirm:true})
  respond=async url=>{
    if(url.endsWith('/link'))throw Object.assign(Error('conflict'),{status:409})
    return pageOf([{...receipt,revision:3,status:'voided',linked:false}])
  }
  await state.found({messages:[tag(card)]})
  assert.equal(p.data.view,'history')
  assert.match(p.data.info,/重新核对/)
  assert.equal(p.data.orders[0].canLink,false)
})
test('点确认前切换主体、异步查询返回前切换主体都不沿用旧店数据',async()=>{
  const p=page();await p.onShow();await p.switchView('sell');p.step(key('a'));p.checkout()
  p.submit();ctx=role('supplier','another')
  await modal.success({confirm:true})
  assert.equal(p.data.denied,true)
  assert.equal(p.data.units,0)
  assert.equal(requests.length,2)
  await p.onShow()
  p.inbound(key('new'))
  respond=async()=>{ctx=role('farmer');return {found:true,product}}
  await p.lookup('00123',false)
  assert.equal(p.data.denied,true)
  assert.equal(p.data.product.barcode,'')
  assert.equal(p.data.products.length,0)
})
test('原生路由和微信登录入口齐全，农资端无付款控件',()=>{
  assert.ok(require('../app.json').pages.includes(sales.route.slice(1)))
  for(const f of ['tools/production/dashboard.wxml','tools/production/index.wxml','pages/connected/connected.wxml']){
    assert.match(readFileSync(path.join(__dirname,'..',f),'utf8'),/bindtap="openSales"/)
  }
  assert.match(readFileSync(path.join(__dirname,'../tools/production/login.js'),'utf8'),/inputSales:/)
  const view=readFileSync(path.join(__dirname,'../pages/input-sales/input-sales.wxml'),'utf8')
  assert.doesNotMatch(view,/付款|支付|结算|结账|payment|memberRef/)
  assert.match(view,/单价/)
  assert.match(view,/合计/)
})
