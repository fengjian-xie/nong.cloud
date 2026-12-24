const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {execFileSync}=require('node:child_process')
const cwd=path.resolve(__dirname,'..')
const output=fs.mkdtempSync(path.join(os.tmpdir(),'xiangqiao-qa-'))
const build=(origin,file)=>JSON.parse(execFileSync(process.execPath,['tools/package-production.cjs',path.join(output,file)],{cwd,env:{...process.env,XQ_API_ORIGIN:origin},stdio:['ignore','pipe','pipe'],encoding:'utf8'}))
test('生产构建拒绝空值、非 HTTPS、回环地址、带路径或含凭据的接口地址',()=>{
 for(const value of ['', 'http://api.nong.cloud','https://localhost','https://127.0.0.1','https://a.example/test','https://user@api.nong.cloud','https://api.nong.cloud/api/v1']){
  assert.throws(()=>build(value,'invalid.zip'))
 }
 assert.equal(fs.existsSync(path.join(output,'invalid.zip')),false)
})
test('纯联网项目依赖齐全，保留回访、定位器、地块与交付路由，微信未配置时不回落',async()=>{
 const result=build('https://api.nong.cloud','ready.zip')
 assert.equal(result.registeredRoutes,require('../app.json').pages.length)
 assert.throws(()=>build('https://api.nong.cloud','ready.zip'))
 const file=name=>path.join(result.projectRoot,name)
 const read=name=>fs.readFileSync(file(name),'utf8')
 assert.equal(JSON.parse(read('project.config.json')).setting.urlCheck,true)
 assert.equal(fs.existsSync(file('preview')),false)
 assert.equal(fs.existsSync(file('utils/delivery-demo.js')),false)
 const store=new Map(),calls=[]
 global.wx={getStorageSync:key=>store.get(key),setStorageSync:(k,v)=>store.set(k,v),removeStorageSync:k=>store.delete(k),
  login:o=>o.success({code:'fixture'}),request:o=>{calls.push(o);o.success({statusCode:503,data:{code:503,message:'不可用',errorCode:'XQ-WECHAT-503'}})}}
 const spec={}
 global.Page=options=>{spec.current=options}
 for(const route of JSON.parse(read('app.json')).pages){
  require(file(route+'.js'))
  const wxml=read(route+'.wxml')
  for(const [,handler] of wxml.matchAll(/(?:bind|catch)(?:tap|change|input)="(\w+)"/g)){
   assert.equal(typeof spec.current[handler],'function',route+' '+handler)
  }
  for(const ext of ['.js','.wxml'])assert.doesNotMatch(read(route+ext),/localhost|127\.0\.0\.1|演示|模拟|测试密码|password|联调/)
 }
 for(const route of ['delivery','visits','fence'])assert.ok(fs.existsSync(file('pages/'+route+'/'+route+'.js')))
 const client=require(file('utils/connection'))
 assert.equal(client.login,undefined)
 assert.equal(client.useDemo,undefined)
 assert.equal(client.context(),null)
 await assert.rejects(client.wechatLogin(),{errorCode:'XQ-WECHAT-503'})
 assert.equal(calls.at(-1).url,'https://api.nong.cloud/api/v1/auth/wechat/login')
 assert.equal(store.size,0)
 const login=file('pages/login/login.js')
 delete require.cache[require.resolve(login)]
 require(login)
 const page={...spec.current,setData(obj){Object.assign(this.data,obj)}}
 page.onLoad({tab:'delivery'})
 await page.login()
 assert.match(page.data.error,/微信认证/)
 assert.equal(store.size,0)
})

test('生产微信绑定后按权限回到定位器或交付，未绑定、失效和外来跳转均不放行',async()=>{
 const {projectRoot}=build('https://api.nong.cloud','session.zip')
 const store=new Map(),calls=[],redirects=[]
 const client=require(path.join(projectRoot,'utils/connection'))
 let loginResult={statusCode:403,data:{code:403,errorCode:'XQ-WECHAT-403'}}
 global.wx={
  getStorageSync:k=>store.get(k),setStorageSync:(k,v)=>store.set(k,v),removeStorageSync:k=>store.delete(k),
  login:o=>o.success({code:'wx-code-fixture'}),
  request:o=>{calls.push(o);o.success(loginResult)},
  redirectTo:o=>redirects.push(o.url),switchTab:o=>redirects.push(o.url)
 }
 let def
 global.Page=o=>{def=o}
 require(path.join(projectRoot,'pages/login/login.js'))
 const page=tab=>{
  const p={...def,data:{...def.data},setData(obj){Object.assign(this.data,obj)}}
  p.onLoad({tab})
  return p
 }
 const profile=(role,permissions)=>({statusCode:200,data:{code:0,data:{token:'session-'+role,user:{id:'person'},identities:[{id:role,role}],activeIdentityId:role,permissions}}})
 const trackers=page('trackers')
 await trackers.login()
 assert.match(trackers.data.error,/尚未绑定/)
 assert.equal(client.context(),null)
 assert.deepEqual(redirects,[])
 loginResult=profile('buyer',['trade.read','trade.buy'])
 await trackers.login()
 assert.match(trackers.data.error,/无权/)
 assert.deepEqual(redirects,[])
 await page('delivery').login()
 assert.equal(redirects.at(-1),'/pages/delivery/delivery')
 loginResult=profile('farmer',['plots.read'])
 await page('trackers').login()
 assert.equal(redirects.at(-1),'/pages/visits/visits?view=trackers')
 assert.deepEqual(calls.at(-1).data,{code:'wx-code-fixture'})
 assert.equal(calls.at(-1).method,'POST')
 await page('trackers?view=other').login()
 assert.equal(redirects.at(-1),'/pages/workspace/workspace')
 loginResult={statusCode:401,data:{code:401}}
 await assert.rejects(client.request('/plots'),{status:401})
 assert.equal(calls.at(-1).header['X-XQ-Identity'],'farmer')
 assert.equal(client.context(),null)
 assert.equal(store.size,0)
})
