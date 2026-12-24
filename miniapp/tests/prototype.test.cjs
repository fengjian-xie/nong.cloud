const test=require('node:test'), assert=require('node:assert/strict'), path=require('node:path')
const store=new Map(), calls=[]
global.wx={getStorageSync:k=>store.get(k)??'',setStorageSync:(k,v)=>store.set(k,v),removeStorageSync:k=>store.delete(k),getStorageInfoSync:()=>({keys:[...store.keys()]}),navigateTo:opts=>calls.push(opts),redirectTo:opts=>calls.push(opts),setNavigationBarTitle:()=>{},showToast:()=>{},switchTab:opts=>calls.push(opts),showModal:opts=>calls.push(opts)}
const session=require('../utils/session'), catalog=require('../utils/catalog'), ui=require('../utils/module-ui')
function page(name){let spec;global.Page=p=>spec=p;const file=path.resolve(__dirname,'../pages/'+name+'/'+name+'.js');delete require.cache[file];require(file);delete global.Page;return Object.assign({},spec,{data:JSON.parse(JSON.stringify(spec.data||{})),setData(next){Object.assign(this.data,next)}})}
test.beforeEach(()=>{store.clear();calls.length=0})
test('游客不自动登录',()=>{assert.equal(session.current(),null);session.requireSession('workspace');assert.match(calls[0].url,/login/);assert.equal(session.current(),null)})
test('同一会话从种植户切到农服队，无二次登录',()=>{const first=session.login('farmer-team');const switched=session.switchIdentity(first.account.identities[1].id);assert.equal(switched.loginId,first.loginId);assert.equal(switched.identity.role,'team');assert.equal(calls.length,0)})
test('未绑定身份不可切换',()=>{session.login('farmer-team');assert.throws(()=>session.switchIdentity('buyer-demo:buyer'));assert.equal(session.current().identity.role,'farmer')})
test('不同主体草稿隔离，并可切回恢复',()=>{const c=session.login('farmer-team');session.save('draft',[1]);session.switchIdentity(c.account.identities[1].id);assert.deepEqual(session.read('draft',[]),[]);session.save('draft',[2]);session.switchIdentity(c.account.identities[0].id);assert.deepEqual(session.read('draft',[]),[1])})
test('退出清理所有身份，但保留无关用户数据',()=>{const c=session.login('farmer-team');store.set('unrelated','keep');session.save('draft',[1]);session.switchIdentity(c.account.identities[1].id);session.save('draft',[2]);session.logout();assert.equal(session.current(),null);assert.deepEqual([...store.entries()],[['unrelated','keep']])})
test('非法或过期格式的本地演示身份失败关闭',()=>{store.set(session.KEY,{accountId:'farmer-team',identityId:'buyer-demo:buyer',mode:'demo'});assert.equal(session.current(),null);assert.equal(store.has(session.KEY),false)})
test('11业务角色及消费者都有工作台；无财务或分账入口',()=>{const roles=new Set(catalog.accounts.flatMap(a=>a.identities.map(i=>i.role)));assert.equal(roles.size,12);assert.equal(roles.has('platform'),false);assert.equal(roles.has('center'),false);for(const a of catalog.accounts)for(const i of a.identities)for(const m of catalog.modules(i.role)){assert.ok(ui.get(m.id));assert.doesNotMatch(m.title,/分账|商户结算/)}assert.equal(catalog.moduleById('farmer','membership'),null)})
test('私有业务页拒绝未经授权角色',()=>{session.login('farmer-team');const p=page('module');p.onLoad({id:'membership'});assert.equal(p.data.definition,null);assert.match(p.data.error,/不可查看/);const cards=page('cards');session.switchIdentity(session.current().account.identities[1].id);cards.onShow();assert.equal(cards.data.context,null)})
function selectOperation(p,operation){ p.choose({currentTarget:{dataset:{operation}}}) }
test('访客从首页确认演示身份后进入农事卡，非卡片角色回工作台',()=>{
 const home=page('index')
 home.onShow()
 home.openCards()
 assert.equal(calls.at(-1).url,'/pages/login/login?tab=cards')
 const login=page('login')
 login.onLoad({tab:'cards'})
 login.enter()
 assert.equal(session.current(),null)
 login.acknowledge({detail:{value:['demo']}})
 login.enter()
 assert.equal(calls.at(-1).url,'/pages/cards/cards')
 home.onShow()
 home.openCards()
 assert.equal(calls.at(-1).url,'/pages/cards/cards')
 session.switchIdentity(session.current().account.identities[1].id)
 home.onShow()
 home.openCards()
 assert.equal(calls.at(-1).url,'/pages/workspace/workspace')
})
test('手动开工收工、返回恢复、重复点击去重，不改动旧设备数据',()=>{
 session.login('farmer-team')
 session.save('card-events',[{id:'legacy'}])
 const p=page('cards')
 p.onShow()
 p.start()
 assert.ok(p.data.error)
 selectOperation(p,'采收')
 p.changePlot({detail:{value:' 南坡地块 '}})
 p.start()
 const id=p.data.current.id
 p.start()
 selectOperation(p,'修剪')
 const second=page('cards')
 second.onShow()
 assert.equal(second.data.current.id,id)
 assert.equal(second.data.current.operation,'采收')
 second.finish()
 second.finish()
 assert.equal(second.data.records.length,1)
 assert.equal(second.data.records[0].plot,'南坡地块')
 assert.equal(second.data.current,null)
 assert.deepEqual(session.read('card-events',[]),[{id:'legacy'}])
 p.onShow()
 assert.equal(p.data.records[0].operation,'采收')
 assert.ok(p.data.records[0].duration)
})
test('作业记录按身份隔离，旧页不能结束别人的作业',()=>{
 const c=session.login('family-farmer'),p=page('cards')
 p.onShow()
 selectOperation(p,'灌溉')
 p.start()
 session.switchIdentity(c.account.identities[1].id)
 const other=page('cards')
 other.onShow()
 assert.equal(other.data.current,null)
 selectOperation(other,'除草')
 other.start()
 p.finish()
 assert.equal(p.data.context,null)
 other.onShow()
 assert.equal(other.data.current.operation,'除草')
 session.switchIdentity(c.account.identities[0].id)
 p.onShow()
 assert.equal(p.data.current.operation,'灌溉')
})
test('本地空间不足会保留原作业，拒绝误报收工成功',()=>{
 session.login('farmer-team')
 const p=page('cards')
 p.onShow()
 selectOperation(p,'疏果')
 p.start()
 const save=wx.setStorageSync
 try {
  wx.setStorageSync=()=>{throw new Error('full')}
  p.finish()
  assert.match(p.data.error,/保存失败/)
  assert.equal(p.data.current.operation,'疏果')
 } finally { wx.setStorageSync=save }
})
test('成本参考×1.35，空白/负数拒绝',()=>{session.login('farmer-team');const p=page('module');p.onLoad({id:'costs'});p.calculate();assert.ok(p.data.error);Object.assign(p.data,{laborDays:'10',dailyPrice:'200',materials:'1000',other:'500',yieldKg:'1000',markup:'35'});p.calculate();assert.equal(p.data.costResult.cash,'1500.00');assert.equal(p.data.costResult.complete,'3500.00');assert.equal(p.data.costResult.reference,'4.73');p.data.laborDays='-1';p.calculate();assert.ok(p.data.error)})
test('草稿保存仅在当前身份下，切换后旧页面不能写入',()=>{const c=session.login('farmer-team');const p=page('module');p.onLoad({id:'sales'});p.data.fields.forEach(f=>f.value='测试');p.save();assert.equal(p.data.draftCount,1);assert.match(p.data.drafts[0].status,/未提交/);session.switchIdentity(c.account.identities[1].id);p.save();assert.match(p.data.error,/身份已改变/);assert.deepEqual(session.read('draft:sales',[]),[])})
test('服务模拟止于待独立验收，不允许自行验收',()=>{const c=session.login('farmer-team');session.switchIdentity(c.account.identities[1].id);const p=page('module');p.onLoad({id:'services'});for(let i=0;i<10;i++)p.advance();assert.equal(session.read('service-step',0),3);assert.match(p.data.notice,/待独立验收/);assert.doesNotMatch(p.data.notice,/已完成/)})
test('添加角色使用下拉，地址联动清除旧乡镇且不自动提权',()=>{session.login('farmer-team');const p=page('module');p.onLoad({id:'application'});p.data.fields.forEach(f=>f.value='测试');p.save();assert.equal(p.data.draftCount,0);p.roleChange({detail:{value:5}});p.regionChange({detail:{value:['福建省','宁德市','福安市']}});p.townChange({detail:{value:4}});p.detailAddressChange({detail:{value:'狮子头村测试地址'}});p.save();assert.equal(p.data.draftCount,1);assert.equal(p.data.drafts[0].application.town,'赛岐镇');assert.equal(session.current().account.identities.length,3);p.regionChange({detail:{value:['浙江省','温州市','泰顺县']}});assert.equal(p.data.townIndex,-1);assert.deepEqual(p.data.towns,[])})
test('全部注册页面和素材存在，AppID不变，域名校验开启',()=>{const fs=require('node:fs');const root=path.resolve(__dirname,'..'), config=require('../app.json'), project=require('../project.config.json');assert.equal(config.pages.length,20);assert.ok(config.pages.includes('pages/county/county'));assert.ok(config.pages.includes('pages/cost-survey/cost-survey'));assert.ok(config.pages.includes('pages/origin-buy/origin-buy'));assert.ok(config.pages.includes('pages/store-tap/store-tap'));assert.ok(config.pages.includes('pages/input-sales/input-sales'));assert.ok(config.pages.includes("pages/delivery/delivery"));assert.ok(config.pages.includes("pages/fence/fence"));assert.ok(config.pages.includes("pages/visits/visits"));assert.ok(config.pages.includes('pages/connected/connected'));assert.equal(project.appid,'wx8e467f0ee6022a34');assert.equal(project.setting.urlCheck,true);for(const p of config.pages)for(const e of ['js','json','wxml','wxss'])assert.ok(fs.existsSync(path.join(root,p+'.'+e)));for(const t of config.tabBar.list)for(const key of ['iconPath','selectedIconPath'])assert.ok(fs.existsSync(path.join(root,t[key])));assert.equal(config.pages.some(p=>/settlement|finance/.test(p)),false)})
test('多人出工可超过366人天，加价超过100%或超大金额拒绝',()=>{session.login('farmer-team');const p=page('module');p.onLoad({id:'costs'});Object.assign(p.data,{laborDays:'500',dailyPrice:'200',materials:'1000',other:'500',yieldKg:'10000',markup:'35'});p.calculate();assert.equal(p.data.costResult.complete,'101500.00');p.data.markup='101';p.calculate();assert.match(p.data.error,/0–100/);p.data.markup='35';p.data.laborDays='100000000';p.data.dailyPrice='100000000';p.calculate();assert.match(p.data.error,/安全金额/)})
test('农场关注、意向及售后均本地，意向不等于合同，异步确认检查身份',()=>{const c=session.login('farmer-team');const p=page('farm');p.open({currentTarget:{dataset:{id:p.data.farms[0].id}}});p.search({detail:{value:'不存在'}});assert.equal(p.data.filtered.length,0);p.follow();assert.equal(p.data.followed,true);p.contract();assert.equal(p.data.tab,'contract');p.intention();calls.at(-1).success({confirm:true});assert.equal(p.data.intent,true);assert.equal(p.data.tab,'tracking');p.data.afterSale='测试问题';p.saveAfterSale();assert.equal(p.data.savedAfterSale,'测试问题');p.intention();const callback=calls.at(-1).success;session.switchIdentity(c.account.identities[1].id);callback({confirm:true});assert.match(p.data.error,/身份或农场/);assert.equal(session.read('farm-intent:'+p.data.selected.id,false),false)})
test('消息按当前身份已读、过滤、跳转，另一身份不会继承已读状态',()=>{const c=session.login('farmer-team');const p=page('message');p.onShow();const id=p.data.messages[0].id;p.open({currentTarget:{dataset:{id}}});assert.equal(p.data.selected.read,true);p.related();assert.ok(calls.at(-1).url);p.readAll();p.category({currentTarget:{dataset:{id:'未读'}}});assert.equal(p.data.filtered.length,0);session.switchIdentity(c.account.identities[1].id);p.onShow();assert.ok(p.data.unread>0);session.logout();p.onShow();assert.equal(p.data.messages.length,0)})
test('游客可看帮助，私有问题需登录且不真实拨号',()=>{const p=page('help');p.onShow();assert.ok(p.data.faqs.length);p.data.description='测试卡片同步问题';p.save();assert.match(calls.at(-1).url,/login/);p.hotline();assert.match(calls.at(-1).content,/不拨号/);assert.equal(session.current(),null)})
test('帮助问题按账号身份隔离，回访只留本地意向，旧身份不能写入',()=>{const c=session.login('farmer-team');const p=page('help');p.onShow();p.data.description='测试卡片同步问题，请协助核对';p.data.methodIndex=1;p.save();assert.equal(p.data.tickets.length,1);assert.equal(p.data.selectedTicket.status,'本地待受理');assert.match(p.data.notice,/未拨号/);session.switchIdentity(c.account.identities[2].id);p.save();assert.match(p.data.error,/身份已改变/);p.onShow();assert.equal(p.data.tickets.length,0);session.switchIdentity(c.account.identities[0].id);p.onShow();assert.equal(p.data.tickets.length,1)})
test('帮助登记拒绝空说明、错误分类和演示个人联系方式',()=>{session.login('farmer-team');const p=page('help');p.onShow();p.save();assert.ok(p.data.error);p.data.description='联系电话13812345678';p.save();assert.match(p.data.error,/隐私/);p.data.description='测试问题没有真实隐私信息';p.data.categoryIndex=999;p.save();assert.equal(p.data.tickets.length,0)})

test('农事卡翻面不改变收货草稿、所选作业或本机记录', () => {
 session.login('farmer-team')
 const home = page('index'), cards = page('cards')
 home.edit()
 home.changeBatch({detail:{value:'测试批次'}})
 cards.onShow()
 selectOperation(cards,'采收')
 cards.start()
 cards.finish()
 selectOperation(cards,'灌溉')
 for (const screen of [home, cards]) {
  const initial = JSON.parse(JSON.stringify(screen.data))
  assert.equal(initial.cardBack, false)
  screen.flipCard()
  assert.deepEqual(screen.data, {...initial,cardBack:true})
  screen.flipCard()
  assert.deepEqual(screen.data, initial)
 }
})
test('公众号业务入口登录后仅回固定页面，不携带外来网址、线索、地块或权限参数',()=>{
 for(const [name,query,tab,url] of [
  ['visits',{id:'v'},'visits','/pages/visits/visits'],
  ['visits',{view:'trackers',id:'v'},'trackers','/pages/visits/visits?view=trackers'],
  ['visits',{view:'rules',id:'v'},'rules','/pages/visits/visits?view=rules'],
  ['fence',{plotId:'p'},'fence','/pages/fence/fence'],
  ['cards',{manual:'1'},'cards','/pages/cards/cards']
 ]){
  store.clear();calls.length=0
  const entry=page(name)
  entry.onLoad({...query,returnUrl:'https://example.org',role:'center_admin'})
  entry.onShow()
  assert.equal(session.current(),null)
  assert.equal(calls.at(-1).url,'/pages/login/login?tab='+tab)
  const login=page('login')
  login.onLoad({tab,returnUrl:'/pages/connected/connected',id:'i',plotId:'p'})
  login.acknowledge({detail:{value:['demo']}})
  login.enter()
  assert.equal(calls.at(-1).url,url)
  assert.equal(session.current().identity.role,'farmer')
 }
 for(const tab of ['constructor','__proto__','/pages/cards/cards','https://example.org','rules?role=farmer','field-visits','visits&view=device']){
  const login=page('login')
  login.onLoad({tab})
  assert.equal(login.data.target,'')
  login.acknowledge({detail:{value:['demo']}})
  login.enter()
  assert.equal(calls.at(-1).url,'/pages/workspace/workspace')
 }
})
test('已登录的农服队可见获授权线索，公众号直达不能管理地块、规则或农事卡',async()=>{
 const c=session.login('farmer-team')
 session.switchIdentity(c.account.identities[1].id)
 for(const [name,query] of [['visits',{view:'rules'}],['cards',{}],['fence',{}]]){
  const p=page(name)
  p.onLoad(query)
  await p.onShow()
  assert.ok(p.data.error)
  assert.ok(!p.data.context && !p.data.ready)
  assert.deepEqual(p.data.rules||[],[])
  assert.equal(calls.length,0)
 }
 const p=page('visits')
 p.onLoad({})
 await p.onShow()
 assert.equal(p.data.rows.length,1)
 assert.equal(p.data.fenceAllowed,false)
 assert.equal(p.data.ruleAllowed,false)
 assert.equal(p.data.deviceAllowed,false)
})
test('数据库和微信登录都按相同目标白名单返回，越权显示切换身份提示',async()=>{
 const api=require('../utils/connection')
 const old=[api.login,api.wechatLogin]
 const ctx={mode:'backend',identity:{role:'farmer'},permissions:['plots.read','cards.read']}
 api.login=api.wechatLogin=async()=>ctx
 try{
  for(const method of ['serverLogin','wechatLogin']){
   for(const [tab,url] of [['trackers','/pages/visits/visits?view=trackers'],['fence','/pages/fence/fence'],['cards','/pages/connected/connected?module=cards'],['rules','/pages/visits/visits?view=rules'],['visits','/pages/visits/visits']]){
    const login=page('login')
    login.onLoad({tab})
    await login[method]()
    assert.equal(calls.at(-1).url,url)
   }
  }
  const login=page('login')
  login.onLoad({tab:'fence'})
  ctx.permissions=[]
  await login.serverLogin()
  assert.match(calls.at(-1).title,/无权/)
  calls.at(-1).success({confirm:true})
  assert.equal(calls.at(-1).url,'/pages/workspace/workspace')
 }finally{[api.login,api.wechatLogin]=old}
})
