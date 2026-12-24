import { randomBytes, randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import test from 'node:test'

const {XQ_ISOLATED_TEST, XQ_BUYER_BASE:base, XQ_BUYER:buyer, XQ_OWNER:owner, XQ_ADMIN:admin}=process.env
if(XQ_ISOLATED_TEST!=='YES'||!/^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/.test(base)||!buyer||!owner||!admin)
  throw Error('Requires a disposable local installation and separate synthetic owner, buyer and administrator sessions')

async function api(token,path,body,version,expected=200,key=randomUUID(),method=body?'POST':'GET'){
 const headers={Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':key}
 if(version)headers['If-Match']=String(version)
 const r=await fetch(base+path,{method,headers,body:body?JSON.stringify(body):undefined,redirect:'error'})
 assert.equal(r.status,expected)
 const raw=await r.text()
 assert.ok(!/XQQ?1-[0-9a-f]{48}/i.test(raw))
 return JSON.parse(raw).data
}

test('origin handover uses verified plot and valid card, creates one service activity and a private draft',async()=>{
 const crop='柑橘'+randomUUID().slice(0,5)
 const plot=await api(owner,'/plots',{name:'隔离测试果园',areaMu:5,crop,address:'模拟地址'})
 await api(admin,'/admin/plots/'+plot.id+'/verify',{approved:true},1)
 const request=await api(owner,'/card-requests',{kind:'issue',reason:'合成测试卡'})
 const application='/admin/card-requests/'+request.id
 await api(admin,application+'/review',{approved:true,reviewNote:'隔离测试'},1)
 const card=(await api(admin,application+'/register',{},2)).newCardId
 const nfc='XQ1-'+randomBytes(24).toString('hex'),qr='XQQ1-'+randomBytes(24).toString('hex')
 await api(admin,'/cards/'+card+'/tag',{tag:nfc},1,200,undefined,'PUT')
 await api(admin,'/cards/'+card+'/qr',{tag:qr},2,200,undefined,'PUT')
 const input={orderNo:'QA-'+randomUUID(),crop,variety:'模拟品种',grade:'一级',netGrams:2500,unitPriceFenKg:333,
   receivedAt:new Date().toISOString(),harvestDate:null,provinceCode:process.env.XQ_TEST_PROVINCE||'35'}
 const k=randomUUID()
 await api(owner,'/intakes',input,null,403)
 const row=await api(buyer,'/intakes',input,null,200,k)
 assert.deepEqual(row,await api(buyer,'/intakes',input,null,200,k))
 assert.equal(row.status,'pending')
 assert.equal(row.amountFen,833)
 const root='/intakes/'+row.id
 await api(buyer,root+'/draft',null,null,404)
 await api(buyer,root+'/match',{consent:false,cardToken:nfc},1,422)
 const matched=await api(buyer,root+'/match',{consent:true,cardToken:qr},1)
 assert.deepEqual(matched,{plots:[{id:plot.id,name:plot.name,crop}]})
 const body={consent:true,cardToken:nfc,plotId:plot.id},linkKey=randomUUID()
 await api(buyer,root+'/link',{...body,plotId:randomUUID()},1,422)
 const done=await api(buyer,root+'/link',body,1,200,linkKey)
 assert.deepEqual(done,await api(buyer,root+'/link',body,1,200,linkKey))
 assert.equal(done.version,2)
 await api(buyer,root+'/link',body,1,409)
 await api(buyer,root+'/activity',null,null,403)
 await api(buyer,'/farm-activities',null,null,403)
 const act=await api(owner,root+'/activity')
 assert.equal(act.id,done.activityId)
 assert.equal(act.source,'service')
 assert.equal(act.operation,'产地交售')
 assert.equal(act.plotId,plot.id)
 assert.ok(act.note.includes(input.orderNo))
 const draft=await api(buyer,root+'/draft')
 assert.equal(draft.status,'draft')
 assert.deepEqual(draft,await api(owner,root+'/draft'))
 assert.deepEqual(draft.missing,['采收日期'])
 const route='/data-exchange/county/trace'
 const preview=await api(admin,route+'/preview?'+new URLSearchParams({year:new Date().getFullYear(),crop}))
 assert.equal(preview.suppressed,true)
 assert.equal(preview.aggregate,null)
 assert.equal(preview.externalEnabled,false)
 await api(buyer,route+'/preview?'+new URLSearchParams({year:new Date().getFullYear(),crop}),null,null,403)
 await api(admin,route+'/submit',{},null,409)
 await api(admin,'/cards/'+card+'/lifecycle/retire',{reason:'合成测试完成'},3)
})
