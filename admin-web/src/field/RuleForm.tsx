import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { writeKey } from '../connected/client'
import { listTrackers, type Tracker } from './trackers'
import { getHandlers, getPlots, getRules, saveRule, type FieldScope, type Handler, type Rule, type Visit } from './visits'

export function RuleForm({rows,scope,close}:{rows:Visit[];scope:FieldScope;close:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null)
  const pending = useRef<{fingerprint:string;key:string}>()
  const {role,identity} = scope
  const [data,setData]=useState<{plots:{id:string;name:string}[];handlers:Handler[];rules:Rule[]}>()
  const [plotId,setPlot]=useState('')
  const [device,setDevice]=useState('')
  const [assigneeId,setAssignee]=useState('')
  const [trackers,devices]=useState<Tracker[]>([])
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const deviceId=device.trim()
  const current=data?.rules.find(r=>r.plotId===plotId && r.deviceId===deviceId)
  useEffect(()=>{
    const dialog=ref.current!, ctrl=new AbortController()
    if(dialog.showModal)dialog.showModal()
    else dialog.setAttribute('open','')
    const args={role,identity}
    Promise.all([getPlots(args,ctrl.signal,true),getHandlers(args,ctrl.signal),getRules(args,ctrl.signal)])
      .then(([plots,handlers,rules])=>{
        if (ctrl.signal.aborted) return
        setData({plots,handlers,rules})
        setPlot(plots[0]?.id||'')
        setDevice(rows.find(r=>r.plotId===plots[0]?.id)?.deviceId||'')
      }).catch(e=>{if(!ctrl.signal.aborted)setError(e.message)})
    return ()=>{ctrl.abort();dialog.close?.()}
  },[role,identity,rows])
  useEffect(()=>{
    if(!plotId)return
    const controller=new AbortController()
    listTrackers(plotId,identity,controller.signal).then(list=>{
      if(controller.signal.aborted)return
      devices(list)
      setDevice(old=>old||list.find(t=>t.enabled)?.deviceId||'')
    }).catch(()=>{if(!controller.signal.aborted)devices([])})
    return ()=>controller.abort()
  },[plotId,identity])
  const linked=trackers.filter(t=>t.plotId===plotId)
  const available=[...new Set([...linked.filter(t=>t.enabled),...rows.filter(r=>r.plotId===plotId)].map(t=>t.deviceId))].filter(id=>!linked.some(t=>t.deviceId===id&&!t.enabled))
  async function submit(enabled:boolean) {
    if(!data||busy)return
    const body={plotId,deviceId,assigneeId:enabled?assigneeId:current!.assigneeId,enabled}
    const fingerprint=JSON.stringify([body,current?.version])
    if (pending.current?.fingerprint!==fingerprint) pending.current={fingerprint,key:writeKey()}
    try {
      setBusy(true);setError('');setMessage('')
      const next=await saveRule(scope,body,pending.current.key,current?.version)
      setData({...data,rules:[next,...data.rules.filter(r=>r!==current)]})
      setMessage(enabled?'已保存。该设备在本地块的新线索将自动委托给'+(next.assigneeName||'所选经办人')+'。':'已关闭。后续线索需逐条授权。')
      setAssignee('')
    } catch(e) { setError(e instanceof Error?e.message:'保存失败') }
    finally { setBusy(false) }
  }
  return <dialog aria-label="自动委托" ref={ref} className="fv-dialog" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <form onSubmit={e=>{e.preventDefault();void submit(true)}}>
      <div className="fv-between"><h2>自动委托</h2><button type="button" disabled={busy} className="fv-link" aria-label="关闭窗口" onClick={close}><X size={21}/></button></div>
      <p>授权后，所选地块与设备的新线索自动交给一位负责人。零出液跳过回访。关闭委托只影响后续线索，已有记录需逐条撤回。</p>
      {data ? <fieldset className="fv-fields" disabled={busy}>
        {data.rules.map(r=><button key={r.id} type="button" onClick={()=>{setPlot(r.plotId);setDevice(r.deviceId);setAssignee('');setMessage('')}}>{r.plotName} · {r.deviceId} · {r.enabled?r.assigneeName||'经办身份已失效':'已关闭'}</button>)}
        <label>委托地块<select required value={plotId} onChange={e=>{setPlot(e.target.value);setDevice(rows.find(r=>r.plotId===e.target.value)?.deviceId||'');setAssignee('');setMessage('')}}>
          {current&&!data.plots.some(p=>p.id===plotId)&&<option value={plotId}>{current.plotName} · 仅可关闭</option>}
          {data.plots.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        <label>设备号<input required list="fv-devices" value={device} onChange={e=>{setDevice(e.target.value);setMessage('');setAssignee('')}} placeholder="选择或输入设备号" maxLength={128}/></label>
        <datalist id="fv-devices">{available.map(id=><option key={id} value={id}/>)}</datalist>
        {linked.some(t=>t.deviceId===deviceId&&!t.enabled)&&<p>该纽扣已停用，重新启用后才可上报新作业。</p>}
        {current && <p>当前委托 · {current.enabled?current.assigneeName||'经办身份已失效':'未开启'} 版本 {current.version}</p>}
        <label>委托给<select required value={assigneeId} onChange={e=>setAssignee(e.target.value)}>
          <option value="">选择一位负责人</option>{data.handlers.map(h=><option key={h.id} value={h.id}>{h.name}</option>)}
        </select></label>
        <div className="fv-controls">
          {current?.enabled&&<button type="button" onClick={()=>void submit(false)}>关闭委托</button>}
          <button className="fv-primary" disabled={!plotId||!data.plots.some(p=>p.id===plotId)||!deviceId||!assigneeId||(current?.enabled&&current.assigneeId===assigneeId)}>{current?.enabled?'改派后续回访':'授权并开启'}</button>
        </div>
      </fieldset>:!error&&<p>正在读取委托信息…</p>}
      {message&&<p role="status" className="fv-notice">{message}</p>}
      {error&&<p role="alert" className="fv-error">{error}</p>}
    </form>
  </dialog>
}
