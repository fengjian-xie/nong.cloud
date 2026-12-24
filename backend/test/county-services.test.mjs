import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'

const {XQ_ISOLATED_TEST,XQ_COUNTY_BASE:base,XQ_OWNER:owner,XQ_BUYER:buyer,XQ_ADMIN:admin,
       XQ_COUNTY_FOREIGN:foreign,XQ_COUNTY_PARTNER:partner}=process.env
if(XQ_ISOLATED_TEST!=='YES'||!/^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/.test(base)
    ||![owner,buyer,admin,foreign,partner].every(Boolean))
  throw Error('Requires local isolation with grower, buyer, administrator, foreign administrator and a test-only partner')

async function api(token,path,body,version,expected=200,k=randomUUID()){
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':k}
  if(version)headers['If-Match']=String(version)
  const res=await fetch(base+'/county-services'+path,{method:body?'POST':'GET',redirect:'error',headers,body:body?JSON.stringify(body):undefined})
  assert.equal(res.status,expected)
  return (await res.json()).data
}
const year=new Date(Date.now()+28800000).getUTCFullYear()
const board=async kind=>(await api(owner,'/rankings?year='+year)).boards.find(x=>x.kind===kind).rows
const count=async (kind,label)=>(await board(kind)).find(x=>x.label===label)?.value||0

test('repair evidence is scoped, idempotent, unpaid and only counted upon completion',async()=>{
  const input={kind:'repair',title:'灌溉设备',detail:'模拟水泵故障',amountFen:null}
  await api(owner,'/tickets',{...input,amountFen:10},null,422)
  await api(owner,'/tickets',{...input,title:'非枚举名称'},null,422)
  await api(owner,'/tickets',{...input,kind:'finance'},null,422)
  await api(admin,'/tickets',input,null,403)
  const old=await count('repair',input.title),k=randomUUID()
  const row=await api(owner,'/tickets',input,null,200,k)
  assert.deepEqual(await api(owner,'/tickets',input,null,200,k),row)
  const path='/tickets/'+row.id+'/actions',accept={action:'accept',note:''}
  await api(foreign,path,accept,1,404)
  await api(buyer,path,{action:'cancel',note:''},1,404)
  await api(admin,path,accept,1)
  assert.equal(await count('repair',input.title),old)
  await api(admin,path,{action:'complete',note:'  '},2,422)
  const done=await api(admin,path,{action:'complete',note:'模拟完成'},2)
  assert.equal(done.status,'completed')
  assert.equal(await count('repair',input.title),old+1)
  await api(owner,path,{action:'cancel',note:''},3,409)
})
test('attendance follows seat and version limits, withdrawn registrations cannot be reused',async()=>{
  const starts=Date.now()+4000
  const input={title:'农机安全',location:'模拟教室',capacity:1,startsAt:new Date(starts).toISOString()}
  const old=await count('training',input.title)
  const row=await api(admin,'/courses',input)
  const path='/courses/'+row.id,actions=path+'/actions',roster=path+'/roster'
  await api(owner,roster,null,null,403)
  await api(foreign,roster,null,null,404)
  await api(admin,actions,{action:'join'},1,403)
  await api(owner,actions,{action:'join'},1)
  await api(buyer,actions,{action:'join'},2,409)
  const prev=(await api(admin,roster)).items[0]
  await api(owner,actions,{action:'leave'},2)
  await api(buyer,actions,{action:'join'},3)
  const reg=(await api(admin,roster)).items[0]
  assert.notEqual(prev.id,reg.id)
  const attend={action:'attend',registrationId:reg.id}
  await api(admin,actions,attend,4,409)
  await wait(Math.max(0,starts-Date.now()+120))
  await api(admin,actions,{...attend,registrationId:prev.id},4,404)
  await api(admin,actions,attend,4)
  await api(admin,actions,attend,5,409)
  const end=await api(admin,actions,{action:'close'},5)
  assert.equal(end.status,'closed')
  assert.equal(end.attended,1)
  assert.equal(await count('training',input.title),old+1)
})
test('consented handoff, scoped recipient, independent ledger permissions and no finance board',async()=>{
  const options=await api(owner,'/partners')
  assert.equal(options.items.length,1)
  const input={partnerId:options.items[0].id,title:'样本对接',detail:'仅本机演练',amountFen:3000,consent:true}
  await api(owner,'/finance',{...input,consent:false},null,422)
  const row=await api(owner,'/finance',input)
  const path='/finance/'+row.id+'/actions',accept={action:'accept',note:''}
  await api(admin,path,accept,1,403)
  await api(partner,path,accept,1)
  await api(owner,path,{action:'cancel',note:''},2)
  assert.ok(!(await api(partner,'/finance')).items.some(t=>t.id===row.id))
  await api(partner,'/ledger?year='+year,null,null,403)
  assert.deepEqual((await api(owner,'/rankings?year='+year)).boards.map(i=>i.kind),['produce','training','repair','services'])
})
