import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronRight, Clock3, Droplets, History, MapPinned, Plus, Radio, RefreshCw, Search, ShieldCheck, UserRound } from 'lucide-react'
import { type Page } from '../connected/client'
import { TrackerDesk } from './TrackerDesk'
import { PlotFenceView } from './PlotFenceView'
import { RuleForm } from './RuleForm'
import { VisitForm } from './VisitForm'
import { closed, demoKey, getVisit, listVisits, phaseName, priority, sourceName, type Action, type FieldScope, type Phase, type Visit } from './visits'
import './field.css'

const localDate = (iso:string) => new Date(iso).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}).slice(0,16)
const flow = (row:Visit) => row.flowLiters===null?'流量未知':row.flowLiters+' L'
const name = (row:Visit) => row.source==='voice'&&!closed(row)&&row.consent?'待补充':phaseName[row.status]

function Evidence({row,demo}:{row:Visit;demo:boolean}) {
  const started=localDate(row.startedAt), ended=localDate(row.endedAt)
  const minutes=Math.round((Date.parse(row.endedAt)-Date.parse(row.startedAt))/60000)
  return <section className="fv-evidence" aria-label="设备线索">
    <div className="fv-between">
      <strong>{demo?'示例设备':'设备'} · {row.deviceId}</strong>
      <span><Droplets size={16}/>{flow(row)}</span>
    </div>
    <div className="fv-times"><Clock3 size={14}/>{started} 至 {ended.slice(0,10)===started.slice(0,10)?ended.slice(11):ended}（北京时间）</div>
    <div className="fv-path" aria-hidden="true">{Array.from({length:Math.min(row.segments,30)},(_,n)=><i key={n}/>)}</div>
    <div className="fv-between"><span>归并 {row.segments} 段轨迹</span><span>{minutes===0?'不足 1 分钟':minutes+' 分钟'}</span></div>
    <p>{row.flowLiters===0?'无出液，本条不派单。':row.flowLiters===null?'缺少流量数据，先核实是否发生喷洒。':'流量仅代表设备出液，产品和用量须另行核实。'}</p>
  </section>
}

function VisitDetail({row,scope,open}:{row:Visit;scope:FieldScope;open:(mode:Action)=>void}) {
  const buckets = [...new Set(row.products.map(product=>product.batch))]
  const labels:Record<Action,string> = {assign:row.assigneeId?'改派负责人':'指派负责人', consent:row.consent?'撤回授权':'同意本次回访',resolve:'登记回访',voice:'语音回访模拟',reopen:'提出更正'}
  const actions:Action[] = scope.role==='admin'?['assign','voice','reopen']:['resolve','assign','voice','reopen']
  if (!row.consent) actions.unshift('consent')
  const available = actions.filter(a=>row.actions.includes(a))
  return <>
    <div className="fv-between"><h2>{row.plotName}</h2><span className={'fv-tag fv-'+row.status}>{name(row)}</span></div>
    <div className="fv-meta">
      <span><UserRound size={15}/>{row.assigneeName||(row.assigneeId?'经办身份已失效':'未指派')}</span>
      <span><ShieldCheck size={15}/>{row.consent?'本次已授权':'未共享'}</span>
      {row.consent && row.actions.includes('consent') && <button className="fv-link" onClick={()=>open('consent')}>撤回授权</button>}
    </div>
    {available.length>0 && <div className="fv-controls">{available.map((mode,i)=><button className={!i?'fv-primary':''} key={mode} onClick={()=>open(mode)}>{labels[mode]}</button>)}</div>}
    <Evidence row={row} demo={!scope.identity}/>
    <div className="fv-notes">
      <h3>{sourceName[row.source]}</h3>
      <p>{row.reason}</p>
      {row.note && <blockquote>{row.note}</blockquote>}
      {buckets.map(batch=>{
        const products=row.products.filter(p=>p.batch===batch)
        return <div className="fv-summary" key={batch}>
          <strong>桶号 {batch} · 实际加水 {products[0].waterLiters} L</strong>
          {products.map((p,i)=><div className="fv-between" key={i}><span>{p.name}</span><span>{p.amount} {p.unit}</span></div>)}
        </div>
      })}
    </div>
    <details className="fv-history">
      <summary><History size={16}/>操作留痕 · {row.history.length} 条 <span>版本 {row.version}</span></summary>
      <ol>{[...row.history].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).map((entry,index)=><li key={index}>
        <time dateTime={entry.at}>{localDate(entry.at)}</time><span>{entry.action}</span>
      </li>)}</ol>
      <small>记录编号 {row.id}</small>
    </details>
  </>
}

function VisitWorkspace(scope:FieldScope) {
  const {role,identity}=scope
  const [page,setPage]=useState(1)
  const [epoch,reload]=useState(0)
  const [result,setResult]=useState<Page<Visit>>()
  const [selected,select]=useState('')
  const [detail,setDetail]=useState<Visit>()
  const [query,search]=useState('')
  const [filter,filterBy]=useState<'all'|'open'|'closed'|Phase>('all')
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [trackers,showTrackers]=useState(false)
  const [fence,showFence]=useState<{plotId?:string}>()
  const [rules,showRules]=useState(false)
  const [dialog,setDialog]=useState<Action|'report'>()
  const detailBox = useRef<HTMLElement>(null)
  const listBox = useRef<HTMLDivElement>(null)
  const rows = result?.items || []
  const visible = rows.filter(row=>(filter==='all'||filter===row.status||(filter==='open'&&!closed(row))||(filter==='closed'&&closed(row))) &&
    [row.plotName,row.deviceId,row.assigneeName,row.id].some(value=>value?.toLowerCase().includes(query.toLowerCase().trim())))
    .sort((a,b)=>priority(a)-priority(b)||Date.parse(b.startedAt)-Date.parse(a.startedAt))
  const id = visible.find(row=>row.id===selected)?.id||visible[0]?.id
  const canReport = role==='farmer'||role==='admin'||(role==='cooperative'&&!!identity)

  useEffect(()=>{
    const refresh = () => {setDialog(undefined);reload(n=>n+1)}
    const changed = (event:StorageEvent) => {if(!identity && (!event.key||event.key===demoKey))refresh()}
    const visibility = () => {if (!document.hidden && !dialog && !rules) refresh()}
    document.addEventListener('visibilitychange',visibility)
    if (!identity) {
      window.addEventListener('storage',changed)
      window.addEventListener('xq-field-refresh',refresh)
    }
    return ()=>{
      document.removeEventListener('visibilitychange',visibility)
      window.removeEventListener('storage',changed)
      window.removeEventListener('xq-field-refresh',refresh)
    }
  },[identity,dialog,rules])
  useEffect(()=>{
    const controller = new AbortController()
    setError('');setResult(undefined);setDetail(undefined)
    listVisits({role,identity},page,controller.signal)
      .then(data=>{if(!controller.signal.aborted)setResult(data)})
      .catch(e=>{if(!controller.signal.aborted)setError(e.message)})
    return ()=>controller.abort()
  },[role,identity,page,epoch])
  useEffect(()=>{
    if (!id) return
    const controller = new AbortController()
    setDetail(undefined)
    getVisit({role,identity},id,controller.signal)
      .then(data=>{if(!controller.signal.aborted)setDetail(data)})
      .catch(e=>{if(!controller.signal.aborted){ setResult(undefined);setError(e.message) }})
    return ()=>controller.abort()
  },[role,identity,id,epoch])
  const current = detail?.id===id ? detail : undefined
  const activeCount=rows.filter(r=>!closed(r)).length
  const multiplePages=(result?.total||0)>20
  function saved(row?:Visit) {
    if(dialog==='report') {
      setPage(1);search('');filterBy('all')
      setMessage(role==='admin'?'上报已受理。未授权记录仅地块持有人可见。':'上报已受理，请核对地块和授权状态。')
    } else {
      setMessage(dialog==='consent'&&!row?.consent?'已撤回授权并解除指派。':dialog==='voice'&&row&&!closed(row)?'原话已保存，继续待核实。':dialog==='resolve'||dialog==='voice'?'回访已归档。':'记录已更新。')
    }
    setDialog(undefined)
    select(row?.id||'')
    reload(n=>n+1)
  }
  if (trackers && canReport) return <TrackerDesk identity={identity} backLabel="返回作业回访" onBack={()=>{showTrackers(false);reload(n=>n+1)}}/>
  if (fence && canReport) return <PlotFenceView identity={identity} plotId={fence.plotId} back="返回作业回访" close={()=>{showFence(undefined);reload(n=>n+1)}}/>
  return <div className="fv-desk">
    <div className="fv-top">
      <div><span className="fv-kicker">{identity?'作业台账':'本机演示'} / 仅显示有权查看的记录</span><h1>田间作业回访</h1></div>
      <div className="fv-controls">
        <button aria-label="刷新回访列表" onClick={()=>{setMessage('');reload(n=>n+1)}}><RefreshCw size={16}/></button>
        {canReport&&<button onClick={()=>showTrackers(true)}><Radio size={16}/>定位器管理</button>}
        {canReport&&<button onClick={()=>{
          const canLocate=role!=='cooperative'||current?.actions.includes('consent')||current?.actions.includes('reopen')
          showFence({plotId:canLocate?current?.plotId:undefined})
        }}><MapPinned size={16}/>地块围栏</button>}
        {(role==='farmer'||(role==='cooperative'&&!!identity))&&<button onClick={()=>showRules(true)}><ShieldCheck size={16}/>自动委托</button>}
        {canReport&&<button className="fv-primary" onClick={()=>setDialog('report')}><Plus size={16}/>模拟设备上报</button>}
      </div>
    </div>
    {error && <p role="alert" className="fv-error">{error} 请刷新后重试。</p>}
    {message && <p role="status" className="fv-notice">{message}</p>}
    {result && <>
      <div className="fv-toolbar">
        <div className="fv-tabs" role="group" aria-label="按处理进度筛选">
          {([['all','全部',rows.length],['open','待处理',activeCount],['closed','已归档',rows.length-activeCount]] as const).map(([key,label,count])=>
            <button key={key} aria-pressed={filter===key} onClick={()=>filterBy(key)}>{label} <b>{count}</b></button>)}
        </div>
        <label className="fv-search"><Search size={16}/><input aria-label="查找回访" value={query} onChange={e=>search(e.target.value)} placeholder="地块、设备或负责人"/></label>
        <select aria-label="按状态筛选" value={filter==='open'||filter==='closed'?'all':filter} onChange={e=>filterBy(e.target.value as typeof filter)}>
          <option value="all">全部状态</option>{Object.entries(phaseName).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="fv-columns">
        <div className="fv-list" ref={listBox}>
          <div className="fv-list-top"><strong>{multiplePages?'本页筛选 · ':''}异常优先</strong><span>{visible.length} 条</span></div>
          {visible.map(row=><button key={row.id} className="fv-row" aria-current={row.id===id?'true':undefined} onClick={()=>{
            select(row.id)
            if (listBox.current!.parentElement!.offsetWidth<740) detailBox.current?.scrollIntoView?.({block:'start'})
          }}>
            <span className="fv-between"><strong>{row.plotName}</strong><span className={'fv-tag fv-'+row.status}>{name(row)}</span></span>
            <span className="fv-between"><span>{localDate(row.startedAt).slice(5)} · {row.segments} 段 · {flow(row)}</span><ChevronRight size={16}/></span>
            <span>{row.assigneeName||row.reason}</span>
          </button>)}
          {!visible.length && <p className="fv-empty">{query||filter!=='all'?'没有符合筛选条件的记录。':'当前没有可查看的回访记录。'}</p>}
          {(multiplePages||page>1) && <div className="fv-between fv-pagination">
            <button disabled={page===1} aria-label="上一页" onClick={()=>setPage(page-1)}><ArrowLeft size={16}/></button>
            第 {page} 页 · 共 {result.total} 条
            <button disabled={!result.hasNext} aria-label="下一页" onClick={()=>setPage(page+1)}><ArrowRight size={16}/></button>
          </div>}
        </div>
        <article className="fv-detail" aria-label="回访详情" ref={detailBox}>
          {current?<VisitDetail key={current.id} row={current} scope={scope} open={setDialog}/>:<p className="fv-empty">{id?'正在读取详情…':'暂无可展示的详情。'}</p>}
          {id && <button className="fv-link fv-return" onClick={()=>listBox.current?.scrollIntoView?.({block:'start'})}>返回列表</button>}
        </article>
      </div>
    </>}
    {!result && !error && <p role="status">正在读取回访记录…</p>}
    {rules && <RuleForm scope={scope} rows={rows} close={()=>showRules(false)}/>}
    {dialog && (dialog==='report'||current) && <VisitForm {...scope} row={dialog==='report'?undefined:current} mode={dialog} close={()=>setDialog(undefined)} saved={saved}/>}
  </div>
}

export function FieldDesk(props:FieldScope) {
  return <VisitWorkspace key={props.role+':'+(props.identity||'demo')} {...props}/>
}
