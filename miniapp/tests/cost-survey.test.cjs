const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const session=require('../utils/session'),api=require('../utils/connection'),sv=require('../utils/cost-survey')
const ctx=(role='farmer',centerId='C')=>({mode:'backend',account:{id:'User'},identity:{org:'种植户甲',id:role,subjectId:role,role,centerId}})
const base='/cost-survey/participants',form={crop:'葡萄',town:'赛岐镇',areaMu:'8.015',year:sv.year()}
const row={...form,id:'S1',areaMu:8.015,subjectName:'种植户甲',version:1,status:'candidate',assist:false,report:null}
const report={id:'R1',revision:1,status:'approved',assisted:true,evidence:'REF-1',actualAreaMu:8,yieldKg:700,seedFen:0,
  fertilizerFen:2050,pesticideFen:11,otherInputsFen:0,laborFen:300000,rentFen:0,otherFen:0,totalFen:302061,outputFen:420000,reviewNote:'核对完成'}
const event=(key,value)=>({currentTarget:{dataset:{key}},detail:{value}})
const response=(items,page=1,hasNext=false)=>({items,page,hasNext,size:20,total:items.length})
const load=()=>{
  let def
  global.Page=o=>{def=o}
  const file=require.resolve('../pages/cost-survey/cost-survey')
  delete require.cache[file]
  require(file)
  const p={...def,data:structuredClone(def.data),setData(o){Object.assign(this.data,structuredClone(o))}}
  p.onLoad({})
  return p
}
const prepare=async()=>{
  const p=load()
  await p.onShow()
  p.add()
  for(const k of ['town','areaMu','crop'])p.edit(event(k,form[k]))
  return p
}
const tick=(p,values=['agree','assist'])=>p.consent(event('',values))
const writes=()=>calls.filter(c=>c.o.method==='POST')
let calls,urls,actor,reply
test.beforeEach(()=>{
  actor=ctx()
  calls=[];urls=[]
  session.current=()=>actor
  global.wx={redirectTo:o=>urls.push(o.url),navigateTo:o=>urls.push(o.url)}
  reply=(url,o)=>o.method==='POST'?{...row,assist:!!o.body.assist}:response([])
  api.request=async(url,o)=>{calls.push({url,o});return reply(url,o)}
})
test('无登录仅返回固定目标，非种植身份、开发演示身份与缺主体均不查询',async()=>{
  sv.open.call({data:{context:actor}})
  assert.deepEqual(urls,[sv.route])
  actor=null
  await load().onShow()
  assert.equal(urls.at(-1),'/pages/login/login?tab=costSurvey')
  for(actor of [ctx('supplier'),ctx('buyer'),ctx('center_admin'),ctx('family'),ctx('team'),{...ctx(),mode:'demo'},ctx('farmer','')]){
    sv.open.call({data:{context:actor}})
    const p=load();await p.onShow();p.add();await p.submit()
    assert.equal(p.data.stage,'blocked')
  }
  assert.equal(urls.length,2);assert.equal(calls.length,0)
})
test('只在我的和工作台放入口，首页无提醒，未访问不读成本数据',()=>{
  const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8')
  assert.match(read('tools/production/dashboard.wxml'),/role==='farmer'.*'cooperative'.*bindtap="openSurvey"/)
  assert.doesNotMatch(read('tools/production/index.wxml'),/openSurvey|成本调查/)
  assert.doesNotMatch(read('utils/cost-survey.js')+read('pages/cost-survey/cost-survey.js'),/input-sync|\/reports|\/export|requestSubscribeMessage|StorageSync|showModal/)
  for(const f of ['tools/export-preview.cjs','tools/package-prototype.cjs','tools/package-production.cjs','preview/server.cjs'])assert.match(read(f),/cost-survey/)
})
test('年度、品种和乡镇校验，面积保留三位，拦截电话、链接与卡标识',()=>{
  for(const data of [{year:1999},{year:sv.year()+2},{year:'2025'},{crop:''},{crop:'1234567'},{town:'https://test'},
    {town:'XQQ1-0000'},{areaMu:'1.0111'},{areaMu:'0'},{areaMu:'1000000001'},{areaMu:'1e1'}])
    assert.throws(()=>sv.payload({...form,...data},true,false))
  assert.equal(sv.payload({...form,areaMu:'0.001'},true,'true').assist,undefined)
  assert.equal(sv.payload({...form,year:sv.year()+1},true,true).assist,true)
})
test('代录默认关闭，单选代录不能代表自愿，普通登记只发送四项',async()=>{
  const p=await prepare()
  assert.equal(p.data.assist,false);assert.equal(p.data.agree,false)
  tick(p,['assist']);await p.submit();assert.equal(writes().length,0)
  tick(p,['agree']);await Promise.all([p.submit(),p.submit()])
  assert.equal(writes().length,1)
  const {o,url}=writes()[0]
  assert.equal(url,base);assert.equal(o.identity,'farmer');assert.ok(o.key);assert.equal(o.version,undefined)
  assert.deepEqual(o.body,{...form,areaMu:8.015});assert.equal(p.data.selected.assist,false)
})
test('合作社勾选授权后修改年度或品种要重选，正确授权只限本主体',async()=>{
  actor=ctx('cooperative')
  const p=await prepare()
  tick(p);p.edit(event('year','2'));assert.equal(p.data.form.year,form.year-1)
  assert.equal(p.data.assist,false);assert.equal(p.data.agree,false)
  tick(p);p.edit(event('crop','茶叶'));assert.equal(p.data.assist,false)
  p.edit(event('year','1'));p.edit(event('crop',form.crop))
  tick(p);await p.submit()
  assert.deepEqual(writes()[0].o.body,{...form,areaMu:8.015,assist:true})
  assert.equal(writes()[0].o.identity,'cooperative')
  assert.equal(p.data.selected.assist,true);assert.equal(p.data.form,null)
})
test('断网锁定原选项，重试相同幂等键，回执与请求不符时不宣告成功',async()=>{
  const p=await prepare()
  tick(p)
  reply=()=>{throw Error('断网')}
  await p.submit();tick(p,['agree']);p.edit(event('crop','茶叶'));p.cancel()
  assert.equal(p.data.locked,true);assert.equal(p.data.assist,true);assert.equal(p.data.form.crop,'葡萄')
  reply=()=>row
  await p.submit();assert.equal(p.data.stage,'form');assert.equal(p.data.locked,true)
  reply=()=>({...row,assist:true});await p.submit()
  assert.equal(p.data.stage,'detail')
  assert.equal(new Set(writes().map(w=>w.o.key)).size,1)
})
test('滚动分页核验，历史撤回也不可重复登记同年度品种',async()=>{
  reply=url=>url.includes('page=1')?response([{...row,id:'S2',year:form.year-1}],1,true):response([{...row,status:'withdrawn',assist:true}],2)
  const p=load();await p.onShow();await p.more()
  assert.equal(calls[1].url,base+'?page=2&size=20')
  assert.equal(p.data.rows[1].assist,false)
  p.add();for(const k of ['crop','town','areaMu'])p.edit(event(k,form[k]))
  tick(p);await p.submit();assert.match(p.data.notice,/已登记/)
  assert.equal(writes().length,0)
})
test('已报汇总展示所有成本和退回意见，零额不缺失，屏蔽无关字段',()=>{
  for(const status of ['submitted','approved','returned']){
    const r=sv.participant({...row,status:'confirmed',reference:'hidden',report:{...report,status,privateInfo:'hidden'}})
    assert.ok(r.report.label);assert.equal(r.report.entries.length,7)
    assert.equal(r.report.entries[0].value,'0.00');assert.equal(r.report.total,'3020.61')
    assert.equal(r.report.output,'4200.00');assert.equal(r.report.note,report.reviewNote)
    assert.equal(r.report.evidence,'REF-1');assert.doesNotMatch(JSON.stringify(r),/hidden/)
  }
  assert.throws(()=>sv.participant({...row,report:{...report,totalFen:0}}))
  assert.throws(()=>sv.participant({...row,status:'invalid'}))
})
test('撤回必须再确认，使用本单版本和幂等键，保留历史并停止授权',async()=>{
  const original={...row,status:'confirmed',version:5,assist:true,report}
  reply=(url,o)=>o.method==='POST'?{...original,status:'withdrawn',version:6,assist:false}:response([original])
  const p=load();await p.onShow();p.choose(event(row.id));p.askWithdraw();p.cancel()
  await p.submit();assert.equal(writes().length,0)
  p.askWithdraw();await Promise.all([p.submit(),p.submit()])
  assert.equal(writes().length,1)
  const {url,o}=writes()[0]
  assert.equal(url,base+'/S1/status');assert.deepEqual(o.body,{status:'withdrawn'})
  assert.equal(o.version,5);assert.ok(o.key)
  assert.equal(p.data.selected.assist,false);assert.equal(p.data.selected.closed,true)
  assert.equal(p.data.selected.report.total,'3020.61')
  p.askWithdraw();assert.equal(p.data.stage,'detail')
})
test('版本冲突先刷新，不能重复提交旧版本',async()=>{
  reply=()=>response([row]);const p=load();await p.onShow();p.choose(event(row.id));p.askWithdraw()
  reply=()=>{throw Object.assign(Error('过期'),{status:409})}
  await p.submit();await p.submit()
  assert.equal(writes().length,1);assert.equal(p.data.conflict,true);assert.match(p.data.notice,/刷新/)
})
test('切换身份、跨中心、退到后台时丢弃旧响应和未提交授权',async()=>{
  for(const change of [()=>{actor=ctx('cooperative')},()=>{actor=ctx('farmer','C2')},p=>p.onHide()]){
    actor=ctx();reply=()=>response([])
    const p=await prepare();tick(p)
    let resolve
    reply=()=>new Promise(done=>{resolve=done})
    const pending=p.submit();change(p);resolve({...row,assist:true})
    await pending
    assert.equal(p.data.selected,null);assert.equal(p.data.assist,false);assert.equal(p.data.form,null)
  }
})
test('汇总读取异常不得伪装成空档案或绕过初始读取失败继续登记',async()=>{
  reply=()=>response([row],4)
  const p=load();await p.onShow();p.add()
  assert.equal(p.data.stage,'list');assert.ok(p.data.notice)
  assert.equal(writes().length,0)
})
