const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto')
// Run only against an isolated, disposable installation. Writes synthetic business data.
if (process.env.XQ_ISOLATED_TEST !== 'YES') throw Error('请先确认使用独立空白测试环境')
const origin=new URL(process.env.XQ_QA_ORIGIN||'http://127.0.0.1:4340')
if(origin.protocol!=='https:'&&origin.hostname!=='127.0.0.1')throw Error('测试环境须使用 HTTPS 或本机回环地址')
const base=origin.origin+'/api/v1'
const send=async(path,token,body,v,method,expect=200)=>{
 const h={'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()}
 if(token)h.Authorization='Bearer '+token
 if(v)h['If-Match']=String(v)
 const r=await fetch(base+path,{redirect:'error',method:method||(!body?'GET':'POST'),headers:h,body:body?JSON.stringify(body):undefined})
 const json=await r.json()
 if(r.status!==expect||expect===200&&json.code!==0)throw Error(path+' '+r.status+' '+json.message)
 return json.data
}
const part=async()=>{
 const acc=JSON.parse(fs.readFileSync('private/accounts.json')).accounts,login=async role=>{
 const {username,password}=acc.find(a=>a.role===role)
 return (await send('/auth/password/login',null,{username,password})).token}
 const [admin,farmer,buyer,team]=await Promise.all(['center_admin','farmer','buyer','team'].map(login))
 console.log('accounts ok')
 const get=async(path,token)=>(await send(path,token)).items
 assert.equal((await get('/plots',farmer)).length,0)
 assert.equal((await get('/cards',farmer)).length,0)
 assert.equal((await get('/field-visits',farmer)).length,0)
 await send('/auth/local-register',null,{},null,'POST',503)
 console.log('clean ok')
 const plot=await send('/plots',farmer,{name:'验收地块',areaMu:6.8,crop:'葡萄',address:'隔离环境验证'})
 await send('/admin/plots/'+plot.id+'/verify',admin,{approved:true},1)
 const fence={coordinateSystem:'GCJ-02',boundary:[{lat:27,lng:119},{lat:27,lng:119.001},{lat:27.001,lng:119.001},{lat:27.001,lng:119}],altitudeMeters:null,altitudeSource:'',enabled:true}
 await send('/plots/'+plot.id+'/fence',farmer,fence,null,'PUT')
 const c=await send('/card-requests',farmer,{kind:'issue',reason:'验收'})
 await send('/admin/card-requests/'+c.id+'/review',admin,{approved:true,reviewNote:'核验通过'},1)
 const cardId=(await send('/admin/card-requests/'+c.id+'/register',admin,{},2)).newCardId
 const tag='XQ1-'+crypto.randomBytes(24).toString('hex')
 await send('/cards/'+cardId+'/tag',admin,{tag},1,'PUT')
 assert.equal((await send('/cards/lookup-by-tag',farmer,{tag})).id,cardId)
 console.log('fence, card ok')
 const path='/plots/'+plot.id+'/trackers/XQ-F01'
 await send(path,farmer,{toolName:'背负式电动喷雾器',cardId,flowSensor:true,enabled:true},null,'PUT')
 const creds=await send(path+'/credential',admin,{enabled:true,validDays:1})
 const handlers=await send('/field-visits/handlers',farmer)
 await send('/field-visits/rules',farmer,{enabled:true,plotId:plot.id,deviceId:'XQ-F01',assigneeId:handlers.find(i=>i.role==='team').id})
 const m={coordinateSystem:'GCJ-02',eventId:crypto.randomUUID(),points:[-1,0.1,0.25,0.45,1.2].map((n,i)=>({at:new Date(Date.now()-(10-i)*30000).toISOString(),lat:27.0002,lng:119+n/1000,ml:300})),tagBatteryPct:17}
 const report=await send('/device/trackers/report',creds.token,m)
 assert.equal(report.flowLiters,0.9);assert.equal(report.insideCount,3);assert(report.reported)
 assert((await send('/device/trackers/report',creds.token,m)).duplicate)
 const work=token=>send('/work-summary',token)
 assert.equal((await work(team)).records,1)
 const [v]=await get('/field-visits',team);assert(v.assigneeId&&v.status==='assigned')
 await send('/field-visits/'+v.id+'/resolve',team,{outcome:'unknown',products:[],note:'无法核实本次作业内容'},v.version)
 console.log('authenticated reporting, duplicate, consent, unknown ok')
 assert.equal((await work(team)).records,0)
 const offer={product:'巨峰葡萄',grade:'一级果，每箱 6 千克 × 2',quantityKg:12,unitPriceFenKg:1550,expiresAt:new Date(Date.now()+86400000).toISOString()}
 const endpoint='/supply-listings'
 const sale=await send(endpoint,farmer,{...offer,kind:'supply',contact:'test@example.invalid'})
 const wanted=await send(endpoint,buyer,{...offer,kind:'demand',unitPriceFenKg:null})
 assert.equal((await get(endpoint+'?kind=supply',buyer)).find(row=>row.id===sale.id).contact,'test@example.invalid')
 assert.equal((await get(endpoint+'?kind=demand',farmer)).find(row=>row.id===wanted.id).contact,null)
 await send(endpoint,team,undefined,null,'GET',403)
 await send(endpoint+'/'+sale.id+'/withdraw',farmer,{},sale.version)
 assert(!(await get(endpoint,buyer)).some(row=>row.id===sale.id))
 assert.equal((await get(endpoint+'?mine=true',farmer)).find(row=>row.id===sale.id).contact,null)
 console.log('publish supply, demand, scope, contact removal ok')
 const batch=await send('/stock-batches',farmer,{plotId:plot.id,grade:'A',quantityKg:30,unitPriceFenKg:1550})
 const plan=await send('/admin/membership-plans',admin,{name:'验收采购方案',role:'buyer',feeFen:0,validDays:30})
 const q=await send('/memberships',buyer,{planId:plan.id,reason:'隔离验收'})
 await send('/admin/memberships/'+q.id+'/review',admin,{approved:true,reviewNote:'独立身份复核'},1)
 const o=await send('/trade-orders',buyer,{batchId:batch.id,quantityKg:12},batch.version)
 assert.equal((await work(farmer)).delivery,1)
 const prefix='/deliveries/'+o.id+'/'
 await send(prefix+'seller-confirm',farmer,{packingSpec:'6公斤/箱',packageCount:2,note:'已备货'},1)
 await send(prefix+'dispatch',farmer,{carrier:'验收物流',trackingNo:'DEMO-WAYBILL',note:'已发货'},2)
 assert.equal((await work(buyer)).delivery,1)
 await send(prefix+'accept',buyer,{receivedKg:12,note:'买方到货称重'},3)
 await send(prefix+'receipts',farmer,{paidFen:13023,reference:'验收凭证'},1)
 const a=await send(prefix+'receipts',admin)
 assert.equal((await work(farmer)).receivables,1)
 assert.equal((await work(buyer)).delivery,0)
 assert.equal((await work(buyer)).receivables,undefined)
 const impact=await send('/impact-summary?days=30',admin)
 assert.equal(impact.unknown,1)
 assert.equal(impact.visits,1)
 assert.equal(impact.documented,0)
 assert.equal(impact.accepted,1)
 assert.equal(impact.disputed,0)
 await send('/impact-summary',farmer,undefined,null,'GET',403)
 console.log('role-based work summary, scoped indicators ok')
 assert.equal((await get('/deliveries?outstanding=true',farmer)).filter(row=>row.id===o.id).length,1)
 await send('/deliveries?outstanding=true',buyer,undefined,null,'GET',403)
 assert.equal(a.remainingFen,5577)
 console.log('stock → packing → dispatch → accept → receipts ok',a.remainingFen)
}
part().catch(e=>{console.error(e.message.slice(0,220));process.exitCode=1})
