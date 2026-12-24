const api=require('./connection')
const session=require('./session')
const visits=require('./field-visits')
const base='/pages/services/services?view='
const entries=[
 ['records','农事记录','种植','围栏 · 设备 · 委托'],
 ['cards','农事记录卡','对账','身份识别与交接'],
 ['dispatch','农服嘀嘀','农机','发需求 · 接工单'],
 ['farm','云农场','地块','我的地块与动态'],
 ['crops','农产品状态一览图','采收',''],
 ['factors','农业生产要素一览图','分级',''],
 ['standards','农事作业标准','冷链','作业核对清单']
].map(([id,title,icon,sub])=>({id,title,icon:'/assets/'+icon+'.png',sub}))
const titles={supply:'县域农产品供销信息共享'}
entries.slice(2).forEach(x=>{titles[x.id]=x.title})
const has=(ctx,p)=>(ctx.permissions||[]).includes(p)
function allowed(ctx,id){
 if(!ctx)return false
 const role=ctx.identity.role
 if(id==='supply')return ['farmer','cooperative','buyer','center_admin'].includes(role)
 if(id==='standards')return true
 if(ctx.mode==='demo')return require('./services-local').allowed(ctx,id)
 if(id==='dispatch')return role==='center_admin'||has(ctx,'services.request')||has(ctx,'services.claim')
 if(id==='farm'||id==='crops')return has(ctx,'plots.read')
 if(id==='factors')return visits.canReadFence(ctx)
 return false
}
function navigation(ctx){
 const logged=ctx&&ctx.mode==='backend'
 const serviceMenu=!logged?entries:entries.filter(item=>{
  if(item.id==='records')return visits.canUse(ctx)
  if(item.id==='cards')return has(ctx,'cards.read')
  return allowed(ctx,item.id)
 })
 const canSupply=!logged||allowed(ctx,'supply')&&(ctx.identity.role==='center_admin'?has(ctx,'trade.manage'):
    has(ctx,'trade.read')&&has(ctx,ctx.identity.role==='buyer'?'trade.buy':'stock.write'))
 return {countyMenu:require('./county').menu(ctx),serviceMenu,canSupply,canShowCard:!logged||has(ctx,'cards.read'),
   canDelivery:!!logged&&(has(ctx,'trade.read')||has(ctx,'trade.manage'))}
}
const destinations={}
Object.keys(titles).forEach(id=>{destinations['service-'+id]={title:titles[id],url:base+id,allowed:ctx=>allowed(ctx,id)}})
function open(e){
 const id=e.currentTarget.dataset.id
 if(id==='records')return wx.navigateTo({url:visits.route})
 if(id==='cards')return wx.navigateTo({url:'/pages/cards/cards'})
 if(Object.prototype.hasOwnProperty.call(titles,id))wx.navigateTo({url:base+id})
}
function guard(ctx,id){
 if(!allowed(ctx,id)||visits.scope(ctx)!==visits.scope(session.current()))throw new Error('身份已变化，请重新进入。')
}
async function read(ctx,view,path){
 guard(ctx,view)
 const result=await api.request(path,{identity:ctx.identity.id})
 guard(ctx,view)
 return result
}
async function page(ctx,view,path){
 const result=await read(ctx,view,path+'?page=1&size=100')
 return {rows:api.pageRows(result),more:!!result.hasNext}
}
async function load(ctx,view){
 guard(ctx,view)
 if(ctx.mode==='demo')return require('./services-local').load(ctx,view)
 if(view==='standards'||view==='dispatch'){
  const standards=allowed(ctx,'dispatch')?await read(ctx,view,'/service-standards'):[]
  if(view==='standards')return {standards}
  const [requests,orders]=await Promise.all(['/service-requests','/work-orders'].map(path=>read(ctx,view,path+'?page=1&size=20')))
  return {standards,requests:requests.total,orders:orders.total}
 }
 const plots=await page(ctx,view,'/plots')
 if(view==='factors')return {plots:plots.rows,partial:plots.more}
 const activities=has(ctx,'records.read')?await page(ctx,view,'/farm-activities'):{rows:[]}
 return {plots:plots.rows,activities:activities.rows,partial:plots.more||activities.more}
}
const checklist=[
 ['地块与作业','核对地块名称、作物和实际作业内容。'],
 ['人员与授权','确认记录人、作业人和受托范围。'],
 ['起止时间','核对作业日期、开工与收工时间。'],
 ['线索与来源','人工登记、设备线索和回访原话分别标明。'],
 ['投入品与用量','如涉及配制，逐桶核对加水量、产品名称、实际用量和单位。'],
 ['异常与确认','信息不明保留未知，记录原因。服务工单交给委托方验收。']
].map(([title,note],i)=>({id:String(i+1),title,note}))
const checkKey=ctx=>'xq-check-v1:'+api.config.apiBase+':'+[ctx.mode,ctx.account.id,ctx.identity.id,ctx.identity.centerId].map(encodeURIComponent).join(':')
function checks(ctx,next){
 guard(ctx,'standards')
 if(next!==undefined)wx.setStorageSync(checkKey(ctx),next)
 const stored=wx.getStorageSync(checkKey(ctx))
 const list=checklist.map(c=>({...c,done:Array.isArray(stored)&&stored.includes(c.id)}))
 return {checks:list,done:list.filter(c=>c.done).length}
}
function listingKind(ctx){
 if(['farmer','cooperative'].includes(ctx.identity.role))return 'supply'
 return ctx.identity.role==='buyer'?'demand':''
}
function payload(ctx,form,now=Date.now()){
 guard(ctx,'supply')
 const kind=listingKind(ctx)
 if(!kind)throw new Error('当前身份仅可查看与管理。')
 const product=form.product.trim(),grade=form.grade.trim(),quantityKg=Number(form.quantityKg),price=form.price.trim(),contact=form.contact.trim()
 if(!product||!grade||[product,grade].some(t=>Array.from(t).length>40||/1[3-9]\d{9}|@|微信|电话|地址/.test(t)))throw new Error('请填写品名和等级，各限 40 字，不含联系方式和地址。')
 if(!/^\d+(\.\d{1,3})?$/.test(form.quantityKg.trim())||quantityKg<=0||quantityKg>1000000)throw new Error('数量须大于 0 且不超过 100 万千克，最多三位小数。')
 if(price&&(!/^\d+(\.\d{1,2})?$/.test(price)||Number(price)<=0||Number(price)>100000))throw new Error('请填写有效单价，最多两位小数，或留空。')
 if(contact&&!/^[a-zA-Z0-9 +._@()\-]{1,80}$/.test(contact))throw new Error('请填写电话、微信号或邮箱，限 80 个英文、数字或常用联系符号。')
 const days=Number(form.days)
 if(![1,7,30,60,90].includes(days))throw new Error('请选择有效期限。')
 return {kind,product,grade,quantityKg,unitPriceFenKg:price?Math.round(Number(price)*100):null,contact:contact||null,expiresAt:new Date(now+days*86400000).toISOString()}
}
async function listings(ctx,filter,number){
 guard(ctx,'supply')
 if(ctx.mode==='demo')return require('./services-local').listings(ctx,filter,number)
 const query=filter==='mine'?'&mine=true':filter==='demand'||filter==='supply'?'&kind='+filter:''
 const result=await read(ctx,'supply','/supply-listings?page='+number+'&size=20'+query)
 return {rows:api.pageRows(result),total:result.total,hasNext:result.hasNext}
}
async function write(ctx,row,body,key){
 guard(ctx,'supply')
 if(row?!(row.availableActions||[]).includes('withdraw'):!listingKind(ctx)||body.kind!==listingKind(ctx))throw new Error('当前身份无权操作。')
 if(ctx.mode==='demo')return require('./services-local').write(ctx,row,body,key)
 const path='/supply-listings'+(row?'/'+encodeURIComponent(row.id)+'/withdraw':'')
 const result=await api.request(path,{identity:ctx.identity.id,method:'POST',body:row?{}:body,key,version:row?row.version:undefined})
 guard(ctx,'supply')
 return result
}
function listing(row){
 const status=row.status==='active'&&Date.parse(row.expiresAt)<=Date.now()?'expired':row.status
 return {...row,status,contact:status==='active'?row.contact:null,withdraw:status==='active'&&(row.availableActions||[]).includes('withdraw'),
  kindLabel:row.kind==='supply'?'供应':'求购',statusLabel:{active:'展示中',expired:'已到期',withdrawn:'已下架'}[status],
  price:row.unitPriceFenKg==null?'面议':'¥'+(row.unitPriceFenKg/100).toFixed(2)+' / kg',expiry:visits.stamp(row.expiresAt)}
}
function plotRows(data){
 const activities=(data.activities||[]).slice().sort((a,b)=>Date.parse(b.occurredAt)-Date.parse(a.occurredAt))
 return (data.plots||[]).map(p=>{
  const latest=activities.find(a=>a.plotId===p.id)
  return {...p,state:{verified:'已核验',pending:'待核验',rejected:'已驳回'}[p.status]||'待核对',crop:p.crop||'作物待补充',
   summary:latest?visits.stamp(latest.occurredAt)+' · '+latest.operation:'暂无可见的作业记录',hasArea:p.areaMu!=null}
 })
}
function chart(plots,view){
 if(!plots.length||!['crops','factors'].includes(view))return []
 const groups=new Map()
 for(const p of plots){
  const name=view==='crops'?p.crop:p.state
  groups.set(name,(groups.get(name)||0)+1)
 }
 return [...groups].sort((a,b)=>b[1]-a[1]).map(([label,count])=>({label,count,width:Math.round(count*1000/plots.length)/10}))
}
const delivery=require('./delivery')
const queues=[
 ['records','记录待核',visits.route+'?view=todo'],
 ['didi','农服工单',base+'dispatch'],
 ['delivery','交付待办',delivery.route+'?focus=todo'],
 ['disputes','交付异常',delivery.route+'?focus=disputed'],
 ['receivables','待收款批次',delivery.route+'?focus=receivables']
]
function workRows(summary){
 if(!summary||Array.isArray(summary)||typeof summary!=='object')throw new Error('待办响应无效。')
 return queues.filter(([id])=>{
  if(summary[id]===undefined)return false
  if(!Number.isSafeInteger(summary[id])||summary[id]<0)throw new Error('待办数量无效。')
  return summary[id]>0
 }).map(([id,title])=>({id,title,count:summary[id]}))
}
async function workSummary(page,ctx,valid){
 try{
  const summary=await api.request('/work-summary',{identity:ctx.identity.id})
  const workItems=workRows(summary)
  if(valid()&&visits.scope(ctx)===visits.scope(api.context()))page.setData({workItems,workError:''})
 }catch(e){
  if(valid())page.setData({workItems:[],workError:'待办暂时无法读取，请稍后刷新。'})
 }
}
function openWork(e){
 const id=e.currentTarget.dataset.id
 const item=queues.find(q=>q[0]===id)
 if(!item||!this.data.workItems.some(r=>r.id===id))return
 if(visits.scope(this.data.context)!==visits.scope(api.context()))return this.refresh()
 wx.navigateTo({url:item[2]})
}
module.exports={navigation,chart,workRows,workSummary,openWork,entries,open,destinations,titles,allowed,load,checks,listingKind,payload,listings,write,listing,plotRows}
