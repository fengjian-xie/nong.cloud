import {useRef,useState,type FormEvent} from 'react'
import {ArrowLeft,Building2,Globe2,Landmark,LockKeyhole} from 'lucide-react'
import {request} from '../connected/client'
import type {Query} from '../localCost/model'
import {regions} from './model'
import logo from '../inputSales/logo.svg?inline'
type Preview={year:number;crop:string;scope:string;countyCode:string;externalEnabled:boolean;minimumSubjects:number;suppressed:boolean;aggregate:Record<string,number|string>|null}
const targets=[['county','县域数据中心',Building2],['national','国家数据中心',Landmark]] as const
const units:Record<string,string>={subjectCount:'主体数（户）',batchCount:'交售批次',netGrams:'净重（克）',actualAreaMu:'调查面积（亩）',totalFen:'总成本（分）',yieldKg:'产量（千克）',outputFen:'总产值（分）'}
export function Exchange({identity,back,initial}:{identity?:string;back?:()=>void;initial?:Query}){
 const [target,to]=useState('county'),[region,province]=useState('35'),[dataset,sheet]=useState(initial?'cost':'trace')
 const [info,result]=useState<Preview>(),[issue,warn]=useState(''),[busy,wait]=useState(false)
 const seq=useRef(0)
 function reset(){result(undefined);warn('');seq.current++;wait(false)}
 async function load(e:FormEvent<HTMLFormElement>){
  e.preventDefault();reset()
  const n=seq.current
  const form=new FormData(e.currentTarget),year=Number(form.get('year')),crop=String(form.get('crop')).trim()
  if(!crop){warn('请输入品种。');return}
  wait(true)
  try{
   const row:Preview=identity?await request('/data-exchange/'+target+'/'+dataset+'/preview?year='+year+'&crop='+encodeURIComponent(crop),{identity}):
    {year,crop,scope:'current_center',countyCode:'350981',suppressed:true,aggregate:null,minimumSubjects:3,externalEnabled:false}
   if(row.externalEnabled||row.scope!=='current_center')throw Error('接口状态已变更，请重新核对。')
   if(n===seq.current)result(row)
  }catch(e){if(n===seq.current)warn((e as Error).message)}
  finally{if(n===seq.current)wait(false)}
 }
 return <div className="is-app bi">{back&&<header className="is-head"><div className="is-head-in"><div className="is-logo"><img src={logo} alt="乡桥农业"/><b>API 接口</b></div><button onClick={back}><ArrowLeft size={18}/>工作台</button></div></header>}
 <main><div className="bi-title"><div><h1>API 接口</h1><small>{identity?'本中心授权核对':'模拟数据 · 仅预览'} · 目前不向外部报送</small></div></div>
 <div className="bi-exchange">
  <section className="bi-box"><h2>数据中心</h2>
   <div className="bi-targets">{targets.map(([id,label,Icon])=><button disabled={busy} aria-pressed={target===id} key={id} onClick={()=>{reset();to(id)}}><Icon/>{label}</button>)}</div>
   <form className="bi-create" onSubmit={load} onChange={reset}><fieldset className="bi-fields">
    <label className="full">数据集<select value={dataset} onChange={e=>sheet(e.target.value)}><option value="trace">产地交售与溯源</option><option value="cost">农产品成本调查</option></select></label>
    <label>年度<input type="number" name="year" required min="2000" max={new Date().getFullYear()+1} defaultValue={initial?.year??new Date().getFullYear()}/></label>
    <label>品种<input name="crop" maxLength={40} required defaultValue={initial?.crop??'葡萄'}/></label>
   </fieldset>
   <button className="is-primary" disabled={busy}>预览本中心汇总</button>
   {issue&&<p role="alert">{issue}</p>}
   {info&&<section role="status" className="bi-review"><strong>{info.year} 年 · {info.crop} · 来源区划 {info.countyCode}</strong>
   {info.suppressed?<p>符合条件的主体不足 {info.minimumSubjects} 户，已隐藏小样本汇总。</p>:<dl className="bi-dl">{Object.entries(info.aggregate||{}).filter(([k])=>Object.hasOwn(units,k)).map(([k,v])=><div key={k}><dt>{units[k]}</dt><dd>{v}</dd></div>)}</dl>}</section>}
   <small>{dataset==='trace'?'按交售年度统计已关联的收购批次。':'仅汇总已确认、最新填报已通过审核且未撤回的记录。'}两级接口只核对当前业务中心的来源数据。</small>
   </form>
  </section>
  <section className="bi-box"><h2><Globe2/>省级追溯接口</h2><p>按生产地选择，已预留 {Object.keys(regions).length} 个省级入口。</p>
   <label>生产地<select value={region} onChange={e=>province(e.target.value)}>{Object.entries(regions).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
   <div className="bi-review"><h3>{region==='35'?'福建一品一码':regions[region]+'追溯接口'}</h3><p>{region==='35'?'可核对来源地块、交售批次与采收日期。另需核对购货方、销售日期和质量安全凭证。':'保留独立接口，申报范围和字段由当地规范确定。'}</p></div>
   <div className="bi-sync"><LockKeyhole size={18}/>尚未开通外部传输</div>
  </section>
 </div></main></div>
}
