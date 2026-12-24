import {build} from 'vite'
import react from '@vitejs/plugin-react'
import {resolve} from 'node:path'
import {mkdir,writeFile} from 'node:fs/promises'
const out=resolve(process.argv[2]||'dist-inputs')
await mkdir(out,{recursive:true})
const {output}=await build({configFile:false,plugins:[react()],publicDir:false,base:'/',build:{write:false,cssCodeSplit:false,assetsInlineLimit:4000000,rollupOptions:{input:resolve('src/inputSales/demo-main.tsx'),output:{inlineDynamicImports:true}}}})
const css=output.find(o=>o.type==='asset'&&o.fileName.endsWith('.css')).source
const js=output.find(o=>o.type==='chunk'&&o.isEntry).code
if(output.some(o=>o.type==='asset'&&!o.fileName.endsWith('.css')))throw Error('Unbundled asset in offline build')
for(const [route,title] of [['','农资销售端'],['phone','店员手机碰卡与扫码'],['tap','碰卡直达演示'],['survey','农产品成本调查']]){
 const html='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#233821"><title>乡桥农业 · '+title+'</title><style>'+css+'</style><body><div id="root"></div><script>if(!location.hash&&'+JSON.stringify(route)+')location.hash='+JSON.stringify(route)+';'+js.replace(/<\/script/gi,()=>'<\\/script')+'</script></body></html>'
 await writeFile(resolve(out,'乡桥'+title+'.html'),html)
}
