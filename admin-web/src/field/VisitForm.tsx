import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Plus, Trash2, X } from 'lucide-react'
import { BackendError, writeKey } from '../connected/client'
import { listTrackers, type Tracker } from './trackers'
import { execute, getHandlers, getPlots, roleName, type Action, type Command, type FieldScope, type Handler, type Outcome, type Product, type Visit, type VisitRole } from './visits'

type Mode = Action | 'report'
type Props = FieldScope & { row?: Visit; mode: Mode; close: () => void; saved: (row?: Visit) => void }
type Bucket = {id: string; lines:string[]}
function newBucket():Bucket { return {id:writeKey(),lines:[writeKey()]} }
function localTime(date:Date) { return new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,16) }

function ProductFields({buckets, change}:{buckets:Bucket[];change:(items:Bucket[])=>void}) {
  const lines = (id:string, next:string[]) => change(buckets.map(b=>b.id===id?{...b,lines:next}:b))
  return <>
    {buckets.map((b,i)=><fieldset key={b.id} className="fv-bucket">
      <legend>第 {i+1} 桶</legend>
      <div className="fv-between">
        <label>实际加水量（L）<input required type="number" min=".000001" step=".000001" name={b.id} inputMode="decimal"/></label>
        {buckets.length>1 && <button type="button" className="fv-link" onClick={()=>change(buckets.filter(bucket=>bucket.id!==b.id))}>删除本桶</button>}
      </div>
      {b.lines.map((id,index)=><div className="fv-product" key={id}>
        <label>产品名称<input name={id+'name'} maxLength={160} required/></label>
        <label>实际用量<input name={id+'amount'} required type="number" min=".000001" step=".000001" inputMode="decimal"/></label>
        <label>单位<select name={id+'unit'}><option>g</option><option>mL</option></select></label>
        {b.lines.length>1 && <button aria-label={'删除第'+(index+1)+'种产品'} type="button" onClick={()=>lines(b.id,b.lines.filter(line=>line!==id))}><Trash2 size={16}/></button>}
      </div>)}
      <button type="button" className="fv-link" onClick={()=>lines(b.id,[...b.lines,writeKey()])}><Plus size={15}/>同桶加一种产品</button>
    </fieldset>)}
    <button type="button" onClick={()=>change([...buckets,newBucket()])}><Plus size={16}/>再记一桶</button>
  </>
}

export function VisitForm({role, identity, row, mode, close, saved}:Props) {
  const element = useRef<HTMLDialogElement>(null)
  const pending = useRef<{fingerprint:string;key:string}>()
  const [outcome, setOutcome] = useState<Outcome>('unknown')
  const [buckets,setBuckets] = useState(()=>[newBucket()])
  const [options,setOptions] = useState<{id:string;name:string}[]>()
  const [plotId,selectPlot]=useState('')
  const [device,setDevice]=useState(identity?'':'XQ-F06')
  const [trackers,setTrackers]=useState<Tracker[]>([])
  const onPlot=trackers.filter(t=>t.plotId===plotId)
  const tracker=onPlot.find(t=>t.deviceId===device.trim())
  useEffect(()=>{
    if(!plotId)return
    const controller=new AbortController()
    listTrackers(plotId,identity,controller.signal).then(rows=>{
      if(controller.signal.aborted)return
      setTrackers(rows)
      setDevice(d=>d||rows.find(r=>r.enabled)?.deviceId||'')
    }).catch(()=>{if(!controller.signal.aborted)setTrackers([])})
    return ()=>controller.abort()
  },[plotId,identity])
  const [report] = useState(()=>({event:writeKey(),end:localTime(new Date()),start:localTime(new Date(Date.now()-1800000))}))
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [conflict,setConflict] = useState(false)
  const collecting = mode==='resolve'||mode==='voice'
  const label = {report:'模拟设备上报', consent:row?.consent?'撤回授权':'授权本次回访', assign:row?.assigneeId?'改派负责人':'指派负责人', resolve:'登记回访', voice:'语音回访模拟', reopen:'提出更正'}[mode]
  useEffect(()=>{
    const dialog = element.current!
    const previous=document.activeElement as HTMLElement|null
    if (dialog.showModal) dialog.showModal()
    else dialog.setAttribute('open','')
    const controller = new AbortController()
    const scope={role,identity}
    if (mode==='assign'||mode==='report') {
      const task = mode==='assign' ? getHandlers(scope,controller.signal).then((targets:Handler[])=>targets.filter(t=>t.id!==row?.assigneeId).map(t=>({id:t.id,name:t.name+' · '+(roleName[t.role as VisitRole]||t.role)}))) : getPlots(scope,controller.signal,true)
      task.then(values=>{ if(!controller.signal.aborted)setOptions(values) }).catch(e=>{if(!controller.signal.aborted)setError(e.message)})
    }
    return ()=>{controller.abort(); dialog.close?.(); previous?.focus()}
  },[mode,role,identity,row?.assigneeId])

  function build(form:FormData):Command {
    const field=(key:string)=>String(form.get(key)??'').trim()
    const note=String(form.get('note')??'')
    if (mode==='report') {
      const start=new Date(field('start')), end=new Date(field('end'))
      if (end<=start) throw new Error('结束时间须晚于开始时间。')
      if (!field('device') || !field('event')) throw new Error('请填写设备号与事件编号。')
      return {action:'report',body:{plotId:field('plot'),deviceId:field('device'),eventId:field('event'),startedAt:start.toISOString(),endedAt:end.toISOString(),segments:Number(field('segments')),flowLiters:field('flow')?Number(field('flow')):null,note}}
    }
    if (mode==='consent') return {action:mode,body:{enabled:!row?.consent}}
    if (mode==='assign') return {action:mode,body:{assigneeId:field('assignee')}}
    if (!note.trim()) throw new Error(mode==='reopen'?'请说明更正原因。':'请保留回访原话。')
    if (mode==='reopen') return {action:mode,body:{note}}
    const products:Product[] = outcome!=='recorded'?[]:buckets.flatMap((b,i)=>b.lines.map(id=>({
      batch:String(i+1), waterLiters:Number(field(b.id)), name:field(id+'name'), unit:field(id+'unit') as Product['unit'],amount:Number(field(id+'amount')),
    })))
    if(products.length>100)throw new Error('每次回访最多登记 100 条产品明细。')
    if(products.some(p=>!p.name || !(p.amount>0&&p.waterLiters>0))) throw new Error('请补全实际产品、用量和加水量。')
    return {action:mode,body:{outcome,note,products}}
  }
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || conflict) return
    try {
      const cmd = build(new FormData(event.currentTarget))
      const fingerprint = JSON.stringify(cmd)
      if (pending.current?.fingerprint!==fingerprint) pending.current={fingerprint,key:writeKey()}
      setBusy(true);setError('')
      const result = await execute({role,identity},cmd,pending.current.key,row)
      if (element.current?.isConnected) saved(result)
    } catch (e) {
      setError(e instanceof Error?e.message:'提交失败，请重试。')
      if (e instanceof BackendError && [403,404,409,412].includes(e.status)) setConflict(true)
    } finally {setBusy(false)}
  }
  const disabled = busy || conflict || tracker?.enabled===false || ((mode==='assign'||mode==='report') && !options?.length)
  return <dialog className="fv-dialog" ref={element} aria-label={label} onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <form onSubmit={submit}>
      <div className="fv-between">
        <div><small>{row?.plotName||'设备线索'} · {identity?'写入数据库':'本机演示'}</small><h2>{label}</h2></div>
        <button type="button" className="fv-link" disabled={busy} onClick={close} aria-label="关闭窗口"><X size={22}/></button>
      </div>
      <fieldset disabled={busy||conflict} className="fv-fields">
        {mode==='report' && <>
          <label>选择地块<select name="plot" value={plotId} onChange={e=>{selectPlot(e.target.value);setDevice('')}} required><option value="">请选择</option>{options?.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          <div className="fv-pair"><label>设备号<input required name="device" maxLength={128} list="fv-report-devices" value={device} onChange={e=>setDevice(e.target.value)}/></label><label>事件编号<input required name="event" defaultValue={report.event} maxLength={128}/></label></div>
          <datalist id="fv-report-devices">{onPlot.filter(t=>t.enabled).map(t=><option key={t.deviceId} value={t.deviceId}>{t.toolName}</option>)}</datalist>
          {tracker&&<small>{tracker.toolName} · {!tracker.enabled?'已停用，不能上报':tracker.flowSensor?'已配外置流量计':'未配流量计，出液量留空'}</small>}
          <div className="fv-pair"><label>开始时间<input type="datetime-local" defaultValue={report.start} name="start" required/></label><label>结束时间<input type="datetime-local" defaultValue={report.end} name="end" required/></label></div>
          <div className="fv-pair"><label>归并段数<input type="number" min="1" step="1" name="segments" defaultValue="1" required/></label><label>出液量（L）<input placeholder="未知留空" type="number" min="0" step=".000001" name="flow" disabled={tracker?.flowSensor===false}/></label></div>
          <label>补充线索（可选）<textarea name="note" maxLength={4000} placeholder="可记购买凭据等，实际使用情况须另行核实。"/></label>
          <p>时间按本机时区。已知无出液请填 0，自动标记为非喷洒。有生效的自动委托时，其他线索直接交给负责人。</p>
        </>}
        {mode==='consent' && <p>{row?.consent?'将立即解除指派，中心和原负责人将无法查看这条记录。':'授权后，中心可查看本次设备、地块、时间与回访内容，并可指派一位服务人员跟进。你可以随时撤回。'}</p>}
        {mode==='assign' && <>
          <p>{row?.assigneeId?'当前由'+(row.assigneeName||'已失效身份')+'负责。改派后原负责人不再可见。':'仅此人可作为受托人查看与登记本次回访。'}</p>
          <label>本次负责人<select required name="assignee"><option value="">选择一位负责人</option>{options?.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
        </>}
        {(mode==='assign'||mode==='report') && !error && !options?.length && <p>{!options?'正在读取可选项…':mode==='report'?'暂无可上报地块。':'暂无其他可指派对象。'}</p>}
        {mode==='reopen' && <label>更正原因<textarea name="note" placeholder="原记录将保留，提交后重新核对。" required maxLength={4000}/></label>}
        {collecting && <>
          {mode==='voice'&&<p>仅整理已获授权的口述文本，不发起电话，也不录音。</p>}
          <label>回访原话<textarea name="note" required maxLength={4000} placeholder="如实记下对方的说法，记不清的地方保留未知。"/></label>
          <label>核实结果<select value={outcome} onChange={e=>setOutcome(e.target.value as Outcome)}>
            <option value="unknown">信息不足，保留未知</option><option value="recorded">已核实实际使用明细</option><option value="passage">路过或未喷洒</option>
          </select></label>
          {outcome==='unknown'&&<p>{mode==='voice'?'本次只保存原话，继续待核实。':'归档为未知，不填产品明细。'}</p>}
          <fieldset hidden={outcome!=='recorded'} disabled={outcome!=='recorded'} className="fv-fields">
            <p>按实际使用的桶分别填写。同一桶的多种产品共用一个加水量。</p>
            <ProductFields buckets={buckets} change={setBuckets}/>
          </fieldset>
        </>}
      </fieldset>
      {error && <p role="alert" className="fv-error">{error}{conflict?' 请关闭并刷新记录。':''}</p>}
      <div className="fv-controls">
        <button type="button" onClick={close} disabled={busy}>取消</button>
        <button className="fv-primary" disabled={disabled}>{busy?'保存中…':collecting?(mode==='voice'&&outcome==='unknown'?'保存并继续待核':'确认归档'):mode==='report'?'提交设备线索':'确认'+label}</button>
      </div>
    </form>
  </dialog>
}
