const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const api=require('../utils/connection'),session=require('../utils/session'),orders=require('../utils/origin-buy')
const role=(role='buyer',id=role,permissions=['records.read'])=>({mode:'backend',account:{id:'owner'},permissions,
  identity:{role,id,subjectId:id,centerId:'C',org:'收购点'}})
const form={orderNo:'葡萄-01',crop:'葡萄',variety:'巨峰',grade:'一等',date:'2025-06-02',time:'00:05',harvestDate:'2025-06-01',
  kg:'2.005',price:'9.87',provinceCode:'35'}
const batch={id:'b-1',version:1,orderNo:'葡萄-01',crop:'葡萄',variety:'巨峰',grade:'一等',receivedAt:'2025-06-01T16:05:00Z',
  harvestDate:'2025-06-01',netGrams:2005,unitPriceFenKg:987,amountFen:1979,status:'pending',buyerName:'收购点',
  provinceCode:'35',plotName:null,activityId:null}
const linked={...batch,status:'linked',version:2,plotName:'第一块葡萄园',activityId:'act1'}
const plots=[{id:'p1',name:linked.plotName,crop:batch.crop,privateData:'should-not-return'},{id:'p2',name:'另一块果园',crop:batch.crop}]
const pageOf=(items,page=1,hasNext=false)=>({items,page,hasNext,total:items.length,size:100})
const event=(key,value)=>({currentTarget:{dataset:{key}},detail:{value}})
const grant=p=>p.consent({detail:{value:['ok']}})
const nfc='XQ1-'+'a'.repeat(48),qr='XQQ1-'+'b'.repeat(48),prefix='https://work.nong.cloud/?view=store-tap#card='
const ndef={messages:[{type:Uint8Array.of(85).buffer,payload:Uint8Array.from([4,...Buffer.from((prefix+nfc).slice(8))]).buffer}]}
const draft={intake:linked,status:'draft',sellerName:'交售主体',origin:'福建省福安市',provinceCode:'35',missing:['备料项']}
const activity={id:'act1',operation:'产地交售',source:'service',plotName:linked.plotName,occurredAt:linked.receivedAt,note:'本批收购'}
const select=p=>p.choose(event(p.data.rows[0].id))
const posts=()=>requests.filter(r=>r.opts.method==='POST')
const page=async()=>{
  let spec
  global.Page=o=>{spec=o}
  const file=require.resolve('../pages/origin-buy/origin-buy.js')
  delete require.cache[file]
  require(file)
  const p={...spec,data:structuredClone(spec.data),setData(o){Object.assign(this.data,o)}}
  p.onLoad();await p.onShow();return p
}
const prepared=async()=>{const p=await page();select(p);grant(p);return p}
let ctx,urls,requests,handle,scans,tags,stops
test.beforeEach(()=>{
  ctx=role();urls=[];requests=[];scans=[];tags=[];stops=0
  session.current=()=>ctx
  handle=async url=>url==='/intakes'?batch:url.endsWith('/match')?{plots}:url.endsWith('/link')?linked:
    url.endsWith('/draft')?draft:url.endsWith('/activity')?activity:pageOf([batch,linked].slice(0,1))
  api.request=async(url,opts)=>{requests.push({url,opts});return handle(url,opts)}
  global.wx={redirectTo:o=>urls.push(o.url),navigateTo:o=>urls.push(o.url),switchTab:o=>urls.push(o.url),
    setNavigationBarTitle(){},scanCode:o=>scans.push(o),getNFCAdapter:()=>({startDiscovery(){},stopDiscovery(){stops++},
      onDiscovered(cb){tags.push(cb)},offDiscovered(){}})}
})
test('仅三类联网身份可见，未登录、其他角色及本地身份禁止，买方入口按当前主体校验',async()=>{
  orders.open.call({data:{context:ctx}})
  orders.open.call({data:{context:role('buyer','old')}})
  orders.open.call({data:{context:ctx,busy:true}})
  ctx=null;await page()
  assert.deepEqual(urls,[orders.route,'/pages/login/login?tab=originBuy'])
  for(ctx of [role('supplier'),role('center_admin'),role('team'),{...role(),mode:'demo'}]){
    const p=await page()
    assert.equal(p.data.stage,'blocked')
    await p.more();p.newBatch();p.tap();p.scan()
  }
  assert.equal(requests.length+tags.length+scans.length,0)
})
test('批次净重按克，精确金额四舍五入到分，留空和零价独立，日期按北京时区',()=>{
  const data=orders.payload(form)
  assert.deepEqual(data,{orderNo:batch.orderNo,crop:batch.crop,variety:batch.variety,grade:batch.grade,netGrams:2005,
    unitPriceFenKg:987,provinceCode:'35',harvestDate:'2025-06-01',receivedAt:'2025-06-01T16:05:00.000Z'})
  assert.equal(orders.estimate(form),'¥19.79')
  assert.equal(orders.display(batch,true).at,'2025-06-02 00:05')
  assert.equal(orders.estimate({kg:'0.005',price:'1'}),'¥0.01')
  assert.equal(orders.estimate({kg:'999999.999',price:'99999.99'}),'¥99999989900.00')
  assert.equal(orders.estimate({kg:'1',price:'0'}),'¥0.00')
  assert.equal(orders.estimate({kg:'1',price:''}),'未录价')
  const empty=orders.payload({...form,harvestDate:'',price:''})
  assert.equal(empty.harvestDate,null);assert.equal(empty.unitPriceFenKg,null)
  assert.throws(()=>orders.display({...batch,amountFen:0},true))
  for(const invalid of [{kg:'0'},{kg:'1.0015'},{kg:'1000000.001'},{price:'0.123'},{price:'100001'},
    {provinceCode:'99'},{orderNo:'本单 01'},{orderNo:nfc},{grade:qr},{crop:''},{variety:'https://x'},
    {harvestDate:'2025-06-03'},{date:'2025-02-31'},{time:'25:01'}])assert.throws(()=>orders.payload({...form,...invalid}))
})
test('登记前核对批次，双击只发一次，网络不明时保留原单和幂等键',async()=>{
  const p=await page()
  p.newBatch()
  for(const [k,v] of Object.entries(form))p.edit(event(k,v))
  p.province({detail:{code:['350000'],value:['福建省']}})
  p.prepare()
  assert.equal(p.data.stage,'verify')
  assert.equal(posts().length,0)
  handle=async()=>{throw Error('network')}
  await Promise.all([p.save(),p.save()])
  assert.equal(posts().length,1)
  assert.equal(p.data.frozen,true)
  p.change();assert.equal(p.data.stage,'verify')
  handle=async()=>batch
  await p.save()
  assert.equal(p.data.stage,'review')
  assert.deepEqual(posts()[0],posts()[1])
  assert.deepEqual(posts()[0].opts.body,orders.payload(form))
  assert.equal(posts()[0].url,'/intakes')
  assert.ok(posts()[0].opts.key)
})
test('为待关联批次自动读取新页，已交售批次不触发读卡，单据不可调换',async()=>{
  handle=async url=>url.includes('page=1&')?pageOf([{...linked,id:'other'}],1,true):pageOf([batch],2)
  const p=await page();assert.equal(requests.length,2)
  assert.equal(p.data.rows.length,1);assert.equal(p.data.rows[0].id,batch.id)
  p.filter(event('linked'));select(p);grant(p);p.scan();p.tap()
  assert.equal(p.data.stage,'history');assert.equal(scans.length+tags.length,0)
  p.choose(event(batch.id));assert.equal(p.data.detail.id,'other')
})
test('先同意再碰卡，匹配只返回地块，须二次选地确认，版本和身份均绑定原单',async()=>{
  const p=await page();select(p);p.tap();p.scan()
  assert.equal(tags.length+scans.length,0)
  grant(p);p.tap();p.scan()
  assert.equal(tags.length,1)
  const job=tags[0](ndef)
  await tags[0](ndef);await job
  assert.equal(stops,1)
  assert.equal(p.data.stage,'plots')
  assert.equal(p.data.plotId,'')
  assert.equal(posts().length,1)
  assert.equal(posts()[0].url,'/intakes/b-1/match')
  assert.deepEqual(posts()[0].opts.body,{cardToken:nfc,consent:true})
  assert.ok(!JSON.stringify({...p,expires:undefined}).includes(nfc))
  assert.doesNotMatch(JSON.stringify(p.data),/privateData|should-not-return/)
  p.choosePlot(event('not-authorized'));await p.link()
  assert.equal(posts().length,1)
  p.choosePlot(event('p1'));await Promise.all([p.link(),p.link()])
  assert.equal(posts().length,2)
  assert.equal(posts()[1].url,'/intakes/b-1/link')
  assert.deepEqual(posts()[1].opts.body,{cardToken:nfc,consent:true,plotId:'p1'})
  assert.ok(posts().every(({opts})=>opts.identity==='buyer'&&opts.version===1&&opts.key))
  assert.notEqual(posts()[0].opts.key,posts()[1].opts.key)
  assert.equal(p.data.stage,'history');assert.equal(p.data.confirmed,true)
  assert.equal(p.confirmPlot,null)
  await p.record();assert.equal(requests.at(-1).url,'/intakes/b-1/link')
  await p.draft();assert.equal(p.data.stage,'draft');assert.deepEqual(p.data.preview.missing,draft.missing)
  assert.deepEqual(requests.map(r=>r.url),['/intakes?page=1&size=100','/intakes/b-1/match','/intakes/b-1/link','/intakes/b-1/draft'])
})
test('扫码仅相机，错域名、误扫 NFC、未授权、相机取消及取消后重入不会关联',async()=>{
  for(const invalid of [prefix+nfc,prefix.replace('work','evil')+qr]){
    const p=await prepared();p.scan()
    const scanner=scans.at(-1)
    assert.equal(scanner.onlyFromCamera,true);assert.deepEqual(scanner.scanType,['qrCode'])
    await scanner.success({result:invalid});await scanner.success({result:qr})
    assert.equal(p.data.stage,'review')
  }
  const cancelled=await prepared();cancelled.scan()
  scans.at(-1).fail({errMsg:'scanCode:fail cancel'})
  await scans.at(-1).success({result:qr})
  assert.equal(posts().length,0)
  const p=await prepared();p.scan()
  await scans.at(-1).success({result:prefix+qr})
  assert.equal(p.data.stage,'plots');assert.equal(posts()[0].opts.body.cardToken,qr)
  assert.ok(!JSON.stringify({...p,expires:undefined}).includes(qr))
  p.cancel();p.choosePlot(event('p1'));await p.link()
  assert.equal(posts().length,1);assert.equal(p.confirmPlot,null)
})
test('地块为空、其他作物、重复地块或被撤授权不能关联',async()=>{
  const normal=handle
  for(const values of [[],[{...plots[0],crop:'茶'}],[plots[0],plots[0]]]){
    handle=normal
    const p=await prepared();p.scan();handle=async()=>({plots:values})
    await scans.at(-1).success({result:qr})
    assert.equal(p.data.stage,'review')
    assert.equal(p.confirmPlot,null)
    assert.equal(p.data.agreed,false)
  }
  assert.ok(posts().every(r=>r.url.endsWith('/match')))
})
test('换身份、取消、切后台和离开后丢弃读卡回调和已匹配地块，不可提交原单',async()=>{
  for(const stop of [p=>p.cancel(),p=>p.onHide(),p=>p.onUnload(),()=>{ctx=role('buyer','other')}]){
    ctx=role()
    let p=await prepared();p.tap()
    stop(p);await tags.at(-1)(ndef)
    ctx=role()
    p=await prepared();p.scan()
    await scans.at(-1).success({result:qr})
    p.choosePlot(event('p1'));stop(p)
    await p.link()
    assert.equal(p.confirmPlot,null)
  }
  assert.equal(posts().length,4)
  assert.ok(posts().every(r=>r.url.endsWith('/match')))
})
test('过期版本和不明写入结果必须刷新原单，重复回调不得二次关联',async()=>{
  const normal=handle
  for(const status of [409,503]){
    handle=normal
    const p=await prepared();p.scan()
    await scans.at(-1).success({result:qr})
    p.choosePlot(event('p1'))
    handle=async()=>{throw Object.assign(Error('unknown'),{status})}
    await p.link();await p.link()
    assert.equal(p.data.stage,'check');assert.equal(p.confirmPlot,null)
    assert.equal(p.data.confirmed,false)
  }
  assert.equal(posts().filter(r=>r.url.endsWith('/link')).length,2)
})
test('农户和合作社只看本主体已关联批次，按需查看一条农事和一品一码草稿',async()=>{
  const normal=handle
  handle=async url=>url.includes('?')?pageOf([linked]):normal(url)
  for(const roleName of ['farmer','cooperative']){
    ctx=role(roleName)
    const p=await page();p.newBatch()
    assert.equal(p.data.stage,'list')
    select(p);grant(p);p.scan();p.tap()
    await p.record();assert.equal(p.data.stage,'activity')
    assert.equal(p.data.activity.note,activity.note)
    p.back();await p.draft();assert.equal(p.data.stage,'draft')
    assert.equal(p.data.preview.sellerName,draft.sellerName)
    await assert.rejects(orders.create(ctx,orders.payload(form),'new-key'),/无权/)
    await assert.rejects(orders.match(ctx,orders.display(batch,true),qr,'matching',true),/无权/)
  }
  assert.equal(posts().length+scans.length+tags.length,0)
  assert.deepEqual(requests.map(r=>r.url),Array(2).fill(['/intakes?page=1&size=100','/intakes/b-1/activity','/intakes/b-1/draft']).flat())
  assert.throws(()=>orders.display(batch,false))
})
test('农事权限与单据校验，拒绝买方查农事、跨单草稿以及错配的农事记录',async()=>{
  const row=orders.display(linked,true)
  await assert.rejects(orders.activity(ctx,row),/仅交售方/)
  ctx=role('farmer','farmer',[]);await assert.rejects(orders.activity(ctx,row),/仅交售方/)
  assert.equal(requests.length,0)
  ctx=role('farmer')
  handle=async()=>({...activity,id:'another'})
  await assert.rejects(orders.activity(ctx,row),/不符/)
  handle=async()=>({...draft,intake:{...linked,id:'another'}})
  await assert.rejects(orders.draft(ctx,row))
  assert.equal(requests.length,2)
})
test('收购模块无付款、上报或农事全量查询；正式包和预览的入口及依赖齐备',()=>{
  const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8')
  assert.ok(require('../app.json').pages.includes(orders.route.slice(1)))
  for(const f of ['tools/production/index.wxml','tools/production/dashboard.wxml','pages/connected/connected.wxml']){
    assert.match(read(f),/role==='buyer'.*bindtap="openOrigin"/)
    assert.match(read(f),/role==='farmer'.*'cooperative'.*bindtap="openOrigin"/)
  }
  for(const f of ['tools/export-preview.cjs','tools/package-prototype.cjs','tools/package-production.cjs','preview/server.cjs'])assert.match(read(f),/origin-buy/)
  const pageSource=read('pages/origin-buy/origin-buy.wxml')+read('pages/origin-buy/origin-buy.js')+read('utils/origin-buy.js')
  assert.doesNotMatch(pageSource,/requestPayment|结算|付款|支付|setStorage|console\.|farm-activities|\/submit|\/report|\/payments/)
  assert.match(pageSource,/省级报送接口未启用/)
})
test('登录后首页和工作台按角色收窄服务目录，交售、农资及产地交付入口分别判权',()=>{
  const nav=require('../utils/services').navigation
  const names=ctx=>nav(ctx).serviceMenu.map(e=>e.id)
  assert.equal(names(null).length,7)
  const buyer=role('buyer','buyer',['trade.read','trade.buy'])
  assert.deepEqual(names(buyer),['standards'])
  assert.equal(nav(buyer).canDelivery,true)
  assert.equal(nav(buyer).canSupply,true)
  assert.equal(nav(buyer).canShowCard,false)
  assert.equal(nav(role('buyer')).canSupply,false)
  const store=role('supplier','shop',[])
  assert.equal(nav(store).canDelivery,false);assert.equal(nav(store).canSupply,false)
  assert.equal(nav(store).canShowCard,false)
  const farmer=role('farmer','F',['trade.read','stock.write','cards.read','plots.read','services.request'])
  assert.deepEqual(names(farmer),names(null))
  assert.equal(nav(farmer).canShowCard,true)
  assert.equal(nav(farmer).canSupply,true)
  assert.equal(nav(role('center_admin','C',['trade.manage'])).canDelivery,true)
  assert.deepEqual(names(role('team','T',['services.claim'])),['records','dispatch','standards'])
  for(const page of ['index','dashboard']){
    const view=fs.readFileSync(path.join(__dirname,'../tools/production/'+page+'.wxml'),'utf8')
    assert.match(view,/县域农事与产地交付服务商/)
    assert.match(view,/canDelivery.*bindtap="delivery"/)
    assert.match(view,/农资购买记录/)
  }
})
test('匹配期间离开页面时，滞后返回不提供地块，也不保留任何授权',async()=>{
  const p=await prepared();p.scan()
  let done
  handle=()=>new Promise(resolve=>{done=resolve})
  const pending=scans.at(-1).success({result:qr})
  p.onHide();done({plots});await pending
  assert.deepEqual(p.data.plots,[])
  assert.equal(p.confirmPlot,null)
  assert.equal(p.data.agreed,false)
  assert.equal(p.data.detail,null)
})
