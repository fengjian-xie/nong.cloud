import {randomBytes,randomUUID} from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'

const {XQ_ISOLATED_TEST, XQ_QR_BASE:base, XQ_QR_ADMIN:admin, XQ_QR_OWNER:owner, XQ_QR_SUPPLIER:supplier}=process.env
if (XQ_ISOLATED_TEST!=='YES'||!/^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/.test(base)||!admin||!owner||!supplier)
  throw Error('Use a disposable local database with three distinct synthetic sessions')

async function api(token,path,body,version,expected=200,method='POST',key=randomUUID()){
 const headers={Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':key}
 if(version)headers['If-Match']=String(version)
 const r=await fetch(base+path,{method,headers,body:body?JSON.stringify(body):undefined,redirect:'error'})
 assert.equal(r.status,expected)
 const raw=await r.text()
 assert.ok(!/XQQ?1-[0-9a-f]{48}/i.test(raw))
 return JSON.parse(raw).data
}

test('issue a synthetic card, rotate the printed locator, keep NFC active, block reuse',async()=>{
 const application=await api(owner,'/card-requests',{kind:'issue',reason:'仅供隔离测试'})
 const path='/admin/card-requests/'+application.id
 await api(admin,path+'/review',{approved:true,reviewNote:'仅供隔离测试'},1)
 const card=(await api(admin,path+'/register',{},2)).newCardId
 const cardPath='/cards/'+card
 const fixture=()=>randomBytes(24).toString('hex')
 const nfc='XQ1-'+fixture(),qr='XQQ1-'+fixture(),next='XQQ1-'+fixture()
 const put=(who,tag,v,expected=200,key)=>api(who,cardPath+'/qr',{tag},v,expected,'PUT',key)
 await api(admin,cardPath+'/tag',{tag:nfc},1,200,'PUT')
 await put(supplier,qr,2,403)
 await put(admin,'XQQ1-'+nfc.slice(4),2,409)
 const key=randomUUID()
 assert.equal((await put(admin,qr,2,200,key)).version,3)
 assert.equal((await put(admin,qr,2,200,key)).version,3)
 const receipt=async()=>{
  const orderNo='TEST-'+randomUUID()
  const items=[{name:'模拟商品',unit:'件',spec:'',lineId:'1',barcode:'',batch:'',maker:'',quantity:1,returnedQuantity:0}]
  await api(supplier,'/input-sync/receipts',{orderNo,memberRef:'',revision:1,status:'completed',completedAt:new Date().toISOString(),items})
  return orderNo
 }
 const link=(orderNo,cardToken,code=200)=>api(supplier,'/input-sync/link',{orderNo,revision:1,cardToken},null,code)
 const first=await receipt()
 assert.equal((await link(first,qr)).linked,true)
 await link(first,nfc,409)
 await put(admin,next,3)
 const second=await receipt()
 await link(second,qr,422)
 assert.equal((await link(second,nfc)).linked,true)
 const page=await api(owner,'/input-sync/receipts?orderNo='+second,null,null,200,'GET')
 assert.equal(page.total,1)
 await api(admin,cardPath+'/lifecycle/retire',{reason:'结束隔离测试'},4)
 await link(await receipt(),next,422)
})
