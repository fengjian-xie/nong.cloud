// Only serves the three compiled trees in the local preview. No project files are mounted.
const http = require('node:http')
const path = require('node:path')
const fs = require('node:fs')
// Read only the existing browser SDK key at startup, never store it in compiled assets.
const localEnv=process.env.XQ_MAP_ENV
const mapKey=localEnv&&fs.existsSync(localEnv) ? (fs.readFileSync(localEnv,'utf8').match(/^VITE_TENCENT_MAP_KEY=["']?([a-zA-Z0-9_-]+)/m)?.[1] || '') : ''
const linked = process.argv.includes('--linked')
const mime = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.txt':'text/plain; charset=utf-8','.woff2':'font/woff2'}
function serve(dir,port,spa){
 const root=path.join(__dirname,dir)
 if(!fs.existsSync(path.join(root,'index.html')))throw Error('还没有构建 '+dir)
 const origin='http://127.0.0.1:'+port
 http.createServer((req,res)=>{
   res.setHeader('X-Content-Type-Options','nosniff')
   res.setHeader('Cache-Control','no-store')
   const error=(code,text)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({code,message:text}))}
   if (req.headers.host!=='127.0.0.1:'+port) return error(400,'请通过本机地址访问')
   let url,pathname
   try{url=new URL(req.url,origin);pathname=decodeURIComponent(url.pathname)}catch{return error(400,'无效的页面地址')}
   if (url.origin!==origin || pathname.includes('\0')||pathname.includes('\\')) return error(400,'无效地址')
   if(url.pathname.startsWith('/api/v1/')){
     if(!linked)return error(503,'请打开数据库联调版')
     if(req.headers.origin && req.headers.origin!==origin)return error(403,'仅支持本机同源请求')
     const proxy=http.request({host:'127.0.0.1',port:8080,path:url.pathname+url.search,method:req.method,headers:{...req.headers,host:'127.0.0.1:8080'}},reply=>{res.writeHead(reply.statusCode,reply.headers);reply.pipe(res)})
     proxy.setTimeout(18000,()=>proxy.destroy())
     proxy.on('error',()=>{if(!res.headersSent)error(502,'本地后端未运行');else res.destroy()})
     req.pipe(proxy);return
   }
   if(!['GET','HEAD'].includes(req.method))return error(405,'请求方法不可用')
   if(pathname==='/__xq-map'){
     if(req.headers['sec-fetch-site']!=='same-origin')return error(403,'仅支持同源页面')
     res.setHeader('Content-Type',mime['.json'])
     res.setHeader('Cross-Origin-Resource-Policy','same-origin')
     return res.end(JSON.stringify({key:mapKey}))
   }
   if(pathname==='/__preview'){res.setHeader('Content-Type','text/plain');return res.end('xiangqiao-'+dir+'-'+port)}
   if(pathname==='/' || (spa && !path.extname(pathname)))pathname='/index.html'
   const target=path.resolve(root,'.'+pathname),type=mime[path.extname(target)]
   if(!target.startsWith(root+path.sep)||!type||!fs.statSync(target,{throwIfNoEntry:false})?.isFile())return error(404,'文件不存在')
   res.setHeader('Content-Type',type)
   fs.createReadStream(target).on('error',()=>res.destroy()).pipe(res)
 }).listen(port,'127.0.0.1',()=>console.log('乡桥 '+dir+'  '+origin+(spa?'/platform':'/')))
}
serve(linked?'linked':'web',linked?4330:4328,true)
serve('miniapp',linked?4331:4329,false)
