// 产地收购和交售共用一张凭据。读卡只匹配本批作物的地块。
const api=require('./connection')
const session=require('./session')
const cards=require('./input-sales')
const route='/pages/origin-buy/origin-buy'
const path='/intakes'
const activeRoles=['buyer','farmer','cooperative']
const limits={orderNo:80,crop:80,variety:80,grade:40}
const provinces=/^(1[1-5]|2[1-3]|3[1-7]|4[1-6]|5[0-4]|6[1-5])$/
const message='收购单信息不完整，请刷新后重试。'
const check=(ok,text=message)=>{if(!ok)throw new Error(text)}
function access(ctx){
  const role=ctx&&ctx.mode==='backend'&&ctx.identity&&ctx.identity.role
  return {read:activeRoles.includes(role),buyer:role==='buyer'}
}
function scope(ctx){
  if(!access(ctx).read||!ctx.account||!ctx.account.id||!ctx.identity.id||
      !ctx.identity.subjectId||!ctx.identity.centerId)return ''
  const i=ctx.identity
  return JSON.stringify([ctx.account.id,i.id,i.role,i.subjectId,i.centerId])
}
function current(ctx){return !!scope(ctx)&&scope(ctx)===scope(session.current())}
function guard(ctx,buyer=false){
  check(current(ctx)&&(!buyer||access(ctx).buyer),'当前身份已变更或无权办理，请回工作台核对。')
}
function open(){
  if(!this.data.busy&&current(this.data.context))wx.navigateTo({url:route})
}
function beijing(date=Date.now()){
  const value=new Date(date).getTime()
  check(Number.isFinite(value),'请核对收购时间。')
  const iso=new Date(value+8*3600000).toISOString()
  return {date:iso.slice(0,10),time:iso.slice(11,16)}
}
function blank(){
  const now=beijing()
  return {orderNo:'',crop:'',variety:'',grade:'',kg:'',price:'',date:now.date,time:now.time,
    harvestDate:'',provinceCode:'35',provinceName:'福建省'}
}
function validDate(date){
  const time=new Date(date+'T00:00:00Z')
  return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(time.getTime())&&time.toISOString().slice(0,10)===date
}
function quantity(kg){
  const s=String(kg||'').trim()
  check(/^\d{1,7}(\.\d{1,3})?$/.test(s),'请按公斤填写净重，最多保留三位小数。')
  const [whole,digits='']=s.split('.')
  const grams=Number(whole)*1000+Number((digits+'000').slice(0,3))
  check(grams>0&&grams<=1000000000,'净重应在 0.001 至 1000000 公斤之间。')
  return grams
}
function price(value){
  if(value==null||String(value).trim()==='')return null
  const n=cards.cents(value)
  check(n<=10000000,'单价不能超过每公斤 100000 元。')
  return n
}
// 先拆分整数公斤和克余量，避免大数乘积超出安全整数范围。
function amount(grams,unit){
  return unit==null?null:Math.floor(grams/1000)*unit+Math.floor(((grams%1000)*unit+500)/1000)
}
const currency=n=>n==null?'未录价':'¥'+cards.money(n)
function estimate(form){
  try{return currency(amount(quantity(form.kg),price(form.price)))}catch(e){return '待核对'}
}
function payload(form){
  const fields={}
  for(const key of Object.keys(limits)){
    const text=String(form[key]||'').trim()
    check(text&&text.length<=limits[key]&&!/xqq?1-|[\x00-\x1f]/i.test(text),'请填写正确的收购批号、作物、品种和等级。')
    check(!text.includes('://'),'请勿填写链接。')
    if(key==='orderNo')check(/^[\u3400-\u9fffA-Za-z0-9._:/-]+$/.test(text),'请核对收购批号，不能含空格。')
    fields[key]=text
  }
  check(validDate(form.date)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(form.time),'请核对收购日期与时间。')
  const when=new Date(form.date+'T'+form.time+':00+08:00')
  check(Number.isFinite(when.getTime())&&when.getTime()<=Date.now(),'请核对收购时间，不可晚于当前时间。')
  const harvestDate=form.harvestDate||null
  check(!harvestDate||(validDate(harvestDate)&&harvestDate<=form.date),'采收日不可晚于收购日。')
  check(provinces.test(form.provinceCode),'请选择产地所在省份。')
  return {...fields,netGrams:quantity(form.kg),unitPriceFenKg:price(form.price),
    receivedAt:when.toISOString(),harvestDate,provinceCode:form.provinceCode}
}
function display(row,buyer){
  check(row&&typeof row.id==='string'&&row.id&&Number.isSafeInteger(row.version)&&row.version>0)
  check(row.status==='linked'||(buyer&&row.status==='pending'),'当前身份不能查看此收购单。')
  check(Object.keys(limits).every(k=>typeof row[k]==='string'&&row[k].trim()&&!/xqq?1-/i.test(row[k])))
  check(Number.isSafeInteger(row.netGrams)&&row.netGrams>0&&row.netGrams<=1000000000)
  check(row.unitPriceFenKg==null||Number.isSafeInteger(row.unitPriceFenKg)&&row.unitPriceFenKg>=0&&row.unitPriceFenKg<=10000000)
  check((row.amountFen==null?null:row.amountFen)===amount(row.netGrams,row.unitPriceFenKg))
  const at=beijing(row.receivedAt), linked=row.status==='linked'
  check(row.receivedAt&&provinces.test(row.provinceCode)&&(!linked||row.plotName&&row.activityId))
  return {id:row.id,version:row.version,status:row.status,linked,orderNo:row.orderNo,crop:row.crop,
    grade:row.grade,variety:row.variety,kg:String(row.netGrams/1000),price:currency(row.unitPriceFenKg),
    total:currency(row.amountFen),harvest:row.harvestDate||'',at:at.date+' '+at.time,
    buyerName:row.buyerName||'',provinceCode:row.provinceCode,plotName:linked?row.plotName||'':'',
    activityId:linked?row.activityId||'':''}
}
function line(row){
  check(row&&row.id)
  return path+'/'+encodeURIComponent(row.id)
}
async function request(ctx,endpoint,options={},buyer=false){
  guard(ctx,buyer)
  const result=await api.request(endpoint,{...options,identity:ctx.identity.id})
  guard(ctx,buyer)
  return result
}
async function list(ctx,page=1){
  const result=await request(ctx,api.listPath(path,page,100))
  const rows=api.pageRows(result)
  check(result.page===page&&(!result.hasNext||rows.length))
  return {items:rows.map(r=>display(r,access(ctx).buyer)),more:result.hasNext}
}
async function create(ctx,body,key){
  check(key)
  const result=await request(ctx,path,{method:'POST',body,key},true)
  check(result&&result.orderNo===body.orderNo&&result.status==='pending')
  return display(result,true)
}
async function match(ctx,row,token,key,consent){
  check(row&&!row.linked&&row.status==='pending'&&consent===true&&key,'请核对批次，并取得交售人同意。')
  check(typeof token==='string'&&(cards.cardPattern.test(token)||cards.qrToken(token)===token),'未识别到有效农事卡。')
  const result=await request(ctx,line(row)+'/match',{method:'POST',body:{cardToken:token,consent:true},
    key,version:row.version},true)
  check(result&&Array.isArray(result.plots))
  const ids=new Set()
  const plots=result.plots.map(plot=>{
    check(plot&&plot.id&&plot.name&&plot.crop===row.crop&&!ids.has(plot.id),'地块与本批作物不符，请重新核对。')
    ids.add(plot.id)
    return {id:plot.id,name:plot.name,crop:plot.crop}
  })
  // 卡标识仅在本次核对的闭包中短暂保留，不进页面数据、路由或本地存储。
  let used=false
  async function confirm(plotId){
    check(!used&&ids.has(plotId),'请选择本次匹配的地块。')
    used=true
    const result=await request(ctx,line(row)+'/link',{method:'POST',key:api.key(),version:row.version,
      body:{cardToken:token,consent:true,plotId}},true)
    check(result&&result.id===row.id&&result.orderNo===row.orderNo&&result.status==='linked')
    return display(result,true)
  }
  return {plots,confirm}
}
async function draft(ctx,row){
  check(row&&row.linked,'请先确认交售地块。')
  const result=await request(ctx,line(row)+'/draft')
  check(result&&result.status==='draft'&&Array.isArray(result.missing))
  const intake=display(result.intake,access(ctx).buyer)
  check(intake.id===row.id&&intake.orderNo===row.orderNo&&intake.linked&&intake.version===row.version)
  check(result.provinceCode===intake.provinceCode)
  return {intake,origin:result.origin||'',sellerName:result.sellerName||'',provinceCode:result.provinceCode,
    missing:result.missing.map(v=>String(v))}
}
async function activity(ctx,row){
  guard(ctx)
  check(!access(ctx).buyer&&(ctx.permissions||[]).includes('records.read')&&row&&row.linked&&row.activityId,
    '仅交售方可查看自己的农事记录。')
  const event=await request(ctx,line(row)+'/activity')
  check(event&&event.id===row.activityId&&event.plotName===row.plotName&&
    event.operation==='产地交售'&&event.source==='service','农事记录与该批交售不符，请重新核对。')
  const at=beijing(event.occurredAt)
  return {at:at.date+' '+at.time,plotName:event.plotName,operation:event.operation,note:event.note||''}
}
module.exports={route,activity,access,current,open,limits,beijing,blank,payload,estimate,display,list,create,match,draft}
