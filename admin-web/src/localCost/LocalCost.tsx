import {useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react'
import {ArrowLeft,ArrowUpRight,ChevronRight,Download,FileUp,Printer,RefreshCw,ShieldCheck,Users} from 'lucide-react'
import {request} from '../connected/client'
import logo from '../inputSales/logo.svg?inline'
import {costMu,currentYear,format,changeBy,missingEvidence,recoverCity,overviewExport,readCity,reserveExport,salePrice,saveFile,synthetic,template,validate,validCrop,yearsOf,type City,type Query,type Summary} from './model'
import './localCost.css'

type Props={identity?:string;back?:()=>void;manage:()=>void;onQuery?:(query:Query)=>void}
const sections=['种植规模与产出','农户与主产乡镇','三年成本与价格','农户收益与风险','调查对象储备','数字化调查方案']
const steps=[
 ['统一核对资料','经办人核对调查年度、品种和辖区，登记市级来源、统计范围与计量单位。'],
 ['核实样本覆盖','在自愿且未撤回的主体中，按乡镇、种植规模和经营类型核对覆盖情况，交由主管部门选样。'],
 ['复用已有凭据','经授权复用交售和购入记录，核实实际耗用、人工、土地、产量和产值。退货按净额处理，购入不等同于施用。'],
 ['集中补核缺项','按户合并缺项，沿用原有联系渠道集中核实。种植户可在登记时单独授权本年度、本品种的台账代录，农户日常无需逐笔填表。'],
 ['复核与留档','中心凭核对编号导入单户年度台账，代录人不能审核自己的版本。退回项补正后再审。核对口径和授权后留存脱敏汇总，撤回参与后停止纳入后续材料。']
]
function Chapter({n,children,tools}:{n:number;children:ReactNode;tools?:ReactNode}){
 return <section className="lc-chapter" id={'lc-section-'+n}><header><h2><span>0{n+1}</span>{sections[n]}</h2>{tools}</header>{children}</section>
}
function CityFile({data,city,update,demo}:{demo:boolean;data:Summary;city:City[];update:(rows:City[])=>void}){
 const file=useRef<HTMLInputElement>(null),restore=useRef<HTMLInputElement>(null)
 const [error,warn]=useState(''),[reading,busy]=useState(false)
 async function load(blob:File,json=false){
  warn('');busy(true)
  try{
   if(blob.size>128*1024)throw Error('请使用 128 KB 以内的 UTF-8 汇总模板。')
   let text=''
   try{text=new TextDecoder('utf-8',{fatal:true}).decode(await blob.arrayBuffer())}
   catch{throw Error('无法读取文件，请另存为 UTF-8 CSV 后重试。')}
   const next=json?recoverCity(text,data,demo):readCity(text,data)
   if(city.length&&!window.confirm('用新资料替换当前页面中的市级汇总？'))return
   update(next)
  }catch(e){warn(e instanceof Error?e.message:'请核对表格。')}
  finally{busy(false)}
 }
 return <div className="lc-import lc-screen">
  <div><strong>{city.length?'已导入 '+city.length+' 个年度':'补充市级统计资料'}</strong>
   <p>仅在当前浏览器读取 UTF-8 CSV。每年一行，年度、品种、来源和统计口径必填。只导入汇总，勿含个人信息。退出或重新查询会清除。恢复时只读市级资料。</p></div>
  <div className="lc-buttons">
   <button type="button" onClick={()=>saveFile('市级统计汇总模板.csv',template(data))}><Download/>下载模板</button>
   <input hidden type="file" aria-label="选择市级汇总 CSV" ref={file} accept=".csv,text/csv" onChange={e=>{
    const item=e.target.files?.[0];e.target.value='';if(item)void load(item)
   }}/>
   <button type="button" className="lc-primary" disabled={reading} onClick={()=>file.current?.click()}><FileUp/>{reading?'正在读取':'导入 CSV'}</button>
   <input hidden type="file" ref={restore} aria-label="选择备查稿 JSON" accept=".json,application/json" onChange={e=>{
    const item=e.target.files?.[0];e.target.value='';if(item)void load(item,true)
   }}/>
   <button type="button" disabled={reading} onClick={()=>restore.current?.click()}>从备查稿恢复市级资料</button>
   {!!city.length&&<button type="button" disabled={reading} onClick={()=>{update([]);warn('')}}>清除</button>}
  </div>
  {error&&<p role="alert">{error}</p>}
 </div>
}
function Evidence({data,city}:{data:Summary;city:City[]}){
 const dates=yearsOf(data.year)
 const annual=dates.map(year=>data.years.find(y=>y.year===year))
 const official=dates.map(year=>city.find(y=>y.year===year))
 const delta=changeBy(official[2],official[1],'netIncome')
 const changes=(field:'costPerMu'|'marketPrice')=>official.map((v,i)=>changeBy(v,official[i-1],field))
 const costs=changes('costPerMu'),prices=changes('marketPrice')
 const warning=dates.filter((_,i)=>costs[i]?.startsWith('+')&&prices[i]?.startsWith('-'))
 function row(title:string,values:(string|number|null|undefined)[]){
  return <tr><th scope="row">{title}</th>{values.map((v,i)=><td key={i}>{v??'—'}</td>)}</tr>
 }
 const header=<thead><tr><th scope="col">指标</th>{dates.map(y=><th key={y} scope="col">{y} 年</th>)}</tr></thead>
 return <>
  <Chapter n={2}>
   <table aria-label="市级成本价格"><caption>市级导入资料</caption>{header}<tbody>
    {row('每亩成本（元）',official.map(y=>format(y?.costPerMu)))}
    {row('每亩成本同比增减（元）',costs)}
    {row('市场均价（元/千克）',official.map(y=>format(y?.marketPrice)))}
    {row('均价同比增减（元/千克）',prices)}
    {row('种植户户均净收益（元）',official.map(y=>format(y?.netIncome)))}
   </tbody></table>
   <p>同比仅计算相邻两年同口径市级数据的绝对增减。{data.year===currentYear?'当年在途数据须核实是否为同期，不能当作全年结论。':''}</p>
   <table aria-label="中心样本与交售"><caption>本中心审核样本与关联交售</caption>{header}<tbody>
    {row('样本每亩成本（元）',annual.map(costMu))}
    {row('交售均价（元/千克）',annual.map(salePrice))}
    {row('审核样本（个）',annual.map(a=>format(a?.approvedCount)))}
    {row('实际调查面积（亩）',annual.map(a=>format(a?.actualAreaMu)))}
    {row('交售主体（个）',annual.map(a=>format(a?.sellerCount)))}
    {row('交售批次（批）',annual.map(a=>format(a?.deliveryCount)))}
    {row('已计价净重（千克）',annual.map(a=>grams(a?.pricedGrams)))}
   </tbody></table>
   <p>样本每亩成本按已审核总成本除以实际调查面积计算。交售均价按已计价金额除以对应净重计算，仅反映本中心关联批次，不能替代全市市场价。横线表示缺少数据。</p>
  </Chapter>
  <Chapter n={3}>
   <div className="lc-income"><div><b>种植户户均净收益同比变化</b><small>{data.year} 年较 {data.year-1} 年，单位为元/户</small></div>
   <strong>{delta??'暂无法比较'}</strong></div>
   <p>{delta===null?'需补齐连续两年同口径的户均净收益，不能以销售额或样本产值推算增收。':'按导入的同口径户均净收益相减。请核对两年覆盖对象及调查范围，不能据此归因于平台。'}</p>
    {!!warning.length&&<p className="lc-risk">{warning.join('、')} 年出现每亩成本上升、市场均价下降。请对照同期规格、品级和销量，核查肥料、用工及亩产变化，再核算每亩收益。</p>}
   <dl className="lc-risks">
    <div><dt>成本与价格</dt><dd>核对成本上涨、收购价下行是否同现，并区分等级、品种和销售季节。</dd></div>
    <div><dt>生产与销路</dt><dd>走访核实灾害、病虫害、集中上市与损耗影响，相关风险尚待查证。</dd></div>
   </dl>
  </Chapter>
 </>
}
function grams(s?:string|null){
 if(s==null)return '—'
 const num=BigInt(s),decimal=String(num%1000n).padStart(3,'0').replace(/0+$/,'')
 return format(String(num/1000n))+(decimal?'.'+decimal:'')
}
const names={candidate:'自愿登记',recommended:'已推荐',confirmed:'已登记确认'}
function ReserveList({data,demo,manage}:{data:Summary;demo:boolean;manage:()=>void}){
 const [opened,toggle]=useState(false)
 const people=data.reserve
 const gaps=missingEvidence(people)
 const farmers=people.filter(p=>p.kind==='farmer').length
 return <Chapter n={4} tools={<button type="button" className="lc-screen" onClick={manage}>管理调查档案<ArrowUpRight/></button>}>
  <p>仅列本年度、本品种自愿登记且未撤回的有效主体。覆盖乡镇和规模仍需核对，是否入选由主管部门确定。</p>
  <div className="lc-roster"><div><Users/><strong>种植户 {farmers} 户</strong><span>合作社 {people.length-farmers} 家</span></div>
   <div className="lc-buttons lc-screen">
    <button disabled={!people.length} type="button" onClick={()=>toggle(v=>!v)} aria-expanded={opened}><ShieldCheck/>{opened?'收起名单':'查看授权名单'}</button>
    <button disabled={!people.length} type="button" onClick={()=>saveFile((demo?'模拟-':'')+'储备脱敏备查-'+data.year+'.json',reserveExport(data,demo))}><Download/>脱敏导出</button>
   </div>
  </div>
  {!!farmers&&<p className="lc-counts">种植户中，缺购入线索 {gaps.absentInputs} 户，缺交售线索 {gaps.absentDelivery} 户，两项都缺 {gaps.absentBoth} 户。按户去重后有 <b>{gaps.unique} 户</b> 待核对。先查授权和已有资料，再集中核实缺项，无需逐笔填表。</p>}
  {opened&&<div className="lc-private lc-screen">
   {people.map((p,i)=><div key={i}>
    <div><b>{p.subjectName}</b><small>{p.kind==='farmer'?'种植户':'合作社'} · {p.town} · 登记 {format(p.areaMu)} 亩</small></div>
    <div><b>{names[p.status]}</b><small>{p.hasInputs?'有购入凭据':'未见购入凭据'} · {p.hasDelivery?'有关联交售':'未见交售'}</small></div>
   </div>)}
  </div>}
  <p className="lc-screen">购入标志仅反映当年凭据，未核实具体作物用途。名单不参与打印和总览导出，脱敏文件不含主体名称、乡镇、面积和原单。</p>
 </Chapter>
}
function Report({data,demo,manage}:{data:Summary;demo:boolean;manage:()=>void}){
 const [city,update]=useState<City[]>([])
 const [chapter,select]=useState(0)
 const cityYear=city.find(v=>v.year===data.year)
 function jump(n:number){
  select(n)
  document.getElementById('lc-section-'+n)?.scrollIntoView({block:'start'})
 }
 const stats=[['种植面积',cityYear?.area,'亩'],['总产量',cityYear?.outputTons,'吨'],['总产值',cityYear?.valueWan,'万元']]
 return <div className="lc-body">
  <aside className="lc-screen">
   <nav aria-label="调查目录">{sections.map((name,index)=><button key={name} type="button" onClick={()=>jump(index)} aria-current={index===chapter?'location':undefined}>
    <span>0{index+1}</span>{name}<ChevronRight/></button>)}</nav>
   <div className="lc-buttons">
    <button type="button" onClick={()=>window.print()}><Printer/>打印汇总</button>
    <button type="button" onClick={()=>saveFile((demo?'模拟-':'')+'成本调查备查稿-'+data.year+'.json',overviewExport(data,city,demo))}><Download/>导出备查稿</button>
   </div>
   <small>导出为本地 JSON，仅供内部核对。未向外部发送。</small>
  </aside>
  <article className="lc-sheet">
   <div className="lc-report-title"><strong>{data.year} 年{data.year===currentYear?'（在途）':''} · {data.crop}</strong><span>{data.centerName} · {data.countyCode}{demo?' · 合成示例':''}</span></div>
   <Chapter n={0}>
    <p>全市统计采用经办人提供的汇总资料，平台交售与调查样本单独列示。</p>
    <div className="lc-stats">{stats.map(([label,value,unit])=><div key={label}><span>{label}（{unit}）</span>
     {value==null?<strong className="lc-empty">待补充</strong>:<strong>{format(value)}</strong>}</div>)}</div>
    <CityFile data={data} city={city} update={update} demo={demo}/>
    {city.length>0&&<div className="lc-source"><strong>市级资料与统计口径</strong>
     {city.map(c=><div key={c.year}><b>{c.year} 年 · {c.source}</b><p>{c.basis}</p>
     {c.year!==data.year&&<small>面积 {format(c.area)} 亩 · 产量 {format(c.outputTons)} 吨 · 产值 {format(c.valueWan)} 万元 · {format(c.households)} 户 · {c.towns||'乡镇待补'}</small>}</div>)}
    </div>}
   </Chapter>
   <Chapter n={1}><div className="lc-towns"><div><small>全市涉及农户数</small><b>{cityYear?.households!=null?format(cityYear.households)+' 户':'待补充'}</b></div><div><small>主要生产乡镇</small><b>{cityYear?.towns||'待补充'}</b></div></div></Chapter>
   <Evidence data={data} city={city}/>
   <ReserveList data={data} demo={demo} manage={manage}/>
   <Chapter n={5}><ol className="lc-steps">{steps.map(([name,text])=><li key={name}><b>{name}</b><p>{text}</p></li>)}</ol></Chapter>
  </article>
 </div>
}
function Desk({identity,back,manage,onQuery}:Props){
 const [query,change]=useState<Query>({year:currentYear-1,crop:'葡萄'})
 const [data,set]=useState<Summary>(),[error,warn]=useState(''),[invalid,issue]=useState('')
 const demo=identity===undefined
 useEffect(()=>{
  const controller=new AbortController()
  const path='/local-cost?'+new URLSearchParams({year:String(query.year),crop:query.crop})
  async function read(){
   try{
    if(!demo&&!identity?.trim())throw Error('当前身份无效。')
    const value=demo?synthetic(query):await request<Summary>(path,{identity,signal:controller.signal})
    if(!controller.signal.aborted)set(validate(value,query))
   }catch(e){if(!controller.signal.aborted)warn(e instanceof Error?e.message:'无法获取调查汇总。')}
  }
  void read()
  return()=>controller.abort()
 },[query,identity,demo])
 function find(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const form=new FormData(e.currentTarget),crop=String(form.get('crop')??'').trim(),year=Number(form.get('year'))
  if(!validCrop(crop)||!Number.isInteger(year)||year<2000||year>currentYear){issue('请核对年度与品种名称。');return}
  issue('');warn('');set(undefined);change({year,crop});onQuery?.({year,crop})
 }
 return <div className="lc-app">
  {back&&<header className="lc-top lc-screen"><div><img src={logo} alt="乡桥农业"/><strong>县域调查</strong>
   <button type="button" onClick={back}><ArrowLeft/>工作台</button></div></header>}
  <main>
   <div className="lc-title"><div><h1>地方特色农产品成本调查</h1><p>{demo?'本机模拟 · 仅演示平台样本':'县域经办人内部核对'} · 未对外报送</p></div>
    <form onSubmit={find} className="lc-screen"><label>截至年度<select name="year" required defaultValue={query.year}>
     {Array.from({length:currentYear-1999},(_,i)=>currentYear-i).map(y=><option key={y} value={y}>{y}{y===currentYear?' 在途':''}</option>)}
    </select></label>
     <label>品种<input name="crop" maxLength={40} defaultValue={query.crop} required/></label>
     <button className="lc-primary" disabled={!data&&!error}><RefreshCw/>查询</button>
    </form>
   </div>
   {(invalid||error)&&<p role="alert">{invalid||error}</p>}
   {data?<Report data={data} demo={demo} manage={manage}/>:!error&&<p role="status">正在读取本中心汇总…</p>}
  </main>
 </div>
}
export function LocalCost(props:Props){return <Desk key={JSON.stringify([props.identity===undefined,props.identity])} {...props}/>}
