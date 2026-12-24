import { randomUUID } from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'

const { XQ_ISOLATED_TEST, XQ_SURVEY_BASE: base, XQ_SURVEY_OWNER: owner, XQ_SURVEY_ADMIN: admin } = process.env
if (XQ_ISOLATED_TEST !== 'YES' || !/^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/.test(base) || !owner || !admin)
  throw Error('Requires an isolated disposable loopback service and two distinct synthetic sessions')

async function request(token, path, body, version, expected=200, key=randomUUID()) {
  const headers = {Authorization:'Bearer '+token, 'Content-Type':'application/json', 'Idempotency-Key':key}
  if(version) headers['If-Match'] = String(version)
  const r = await fetch(base+'/cost-survey'+path, {
    method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,redirect:'error'
  })
  assert.equal(r.status,expected)
  return (await r.json()).data
}

test('survey consent, review, restricted draft, correction, withdrawal', async()=>{
  const run = randomUUID().slice(0,6), crop = '合成样本'+run, year = 2026
  const body = {town:'合成乡镇',areaMu:5.5,crop,year}
  const exportPath = '/export?'+new URLSearchParams({crop,year})
  const draft = async() => (await request(admin,exportPath)).items
  const key = randomUUID()
  let p = await request(owner,'/participants',body,null,200,key)
  assert.deepEqual(p,await request(owner,'/participants',body,null,200,key))
  const root = '/participants/'+p.id
  const state = (token,status,extra={},expected=200)=>request(token,root+'/status',{status,...extra},p.version,expected)
  const report = {actualAreaMu:5.125,seedFen:1,fertilizerFen:2,pesticideFen:3,otherInputsFen:4,laborFen:5,rentFen:6,otherFen:7,yieldKg:30,outputFen:300}
  const review = (status,reviewNote='')=>request(admin,root+'/reports/'+p.report.id+'/review',{status,reviewNote},p.version)
  await request(owner,'/participants',body,null,409)
  await request(owner,exportPath,null,null,403)
  await request(owner,root+'/reports',report,p.version,409)
  await state(owner,'recommended',{},403)
  p = await state(admin,'recommended')
  await state(admin,'confirmed',{},422)
  const sampleCode = 'TEST-'+run
  p = await state(admin,'confirmed',{sampleCode,reference:'仅供模拟联调'})
  assert.equal(p.report,null)
  p = await request(owner,root+'/reports',report,p.version)
  assert.equal(p.report.totalFen,28)
  assert.deepEqual(await draft(),[])
  p = await review('approved')
  assert.deepEqual(await draft(),[{...report,totalFen:28,sampleCode,crop,year}])
  p = await review('returned','请核对')
  assert.deepEqual(await draft(),[])
  p = await request(owner,root+'/reports',{...report,otherFen:8},p.version)
  assert.equal(p.report.totalFen,29)
  assert.equal((await request(owner,root+'/reports')).total,2)
  p = await review('approved')
  assert.equal((await draft())[0].totalFen,29)
  p = await state(owner,'withdrawn')
  assert.deepEqual(await draft(),[])
  await request(owner,root+'/reports',report,p.version,409)
})
