import {useEffect,useState} from 'react'
import {ArrowRight,Check,RefreshCw} from 'lucide-react'
import {listPath,pageRows,request,type Page} from '../connected/client'
import {deliveryScope,listBatches,type Batch} from './delivery'
import {getPlots,listVisits,phaseName} from './visits'
import {catalogue} from './catalogue'
import './field.css'
import './catalogue.css'

type Plot={id:string;name:string;crop:string;areaMu:number|null;status:string;address:string}
type Activity={id:string;operation:string;plotId:string;occurredAt:string;note:string|null}
type Standard={id:string;operation:string;revision:number;criteria:string}
type Props={view:'farm'|'products'|'factors'|'standards';identity?:string;permissions?:string[];go:(path:string)=>void}
type Data={plots:Plot[];activities:Activity[];batches:Batch[];standards:Standard[]}
const demoStandards:Standard[]=[
  {id:'harvest',operation:'采收分级',revision:1,criteria:'核对地块和采收日期，记录品种、等级、净重和包装件数。交接双方核对批次编号。'},
  {id:'prune',operation:'果园修剪',revision:1,criteria:'开工前确认作业范围，完工后记录实际工时、完成面积及需要复查的区域。'},
  {id:'visit',operation:'田间巡查',revision:1,criteria:'记录巡查时间、地块和现场所见。存在异常时留下复查说明，未核实事项标记为待确认。'},
]
const status:Record<string,string>={verified:'已核验',pending:'待核验',rejected:'已驳回'}
async function all<T extends object>(path:string,identity:string,signal:AbortSignal){
  const items:T[]=[]
  for(let page=1;;page++){
    const result=await request<Page<T>>(listPath(path,page,100),{identity,signal})
    pageRows(result as Page)
    if(result.page!==page||result.hasNext&&!result.items.length)throw new Error('数据分页异常，请刷新重试。')
    items.push(...result.items)
    if(!result.hasNext)return items
  }
}
async function load({identity,view,permissions}:Omit<Props,'go'>,signal:AbortSignal):Promise<Data>{
  const data:Data={plots:[],activities:[],batches:[],standards:[]}
  if(view==='standards'){
    if(!identity)data.standards=demoStandards
    else if(permissions?.some(p=>['services.claim','services.request','center.manage'].includes(p)))
      data.standards=await request<Standard[]>('/service-standards',{identity,signal})
    return data
  }
  if(view==='products'){
    if(identity)data.batches=await all<Batch>('/stock-batches',identity,signal)
    else {
      const scope=await deliveryScope('admin')
      for(let page=1;;page++){
        const result=await listBatches(scope,page,signal)
        data.batches.push(...result.items)
        if(!result.hasNext)break
      }
    }
    return data
  }
  if(identity){
    const [plots,activities]=await Promise.all([
      all<Plot>('/plots',identity,signal),
      permissions?.includes('records.read')?all<Activity>('/farm-activities',identity,signal):[],
    ])
    return {...data,plots,activities}
  }
  const scope={role:'farmer' as const}
  data.plots=(await getPlots(scope,signal)).map((p,i)=>({...p,status:'verified',crop:i%2?'阳光玫瑰':'巨峰葡萄',areaMu:[5,8,11,6.5,9][i],address:'福安示例园区'}))
  const recent=await listVisits(scope,1,signal)
  data.activities=recent.items.map(v=>({id:v.id,operation:phaseName[v.status],plotId:v.plotId,occurredAt:v.startedAt,note:v.reason}))
  return data
}
const fmt=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:4})
function CatalogueStandards({items}:{items:Standard[]}){
  const checks=['开工前核对地块、作业范围和双方身份','作业时登记日期、农具、人员和实际完成量','完工后核对验收依据、异常情况和复核人']
  const [done,mark]=useState<string[]>([])
  const [selected,set]=useState('')
  return <div className="sv-pair">
    <section><h2>平台作业信息核对清单</h2><p>勾选仅供当次自查，不代替正式验收。清单不提供用药建议。</p>
      {checks.map(text=><label className="sv-check" key={text}><input type="checkbox" checked={done.includes(text)} onChange={e=>mark(e.target.checked?[...done,text]:done.filter(t=>t!==text))}/>{text}</label>)}
      <strong>已核对 {done.length} / {checks.length} 项</strong>
    </section>
    <section><h2>作业与验收要求</h2>
      {items.length>0?<><label>作业项目<select value={selected} onChange={e=>set(e.target.value)}><option value="">全部项目</option>{[...new Set(items.map(i=>i.operation))].map(i=><option key={i}>{i}</option>)}</select></label>
        {items.filter(i=>!selected||i.operation===selected).map(i=><article key={i.id}><strong>{i.operation} · 第 {i.revision} 版</strong><p>{i.criteria}</p></article>)}</>:<p>当前身份暂无可查看的中心作业标准。</p>}
    </section>
  </div>
}
function Grower({data,go,live}:{data:Data;go:Props['go'];live:boolean}){
  const [id,select]=useState('')
  const plot=data.plots.find(p=>p.id===id)||data.plots[0]
  if(!plot)return <p>当前身份暂无可查看地块。</p>
  const logs=data.activities.filter(a=>a.plotId===plot.id)
  return <div className="sv-pair">
    <section>
      <label>选择地块<select value={plot.id} onChange={e=>select(e.target.value)}>{data.plots.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <div className="sv-crop"><span>{status[plot.status]||'未核验'}</span><h2>{plot.crop}</h2><p>{plot.name} · {plot.areaMu==null?'面积未登记':fmt(plot.areaMu)+' 亩'}</p></div>
      <p>{plot.address||'地址未登记'}</p>
      <div className="fv-controls"><button onClick={()=>go(live?'/plots/'+encodeURIComponent(plot.id):'/platform?view=records')}>{live?'查看地块详情':'查看农事记录'} <ArrowRight size={15}/></button>
      {!live&&<a href="/cloud-preview">体验云农场示例</a>}</div>
    </section>
    <section><h2>地块农事 · {logs.length} 条</h2>
      {logs.map(a=><article key={a.id}><small>{new Date(a.occurredAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}</small><strong>{a.operation}</strong>{a.note&&<p>{a.note}</p>}</article>)}
      {!logs.length&&<p>暂无可查看的农事记录。</p>}
    </section>
  </div>
}
function Chart({data,products}:{data:Data;products:boolean}){
  const crops=[...new Set(products?data.batches.map(b=>b.product):data.plots.map(p=>p.crop))]
  const [selection,select]=useState('')
  const names=selection?[selection]:crops
  const bars=names.map(name=>{
    const plots=data.plots.filter(p=>p.crop===name)
    const items=data.batches.filter(b=>b.product===name)
    const number=(key:'reservedKg'|'soldKg'|'availableKg')=>items.reduce((sum,b)=>sum+Number(b[key]),0)
    const area=plots.reduce((n,p)=>n+Number(p.areaMu||0),0)
    const count=data.activities.filter(a=>plots.some(p=>p.id===a.plotId)).length
    const values=products?[number('availableKg'),number('reservedKg'),number('soldKg')]:
      ['verified','pending','rejected'].map(code=>plots.filter(p=>p.status===code).length)
    return {name,area,count,plots,items,values,total:values.reduce((a,b)=>a+b,0)}
  }).sort((a,b)=>b.total-a.total)
  const largest=Math.max(...bars.map(b=>b.total),1)
  const labels=products?['可订','已锁定','已签收']:['已核验','待核验','已驳回']
  if(!bars.length)return <p>当前身份暂无{products?'采收批次':'地块'}数据。</p>
  return <section className="sv-chart">
    <div className="fv-between"><h2>{products?'采收批次数量分布':'种植面积与作业分布'}</h2>
      <select aria-label="筛选作物" value={selection} onChange={e=>select(e.target.value)}><option value="">全部作物</option>{crops.map(c=><option key={c}>{c}</option>)}</select>
    </div>
    <p>{products?'按采收批次汇总当前库存和交付数量，单位为千克。':'按档案作物汇总地块数、申报面积和可见农事记录。'}</p>
    {bars.map(b=><article key={b.name}>
      <div className="fv-between"><strong>{b.name}</strong><span>{products?b.items.length+' 批 · '+fmt(b.total)+' 千克':b.plots.length+' 块 · '+fmt(b.area)+' 亩 · '+b.count+' 条记录'}</span></div>
      <div className="sv-bar" aria-hidden="true">{b.values.map((n,i)=><i key={i} style={{width:100*n/largest+'%'}}/>)}</div>
      <div className="sv-legend">{b.values.map((n,i)=><span key={i}>{labels[i]} {fmt(n)}</span>)}</div>
      <details><summary>查看{products?'批次':'地块'}明细</summary>
        {products?b.items.map(row=><p key={row.id}>{row.plotName} · {row.grade} · 可订 {fmt(row.availableKg)} 千克</p>):b.plots.map(p=><p key={p.id}>{p.name} · {p.areaMu==null?'待补面积':fmt(p.areaMu)+' 亩'} · {status[p.status]}</p>)}
      </details>
    </article>)}
  </section>
}
function Panels(props:Props){
  const {view,identity,go,permissions}=props
  const [data,set]=useState<Data>(),[error,report]=useState(''),[epoch,reload]=useState(0)
  useEffect(()=>{
    const ctrl=new AbortController();set(undefined);report('')
    load({view,identity,permissions},ctrl.signal).then(rows=>{if(!ctrl.signal.aborted)set(rows)}).catch(e=>{if(!ctrl.signal.aborted)report(e.message)})
    return ()=>ctrl.abort()
  },[view,identity,permissions,epoch])
  return <div className="fv-desk sv-page">
    <div className="fv-top"><div><span className="fv-kicker">{identity?'当前身份可见':'本机演示'} / 农事服务</span><h1>{catalogue[view].name}</h1></div>
      <div className="fv-controls"><button aria-label="刷新页面" onClick={()=>reload(epoch+1)}><RefreshCw size={16}/></button>
        {view==='standards'&&permissions?.includes('center.manage')&&<button onClick={()=>go('/manage/services/standards')}><Check size={16}/>发布中心标准</button>}
        {view==='products'&&<button onClick={()=>go(identity?'/?view=supply':'/platform?view=supply')}>供销信息 <ArrowRight size={15}/></button>}
      </div>
    </div>
    {error?<p role="alert" className="fv-error">{error}</p>:!data?<p role="status">正在读取可查看的信息…</p>:
      view==='standards'?<CatalogueStandards items={data.standards}/>:view==='farm'?<Grower data={data} go={go} live={!!identity}/>:<Chart data={data} products={view==='products'}/>}
  </div>
}
export function FarmPanels(props:Props){return <Panels key={JSON.stringify([props.identity,props.view])} {...props}/>}
