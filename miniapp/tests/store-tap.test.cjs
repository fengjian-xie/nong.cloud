const test=require('node:test'),assert=require('node:assert/strict')
const {readFileSync}=require('node:fs'),path=require('node:path')
const api=require('../utils/connection'),session=require('../utils/session'),store=require('../utils/input-sales')
const role=(role='supplier',shop='store')=>({mode:'backend',account:{id:'acct'},
  identity:{role,id:'identity',subjectId:shop,centerId:'C',org:'乡桥农资站'}})
const original={shopId:'store',shopName:'乡桥农资站',orderNo:'A/1',revision:2,linked:false,memberRef:'private-member',
  status:'completed',grossFen:30,returnedFen:0,netFen:30,completedAt:'2026-12-24T18:00:00Z',
  items:[{name:'育苗盘',lineId:'1',spec:'72孔',unit:'张',quantity:3,returnedQuantity:0,unitPriceFen:10,amountFen:30,returnedFen:0}]}
const pageOf=(items,page=1,hasNext=false)=>({items,total:items.length,page,size:100,hasNext})
const nfc='XQ1-'+'0'.repeat(48),qr='XQQ1-'+'a'.repeat(48),base='https://work.nong.cloud/?view=store-tap#card='
const validTag={messages:[{records:[{type:Uint8Array.of(84).buffer,payload:Uint8Array.from([2,101,110,...Buffer.from(nfc)]).buffer}]}]}
const optIn=p=>p.consent({detail:{value:['consent']}})
const choose=(p,i=0)=>p.choose({currentTarget:{dataset:{id:p.data.rows[i].id}}})
const posts=()=>requests.filter(r=>r.opts.method==='POST')
const component=()=>{
  let definition
  global.Page=o=>{definition=o}
  const file=require.resolve('../pages/store-tap/store-tap.js')
  delete require.cache[file]
  require(file)
  const p={...definition,data:structuredClone(definition.data),setData(patch){Object.assign(this.data,patch)}}
  p.onLoad()
  return p
}
const review=async()=>{const p=component();await p.onShow();choose(p);optIn(p);return p}
let requests,ctx,urls,respond,readers,scanners
test.beforeEach(()=>{
  requests=[];urls=[];readers=[];scanners=[];ctx=role()
  session.current=()=>ctx
  respond=async (url,opts)=>opts.method==='POST'?{linked:true}:pageOf([original])
  api.request=async(url,opts)=>{requests.push({url,opts});return respond(url,opts)}
  global.wx={navigateTo:o=>urls.push(o.url),redirectTo:o=>urls.push(o.url),switchTab:o=>urls.push(o.url),
    scanCode:o=>scanners.push(o),
    getNFCAdapter(){
      const reader={starts:0,stops:0,offs:0,
        startDiscovery(o){this.starts++;this.options=o},stopDiscovery(){this.stops++},
        onDiscovered(cb){this.found=cb},offDiscovered(cb){assert.equal(this.found,cb);this.offs++}}
      readers.push(reader)
      return reader
    }}
})
test('门店专页注册并可从微信生产首页和工作台进入，无修改价格、收款或写入库存操作',()=>{
  assert.ok(require('../app.json').pages.includes(store.tapRoute.slice(1)))
  const source=file=>readFileSync(path.resolve(__dirname,'..',file),'utf8')
  for(const name of ['tools/production/dashboard.wxml','tools/production/index.wxml','pages/connected/connected.wxml']){
    assert.match(source(name),/context.identity.role==='supplier'.*bindtap="openTap"/)
  }
  assert.match(source('tools/production/login.js'),/storeTap:/)
  const markup=source('pages/store-tap/store-tap.wxml')
  assert.match(markup,/开始感应/)
  assert.match(markup,/扫卡背码/)
  assert.doesNotMatch(markup,/付款|支付|结算|结账|payment|memberRef|cardToken/)
  assert.doesNotMatch(source('pages/store-tap/store-tap.js'),/requestPayment|store\.write|setStorage|console\./)
  store.openTap.call({data:{context:ctx}})
  store.openTap.call({data:{context:ctx,busy:true}})
  store.openTap.call({data:{context:role('supplier','other')}})
  for(const name of ['farmer','cooperative','center_admin']){ctx=role(name);store.openTap.call({data:{context:ctx}})}
  assert.deepEqual(urls,[store.tapRoute])
})
test('未登录引导登录，非门店或本机身份不拉取凭据和调用传感器',async()=>{
  const p=component()
  ctx=null;p.onShow()
  assert.deepEqual(urls,['/pages/login/login?tab=storeTap'])
  for(ctx of [role('farmer'),role('cooperative'),role('center_admin'),{...role(),mode:'demo'}]){
    await p.onShow();await p.start();await p.scan()
    assert.equal(p.data.stage,'blocked')
  }
  assert.equal(requests.length+readers.length+scanners.length,0)
})
test('待关联列表跨页跳过已归户、全退和作废小票，只展示本店商品、时间及金额',async()=>{
  respond=async url=>url.includes('page=1&')?pageOf([{...original,linked:true},{...original,orderNo:'B',status:'voided'},
    {...original,orderNo:'C',status:'returned'}],1,true):pageOf([{...original,orderNo:'D',status:'partially_returned',
    items:[{...original.items[0],returnedQuantity:1,returnedFen:10}],netFen:20,returnedFen:10}],2)
  const p=component();await p.onShow()
  assert.equal(requests.length,2)
  assert.equal(p.data.rows.length,1)
  const row=p.data.rows[0]
  assert.equal(row.number,'D')
  assert.match(row.at,/^2026-12-/)
  assert.match(row.contents,/育苗盘 × 3/)
  assert.equal(row.total,'¥0.20')
  choose(p)
  assert.equal(p.data.detail.items[0].refund,'¥0.10')
  assert.doesNotMatch(JSON.stringify(p.data),/memberRef|private-member/)
  respond=async()=>pageOf([{...original,shopId:'other'}])
  await p.all()
  assert.equal(p.data.rows.length,0)
  assert.match(p.data.notice,/门店或原单号/)
})
test('原单号精确查询，误将卡片凭据粘贴至查单栏不会向查询接口发送',async()=>{
  const p=component();await p.onShow()
  for(const value of [qr,nfc,base+qr]){
    p.edit({detail:{value}});await p.search()
    assert.equal(requests.length,1)
    assert.match(p.data.notice,/有效的原单号/)
    assert.ok(!JSON.stringify(p).includes(value))
  }
  p.edit({detail:{value:' A/1 '}});await p.search()
  assert.equal(requests.at(-1).url,'/input-sync/receipts?page=1&size=100&orderNo=A%2F1')
})
test('未同意不启动，锁定明确选择的第二张小票，重复点击和回调仅写入一次',async()=>{
  respond=async url=>url.includes('orderNo=')?pageOf([original]):url.endsWith('/link')?{linked:true}:pageOf([{...original,orderNo:'B'},original])
  const p=component();await p.onShow();choose(p,1)
  await p.start();await p.scan()
  assert.equal(readers.length+scanners.length,0)
  assert.match(p.data.notice,/同意/)
  optIn(p);await Promise.all([p.start(),p.start(),p.scan()])
  assert.equal(p.data.stage,'reading')
  assert.equal(readers.length,1)
  assert.equal(scanners.length,0)
  const reader=readers[0]
  choose(p,0)
  const first=reader.found(validTag)
  assert.equal(p.data.stage,'linking')
  await reader.found(validTag);await p.start();await first
  assert.equal(p.data.stage,'success')
  assert.equal(reader.offs,1);assert.equal(reader.stops,1)
  assert.equal(posts().length,1)
  const {url,opts}=posts()[0]
  assert.equal(url,'/input-sync/link');assert.equal(opts.identity,'identity');assert.ok(opts.key)
  assert.deepEqual(opts.body,{orderNo:'A/1',revision:2,cardToken:nfc})
  assert.ok(!JSON.stringify(p).includes(nfc))
})
test('读卡前复核门店、版本、原单金额及状态，变化后禁止启动 NFC 和相机',async()=>{
  for(const change of [{linked:true},{status:'voided'},{status:'returned'},{revision:3},{netFen:40}]){
    respond=async()=>pageOf([original])
    const p=await review()
    respond=async()=>pageOf([{...original,...change}])
    await p.scan();await p.start();await p.retry()
    assert.equal(p.data.stage,'failed');assert.equal(p.data.refreshOnly,true)
    assert.equal(p.data.agreed,false)
  }
  assert.equal(readers.length+scanners.length+posts().length,0)
})
test('取消预检、读卡、切到后台、离开页面和换身份均丢弃迟到的回调',async()=>{
  const old=await review()
  const checking=old.start();old.cancel();await checking
  assert.equal(readers.length,0)
  assert.equal(old.data.agreed,false)
  for(const stop of [p=>p.cancel(),p=>p.onHide(),p=>p.onUnload(),()=>{ctx=role('supplier','other')}]){
    ctx=role()
    const p=await review()
    await p.start()
    const reader=readers.at(-1)
    stop(p)
    await reader.found(validTag)
    assert.equal(reader.stops,1)
    assert.equal(posts().length,0)
  }
})
test('不支持 NFC 或标签不符时可重试，也可返回核对改扫卡背码',async()=>{
  const p=await review()
  await p.start();readers[0].options.fail({})
  assert.equal(p.data.stage,'failed')
  assert.match(p.data.notice,/NFC/)
  await p.retry();readers[1].found({messages:[]})
  assert.equal(p.data.stage,'failed')
  p.cancel();optIn(p);await p.scan()
  assert.equal(scanners.length,1)
  assert.equal(posts().length,0)
})
test('卡背码只允许严格的印刷地址或独立文本，拒绝 NFC 值、变体网址和非法字符',()=>{
  for(const payload of [base+qr,qr])assert.equal(store.qrToken(payload),qr)
  for(const bad of [undefined,null,nfc,base+nfc,base+qr+'\n',' '+qr,qr.toUpperCase(),qr.slice(0,-1),qr+'0',
      base.replace('https','http')+qr,base.replace('work.','')+qr,base.replace('cloud','cloud.evil')+qr,
      base.replace('cloud','cloud@evil.org')+qr,base.replace('/?','/a/?')+qr,base.replace('view=','v=')+qr,
      base.replace('#','&extra=1#')+qr,base.replace('#card=','#')+qr,base+qr+'&next=1',base+encodeURIComponent('#')+qr]){
    assert.throws(()=>store.qrToken(bad))
  }
})
test('扫卡背码仅相机摄取二维码，错误来源拒绝，再扫有效码只提交一次同一关联接口',async()=>{
  for(const payload of [base+qr,qr]){
    const p=await review()
    await p.scan()
    const first=scanners.at(-1)
    assert.equal(first.onlyFromCamera,true)
    assert.deepEqual(first.scanType,['qrCode'])
    const count=posts().length
    await first.success({result:base.replace('cloud','cloud.evil')+qr})
    assert.equal(p.data.stage,'failed')
    assert.equal(posts().length,count)
    await p.retry()
    const second=scanners.at(-1)
    await first.success({result:payload})
    assert.equal(posts().length,count)
    const done=second.success({result:payload})
    await second.success({result:payload});await done
    assert.equal(p.data.stage,'success')
    assert.equal(posts().length,count+1)
    assert.equal(posts().at(-1).url,'/input-sync/link')
    assert.deepEqual(posts().at(-1).opts.body,{orderNo:'A/1',revision:2,cardToken:qr})
    assert.ok(!JSON.stringify(p).includes(qr))
  }
  assert.equal(readers.length,0)
})
test('相机取消、页面取消、切页和身份变更均不接受迟到的二维码结果',async()=>{
  for(const stop of [(_,scanner)=>scanner.fail({errMsg:'scanCode:fail cancel'}),p=>p.cancel(),p=>p.onHide(),p=>p.onUnload(),()=>{ctx=role('farmer')}]){
    ctx=role()
    const p=await review();await p.scan()
    const scanner=scanners.at(-1)
    stop(p,scanner)
    await scanner.success({result:qr})
    assert.equal(posts().length,0)
    if(p.data.stage==='review')assert.equal(p.data.agreed,false)
  }
})
test('冲突和网络结果不明必须重新查单，不将未确认结果报为成功',async()=>{
  for(const status of [409,503,null]){
    respond=async(url,opts)=>{if(opts.method==='POST')throw Object.assign(Error('未确认'),{status});return pageOf([original])}
    const p=await review();await p.scan();const scanner=scanners.at(-1)
    await scanner.success({result:qr})
    assert.equal(p.data.stage,'failed')
    assert.equal(p.data.refreshOnly,true)
    await p.retry();assert.equal(scanners.at(-1),scanner)
    assert.ok(!JSON.stringify(p).includes(qr))
  }
})

const record=(kind,bytes)=>({type:Uint8Array.of(kind).buffer,payload:Uint8Array.from(bytes).buffer})
const uri=(prefix,address)=>record(85,[prefix,...Buffer.from(address)])
const oldText=validTag.messages[0].records[0]
const full=uri(0,base+nfc),compressed=uri(4,base.slice(8)+nfc)
test('兼容单条新卡 U 完整或压缩编码和旧卡 T 文本，微信记录及封装均可读取',()=>{
  for(const entry of [oldText,full,compressed,{...full,tnf:1}]){
    for(const event of [[entry],[[entry]],[{records:[entry]}]]){
      assert.equal(store.ndefToken(event),nfc)
    }
  }
})
test('拒绝多条混合、错误域名、混淆路径、卡背码、类型混淆和非法 NDEF 记录',()=>{
  const wrong=[
    uri(4,base+nfc),uri(0,base.slice(8)+nfc),uri(2,base.slice(8)+nfc),uri(0,nfc),
    uri(0,base+qr),uri(4,base.slice(8)+qr),uri(0,base+nfc+'\n'),uri(0,base+nfc.slice(0,-1)+'G'),
    uri(0,base.replace('work','evil')+nfc),uri(4,base.slice(8).replace('work','evil')+nfc),
    uri(0,base.replace('work','WORK')+nfc),uri(0,base.replace('cloud','cloud@evil.org')+nfc),
    uri(0,base.replace('https','http')+nfc),uri(0,base.replace('/?','/a/?')+nfc),
    uri(0,base.replace('view=','task=')+nfc),uri(0,base.replace('#card=','#code=')+nfc),
    uri(0,base.replace('store-tap','store%2dtap')+nfc),uri(0,base+nfc+'#extra'),
    {...full,tnf:2},{...full,type:oldText.type},{...oldText,type:full.type},
    record(84,[2,101,110,...Buffer.from(qr)]),record(84,[2,101,110,...Buffer.from(base+nfc)]),
    record(84,[2,0,0,...Buffer.from(nfc)]),record(84,[130,101,110,...Buffer.from(nfc)])]
  for(const r of wrong)assert.throws(()=>store.ndefToken([r]))
  for(const messages of [[full,compressed],[full,full],[oldText,full],[wrong[0],oldText],
    [{records:[full,wrong[0]]}],[{records:[oldText]},{records:[full]}],[[oldText,compressed]],
    [{...full,records:[oldText]}],[{records:[{...oldText,records:[full]}]}],[{records:[]},full]]){
    assert.throws(()=>store.ndefToken(messages))
  }
})
test('新卡 U 仅向已选门店原单提交 NFC 值，不打开卡内网址，不保存标识',async()=>{
  for(const r of [full,compressed]){
    const p=await review();await p.start()
    const reader=readers.at(-1),count=posts().length
    await reader.found({messages:[r]})
    assert.equal(p.data.stage,'success')
    assert.equal(reader.stops,1)
    assert.equal(posts().length,count+1)
    assert.equal(posts().at(-1).url,'/input-sync/link')
    assert.deepEqual(posts().at(-1).opts.body,{orderNo:'A/1',revision:2,cardToken:nfc})
    assert.equal(urls.length,0)
    assert.ok(!JSON.stringify(p).includes(nfc))
  }
  const count=posts().length
  for(const messages of [[full,oldText],[uri(0,base+qr)],[uri(0,base.replace('work','evil')+nfc)]]){
    const p=await review();await p.start()
    await readers.at(-1).found({messages})
    assert.equal(p.data.stage,'failed')
    assert.equal(posts().length,count)
  }
})
