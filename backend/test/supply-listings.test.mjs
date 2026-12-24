import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'

const api=process.env.XQ_TEST_API || 'http://127.0.0.1:8080/api/v1'
const password=process.env.XQ_TEST_PASSWORD
if(!/^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/.test(api)||!password) throw new Error('仅允许独立本地测试环境')
const path='/supply-listings',sessions=[]
let admin,grower,buyer,coop,provider,other
async function request(route,token,body,version,key=randomUUID()){
 const headers=token?{Authorization:'Bearer '+token}:{}
 if(body!==undefined) Object.assign(headers,{'Content-Type':'application/json','Idempotency-Key':key})
 if(version!==undefined) headers['If-Match']=String(version)
 const response=await fetch(api+route,{method:body===undefined?'GET':'POST',headers,body:JSON.stringify(body)})
 return {status:response.status,...await response.json()}
}
async function ok(...args){
 const result=await request(...args)
 assert.equal(result.status,200,result.message)
 return result.data
}
async function rejected(status,...args){
 const result=await request(...args)
 assert.equal(result.status,status,result.message)
 assert.equal(result.data,null)
}
async function login(username,id){
 const {token}=await ok('/auth/password/login',null,{username,password})
 sessions.push(token)
 await ok('/identities/'+id+'/switch',token,{})
 return token
}
async function registered(role){
 const suffix=randomUUID().slice(0,8)
 const {token}=await ok('/auth/local-register',null,{username:'qa.'+suffix+'.'+role,password,
     name:'QA-'+suffix,centerId:'local-fuan'})
 sessions.push(token)
 const application=await ok('/identity-applications',token,{role,subjectName:'供销联调'+role+suffix,address:'本地测试',reason:'仅限隔离测试'})
 await ok('/admin/identity-applications/'+application.id+'/review',admin,{approved:true},1)
 const row=(await ok('/users/me',token)).identities.find(i=>i.role===role)
 await ok('/identities/'+row.id+'/switch',token,{})
 return token
}
const future=(ms=86400000)=>new Date(Date.now()+ms).toISOString()
const offer=(patch={})=>({kind:'supply',product:'测试葡萄',grade:'一级 65-75mm',quantityKg:108.625,
 unitPriceFenKg:680,expiresAt:future(),...patch})
const withdraw=row=>path+'/'+row.id+'/withdraw'
const read=async (token,query='')=>(await ok(path+'?size=100'+query,token)).items
const find=async(token,row,query='')=>(await read(token,query)).find(r=>r.id===row.id)

before(async()=>{
 admin=await login('admin.local','identity-admin')
 grower=await login('farmer.local','identity-farmer')
 provider=await login('provider.local','identity-provider')
 other=await login('other.local','identity-other')
 buyer=await registered('buyer')
 coop=await registered('cooperative')
})
after(async()=>{for(const token of sessions) await request('/auth/logout',token,{})})

test('同中心已批准供需身份按方向发布，非参与人、未登录、异中心均隔离',async()=>{
 await rejected(401,path,null)
 await rejected(403,path,provider)
 await rejected(403,path,admin,offer())
 await rejected(403,path,buyer,offer())
 await rejected(403,path,coop,offer({kind:'demand'}))
 const supplied=await ok(path,grower,offer())
 const demand=await ok(path,buyer,offer({kind:'demand',unitPriceFenKg:null}))
 const cooperation=await ok(path,coop,offer({grade:'一级果，每箱 5 千克 × 2'}))
 assert.equal(cooperation.grade,'一级果，每箱 5 千克 × 2')
 assert(supplied.mine)
 assert.equal(supplied.contact,null)
 assert.deepEqual(supplied.availableActions,['withdraw'])
 assert.deepEqual(Object.keys(supplied).sort(),['availableActions','contact','createdAt','expiresAt','grade','id','kind','mine',
   'product','quantityKg','status','unitPriceFenKg','version'])
 assert.equal((await find(grower,demand,'&kind=demand')).unitPriceFenKg,null)
 assert.equal((await find(coop,supplied)).mine,false)
 assert.equal(await find(admin,supplied,'&kind=demand'),undefined)
 assert.equal(await find(buyer,supplied,'&mine=true'),undefined)
 assert.equal(await find(other,cooperation),undefined)
 await rejected(404,withdraw(supplied),other,{},1)
 await rejected(404,withdraw(supplied),coop,{},1)
 assert.deepEqual((await find(admin,demand)).availableActions,['withdraw'])
 const page=await ok(path+'?page=1&size=1',buyer)
 assert.equal(page.items.length,1)
 assert(page.hasNext)
 await ok(withdraw(supplied),grower,{},1)
 await ok(withdraw(cooperation),coop,{},1)
 await ok(withdraw(demand),buyer,{},1)
})
test('仅发布者输入的联络方式公开，下架后查询与幂等重试均不返回原值',async()=>{
 const input=offer({contact:'contact@example.invalid'}),key=randomUUID()
 const row=await ok(path,coop,input,undefined,key)
 assert.equal((await find(buyer,row)).contact,input.contact)
 assert.equal((await find(admin,row)).contact,input.contact)
 await rejected(428,withdraw(row),coop,{})
 await rejected(409,withdraw(row),admin,{},4)
 const removeKey=randomUUID()
 const removed=await ok(withdraw(row),admin,{},1,removeKey)
 assert.equal(removed.status,'withdrawn')
 assert.equal(removed.contact,null)
 assert.equal(removed.version,2)
 assert.deepEqual(removed.availableActions,[])
 assert.deepEqual(await ok(withdraw(row),admin,{},1,removeKey),removed)
 assert.equal(await find(buyer,row),undefined)
 assert.equal(await find(admin,row),undefined)
 assert.equal((await find(coop,row,'&mine=true')).contact,null)
 const replay=await ok(path,coop,input,undefined,key)
 assert.equal(replay.contact,null)
 assert.equal(replay.status,'withdrawn')
 await rejected(409,path,coop,{...input,contact:'changed'},undefined,key)
})
test('到期自动从共享列表移除，发布者历史不再含联系方式',async()=>{
 const data=offer({kind:'demand',expiresAt:future(1200),contact:'buyer-qa-1'}),key=randomUUID()
 const row=await ok(path,buyer,data,undefined,key)
 assert.equal((await find(grower,row)).contact,'buyer-qa-1')
 await delay(1350)
 assert.equal(await find(grower,row),undefined)
 assert.equal(await find(admin,row),undefined)
 const own=await find(buyer,row,'&mine=true')
 assert.equal(own.status,'expired')
 assert.equal(own.contact,null)
 assert.deepEqual(own.availableActions,[])
 assert.equal((await ok(path,buyer,data,undefined,key)).contact,null)
 await rejected(409,withdraw(row),buyer,{},1)
})
test('拒绝地块和主体注入、敏感规格、异常单价和时间；并发下架只有一个回执',async()=>{
 for(const patch of [
  {plotId:'plot-local-001'},{centerId:'local-other'},{subjectId:'subject-farmer'},{latitude:27.01},{note:'村头'},
  {product:'葡萄 13800000000'},{grade:'地址 测试路8号'},{product:'地块 A'},{product:'测试@example.invalid'},
  {contact:'<script>'},{contact:'x'.repeat(81)},{grade:''},{quantityKg:0},{quantityKg:0.1234},
  {quantityKg:'5'},{unitPriceFenKg:0},{unitPriceFenKg:1.1},{unitPriceFenKg:10000001},
  {expiresAt:future(-1000)},{expiresAt:future(91*86400000)},{expiresAt:'2026-12-24 12:00:00'},
 ]) await rejected(422,path,grower,offer(patch))
 await rejected(422,path+'?mine=bad',grower)
 await rejected(422,path+'?kind=other',buyer)
 const row=await ok(path,grower,offer({contact:'  '}))
 assert.equal(row.contact,null)
 const race=await Promise.all([grower,admin].map(token=>request(withdraw(row),token,{},1)))
 assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
})
