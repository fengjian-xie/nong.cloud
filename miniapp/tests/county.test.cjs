const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const api=require('../utils/connection'),session=require('../utils/session'),c=require('../utils/county')
const role=(role='farmer',permissions=[])=>({mode:'backend',account:{id:'A'},identity:{id:role,role,centerId:'C',subjectId:'S'},permissions})
const center=role('center_admin',['center.manage'])
const base='/county-services',orgs={items:[{id:'P:1',name:'机构甲'},{id:'P:2',name:'机构乙'}],partner:false}
const year=c.beijing().year
const fee={id:'F',version:1,subjectName:'种植户',partnerName:'机构甲',partnerId:'P:1',status:'submitted',title:'农资采购',detail:'采购计划',amountFen:123401,createdAt:'2026-01-03T10:00:00Z'}
const repair={id:'R',version:1,kind:'repair',title:'喷雾器',status:'submitted',detail:'电机不转',amountFen:null,subjectName:'种植户',createdAt:fee.createdAt}
const course={id:'C',version:2,title:'绿色防控',location:'培训室',startsAt:(new Date(Date.now()+86400000)).toISOString(),capacity:2,enrolled:1,attended:0,mine:null,status:'open'}
const boards=[{kind:'produce',rows:[{label:'葡萄',value:5.135}]},{kind:'repair',rows:[{label:'喷雾器',value:1}]},
  {kind:'training',rows:[]},{kind:'services',rows:[]}]
const ev=(id,value)=>({currentTarget:{dataset:{id}},detail:{value}})
const paged=(items,page=1,hasNext=false)=>({page,items,hasNext,total:items.length,size:100})
const posts=()=>calls.filter(w=>w.options.method==='POST')
let ctx,calls,urls,handle
function load(view){
  let def
  global.Page=o=>{def=o}
  const file=require.resolve('../pages/county/county')
  delete require.cache[file];require(file)
  const p={...def,data:structuredClone(def.data),setData(x){Object.assign(this.data,structuredClone(x))}}
  p.onLoad({view});return p
}
async function page(view){
  const p=load(view)
  await p.onShow();return p
}
const startFinance=async()=>{
  const p=await page('finance')
  p.add();p.institution(ev('',0))
  p.edit(ev('title',fee.title));p.edit(ev('amount','1234.01'));p.edit(ev('detail',fee.detail))
  return p
}
test.beforeEach(()=>{
  ctx=role();calls=[];urls=[]
  session.current=()=>ctx
  global.wx={setNavigationBarTitle(){},navigateTo:o=>urls.push(o.url),redirectTo:o=>urls.push(o.url)}
  api.request=async(url,options)=>{calls.push({url,options});return handle(url,options)}
  handle=url=>url.endsWith('/partners')?orgs:url.endsWith('/finance')?fee:url.endsWith('/tickets')?repair:
    url.includes('rankings?')?{year,boards}:paged([])
})
test('配套服务限九类业务主体和拥有中心权限的管理员，登录只返回指定路径',async()=>{
  for(ctx of [null,role('family'),role('consumer'),role('lab'),role('center_admin'),{...role(),mode:'demo'}]){
    assert.equal(c.menu(ctx).length,0)
    const p=await page('training')
    if(ctx)assert.equal(p.data.stage,'blocked')
  }
  assert.deepEqual(urls,['/pages/login/login?tab=county-training']);assert.equal(calls.length,0)
  for(const id of ['farmer','cooperative','buyer','supplier','machine','team','protection','warehouse','processor','center_admin']){
    ctx=id==='center_admin'?center:role(id)
    assert.equal(c.menu(ctx).length,4)
    c.open.call({data:{context:ctx}},ev('training'));assert.equal(urls.at(-1),c.route+'training')
  }
  assert.equal((await page('training&id=unknown')).data.stage,'blocked')
})
test('未开通机构不能提交仍可看历史，未获明确许可不能转交',async()=>{
  handle=url=>url.endsWith('/partners')?{partner:false,items:[]}:paged([fee])
  const p=await page('finance');p.add()
  assert.equal(p.data.stage,'list');assert.equal(p.data.list.length,1)
  assert.match(p.data.hint,/暂无已开通/)
  assert.throws(()=>c.build({...ctx,partner:false,partners:[]},'finance',{...fee,consent:true,amount:'88'}))
})
test('选定机构、单独授权和精确分必需，修改对象或表单须重新选择授权',async()=>{
  const p=await startFinance()
  assert.equal(p.data.form.consent,false)
  await p.save();assert.match(p.data.error,/同意/);assert.equal(posts().length,0)
  p.consent(ev('', ['ok']));p.institution(ev('',1));assert.equal(p.data.form.consent,false)
  p.institution(ev('',0));p.consent(ev('',['ok']));p.edit(ev('amount','1'))
  assert.equal(p.data.form.consent,false);p.edit(ev('amount','1234.01'))
  p.consent(ev('',['ok']));await Promise.all([p.save(),p.save()])
  const {url,options}=posts()[0];assert.equal(posts().length,1)
  assert.equal(url,base+'/finance')
  assert.deepEqual(options.body,{partnerId:'P:1',title:fee.title,detail:fee.detail,amountFen:123401,consent:true})
  assert.equal(p.data.selected.label,'已转交');assert.equal(p.data.selected.amount,'1234.01')
  assert.deepEqual(p.data.actions.map(a=>a.id),['cancel'])
})
test('金融机构只能接收、退回、完成对接，中心只读且不提供财务动作',async()=>{
  for(const partner of [true,false]){
    ctx=partner?role('supplier'):center
    handle=(url,options)=>url.endsWith('/partners')?{items:[],partner}:options.method==='POST'?{...fee,status:'accepted',version:2}:paged([fee])
    const p=await page('finance')
    p.add();assert.equal(p.data.stage,'list')
    p.open(ev('F'));p.select(ev('cancel'));assert.equal(p.data.stage,'detail')
    if(!partner){assert.equal(p.data.actions.length,0);continue}
    p.select(ev('accept'));await p.save()
    assert.equal(posts()[0].url,base+'/finance/F/actions');assert.equal(posts()[0].options.version,1)
    assert.equal(p.data.selected.label,'机构已接收')
    p.select(ev('complete'));await p.save()
    assert.equal(posts().length,1);assert.match(p.data.error,/说明/)
  }
  assert.ok(calls.every(v=>!v.url.includes('ledger')))
})
test('金融限定一机构和真实额度，防止伪造机构、长号和非预期字段',()=>{
  const actor={...ctx,partner:false,partners:orgs.items},form={...fee,amount:'0.01',consent:true}
  assert.equal(c.build(actor,'finance',form).amountFen,1)
  for(const bad of [{amount:'0'},{amount:'0.011'},{amount:'1000000000.01'},{consent:'true'},{partnerId:'other'},
    {partnerName:'机构乙'},{detail:'12345678901'},{title:'XQ1-SAMPLE'},{detail:'http://example'}])
    assert.throws(()=>c.build(actor,'finance',{...form,...bad}))
  assert.throws(()=>c.build({...actor,partner:true},'finance',form))
})
test('有权申请主体撤回须确认，机构或中心不可替其撤回',async()=>{
  handle=(url,o)=>url.endsWith('/partners')?orgs:o.method==='POST'?{...fee,status:'cancelled',version:2}:paged([fee])
  const p=await page('finance');p.open(ev('F'));p.select(ev('cancel'))
  assert.equal(posts().length,0);await p.save()
  assert.equal(p.data.selected.label,'已撤回');assert.deepEqual(posts()[0].options.body,{action:'cancel',note:''})
  assert.deepEqual(p.data.actions,[])
})
test('培训课程开课前报名与取消，名额满和开课后不可报名',async()=>{
  handle=(url,o)=>o.method==='POST'?{...course,version:3,mine:'enrolled',enrolled:2}:paged([course])
  const p=await page('training');p.open(ev('C'));p.select(ev('join'));await p.save()
  assert.equal(posts()[0].url,base+'/courses/C/actions')
  assert.deepEqual(posts()[0].options.body,{action:'join'})
  assert.deepEqual(p.data.actions.map(a=>a.id),['leave'])
  handle=()=>({...course,version:4});p.select(ev('leave'));await p.save()
  assert.equal(posts()[1].options.version,3);assert.equal(p.data.selected.mine,null)
  for(const props of [{status:'closed'},{enrolled:2},{startsAt:'2020-01-01T05:00:00Z'}])
    assert.deepEqual(c.actions(ctx,'training',{...course,...props}),[])
  await assert.rejects(c.roster(ctx,course,1))
})
test('中心办班按北京时区校验、开课后逐主体签到、结课',async()=>{
  ctx=center
  const form={title:'绿色防控',location:'培训室',date:(year+1)+'-01-02',time:'08:30',capacity:'20'}
  assert.equal(c.build(ctx,'training',form).startsAt,(year+1)+'-01-02T00:30:00.000Z')
  for(const bad of [{capacity:'1001'},{capacity:'0'},{date:'2001-01-02'},{date:(year+1)+'-02-30'}])
    assert.throws(()=>c.build(ctx,'training',{...form,...bad}))
  const active={...course,startsAt:'2020-01-01T00:00:00Z'}
  const enrol={id:'U1',subjectName:'某合作社',status:'enrolled'}
  handle=(url,o)=>url.includes('/roster?')?paged([enrol]):o.method==='POST'?{...active,attended:1,version:3}:paged([active])
  const p=await page('training');p.open(ev('C'));await p.select(ev('roster'))
  p.attend(ev('wrong'));assert.equal(p.data.stage,'roster')
  p.attend(ev('U1'));assert.equal(p.data.person.subject,enrol.subjectName)
  await p.save();assert.deepEqual(posts()[0].options.body,{action:'attend',registrationId:'U1'})
  assert.equal(p.data.selected.attended,1)
  p.back();p.select(ev('close'));handle=()=>({...active,attended:1,status:'closed',version:4})
  await p.save();assert.equal(p.data.selected.status,'closed')
})
test('报修保留固定类别和故障描述，不收金额，中心按版本受理和完成',async()=>{
  const p=await page('repair');p.add();p.edit(ev('title','0'));p.edit(ev('detail',repair.detail))
  await p.save();assert.deepEqual(posts()[0].options.body,{kind:'repair',title:'喷雾器',detail:repair.detail,amountFen:null})
  assert.equal(posts()[0].url,base+'/tickets')
  assert.deepEqual(p.data.actions.map(a=>a.id),['cancel'])
  ctx=center
  handle=(url,o)=>o.method==='POST'?{...repair,status:'accepted',version:2}:paged([repair])
  const a=await page('repair');a.open(ev('R'));a.select(ev('accept'));await a.save()
  assert.equal(posts()[1].options.version,1)
  a.select(ev('complete'));await a.save();assert.equal(posts().length,2)
  a.edit(ev('note','现场完成'));handle=()=>({...repair,status:'completed',version:3})
  await a.save();assert.equal(posts()[2].options.version,2)
  assert.equal(a.data.selected.label,'已完成')
})
test('四榜只接受对应年度和分类的汇总，空榜不补样本，敏感标签与乱序拒绝',async()=>{
  const p=await page('rankings')
  assert.equal(p.data.boards.length,4);assert.equal(p.data.boards[0].rows[0].value,5.135)
  p.board(ev(1));assert.deepEqual(p.data.boards[p.data.index].rows,[])
  handle=()=>({year:year-1,boards});await p.year(ev('',1))
  assert.equal(calls.at(-1).url,base+'/rankings?year='+(year-1))
  for(const bad of [{year:year-1,boards},{year,boards:boards.slice(1)},{year,boards:[{kind:'produce',rows:[{label:'12345678900',value:88}]},...boards.slice(1)]},
    {year,boards:[{kind:'produce',rows:[{label:'苹果',value:1},{label:'葡萄',value:2}]},...boards.slice(1)]}]){
    handle=()=>bad;await assert.rejects(c.ranking(ctx,year))
  }
})
test('网络不明锁原单重试，版本冲突只允许刷新，旧回包与身份切换隔离',async()=>{
  const p=await startFinance()
  p.consent(ev('',['ok']))
  handle=()=>{throw Error('断网')};await p.save()
  assert.equal(p.data.locked,true);p.institution(ev('',1));assert.equal(p.data.form.partnerId,'P:1')
  handle=()=>{throw Object.assign(Error(),{status:409})};await p.save();await p.save()
  assert.equal(posts().length,2);assert.equal(posts()[0].options.key,posts()[1].options.key)
  assert.equal(p.data.conflict,true)
  let done
  handle=()=>new Promise(resolve=>{done=resolve})
  const request=p.reload();ctx=role('cooperative');done(orgs);await request
  assert.equal(p.data.stage,'blocked');assert.deepEqual(p.data.form,{})
})
test('合作机构响应与选择不符绝不提示成功，离开页面清除授权草稿',async()=>{
  const p=await startFinance();p.consent(ev('',['ok']))
  handle=()=>({...fee,partnerId:'P:2'})
  await p.save();assert.equal(p.data.selected,null);assert.equal(p.data.locked,true)
  p.onHide();assert.deepEqual(p.data.form,{});assert.deepEqual(p.data.partners,[])
})
test('分页不重叠，目录和联网包保留四个入口，隔离财务及个人数据接口',async()=>{
  handle=url=>url.includes('page=1')?paged([course],1,true):paged([{...course,id:'C2'}],2)
  const p=await page('training');await p.next()
  assert.equal(p.data.list[0].id,'C2');await p.prev();assert.equal(p.data.page,1)
  const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8')
  for(const f of ['tools/production/index','tools/production/dashboard','pages/services/services','pages/connected/connected'])
    assert.match(read(f+'.wxml'),/openCounty/)
  assert.doesNotMatch(read('utils/county.js')+read('pages/county/county.js'),/finance\.manage|ledger|settle|finance-desk/)
})
