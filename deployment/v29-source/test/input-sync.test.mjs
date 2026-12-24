import {randomUUID} from 'node:crypto'
import {test} from 'node:test'
import assert from 'node:assert/strict'
const base=process.env.XQ_SYNC_TEST_BASE,token=process.env.XQ_SYNC_TEST_TOKEN
if(process.env.XQ_ISOLATED_TEST!=='YES'||!/^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/.test(base)||!token)
  throw Error('Requires explicit local disposable database and supplier test session')
const endpoint=base+'/input-sync/receipts'
async function api(data,expected=200,key=randomUUID(),path=''){
 const result=await fetch(endpoint+path,{method:data?'POST':'GET',headers:{
  'Content-Type':'application/json','Idempotency-Key':key,Authorization:'Bearer '+token
 },body:data?JSON.stringify(data):undefined,redirect:'error'})
 assert.equal(result.status,expected)
 const raw=await result.text()
 assert.ok(!raw.includes('memberRef')&&!raw.includes('cardToken'))
 return JSON.parse(raw).data
}
test('manual receipt, nullable amounts, replay, privacy, quantity and version checks',async()=>{
 const orderNo='QA-'+randomUUID(),k=randomUUID()
 const item={name:'育苗盘',spec:'72 孔',quantity:2,returnedQuantity:0,unit:'张',maker:'',batch:'',barcode:'',lineId:'1'}
 const row={memberRef:'',orderNo,completedAt:new Date().toISOString(),revision:1,status:'completed',items:[item]}
 const first=await api(row,200,k)
 assert.equal(first.linked,false)
 assert.equal(first.items[0].unitPriceFen,null)
 assert.equal(first.netFen,null)
 assert.deepEqual(first,await api(row,200,k))
 await api({...row,payment:'test'},422)
 await api({...row,buyerId:'test'},422)
 await api({...row,items:[{...item,quantity:0}]},422)
 const update={...row,revision:2,status:'partially_returned',items:[{...item,returnedQuantity:1}]}
 assert.equal((await api(update)).revision,2)
 assert.equal((await api(row)).revision,2)
 await api({...row,revision:2},409)
 await api({...row,revision:3},409)
 const page=await api(null,200,undefined,'?size=100&orderNo='+orderNo)
 assert.equal(page.total,1)
 assert.equal(page.items[0].revision,2)
})
