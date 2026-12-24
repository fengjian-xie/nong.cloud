// Build a separate WeChat project from an explicit allowlist. Never write into
// the editable project or contact WeChat, the backend, or any external service.
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const net=require('node:net')
const vm=require('node:vm')
const {execFileSync}=require('node:child_process')
const modules=require('./production/modules.cjs')
const views=require('./production/views.cjs')
const root=path.resolve(__dirname,'..')
const source=file=>fs.readFileSync(path.join(root,file),'utf8')
const template=file=>source('tools/production/'+file)
const config=JSON.parse(source('app.json'))
const project=JSON.parse(source('project.config.json'))
function originOf(input) {
 const fail=()=>{throw Error('请设置 XQ_API_ORIGIN 为已核验的 HTTPS 接口根域名，不带路径、参数或端口。')}
 if(!input||!/^https:\/\/[a-z\d.-]+\/?$/i.test(input))return fail()
 let u
 try{u=new URL(input)}catch{return fail()}
 const host=u.hostname
 if(host.length>253||net.isIP(host)||!host.includes('.')||host.split('.').some(s=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s))||
  /(?:^|\.)(?:localhost|local|test|invalid|example|internal)$/.test(host))return fail()
 return u.origin
}
const origin=originOf(process.env.XQ_API_ORIGIN)
if(!process.argv[2]||!process.argv[2].endsWith('.zip'))throw Error('请传入新的 .zip 输出路径。')
const destination=path.resolve(process.argv[2])
if(fs.existsSync(destination))throw Error('目标包已存在，请使用新文件名。')
const stage=fs.mkdtempSync(path.join(os.tmpdir(),'xiangqiao-wechat-release-'))
const dir=path.join(stage,'xiangqiao-miniapp')
let bytes=0
function write(file,data){
 const out=path.join(dir,file)
 if(typeof data==='string'){
  if(/127\.0\.0\.1|localhost|http:\/\/|\/auth\/password|allowLocalPassword|useDemo|session\.(read|save|login)\(|xiangqiao-demo|[dD]emo(?:List|Owners|Write|Cards)|联调|演示|模拟|测试密码|林春梅|WECHAT_SECRET/.test(data))throw Error('生产包仍包含非正式代码，请检查 '+file)
  if(file.endsWith('.js'))new vm.Script(data,{filename:file})
  if(file.endsWith('.json'))JSON.parse(data)
 }
 fs.mkdirSync(path.dirname(out),{recursive:true})
 fs.writeFileSync(out,data,{flag:'wx'})
 bytes+=Buffer.byteLength(data)
}
const json=(file,obj)=>write(file,JSON.stringify(obj,null,2)+'\n')
const copy=file=>write(file,source(file))
config.tabBar.list=config.tabBar.list.filter(t=>['首页','工作台','我的'].includes(t.text))
project.projectname='xiangqiao-wechat'
project.setting.urlCheck=true
project.setting.uploadWithSourceMap=false
project.packOptions={ignore:[],include:[]}
json('app.json',config)
json('project.config.json',project)
json('sitemap.json',{desc:'个人与业务页面不公开索引',rules:[{action:'disallow',page:'*'}]})
write('app.js','App({})\n')
write('app.wxss',source('app.wxss').replaceAll('demo-foot','online-foot'))
const assets=new Set([...['种植','对账','农机','地块','采收','分级','冷链','配送'].map(name=>'assets/'+name+'.png'),'assets/mobile.png','assets/vi-mark.png','assets/farm-card-front.png','assets/farm-card-back.png',...config.tabBar.list.flatMap(t=>[t.iconPath,t.selectedIconPath])])
for(const file of assets)write(file,fs.readFileSync(path.join(root,file)))
for(const ext of ['js','json','wxss'])copy('components/identity-switcher/index.'+ext)
write('components/identity-switcher/index.wxml',source('components/identity-switcher/index.wxml').replace(/{{context\.mode === 'backend' \? '([^']*)' : '[^']*'}}/g,'$1'))
write('utils/connection.js',modules.connection(source('utils/connection.js'),origin))
write('utils/session.js',"const api=require('./connection')\nmodule.exports={current:api.context,switchIdentity:api.switchIdentity}\n")
write('utils/catalog.js',modules.between(source('utils/catalog.js'),'const roleNames =','const definitions =')+'module.exports={roleNames}\n')
write('utils/field-visits.js',modules.field(source('utils/field-visits.js')))
write('utils/plot-fence.js',modules.fence(source('utils/plot-fence.js')))
copy('utils/address.js')
copy('utils/county.js')
for(const ext of ['js','wxml','wxss','json'])copy('pages/county/county.'+ext)
copy('utils/cost-survey.js')
for(const ext of ['js','wxml','wxss','json'])copy('pages/cost-survey/cost-survey.'+ext)
copy('utils/origin-buy.js')
for(const ext of ['js','wxml','wxss','json'])copy('pages/origin-buy/origin-buy.'+ext)
copy('utils/input-sales.js')
for(const ext of ['js','wxml','wxss','json'])copy('pages/input-sales/input-sales.'+ext)
for(const ext of ['js','wxml','wxss','json'])copy('pages/store-tap/store-tap.'+ext)
write('utils/services.js',source('utils/services.js').split('\n').filter(line=>!line.includes("require('./services-local')")).join('\n'))
page('services','农事服务',source('pages/services/services.js')
 .replace("local:ctx.mode==='demo'","local:false")
 .replace("ctx.mode==='demo'?visits.canReadFence(ctx):","")
 .replace(/^  if\(this\.data\.local.*$/gm,''),
 source('pages/services/services.wxml')
 .replace(/^.*wx:if="{{local.*$/gm,'')
 .replace("{{local?'服务委托与接单':'服务需求'}}","服务需求")
 .replace("{{local?'登记需求，体验接单与验收':'发布需求或查看可接任务'}}","发布需求或查看可接任务")
 .replace(' wx:if="{{!local}}"',''),source('pages/services/services.wxss'))
write('utils/delivery.js',source('utils/delivery.js').split('\n').filter(line=>!line.includes("require('./delivery-demo')")).join('\n'))
function page(name,title,js,wxml,wxss=template('online.wxss')){
 const base='pages/'+name+'/'+name
 json(base+'.json',{navigationBarTitleText:title})
 write(base+'.js',js)
 write(base+'.wxml',wxml)
 write(base+'.wxss',wxss.replaceAll('demo-foot','online-foot'))
}
page('login','微信登录',template('login.js'),template('login.wxml'))
for(const [name,title] of [['index','乡桥农业'],['workspace','工作台'],['me','我的']]){
 page(name,title,template('dashboard.js'),template(name==='index'?'index.wxml':'dashboard.wxml'))
}
page('delivery','产地交付',source('pages/delivery/delivery.js').replace("local:ctx.mode==='demo'",'local:false'),source('pages/delivery/delivery.wxml').replace("local?'本机演示':",''),source('pages/delivery/delivery.wxss'))
for(const [name,title] of [['visits','农事记录'],['fence','地块划界'],['connected','乡桥工作台']]){
 const base='pages/'+name+'/'+name
 page(name,title,views[name+'Js'](source(base+'.js')),views[name+'Wxml'](source(base+'.wxml')).replaceAll('demo-foot','online-foot'),source(base+'.wxss'))
}
for(const [name,title,target] of [['cards','农事记录卡','cards'],['message','消息','messages'],['help','帮助与反馈','tickets']]){
 page(name,title,`const api=require('../../utils/connection')
Page({onShow(){wx.redirectTo({url:api.context()?'/pages/connected/connected?module=${target}':'/pages/login/login?tab=${target}'})}})\n`,
  '<view class="page muted">正在读取…</view>','')
}
const archived=`Page({workspace(){wx.switchTab({url:'/pages/workspace/workspace'})}})\n`
for(const [name,title] of [['farm','乡桥农场'],['value','产品信息']]){
 page(name,title,archived,'<view class="page online"><image class="mark" src="/assets/mobile.png" mode="aspectFit"/><view class="title">'+title+'</view><view class="muted">此栏目暂未开放。</view><button class="primary gap" bindtap="workspace">进入工作台</button></view>')
}
page('module','业务办理',`Page({onShow(){wx.switchTab({url:'/pages/workspace/workspace'})}})\n`,'<view class="page muted">正在进入工作台…</view>','')
for(const route of config.pages)for(const ext of ['js','json','wxml','wxss']){
 const file=route+'.'+ext
 if(!fs.existsSync(path.join(dir,file)))throw Error('生产包缺少路由文件 '+file)
}
fs.mkdirSync(path.dirname(destination),{recursive:true})
const archive=path.join(stage,'miniapp.zip')
execFileSync('zip',['-q','-r',archive,path.basename(dir)],{cwd:stage,env:{...process.env,COPYFILE_DISABLE:'1'}})
fs.copyFileSync(archive,destination,fs.constants.COPYFILE_EXCL)
console.log(JSON.stringify({artifact:destination,stagingDirectory:stage,projectRoot:dir,registeredRoutes:config.pages.length,bytes,origin,mode:'wechat-only',uploaded:false}))
