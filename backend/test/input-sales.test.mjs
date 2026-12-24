import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,randomBytes} from 'node:crypto'

const base=process.env.XQ_TEST_API,password=process.env.XQ_TEST_PASSWORD
if(!/^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/.test(base)||!password)throw Error('Use an isolated local database and an explicit fixture password')
const products='/input-sales/products',orders='/input-sales/orders',sessions=[]
let seller,neighbor,admin,owner,coop,other
async function req(who,path,body,opt={}){
 const headers=who?{Authorization:'Bearer '+who.token,'X-XQ-Identity':opt.identity??who.activeIdentityId}:{}
 if(body!==undefined)Object.assign(headers,{'Content-Type':'application/json','Idempotency-Key':opt.key??randomUUID()})
 if(opt.version)headers['If-Match']=String(opt.version)
 const res=await fetch(base+path,{method:opt.method??(body===undefined?'GET':'POST'),headers,body:JSON.stringify(body)})
 const payload=await res.json()
 assert.equal(res.status,payload.code||200)
 return {status:res.status,...payload}
}
async function ok(...args){
 const r=await req(...args)
 assert.equal(r.status,200,r.message)
 return r.data
}
async function reject(status,...args){
 const r=await req(...args)
 assert.equal(r.status,status,r.message)
 assert.equal(r.data,null)
}
async function login(username,identity){
 const who=await ok(null,'/auth/password/login',{username,password})
 sessions.push(who)
 Object.assign(who,await ok(who,'/identities/'+identity+'/switch',{}))
 return who
}
async function enroll(role,manager,centerId='local-fuan'){
 const name='qa.'+randomUUID().slice(0,8)
 const who=await ok(null,'/auth/local-register',{username:name,password,name,centerId})
 sessions.push(who)
 const q=await ok(who,'/identity-applications',{role,subjectName:'本机验收'+name,address:'福安',reason:'隔离环境测试'})
 await ok(manager,'/admin/identity-applications/'+q.id+'/review',{approved:true},{version:1})
 const id=(await ok(who,'/users/me')).identities.find(i=>i.role===role).id
 Object.assign(who,await ok(who,'/identities/'+id+'/switch',{}))
 return who
}
async function issue(who){
 const q=await ok(who,'/card-requests',{kind:'issue',reason:'本机验收'})
 await ok(admin,'/admin/card-requests/'+q.id+'/review',{approved:true,reviewNote:'云端模拟'},{version:1})
 const {newCardId:id}=await ok(admin,'/admin/card-requests/'+q.id+'/register',{},{version:2})
 const tag='XQ1-'+randomBytes(24).toString('hex')
 await ok(admin,'/cards/'+id+'/tag',{tag},{version:1,method:'PUT'})
 return {id,tag}
}
const lot=(over={})=>({name:'测试肥料',maker:'测试厂',category:'肥料',price:13.05,stock:5,batch:randomUUID(),
 barcode:'QA12345',unit:'袋',spec:'500g',expiresOn:null,art:'fert',...over})
const place=(item,quantity=1,over={})=>({payment:'现金',items:[{productId:item.id,quantity}],...over})
const available=async item=>(await ok(seller,products+'?size=100')).items.find(x=>x.id===item.id).stock
before(async()=>{
 admin=await login('admin.local','identity-admin')
 owner=await login('farmer.local','identity-farmer')
 other=await login('other.local','identity-other')
 seller=await enroll('supplier',admin)
 neighbor=await enroll('supplier',admin)
 coop=await enroll('cooperative',admin)
})
after(async()=>{for(const who of sessions) await req(who,'/auth/logout',{})})

test('only an approved supplier can receive or sell, never another store’s batches',async()=>{
 const item=await ok(seller,products,lot())
 await reject(401,null,products)
 for(const actor of [owner,coop,admin]){
  await reject(403,actor,products)
  await reject(403,actor,products,lot())
  await reject(403,actor,orders,place(item))
 }
 await reject(403,admin,orders)
 await reject(409,neighbor,orders,place(item))
 await reject(409,seller,products,lot(),{identity:neighbor.activeIdentityId})
 assert.equal((await ok(neighbor,products+'?shopId='+seller.activeIdentityId)).total,0)
 assert.equal(await available(item),5)
})
test('restocks are atomic, replayable, batch-scoped and cent-precise',async()=>{
 const data=lot(),key=randomUUID()
 const [a,b]=await Promise.all([1,2].map(()=>ok(seller,products,data,{key})))
 assert.deepEqual(a,b)
 assert.equal(a.stock,5)
 await reject(409,seller,products,{...data,stock:7},{key})
 await reject(409,seller,products,{...data,price:2})
 await reject(409,seller,products,{...data,spec:'2kg'})
 const add=await ok(seller,products,{...data,stock:2})
 assert.equal(add.id,a.id)
 assert.equal(add.stock,7)
 const second=await ok(seller,products,{...data,batch:randomUUID()})
 assert.notEqual(second.id,a.id)
 const another=await ok(neighbor,products,data)
 assert.notEqual(another.id,a.id)
 assert.equal(another.stock,5)
 assert.equal(await available(a),7)
 for(const patch of [{price:2.001},{price:0},{price:'2.00'},{expiresOn:'2002-01-01'},{expiresOn:'2028-02-30'},
   {maker:' '},{stock:0},{stock:0.5},{category:'蔬菜'},{extra:true},{art:'未知'}]){
  await reject(422,seller,products,lot(patch))
 }
 await reject(422,seller,products+'?size=101')
 assert.equal((await ok(seller,products+'?size=1')).hasNext,true)
})
test('anonymous orders, validation and receipt pagination keep the shop boundary',async()=>{
 const a=await ok(seller,products,lot({price:0.1})),b=await ok(seller,products,lot({price:0.2}))
 const items=[{productId:b.id,quantity:1},{productId:a.id,quantity:1}]
 const body={items,payment:'微信',expectedTotal:0.3}
 for(const extra of [{items:[]},{items:[items[0],items[0]]},{total:0.1},{items:[{...items[0],price:2}]},
   {items:[{...items[0],quantity:1.1}]},{payment:'赊账'},{payment:'电汇'},{expectedTotal:0.301}]){
  await reject(422,seller,orders,{...body,...extra})
 }
 await reject(409,seller,orders,{...body,expectedTotal:0.29})
 await reject(409,seller,orders,{...body,items:[items[0],{productId:a.id,quantity:10}]})
 assert.equal(await available(a),5)
 assert.equal(await available(b),5)
 const key=randomUUID()
 const [one,two]=await Promise.all([1,2].map(()=>ok(seller,orders,body,{key})))
 assert.deepEqual(one,two)
 assert.equal(one.total,0.3)
 assert.equal(one.customer,'散客')
 assert.equal(one.cardLinked,false)
 assert.deepEqual(one.items.map(x=>x.productId),[b.id,a.id])
 assert.equal(await available(a),4)
 assert.equal(await available(b),4)
 assert.deepEqual(await ok(seller,orders+'/'+one.id),one)
 assert.deepEqual((await ok(seller,orders+'?size=1')).items[0],one)
 await reject(409,seller,orders,{...body,payment:'现金'},{key})
 for(const who of [owner,coop,other,neighbor])await reject(404,who,orders+'/'+one.id)
 await reject(422,seller,orders+'?page=0')
})
test('concurrent checkouts cannot oversell even with reversed line order',async()=>{
 const a=await ok(seller,products,lot({stock:1})),b=await ok(seller,products,lot({stock:1}))
 const outcomes=await Promise.all([[a,b],[b,a]].map(pair=>req(seller,orders,
   {items:pair.map(x=>({productId:x.id,quantity:1})),payment:'支付宝'})))
 assert.deepEqual(outcomes.map(r=>r.status).sort(),[200,409])
 assert.equal(await available(a),0)
 assert.equal(await available(b),0)
})
test('card receipts remain private, card loss blocks later sales, farm activities remain untouched',async()=>{
 const {id,tag}=await issue(owner)
 const act=(await ok(owner,'/farm-activities')).total
 const x=await ok(seller,products,lot())
 const order=place(x,2,{customer:'客户私有名',payment:'赊账',note:'店内备注',cardToken:tag,expectedTotal:26.1})
 await reject(422,seller,orders,{...order,cardToken:'XQ1-'+randomBytes(24).toString('hex')})
 await reject(422,seller,orders,{...order,cardToken:id})
 await reject(422,seller,orders,{...order,note:tag})
 const receipt=await ok(seller,orders,order)
 assert.equal(receipt.cardLinked,true)
 assert.equal(receipt.total,26.1)
 assert.ok(!JSON.stringify(receipt).includes(tag))
 assert.equal(receipt.note,order.note)
 const visible=await ok(owner,orders+'/'+receipt.id)
 assert.deepEqual(visible,{...receipt,note:'',customer:''})
 assert.deepEqual((await ok(owner,orders)).items.find(x=>x.id===receipt.id),visible)
 for(const who of [neighbor,other,coop])await reject(404,who,orders+'/'+receipt.id)
 await ok(owner,'/cards/'+id+'/lifecycle/report-loss',{reason:'挂失验收'},{version:2})
 await reject(422,seller,orders,order)
 await ok(admin,'/cards/'+id+'/lifecycle/restore',{reason:'恢复云端卡'},{version:3})
 await reject(422,seller,orders,order)
 assert.equal((await ok(owner,'/farm-activities')).total,act)
 assert.deepEqual(await ok(owner,orders+'/'+receipt.id),visible)
 assert.equal(await available(x),3)
})
test('cooperative tag is accepted only by same-center stores',async()=>{
 const {tag}=await issue(coop)
 const x=await ok(seller,products,lot())
 const linked=await ok(seller,orders,place(x,1,{cardToken:tag}))
 assert.equal((await ok(coop,orders+'/'+linked.id)).cardLinked,true)
 const branch=await ok(admin,'/admin/centers',{name:'隔离门店'+randomUUID().slice(0,8),countyCode:'350981'})
 Object.assign(admin,await ok(admin,'/identities/'+branch.adminIdentityId+'/switch',{}))
 const remote=await enroll('supplier',admin,branch.id)
 const y=await ok(remote,products,lot())
 await reject(422,remote,orders,place(y,1,{cardToken:tag}))
 await reject(404,remote,orders+'/'+linked.id)
 assert.equal((await ok(remote,products)).items[0].stock,y.stock)
})

const catalog='/input-sales/catalog',scan=barcode=>catalog+'?barcode='+encodeURIComponent(barcode)
const archive=({barcode,name,category,spec,unit,price,maker})=>({barcode,name,category,spec,unit,price,maker})
test('scanning uses exact shop-owned barcodes and never infers a new batch, expiry, stock or artwork',async()=>{
 const data=lot({barcode:'0001865',expiresOn:'2077-02-26'})
 await reject(403,owner,scan(data.barcode))
 await reject(403,owner,catalog,{items:[archive(data)]})
 await reject(422,seller,catalog)
 assert.deepEqual(await ok(seller,scan(data.barcode)),{found:false})
 const first=await ok(seller,products,data)
 assert.deepEqual(await ok(seller,scan(data.barcode)),{found:true,product:archive(data)})
 assert.deepEqual(await ok(neighbor,scan(data.barcode)),{found:false})
 assert.deepEqual(await ok(seller,scan(data.barcode.slice(1))),{found:false})
 const next=await ok(seller,products,{...data,art:'',stock:1})
 assert.equal(next.stock,first.stock+1)
 assert.equal(next.art,first.art)
 const recent=lot({barcode:data.barcode,price:12.5})
 await ok(seller,products,recent)
 assert.deepEqual(await ok(seller,scan(data.barcode)),{found:true,product:archive(recent)})
 const row={...archive(data),price:14.72},key=randomUUID()
 assert.deepEqual(await ok(seller,catalog,{items:[row]},{key}),{count:1})
 assert.deepEqual(await ok(neighbor,scan(data.barcode)),{found:false})
 await reject(409,seller,catalog,{items:[archive(data)]},{key})
 const latest={...row,name:'已更新档案'}
 await ok(seller,catalog,{items:[latest]})
 await ok(seller,catalog,{items:[row]},{key})
 await ok(seller,products,{...data,batch:randomUUID()})
 assert.deepEqual(await ok(seller,scan(data.barcode)),{found:true,product:latest})
 assert.equal(await available(first),6)
 const receipt=await ok(seller,orders,place(first))
 assert.equal(receipt.total,data.price)
 assert.equal(receipt.items[0].name,data.name)
})
test('catalog bulk imports are atomic, reject duplicate or invalid rows and enforce 500-item boundary',async()=>{
 const rows=Array.from({length:501},(_,i)=>archive(lot({barcode:'00099000'+i})))
 await reject(422,seller,catalog,{items:rows})
 await reject(422,seller,catalog,{items:[rows[0],rows[0]]})
 await reject(422,seller,catalog,{items:[rows[0],{...rows[1],stock:3}]})
 await reject(422,seller,catalog,{items:[rows[0],{...rows[1],price:0.001}]})
 assert.deepEqual(await ok(seller,scan(rows[0].barcode)),{found:false})
 const before=(await ok(seller,products)).total
 assert.deepEqual(await ok(seller,catalog,{items:rows.slice(0,500)}),{count:500})
 assert.deepEqual(await ok(seller,scan(rows[499].barcode)),{found:true,product:rows[499]})
 assert.deepEqual(await ok(neighbor,scan(rows[499].barcode)),{found:false})
 assert.equal((await ok(seller,products)).total,before)
})
