// 门店库存与农资凭据独立于农产品交付和田间施用记录。
const api = require('./connection')
const session = require('./session')
const {stamp} = require('./field-visits')
const route = '/pages/input-sales/input-sales'
const tapRoute = '/pages/store-tap/store-tap'
const base = '/input-sales/'
const categories = ['肥料','农药','种子','农具','其他']
const limits = {name:80, spec:60, unit:12, barcode:64, batch:60, maker:100}
const cardPattern = /^XQ1-[0-9a-f]{48}$/
const qrPattern=/^XQQ1-[0-9a-f]{48}$/
const ori='https://work.nong.cloud/?view=store-tap#card='
function qrToken(value){
  check(typeof value==='string','无法识别卡背码。')
  const token=value.startsWith(ori)?value.slice(ori.length):value
  check(token.length===53 && qrPattern.test(token),'请扫描乡桥农事卡背面的专用二维码。')
  return token
}
const today = () => new Date(Date.now()+8*3600000).toISOString().slice(0,10)

function access(ctx) {
  const role = ctx && ctx.mode === 'backend' && ctx.identity && ctx.identity.role
  return {sell: role === 'supplier', read: ['supplier','farmer','cooperative'].includes(role)}
}
function scope(ctx) {
  if (!access(ctx).read) return ''
  const i=ctx.identity
  return JSON.stringify([ctx.account.id,i.id,i.role,i.subjectId,i.centerId])
}
function current(ctx) { return !!scope(ctx) && scope(session.current()) === scope(ctx) }
function check(ok,message) { if (!ok) throw new Error(message) }
function guard(ctx,seller) {
  check(current(ctx) && (!seller || access(ctx).sell), '当前身份已变化或无权办理，请返回工作台。')
}
function cents(value) {
  const s=String(value).trim()
  check(/^\d{1,14}(\.\d{1,2})?$/.test(s),'金额需为非负数，最多两位小数。')
  const [whole,frac='']=s.split('.')
  const n=Number(whole)*100+Number((frac+'00').slice(0,2))
  check(Number.isSafeInteger(n),'金额超出范围。')
  return n
}
function money(n) {
  check(Number.isSafeInteger(n) && n>=0,'金额超出范围。')
  return Math.floor(n/100)+'.'+('0'+n%100).slice(-2)
}
const amount=n=>n==null?'未提供':'¥'+money(n)
function count(value) {
  check(/^[1-9]\d{0,6}$/.test(String(value)) && Number(value)<=1000000, '数量须为 1 到 1000000 的整数。')
  return Number(value)
}
function inbound(form) {
  const result={}
  for(const key of Object.keys(limits)) {
    const v=String(form[key]||'').trim()
    check(v && v.length<=limits[key] && !/xqq?1-/i.test(v),'请核对商品名称、规格、单位、条码、批号和厂家。')
    result[key]=v
  }
  check(categories.includes(form.category),'请选择商品分类。')
  const n=form.price==null||String(form.price).trim()===''?null:cents(form.price)
  check(n===null||(n>0&&n<=100000000),'单价应为 0.01 至 1000000 元。')
  const expiresOn=form.expiresOn || ''
  if(expiresOn) {
    const d=new Date(expiresOn+'T00:00:00Z')
    check(/^\d{4}-\d{2}-\d{2}$/.test(expiresOn) && Number.isFinite(d.getTime()) &&
      d.toISOString().slice(0,10)===expiresOn && expiresOn>=today(),'请核对有效期，过期批次不可入库。')
  }
  return {...result,price:n===null?null:n/100,stock:count(form.stock),category:form.category,expiresOn,art:form.art||''}
}
function reason(row) {
  return row.expiresOn && row.expiresOn<today()?'已过期':row.stock>0?'':'已售罄'
}
function summarize(cart) {
  check(cart.length<=100,'一次最多登记 100 个批次。')
  let total=0,units=0,known=true
  const lines=cart.map(p=>{
    const quantity=count(p.quantity)
    units+=quantity
    const unitPriceFen=p.price==null?null:cents(p.price),amountFen=unitPriceFen===null?null:unitPriceFen*quantity
    if(amountFen===null)known=false
    else total+=amountFen
    check(total<=1000000000000,'总金额超出范围。')
    return {...p,quantity,unitPriceFen,amountFen,priceText:amount(unitPriceFen),subtotal:amount(amountFen),block:reason(p)}
  })
  return {lines,units,totalFen:known?total:null,totalText:amount(known?total:null)}
}
function capture(cart,key) {
  check(cart.length && cart.length<=100 && new Set(cart.map(p=>p.id)).size===cart.length,
    '请核对商品，单次可登记 1 到 100 个不同批次。')
  const {lines,totalFen}=summarize(cart)
  check(!lines.some(p=>p.block),'部分批次已过期或无库存，请重新选择。')
  return {orderNo:'WX-'+key,revision:1,status:'completed',completedAt:new Date().toISOString(),memberRef:'',
    grossFen:totalFen,returnedFen:0,netFen:totalFen,items:lines.map((p,i)=>({lineId:String(i+1),barcode:p.barcode,name:p.name,spec:p.spec,unit:p.unit,
      quantity:p.quantity,returnedQuantity:0,batch:p.batch,maker:p.maker,
      unitPriceFen:p.unitPriceFen,amountFen:p.amountFen,returnedFen:0}))}
}
const states={completed:'已完成',partially_returned:'部分退货',returned:'已退货',voided:'已作废'}
function tillReceipt(row,seller) {
  check(row && typeof row.linked==='boolean' && (seller || row.linked),'此凭据未关联当前主体。')
  check(row.shopId && row.orderNo && Object.prototype.hasOwnProperty.call(states,row.status) &&
    Number.isSafeInteger(row.revision) && row.revision>0 &&
    Array.isArray(row.items) && row.items.length,'请核对购货凭据格式。')
  const canLink=seller && !row.linked && ['completed','partially_returned'].includes(row.status)
  let retained=0
  const items=row.items.map((line,index)=>{
    const qty=line.quantity,returned=line.returnedQuantity
    check(Number.isSafeInteger(qty) && qty>0 && Number.isSafeInteger(returned) && returned>=0 && returned<=qty,
      '凭据数量有误，请联系门店。')
    const remaining=row.status==='voided'?0:qty-returned
    retained+=remaining
    return {productId:String(index),name:line.name,spec:line.spec||'',unit:line.unit||'',quantity:qty,
      returnedQuantity:returned,remaining,unitPrice:amount(line.unitPriceFen),subtotal:amount(line.amountFen),
      refund:amount(line.returnedFen),batch:line.batch||'',maker:line.maker||'',barcode:line.barcode||''}
  })
  // 仅允许展示以下字段。会员编码和卡标识不进入视图层。
  return {id:encodeURIComponent(row.shopId)+':'+encodeURIComponent(row.orderNo),number:row.orderNo,
    linked:row.linked,shopName:row.shopName,at:stamp(row.completedAt),revision:row.revision,
    gross:amount(row.grossFen),refund:amount(row.returnedFen),totalText:amount(row.netFen),
    status:states[row.status],voided:row.status==='voided',canLink:canLink && retained>0,items,retained}
}
async function link(ctx,row,cardToken,key) {
  guard(ctx,true)
  check(row && row.canLink && !row.linked && (cardPattern.test(cardToken)||qrPattern.test(cardToken)),'请重新核对凭据和农事卡。')
  const result=await api.request('/input-sync/link',{method:'POST',identity:ctx.identity.id,key,
    body:{orderNo:row.number,revision:row.revision,cardToken}})
  guard(ctx,true)
  check(result && result.linked===true,'未确认关联结果，请刷新后核对。')
}
async function synced(ctx,page,number='') {
  guard(ctx,false)
  let result
  check(!number||(/^[A-Za-z0-9._:/-]{1,80}$/.test(number)&&!/xqq?1-/i.test(number)),'请选择或输入有效的原单号。')
  const route=api.listPath('/input-sync/receipts',page,100)+(number?'&orderNo='+encodeURIComponent(number):'')
  try{
    result=await api.request(route,{identity:ctx.identity.id})
  }catch(e){
    guard(ctx,false)
    if(e.status===404||e.status===501)throw Error('当前环境尚未开放购货记录接口。')
    throw Error('暂时无法读取购货记录，请稍后刷新或联系服务中心。')
  }
  guard(ctx,false)
  const rows=api.pageRows(result)
  check(rows.every(r=>(!number||r.orderNo===number)&&(!access(ctx).sell||r.shopId===ctx.identity.subjectId)),
    '门店或原单号不一致，请重新核对。')
  check(result.page===page && (!result.hasNext || rows.length),'购货记录分页有变化，请刷新。')
  return {items:rows.map(row=>tillReceipt(row,access(ctx).sell)),total:result.total,hasNext:result.hasNext}
}
async function catalog(ctx,code) {
  guard(ctx,true)
  const barcode=String(code||'').trim()
  check(barcode && barcode.length<=64 && !/xqq?1-|[\x00-\x1F]/i.test(barcode),'请扫描正确的商品条形码。')
  const data=await api.request(base+'catalog?barcode='+encodeURIComponent(barcode),{identity:ctx.identity.id})
  guard(ctx,true)
  check(data && typeof data.found==='boolean','查询条码失败，请重新扫码。')
  if(!data.found)return null
  const row=data.product
  check(row && row.barcode===barcode && categories.includes(row.category) &&
    ['name','spec','unit','maker'].every(key=>typeof row[key]==='string' && row[key].trim()),'商品资料与条码不符，请联系供货方核对。')
  // 只有供货方或本店的商品资料可以复用，进货批号、数量和有效期须针对实物重新核对。
  return {barcode,name:row.name,category:row.category,spec:row.spec,unit:row.unit,
    maker:row.maker,price:row.price==null?'':money(cents(row.price))}
}
async function list(ctx,page) {
  guard(ctx,true)
  const result=await api.request(api.listPath(base+'products',page,100),{identity:ctx.identity.id})
  guard(ctx,true)
  const items=api.pageRows(result)
  check(result.page===page && (!result.hasNext || items.length),'列表分页发生变化，请刷新。')
  return {items,hasNext:result.hasNext,total:result.total}
}
async function inventory(ctx) {
  const rows=[], ids=new Set()
  for(let page=1;;page++) {
    const part=await list(ctx,page)
    for(const p of part.items) {
      check(p.id && !ids.has(p.id) && Number.isSafeInteger(p.stock) && p.stock>=0,
        '商品批次有变化，请刷新后重试。')
      rows.push({id:p.id,name:p.name,barcode:p.barcode,category:p.category,unit:p.unit,spec:p.spec,
        maker:p.maker,batch:p.batch,stock:p.stock,price:p.price,priceText:p.price==null?'未提供':amount(cents(p.price)),expiresOn:p.expiresOn||'',art:p.art||''})
      ids.add(p.id)
    }
    if(!part.hasNext) return rows
  }
}
async function write(ctx,kind,body,key) {
  guard(ctx,true)
  check(['products','capture'].includes(kind) && key,'缺少业务标识。')
  const result=await api.request(kind==='products'?base+kind:'/input-sync/receipts',{method:'POST',body,key,identity:ctx.identity.id})
  guard(ctx,true)
  return result
}
// 微信返回单条记录或记录集合。仅接受一个消息中的一条记录，不拼接多个标识。
function ndefToken(messages) {
  const invalid='请使用已写入乡桥标识的单张农事卡。'
  check(Array.isArray(messages) && messages.length===1 && messages[0],invalid)
  const message=messages[0]
  const records=Array.isArray(message)?message:message.records===undefined?[message]:message.records
  check(Array.isArray(records) && records.length===1 && records[0],invalid)
  if(message.records!==undefined)check(message.type===undefined && message.payload===undefined,invalid)
  const record=records[0]
  check(record.records===undefined && (record.tnf===undefined || record.tnf===1),invalid)
  const type=new Uint8Array(record.type), bytes=new Uint8Array(record.payload)
  check(type.length===1 && bytes.length>1,invalid)
  const chars=from=>String.fromCharCode.apply(null,bytes.subarray(from))
  let token
  if(type[0]===85){
    // U: 0 表示完整网址，4 表示省略 https://。逐字节比对，不跳转或请求卡内网址。
    check(bytes[0]===0 || bytes[0]===4,invalid)
    const prefix=bytes[0]===4?ori.slice(8):ori
    check(bytes.length===1+prefix.length+52,invalid)
    const address=chars(1)
    check(address.startsWith(prefix),invalid)
    token=address.slice(prefix.length)
  }else{
    // T: 兼容旧卡 UTF-8 文本。跳过语言标记，仅解析其后固定长度的卡片标识。
    check(type[0]===84 && (bytes[0]&0xc0)===0,invalid)
    const from=1+(bytes[0]&0x3f)
    check(bytes.length===from+52,invalid)
    const language=String.fromCharCode.apply(null,bytes.subarray(1,from))
    check(!language || /^[a-zA-Z]{1,8}(-[a-zA-Z0-9]{1,8})*$/.test(language),invalid)
    token=chars(from)
  }
  check(cardPattern.test(token),invalid)
  return token
}
// 同一读取会话最多交付一次 NFC 标识。取消与超时均解绑专属监听器。
function createReader(finish) {
  let active=false, adapter, timer
  function stop(){
    if(!active)return
    active=false
    clearTimeout(timer)
    if(!adapter)return
    try{adapter.offDiscovered(onTag)}catch(e){}
    try{adapter.stopDiscovery({})}catch(e){}
  }
  function end(message,tag){
    if(!active)return
    stop()
    return finish(message,tag)
  }
  function onTag(event){
    if(!active)return
    let token
    try{token=ndefToken(event.messages)}
    catch(e){return end('未读到单张有效的乡桥农事卡，请移开其他卡片后重试。')}
    return end('',token)
  }
  function fail(){return end('请确认手机和微信支持 NFC，并已在系统设置中开启。')}
  function start(){
    if(active)return
    active=true
    try{
      adapter=wx.getNFCAdapter()
      timer=setTimeout(()=>end('感应超时，请将农事卡贴近手机背面后重试。'),30000)
      adapter.onDiscovered(onTag)
      adapter.startDiscovery({fail})
    }catch(e){fail()}
  }
  return {start,stop}
}
function openTap(){
  if(!this.data.busy && current(this.data.context) && access(this.data.context).sell)wx.navigateTo({url:tapRoute})
}
module.exports={route,qrToken,tapRoute,openTap,createReader,categories,limits,today,access,scope,current,count,reason,cents,money,
  inbound,summarize,capture,tillReceipt,synced,link,catalog,inventory,write,ndefToken,cardPattern}
