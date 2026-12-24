import {randomUUID} from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'

const {XQ_ISOLATED_TEST, XQ_COUNTY_BASE:base, XQ_ADMIN:admin, XQ_OWNER:grower, XQ_COUNTY_PARTNER:partner}=process.env
if(XQ_ISOLATED_TEST!=='YES'||!/^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/.test(base)||![admin,grower,partner].every(Boolean))
  throw Error('Use a disposable local-only service with synthetic administrator, grower and partner sessions')

const ledger='/county-services/ledger'
const year=new Date(Date.now()+28800000).getUTCFullYear()
async function api(token,path,body,expected=200){
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':randomUUID(),'If-Match':'1'}
  const res=await fetch(base+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,redirect:'error'})
  assert.equal(res.status,expected)
  return (await res.json()).data
}
test('financial records remain readable only by the authorized manager',async()=>{
  const path=ledger+'?year='+year+'&size=1'
  const first=await api(admin,path)
  assert.deepEqual(Object.keys(first).sort(),['completedIntroductions','hasNext','items','page','size','total'])
  assert.ok(Number.isSafeInteger(first.completedIntroductions)&&first.completedIntroductions>=0)
  assert.equal((await api(admin,path+'&page=2')).completedIntroductions,first.completedIntroductions)
  const events=ledger+'/'+(first.items[0]?.id??randomUUID())+'/events'
  const historical=await api(admin,events)
  for(const user of [grower,partner]){
    await api(user,path,null,403)
    await api(user,events,null,403)
  }
  await api(admin,ledger,{direction:'expense',category:'other',reference:randomUUID(),memo:'模拟核验',counterparty:'演练',amountFen:100,requestId:null,businessDate:year+'-01-01'},405)
  const removed=ledger+'/'+randomUUID()+'/actions'
  for(const action of ['confirm','record','void','reverse']){
    const body={action,eventDate:year+'-01-01',reference:randomUUID()}
    if(action==='record')body.amountFen=100
    if(action==='reverse')body.reversedVersion=1
    await api(admin,removed,body,404)
  }
  assert.deepEqual(await api(admin,path),first)
  assert.deepEqual(await api(admin,events),historical)
  assert.ok((await api(partner,'/county-services/partners')).partner)
})
