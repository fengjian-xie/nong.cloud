const fs=require('node:fs'),path=require('node:path')
const web=path.resolve(__dirname,'../../admin-web')
const esbuild=require(path.join(web,'node_modules/esbuild'))
const logo=fs.readFileSync(path.join(web,'public/brand/xiangqiao-vi-lockup.svg')).toString('base64')
const out=esbuild.buildSync({stdin:{contents:"import {createRoot} from 'react-dom/client';import {Pilot} from './src/field/Impact';createRoot(document.getElementById('pilot')).render(<Pilot/>)",loader:'tsx',resolveDir:web},bundle:true,jsx:'automatic',minify:true,define:{'process.env.NODE_ENV':'"production"','import.meta.env':'{}'},write:false,outdir:'dist-standalone'})
const asset=ext=>out.outputFiles.find(x=>x.path.endsWith(ext)).text
fs.writeFileSync(process.argv[2],`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>乡桥农业 · 县域服务成效测算</title>
<style>*{box-sizing:border-box}body{background:#f6f1e3;color:#233821;margin:0;font:16px/1.65 "PingFang SC",sans-serif}main{max-width:900px;margin:auto;padding:32px 4%}button{cursor:pointer}header{display:flex;justify-content:space-between;align-items:center;font-size:14px;color:#87431e;padding-bottom:16px;border-bottom:1px solid #c4c7b5}header img{width:146px}h1{font:900 clamp(24px,4vw,36px)/1.4 "Songti SC",serif;margin:24px 0 8px}p{margin:9px 0 18px}h2{font-size:19px}article{margin:22px 0;border-bottom:1px solid #c4c7b5}article p{font-size:15px}
${asset('.css')} .impact-cost{margin-top:0}@media print{body{background:white}.impact .impact-cost{margin:auto}.impact-cost h3{font-size:18px}.impact .impact-cost table th,.impact .impact-cost table td{padding:1px 4px}.impact .impact-cost input{padding:1px;border:none}body .impact{position:static}main{padding:0}main>header,main>h1,main>p,main>article{display:none}}</style>
<main><header><img src="data:image/svg+xml;base64,${logo}" alt="乡桥农业"><span>县域服务成效测算</span></header>
<h1>农户省了事，整个县域省了多少？</h1><p>以一次完整作业为单位，从准备、进地到核对，算上每一位参与者的时间。先在相近的果园对照，再判断是否值得推广。</p>
<section class="impact" id="pilot"></section>
<article><h2>01　农户与服务人员</h2><p>记录谁少跑了一趟、谁多打了一次电话。核对老人、子女、合作社和农服队的时间是否都被计算。若负担转给了家属，先调整代办和异常提醒。</p></article>
<article><h2>02　生产与健康</h2><p>对照相同面积、相同作业的投入品使用和现场异常。区分没有喷洒、情况未知、确认用药三种结果。缺少检测数据时，单列为未测，不对安全和健康作结论。</p></article>
<article><h2>03　产地交付</h2><p>同品级、同线路单独核算每千克合格签收的损耗和人工。福安葡萄可观察冷运等待，长丰草莓可观察包装和到货破损。产地、距离和交付时效差异要单独说明。</p></article></main><script>${asset('.js').replaceAll('</script','<\\/script')}</script></html>`)
