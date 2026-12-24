// 仅供本机样例。退出原发布账号时其样例会随该账号的其他草稿一起清理。
const catalog=require('./catalog')
const delivery=require('./delivery')
const visits=require('./field-visits')
const api=require('./connection')
function allowed(ctx,id){
 if(id==='dispatch')return !!catalog.moduleById(ctx.identity.role,'services')
 if(id==='farm')return true
 return ['farmer','cooperative'].includes(ctx.identity.role)
}
async function load(ctx,view){
 if(view==='standards'||view==='dispatch')return {standards:[]}
 if(!visits.canReadFence(ctx))return {plots:[]}
 const plots=await delivery.list(ctx,'plots')
 const activities=(await visits.list(ctx)).filter(r=>r.status==='recorded').map(r=>({plotId:r.plotId,operation:'已核实回访记录',occurredAt:r.endedAt}))
 return {plots,activities}
}
const authors=catalog.accounts.flatMap(a=>a.identities.filter(i=>['farmer','cooperative','buyer'].includes(i.role)).map(i=>({id:i.id,key:'xiangqiao-demo:'+a.id+':'+i.id+':supply-notices-v1'})))
function records(a){return wx.getStorageSync(a.key)||[]}
function listings(ctx,filter,number){
 const rows=authors.flatMap(a=>records(a).map(r=>{
  const mine=a.id===ctx.identity.id,status=r.status==='active'&&Date.parse(r.expiresAt)<=Date.now()?'expired':r.status
  return {...r,mine,status,contact:status==='active'?r.contact:null,availableActions:status==='active'&&mine?['withdraw']:[]}
 })).filter(r=>filter==='mine'?r.mine:r.status==='active'&&(filter==='all'||r.kind===filter)).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt))
 return {rows:rows.slice((number-1)*20,number*20),total:rows.length,hasNext:number*20<rows.length}
}
function write(ctx,row,body,key){
 const a=authors.find(x=>x.id===ctx.identity.id)
 if(!a)throw new Error('无发布权限。')
 const rows=records(a)
 if(!row){
  const existing=rows.find(x=>x.id===key)
  if(existing)return existing
  const fresh={...body,id:key||api.key(),version:1,createdAt:new Date().toISOString(),status:'active'}
  wx.setStorageSync(a.key,[fresh,...rows]);return fresh
 }
 const prev=rows.find(x=>x.id===row.id)
 if(!prev||prev.version!==row.version||prev.status!=='active'||Date.parse(prev.expiresAt)<=Date.now())throw new Error('信息已变化，请重新查看。')
 const next={...prev,contact:null,status:'withdrawn',version:prev.version+1}
 wx.setStorageSync(a.key,rows.map(x=>x.id===row.id?next:x))
 return next
}
module.exports={allowed,load,listings,write}
