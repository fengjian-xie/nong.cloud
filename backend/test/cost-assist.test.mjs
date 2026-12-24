import {randomUUID} from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'

const {XQ_ISOLATED_TEST, XQ_SURVEY_BASE:base, XQ_SURVEY_OWNER:owner, XQ_SURVEY_ADMIN:editor,
       XQ_SURVEY_ALIAS:alias, XQ_SURVEY_REVIEWER:reviewer, XQ_SURVEY_FOREIGN:foreign}=process.env
if(XQ_ISOLATED_TEST!=='YES' || !/^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/.test(base)
    || ![owner,editor,alias,reviewer,foreign].every(Boolean))
  throw Error('Requires an isolated disposable local service, grower, two accounts of an editor, independent reviewer and foreign administrator')

async function request(token,path,body,version,expected=200,key=randomUUID()){
  const headers={'Content-Type':'application/json','Idempotency-Key':key,Authorization:'Bearer '+token}
  if(version) headers['If-Match']=String(version)
  const response=await fetch(base+'/cost-survey'+path,{
    headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,redirect:'error'
  })
  assert.equal(response.status,expected)
  return (await response.json()).data
}

test('opt-in and annual evidence required, independent review at person level, withdrawal keeps history',async()=>{
  const run=randomUUID().slice(0,5),year=2026,register={town:'模拟乡镇',areaMu:3,year}
  const report={actualAreaMu:2.5,seedFen:1,fertilizerFen:2,pesticideFen:3,otherInputsFen:4,
    laborFen:5,rentFen:6,otherFen:7,yieldKg:20,outputFen:150}
  const draft={...report,evidence:'TEST-2026.B_A'}
  const submit=async (authorized)=>{
    const crop='演练'+run+(authorized?'A':'B')
    const body=authorized?{...register,crop,assist:true}:{...register,crop}
    const p=await request(owner,'/participants',body)
    assert.equal(p.assist,authorized)
    const root='/participants/'+p.id
    await request(reviewer,root+'/status',{status:'recommended'},1)
    await request(reviewer,root+'/status',{status:'confirmed',reference:'模拟核验',sampleCode:'S-'+run},2)
    return {root,crop}
  }
  const no=await submit(false)
  await request(editor,no.root+'/assisted-reports',draft,3,403)
  const {root,crop}=await submit(true)
  const path=root+'/assisted-reports'
  await request(owner,path,draft,3,403)
  await request(foreign,path,draft,3,404)
  await request(editor,root+'/reports',report,3,403)
  await request(editor,path,report,3,422)
  for(const evidence of ['    ','张三','XQQ1-aaaa','Code-1234567','A'.repeat(49)])
    await request(editor,path,{...draft,evidence},3,422)
  const k=randomUUID()
  const p=await request(editor,path,draft,3,200,k)
  assert.deepEqual(await request(editor,path,draft,3,200,k),p)
  const r=p.report
  assert.ok(r.assisted && r.selfEntered)
  assert.equal(r.evidence,draft.evidence)
  for(const [a,self] of [[owner,false],[alias,true],[reviewer,false]]) {
    const history=await request(a,root+'/reports')
    assert.deepEqual(history.items,[{...r,selfEntered:self}])
  }
  const review=root+'/reports/'+r.id+'/review'
  for(const a of [alias,editor]){
    await request(a,review,{status:'approved'},4,403)
    await request(a,review,{status:'returned',reviewNote:'模拟退回'},4,403)
  }
  await request(foreign,review,{status:'approved'},4,404)
  const approved=await request(reviewer,review,{status:'approved'},4)
  assert.equal(approved.report.selfEntered,false)
  assert.equal(approved.report.evidence,draft.evidence)
  const read=async()=> (await request(reviewer,'/export?'+new URLSearchParams({year,crop}))).items
  assert.deepEqual(await read(),[{...report,year,crop,totalFen:28,sampleCode:'S-'+run}])
  const gone=await request(owner,root+'/status',{status:'withdrawn'},5)
  assert.equal(gone.assist,false)
  assert.equal(gone.report.evidence,draft.evidence)
  await request(editor,path,draft,6,409)
  assert.deepEqual(await read(),[])
})
