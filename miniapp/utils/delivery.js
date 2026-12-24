const api=require('./connection')
const session=require('./session')
const {scope,stamp}=require('./field-visits')
const route='/pages/delivery/delivery'
const statuses={reserved:'待备货',seller_confirmed:'待发运',dispatched:'待签收',accepted:'已签收',disputed:'有异常',cancelled:'已取消'}
const actions={'seller-confirm':'确认备货',dispatch:'登记发运',accept:'确认签收',dispute:'反馈异常',cancel:'取消交付'}
const next={'seller-confirm':'seller_confirmed',dispatch:'dispatched',accept:'accepted',dispute:'disputed',cancel:'cancelled'}
const allowed=(ctx,permission)=>!!ctx&&(ctx.permissions||[]).includes(permission)
function access(ctx){
 if(ctx&&ctx.mode==='demo')return require('./delivery-demo').access(ctx)
 const admin=allowed(ctx,'trade.manage')
 return {read:admin||allowed(ctx,'trade.read'),sell:!admin&&allowed(ctx,'stock.write'),buy:!admin&&allowed(ctx,'trade.buy'),admin}
}
function guard(ctx){
 if(!ctx||scope(ctx)!==scope(session.current())||!access(ctx).read)throw new Error('请切换至有产地交付权限的身份。')
}
async function list(ctx,kind,outstanding=false){
 guard(ctx)
 const perms=access(ctx)
 if(outstanding&&(kind!=='orders'||ctx.mode!=='backend'||!(perms.sell||perms.admin)))throw new Error('仅供货方和监管身份可查看待收款交付单。')
 if(kind==='plots'&&!perms.sell)throw new Error('仅供货方可以选择采收地块。')
 if(ctx.mode==='demo')return require('./delivery-demo').list(ctx,kind)
 const paths={orders:'/deliveries',batches:'/stock-batches',plots:'/plots'}
 const rows=[]
 for(let page=1;;page++){
  const path=api.listPath(paths[kind],page,100)+(outstanding?'&outstanding=true':'')
  const result=await api.request(path,{identity:ctx.identity.id})
  guard(ctx)
  const items=api.pageRows(result)
  rows.push(...items)
  if(!result.hasNext)break
  if(result.page!==page||!items.length)throw new Error('分页信息有误，请刷新。')
 }
 return kind==='plots'?rows.filter(p=>p.status==='verified'):rows
}
async function write(ctx,kind,row,body,key){
 guard(ctx)
 const perms=access(ctx)
 if(kind==='batch'&&!perms.sell || kind==='reserve'&&!perms.buy)throw new Error('当前身份无权创建。')
 if(kind!=='batch'&&kind!=='reserve'){
  if(perms.admin||!Object.prototype.hasOwnProperty.call(actions,kind)||!(row.availableActions||[]).includes(kind))throw new Error('当前身份无权执行该操作，请刷新交付状态。')
 }
 if(ctx.mode==='demo')return require('./delivery-demo').write(ctx,kind,row,body)
 const path=kind==='batch'?'/stock-batches':kind==='reserve'?'/trade-orders':'/deliveries/'+encodeURIComponent(row.id)+'/'+kind
 const options={method:'POST',body,key,identity:ctx.identity.id}
 if(kind!=='batch')options.version=row.version
 const result=await api.request(path,options)
 guard(ctx)
 return result
}
function amount(value,places=3,allowZero=false){
 const input=String(value).trim()
 if(!new RegExp('^\\d+(\\.\\d{1,'+places+'})?$').test(input))throw new Error('请输入有效数字，最多 '+places+' 位小数。')
 const num=Number(input)
 if(!Number.isSafeInteger(Math.round(num*10**places)) || (!allowZero&&num<=0))throw new Error('请核对数量与报价，均须大于零。')
 return num
}
function payload(kind,form,row){
 const text=(key,msg)=>{const s=(form[key]||'').trim();if(!s)throw new Error(msg);return s}
 if(kind==='batch'){
  const unitPriceFenKg=Math.round(amount(form.price,2)*100)
  if(unitPriceFenKg>10000000)throw new Error('每公斤单价不得超过十万元。')
  return {plotId:text('plotId','请选择已核验的地块。'),grade:text('grade','请填写分级标准或等级。'),quantityKg:amount(form.quantityKg),unitPriceFenKg}
 }
 if(kind==='reserve'){
  const quantityKg=amount(form.quantityKg)
  if(quantityKg>Number(row.availableKg))throw new Error('预订量不可超过当前可供数量。')
  return {batchId:row.id,quantityKg}
 }
 const note=text('note','请填写本次交接说明。')
 if(kind==='seller-confirm'){
  const packageCount=Number(form.packageCount)
  if(!/^\d+$/.test(String(form.packageCount))||!Number.isSafeInteger(packageCount)||packageCount<=0)throw new Error('请填写正整数件数。')
  return {note,packingSpec:text('packingSpec','请填写包装规格。'),packageCount}
 }
 if(kind==='dispatch')return {note,carrier:text('carrier','请填写承运方或自提。'),trackingNo:text('trackingNo','请填写运单或交接单号。')}
 if(kind==='accept'||kind==='dispute'){
  const receivedKg=kind==='dispute'&&!form.receivedKg.trim()?null:amount(form.receivedKg,3,true)
  if(kind==='accept'&&receivedKg!==Number(row.quantityKg))throw new Error('实收重量与交付单不符，请选择反馈异常。')
  return {note,receivedKg}
 }
 if(kind==='cancel')return {note}
 throw new Error('不支持当前操作。')
}
function display(row){
 const amountText=row.amountFen==null?'待核价':(Number(row.amountFen)/100).toFixed(2)
 const price=row.unitPriceFenKg==null?'待核价':(Number(row.unitPriceFenKg)/100).toFixed(2)
 const buttons=(row.availableActions||[]).filter(k=>Object.prototype.hasOwnProperty.call(actions,k)).map(id=>({id,label:actions[id]}))
 const logs=(row.history||[]).map((e,i)=>({id:i+1,at:stamp(e.createdAt),action:actions[e.action]||e.action,note:e.note}))
 const rank={reserved:1,seller_confirmed:2,dispatched:3,accepted:4,disputed:3,cancelled:0}[row.status]||0
 return {...row,amountText,price,buttons,logs,rank,at:stamp(row.createdAt),statusName:statuses[row.status]||row.status,
  shortId:row.id.slice(-8),shortBatch:(row.batchId||row.id).slice(-8),hasReceived:row.receivedKg!=null}
}
function open(){
 const ctx=session.current()
 if(!ctx)return wx.navigateTo({url:'/pages/login/login?tab=delivery'})
 if(!access(ctx).read)return wx.showModal({title:'请切换身份',content:'请切换到供货方、采购方或有监管权限的身份。',showCancel:false,success:()=>wx.switchTab({url:'/pages/workspace/workspace'})})
 wx.navigateTo({url:route})
}
module.exports={route,open,access,scope,statuses,actions,next,list,write,payload,display}
