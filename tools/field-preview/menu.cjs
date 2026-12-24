// Generates a reviewable WeChat draft. This script never contacts a public account.
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict')
const root=path.resolve(__dirname,'../..')
const read=rel=>fs.readFileSync(path.join(root,rel),'utf8')
const appid=JSON.parse(read('miniapp/project.config.json')).appid, {pages}=JSON.parse(read('miniapp/app.json'))
const home='https://nong.cloud/'
const sections=[
 ['农事服务',[
  ['农事记录','pages/visits/visits','看轨迹、查记录，按需请家人、合作社或农服队代办。','#business'],
  ['农事记录卡','pages/cards/cards','查看记录卡及业务交接记录。','#card'],
  ['农服嘀嘀','pages/services/services?view=dispatch','按身份发布、查看或承接农服工单。','#agriculture'],
  ['云农场','pages/services/services?view=farm','查看自己有权访问的地块和生产记录。','#agriculture'],
  ['全部农事服务','pages/services/services','进入七项服务目录，查看农产品状态一览图、农业生产要素一览图和农事作业标准。','#agriculture'],
 ]],
 ['县域供销',[
  ['供销信息共享','pages/services/services?view=supply','进入农产品供应链，查看本中心的供应和求购信息，管理自己的发布。','#supply'],
  ['我的交付单','pages/delivery/delivery','从采收到发运、签收及差异核对。','#supply'],
  ['地标产品库','#crop-library','从产区和品种认识地方特色农产品。'],
 ]],
 ['走进乡桥',[
  ['业务工作台','pages/workspace/workspace','查看当前主体可办理的业务。','#agriculture'],
  ['平台介绍','#agriculture','了解农事服务和农产品供应链。'],
  ['乡桥动态','#news','查看平台动态和服务公告。'],
  ['加入乡桥','#join','了解合作社、农服队和采购商的加入方式。'],
  ['帮助与反馈','pages/help/help','遇到问题时，查看帮助或提交反馈。',''],
 ]],
]
const menu={button:sections.map(([name,items])=>({name,sub_button:items.map(([name,dest,,backup])=>{
 if(dest.startsWith('#'))return {type:'view',name,url:home+dest}
 assert(pages.includes(dest.split('?')[0]),dest)
 return {type:'miniprogram',name,url:backup.startsWith('https:')?backup:home+backup,appid,pagepath:dest}
})}))}
for(const m of menu.button){
 assert(Buffer.byteLength(m.name)<=16 && m.sub_button.length<=5)
 for(const s of m.sub_button)assert(Buffer.byteLength(s.name)<=60 && s.url.startsWith('https://'))
}
const dir=path.resolve(process.argv[2])
const md=['# 乡桥农业公众号自定义菜单','','建议底栏从左到右设置「农事服务」「县域供销」「走进乡桥」。农事服务保留四个常用入口，最后一项打开全部七项服务。县域供销对应农产品供应链。','','| 一级菜单 | 二级菜单 | 打开方式 | 页面路径 | 用途 |','|---|---|---|---|---|']
const flat=sections.flatMap(([name,items],col)=>items.map(([title,dest,desc],i)=>{
 const s=menu.button[col].sub_button[i],url=s.pagepath||s.url
 const kind=s.pagepath?'微信小程序':'网页'
 md.push('| '+[name,title,kind,'`'+url+'`',desc].join(' | ')+' |')
 return {title,group:name,col,kind,url,desc,href:s.pagepath?'http://127.0.0.1:4329/?entry='+encodeURIComponent(dest):'http://127.0.0.1:4328/home-preview'+dest}
}))
md.push('','## 关注欢迎语','','欢迎来到乡桥农业。','','想查今天干了哪些农活，点「农事服务 → 农事记录」。要看农产品状态、生产要素或作业标准，点「全部农事服务」。','','有货要卖、想找货源，点「县域供销 → 供销信息共享」。查发货和到货情况，点「我的交付单」。洽谈合作或咨询使用问题，点「走进乡桥」。','','## 发布前核对','','- 小程序路径已按本地注册页面核对。正式菜单需要核实账号权限、小程序关联及审核发布版本。','- 试用数据与计划采收时间仅供内部验收。公开前替换示例资料，并核对产品履历公开授权。','- JSON 中的网页与兼容跳转使用项目规划域名。发布前逐条验证线上内容和手机访问，未完成的栏目暂不发布。','- 发布前先保存原公众号菜单，核实当前是后台手动维护还是接口管理。本次没有上传或更改微信后台。','','接口字段参照[微信公众平台自定义菜单文档](https://developers.weixin.qq.com/doc/service/api/custommenu/api_createcustommenu.html)。')
const logo=Buffer.from(read('admin-web/public/brand/xiangqiao-vi-lockup.svg')).toString('base64')
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"><title>乡桥农业 · 公众号菜单</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#fcf6e9;color:#233821;font:15px/1.7 "PingFang SC",sans-serif}main{width:min(980px,91%);margin:45px auto}header{display:flex;align-items:center;justify-content:space-between;padding-bottom:18px;border-bottom:1px solid #d7d9c7}header img{width:159px}header span{font-size:14px;color:#69745c}h1,h2{font-family:"Songti SC",serif;line-height:1.3}h1{font-size:36px;margin:34px 0 9px}p{margin:8px 0;color:#57644e}.groups{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin:28px 0}section{border-top:3px solid #233821}h2{font-size:22px}button,a{font:inherit;color:inherit;cursor:pointer}button{border:0;background:none}section button{display:flex;justify-content:space-between;align-items:center;padding:13px 15px;width:100%;border-bottom:1px solid #dbdbca}button:hover,button[aria-pressed=true]{background:#e6ecd9}small{font-size:12px;color:#59684e}
article{border-radius:12px;padding:24px;background:#233821;color:#fffdf5}article small,article p{color:#dae4cb}article h2{margin:5px 0}code{display:block;color:#fbddad;overflow-wrap:anywhere;margin:16px 0}article button,article a{display:inline-block;padding:8px 17px;margin:0 12px 0 0;background:#fcf6e9;color:#233821;text-decoration:none;border-radius:6px}footer{margin-top:22px;font-size:13px;color:#5d694e}#msg{margin-left:8px}
@media(max-width:680px){main{margin:19px auto}.groups{gap:9px;margin:18px 0}section button{padding:12px 3px;font-size:13px;line-height:1.5;justify-content:center}section small{display:none}section h2{font-size:16px;text-align:center}article{padding:17px}h1{font-size:27px}header img{width:125px}article button,article a{font-size:14px;margin:4px;padding:6px 10px}}
</style>
<main><header><img src="data:image/svg+xml;base64,${logo}" alt="乡桥农业"/><span>微信公众平台 · 菜单草稿</span></header>
<h1>乡桥农业公众号</h1><p>选择菜单，查看对应页面和配置路径。</p><div class="groups">${sections.map(([name],c)=>'<section><h2>'+name+'</h2>'+flat.filter(x=>x.col===c).map(x=>'<button data-id="'+flat.indexOf(x)+'">'+x.title+'<small>'+x.kind.replace('微信','')+'</small></button>').join('')+'</section>').join('')}</div>
<article aria-live="polite"><small id="tag"></small><h2 id="label"></h2><p id="info"></p><code id="path"></code><button id="copy">复制路径</button><a id="link" target="_blank" rel="noopener noreferrer">本机试用 ↗</a><span id="msg"></span></article>
<footer>本机试用需先运行「启动体验.command」。点击只打开本机预览，不会修改公众号。发布前需核验小程序关联、网页地址和外显内容。</footer></main>
<script>const data=${JSON.stringify(flat)},get=id=>document.getElementById(id),buttons=[...document.querySelectorAll('button[data-id]')];function select(i){const item=data[i];buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));get('msg').textContent='';get('tag').textContent=item.group+' / '+item.kind;get('label').textContent=item.title;get('info').textContent=item.desc;get('path').textContent=item.url;get('link').href=item.href}buttons.forEach((b,i)=>b.onclick=()=>select(i));select(0);get('copy').onclick=async()=>{try{await navigator.clipboard.writeText(get('path').textContent);get('msg').textContent='已复制'}catch{const r=document.createRange();r.selectNodeContents(get('path'));window.getSelection().removeAllRanges();window.getSelection().addRange(r);get('msg').textContent='已选中，请复制'}}</script></html>`
fs.mkdirSync(dir,{recursive:true})
for(const [name,data] of [['菜单预览.html',html],['自定义菜单.md',md.join('\n')+'\n'],['菜单接口草稿.json',JSON.stringify(menu,null,2)+'\n']])fs.writeFileSync(path.join(dir,name),data)
