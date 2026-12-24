// A shared sample transaction lives with its seller. Buyer access is scoped by
// the selected identity, and seller account logout clears the seller ledger.
const catalog=require('./catalog')
const api=require('./connection')
const visits=require('./field-visits')
const {next}=require('./delivery')
const sellers=catalog.accounts.flatMap(account=>account.identities.filter(i=>['farmer','cooperative'].includes(i.role)).map(i=>({
 id:i.id,org:i.org,account:account.id,key:'xiangqiao-demo:'+account.id+':'+i.id+':delivery-v1'
})))
const buyer=catalog.accounts.find(a=>a.id==='buyer').identities[0]
function access(ctx){
 const role=ctx.identity.role,sell=['farmer','cooperative'].includes(role),buy=role==='buyer'
 return {read:sell||buy,sell,buy,admin:false}
}
function initial(owner){
 if(owner.id!=='grower-lin:farmer')return {orders:[],batches:[]}
 const batch={id:'B-0826-01',version:1,subjectId:owner.id,plotId:owner.id+'-plot-1',plotName:'赛岐葡萄园 · 01 号地',product:'巨峰葡萄',grade:'一级果',quantityKg:100,reservedKg:30,soldKg:0,availableKg:70,unitPriceFenKg:1280,createdAt:'2026-08-26T07:00:00+08:00'}
 const orders=['reserved','seller_confirmed','dispatched'].map((status,i)=>({
  id:'D-0826-0'+(i+1),version:i+1,batchId:batch.id,plotName:batch.plotName,plotId:batch.plotId,product:batch.product,grade:batch.grade,
  sellerSubjectId:owner.id,sellerName:owner.org,buyerSubjectId:buyer.id,buyerName:buyer.org,
  quantityKg:10,unitPriceFenKg:1280,amountFen:12800,status,createdAt:'2026-08-26T08:00:00+08:00',receivedKg:null,
  packingSpec:i?'5 千克 / 箱':null,packageCount:i?2:null,carrier:i>1?'自提':null,trackingNo:i>1?'Q-0826-03':null,
  history:[{action:'seller-confirm',note:'示例，按约定分级装箱。',createdAt:'2026-08-26T08:20:00+08:00'},
   {action:'dispatch',note:'示例，产地交接完成。',createdAt:'2026-08-26T09:50:00+08:00'}].slice(0,i)
 }))
 return {batches:[batch],orders}
}
function library(owner){
 const stored=wx.getStorageSync(owner.key)
 return stored?JSON.parse(JSON.stringify(stored)):initial(owner)
}
function capabilities(ctx,row){
 const id=ctx.identity.id,sell=id===row.sellerSubjectId,buy=id===row.buyerSubjectId
 const availableActions=[]
 if(sell&&row.status==='reserved')availableActions.push('seller-confirm')
 if(sell&&row.status==='seller_confirmed')availableActions.push('dispatch')
 if(buy&&row.status==='dispatched')availableActions.push('accept','dispute')
 if((sell||buy)&&['reserved','seller_confirmed'].includes(row.status))availableActions.push('cancel')
 return {...row,availableActions}
}
async function list(ctx,kind){
 if(kind==='plots')return (await visits.choices(ctx,'plots')).map(p=>({...p,crop:'巨峰葡萄',status:'verified'}))
 const flags=access(ctx)
 if(kind==='batches')return sellers.filter(o=>flags.buy||o.id===ctx.identity.id).flatMap(o=>library(o).batches)
 return sellers.flatMap(o=>library(o).orders).filter(r=>[r.sellerSubjectId,r.buyerSubjectId].includes(ctx.identity.id)).map(r=>capabilities(ctx,r)).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt))
}
function fail(){throw Object.assign(new Error('当前交付数据已变化，请刷新。'),{status:409})}
async function write(ctx,kind,row,body){
 const owner=sellers.find(o=>o.id===(kind==='batch'?ctx.identity.id:kind==='reserve'?row.subjectId:row.sellerSubjectId))
 if(!owner)return fail()
 const now=new Date().toISOString(),data=library(owner)
 let result
 if(kind==='batch'){
  const plot=(await list(ctx,'plots')).find(p=>p.id===body.plotId)
  if(!plot||!access(ctx).sell)return fail()
  result={...body,plotName:plot.name,product:plot.crop,subjectId:owner.id,version:1,id:'B-'+api.key(),createdAt:now,reservedKg:0,soldKg:0,availableKg:body.quantityKg}
  data.batches.unshift(result)
 }else if(kind==='reserve'){
  const batch=data.batches.find(b=>b.id===body.batchId)
  const kg=body.quantityKg
  if(!access(ctx).buy||owner.account===ctx.account.id||!batch||row.version!==batch.version||kg>batch.availableKg||kg<=0)return fail()
  const amountFen=Math.round(Math.round(kg*1000)*batch.unitPriceFenKg/1000)
  if(amountFen<1||amountFen>1e12)throw new Error('订单金额超出范围。')
  result={...body,version:1,id:'D-'+api.key(),createdAt:now,plotName:batch.plotName,plotId:batch.plotId,grade:batch.grade,product:batch.product,unitPriceFenKg:batch.unitPriceFenKg,
   sellerSubjectId:owner.id,sellerName:owner.org,buyerSubjectId:ctx.identity.id,buyerName:ctx.identity.org,amountFen,status:'reserved',history:[]}
  data.orders.unshift(result)
  batch.availableKg=+(batch.availableKg-kg).toFixed(3);batch.reservedKg=+(batch.reservedKg+kg).toFixed(3);batch.version++
 }else{
  const order=data.orders.find(r=>r.id===row.id)
  if(!order||row.version!==order.version||!capabilities(ctx,order).availableActions.includes(kind))return fail()
  const {note,...fields}=body
  Object.assign(order,fields,{status:next[kind],version:order.version+1})
  order.history.push({action:kind,note,createdAt:now})
  if(kind==='cancel'||kind==='accept'){
   const batch=data.batches.find(b=>b.id===order.batchId)
   batch.reservedKg=+(batch.reservedKg-order.quantityKg).toFixed(3)
   if(kind==='accept')batch.soldKg=+(batch.soldKg+order.quantityKg).toFixed(3)
   else batch.availableKg=+(batch.availableKg+order.quantityKg).toFixed(3)
   batch.version++
  }
  result=capabilities(ctx,order)
 }
 if(visits.scope(ctx)!==visits.scope(require('./session').current()))return fail()
 wx.setStorageSync(owner.key,data)
 return result
}
module.exports={access,list,write}
