import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronRight, Droplets, Plus, Radio, RefreshCw, ShieldCheck } from 'lucide-react'
import { connectedMode, request, writeKey, type Me } from '../connected/client'
import { TrackerCredential } from './TrackerCredential'
import { TrackerSketch } from './TrackerSketch'
import { getPlots } from './visits'
import { availableCards, listTrackers, saveTracker, type Tracker, type TrackerPlot } from './trackers'
import './field.css'
import './trackers.css'

type Props={identity?:string;plotId?:string;onBack?:()=>void;backLabel?:string}
type Access={identity?:string;plots:TrackerPlot[];editable:boolean;canListCards:boolean;admin:boolean}
type Registration={deviceId:string;toolName:string;cardId:string;flowSensor:boolean}
const fail=(e:unknown)=>e instanceof Error?e.message:'读取定位器失败，请重试。'
const deviceStatus=(row:Tracker)=>row.enabled?'已启用':'已停用'

async function loadAccess({identity,plotId}:Props,signal:AbortSignal):Promise<Access> {
  let editable=true,canListCards=true,admin=false
  if(identity||connectedMode){
    const me=await request<Me>('/users/me',{identity,signal})
    if(!me.activeIdentityId||identity&&me.activeIdentityId!==identity) throw new Error('当前身份已变化，请重新进入工作台。')
    identity=me.activeIdentityId
    const actor=me.identities.find(i=>i.id===identity)
    if(!actor||!me.permissions.includes('plots.read')||
      !(actor.role==='farmer'||actor.role==='cooperative'||actor.role==='center_admin'&&me.permissions.includes('center.manage'))) {
      throw new Error('仅地块持有人和本中心管理员可管理定位器。')
    }
    admin=actor.role==='center_admin'
    editable=me.permissions.includes('plots.write')
    canListCards=me.permissions.includes('cards.read')
  }
  const list=await getPlots({identity,role:'farmer'},signal)
  const plots=plotId?list.filter(plot=>plot.id===plotId):list
  if(!plots.length)throw new Error(plotId?'当前身份无法管理该地块。':'请先在地块档案中登记地块。')
  return {identity,plots,editable,canListCards,admin}
}

function values(row:Tracker|undefined,rows:Tracker[]):Registration {
  let n=1
  while(rows.some(item=>item.deviceId==='XQ-F'+String(n).padStart(2,'0')))n++
  return {
    deviceId:row?.deviceId||'XQ-F'+String(n).padStart(2,'0'),
    toolName:row?.toolName||'背负式电动喷雾器',
    cardId:row?.cardId||'',
    flowSensor:row?.flowSensor??false,
  }
}

type RegisterProps = { access:Access; plot:TrackerPlot; header:React.ReactNode; reportBusy:(v:boolean)=>void; reportDirty:(v:boolean)=>void }
function Register({access,plot,header,reportBusy,reportDirty}:RegisterProps){
  const {identity,editable,canListCards}=access
  const [rows,update]=useState<Tracker[]>()
  const [cards,setCards]=useState<string[]>([])
  const [cardsError,cardIssue]=useState(false)
  const [error,setError]=useState('')
  const [notice,tell]=useState('')
  const [selected,choose]=useState<Tracker>()
  const [draft,set]=useState(()=>values(undefined,[]))
  const [confirmStop,ask]=useState(false)
  const [busy,wait]=useState(false)
  const pending=useRef<{fingerprint:string;key:string}>()
  const dirty=!!rows&&JSON.stringify(draft)!==JSON.stringify(values(selected,rows))
  const unavailable=!!draft.cardId&&!cards.includes(draft.cardId)
  useEffect(()=>{reportDirty(dirty)},[dirty,reportDirty])
  useEffect(()=>{
    const ctrl=new AbortController(),{signal}=ctrl
    Promise.all([
      listTrackers(plot.id,identity,signal),
      canListCards?availableCards(plot,identity,signal).catch(()=>{if(!signal.aborted)cardIssue(true);return []}):[],
    ]).then(([items,ids])=>{
      if(signal.aborted)return
      update(items);setCards(ids);choose(items[0]);set(values(items[0],items))
    }).catch(e=>{if(!signal.aborted)setError(fail(e))})
    return ()=>ctrl.abort()
  },[identity,plot,canListCards])
  function select(row?:Tracker) {
    if(!rows||busy||dirty&&!window.confirm('放弃未保存的定位器修改吗？'))return
    choose(row);set(values(row,rows));ask(false);tell('');setError('')
  }
  async function submit(enabled:boolean){
    if(!rows||busy||!editable)return
    setError('');tell('')
    const device=draft.deviceId.trim()
    if(!selected&&rows.some(r=>r.deviceId===device))return setError('该设备已关联，请从本地块的设备列表中选择。')
    const body={enabled,toolName:draft.toolName.trim(),cardId:draft.cardId||null,flowSensor:draft.flowSensor}
    const fingerprint=JSON.stringify([plot.id,device,body,selected?.version])
    if(fingerprint!==pending.current?.fingerprint)pending.current={fingerprint,key:writeKey()}
    try{
      wait(true);reportBusy(true)
      const row=await saveTracker(plot.id,device,body,pending.current.key,selected?.version,identity)
      pending.current=undefined
      const next=[row,...rows.filter(item=>item.deviceId!==device)]
      update(next);choose(row);ask(false);set(values(row,next))
      tell(!enabled?'已停用。该定位器不能向本地块上报新作业。':!selected?'已关联到'+plot.name+'。':selected.enabled?'已保存定位器设置。':'已重新启用定位器。')
    } catch(e){setError(fail(e))}
    finally {wait(false);reportBusy(false)}
  }
  return <>
    {header}
    {!rows&&(!error?<p role="status">正在读取定位器清单…</p>:<p role="alert" className="fv-error">{error}</p>)}
    {rows&&<div className="xt-grid">
      <div>
        <div className="xt-device">
          <span><Radio size={20}/> XQ-T1</span>
          <TrackerSketch/>
          <strong>乡桥田间定位器</strong>
          <p>免充电蓝牙纽扣 · 无屏幕、无按键<br/>概念目标 · Ø22 × 7 mm</p>
        </div>
        <section className="xt-list" aria-label="已关联定位器">
          <div className="fv-between"><strong>本地块 · {rows.length} 颗</strong>
            {editable&&rows.length>0&&<button type="button" className="fv-link" disabled={busy} onClick={()=>select()}><Plus size={16}/>添加定位器</button>}
          </div>
          {rows.map(row=><button key={row.deviceId} className="xt-row" aria-current={row.deviceId===selected?.deviceId?'true':undefined} disabled={busy} onClick={()=>select(row)}>
            <span><strong>{row.deviceId}</strong><small>{row.toolName}</small></span>
            <span className={'fv-tag '+(row.enabled?'fv-assigned':'')}>{deviceStatus(row)}</span><ChevronRight size={15}/>
          </button>)}
          {!rows.length&&<p>尚未关联纽扣。可将同一纽扣关联到本主体的多个地块。</p>}
        </section>
      </div>
      <div>
      {(selected||editable)&&<form className="xt-form" onSubmit={e=>{e.preventDefault();if(!confirmStop)void submit(true)}}>
        <div className="fv-between">
          <h2>{selected?'定位器详情':'关联定位器'}</h2>
          {selected&&<small>{deviceStatus(selected)} · 版本 {selected.version}</small>}
        </div>
        {selected&&<div className="xt-telemetry">
          <div><small>上次上报或心跳</small>{selected.lastSeenAt?new Date(selected.lastSeenAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})+'（北京）':'未上报'}</div>
          <div><small>纽扣电量</small>{selected.tagBatteryPct==null?'未知':selected.tagBatteryPct+'%'}</div>
          {selected.tagBatteryPct!=null&&selected.tagBatteryPct<=20&&<span>纽扣电量偏低，请检查或整颗更换。</span>}
        </div>}
        <p className="xt-explain">纽扣使用密封一次电池，无充电口。电量不足时整颗更换。喷雾器电池仓附近的网关共用喷雾器电源，通过 GNSS 定位和蜂窝网络代为上报。</p>
        <fieldset disabled={busy||!editable||confirmStop}>
          <label>蓝牙纽扣编号<input required maxLength={128} readOnly={!!selected} value={draft.deviceId} onChange={e=>set({...draft,deviceId:e.target.value})}/></label>
          <label>农具名称<input required maxLength={120} value={draft.toolName} onChange={e=>set({...draft,toolName:e.target.value})}/></label>
          <label>关联农事卡（选填）<select value={draft.cardId} onChange={e=>set({...draft,cardId:e.target.value})}>
            <option value="">暂不关联</option>
            {unavailable&&<option value={draft.cardId} disabled>原卡待核实</option>}
            {cards.map(id=><option key={id} value={id}>{identity?id:'示例卡 · '+id}</option>)}
          </select></label>
          <small>{cardsError||!canListCards?'暂时无法读取农事卡，可留空。':unavailable?'原卡已不可选，请取消关联或改选有效卡。':cards.length?'仅显示地块所属主体的有效农事卡。':'该主体暂无有效农事卡，可留空。'}</small>
          <label className="xt-flow">
            <input type="checkbox" checked={draft.flowSensor} onChange={e=>set({...draft,flowSensor:e.target.checked})}/>
            <span>已配外置流量计<small>{draft.flowSensor?'按实际采样填写出液量。':'出液量留空，作业内容由回访核实。'}</small></span><Droplets size={20}/>
          </label>
        </fieldset>
        {error&&<p role="alert" className="fv-error">{error}</p>}
        {notice&&!dirty&&<p role="status" className="fv-notice">{notice}</p>}
        {editable&&(confirmStop?<div>
          <p>停用后，旧网关凭证失效，不能向本地块上报新作业。已有记录保留。</p>
          <div className="fv-controls"><button type="button" disabled={busy} onClick={()=>ask(false)}>取消</button><button type="button" className="xt-stop" disabled={busy} onClick={()=>void submit(false)}>确认停用</button></div>
        </div>:<div className="fv-controls">
          <button className="fv-primary" disabled={busy||!!selected?.enabled&&!dirty||unavailable}><Check size={16}/>{busy?'正在保存…':!selected?'确认关联':!selected.enabled?'保存并启用':'保存修改'}</button>
          {selected?.enabled&&<button type="button" disabled={busy||dirty} onClick={()=>ask(true)}>停用定位器</button>}
          {dirty&&<button type="button" disabled={busy} className="fv-link" onClick={()=>{set(values(selected,rows));setError('')}}>放弃修改</button>}
        </div>)}
        <p className="xt-foot"><ShieldCheck size={16}/>关联只用于核对设备和农具。农事卡不授予查看、代办权限，登记结果不代表设备在线。</p>
      </form>}
      {identity&&access.admin&&selected&&<TrackerCredential
        key={selected.deviceId+'-'+selected.version} identity={identity} row={selected} busy={busy||dirty||confirmStop}
        wait={v=>{wait(v);reportBusy(v)}}/>}
      </div>
    </div>}
  </>
}

function Workspace(props:Props) {
  const {identity,plotId}=props
  const [access,grant]=useState<Access>()
  const [active,select]=useState('')
  const [error,report]=useState('')
  const [epoch,refresh]=useState(0)
  const [busy,wait]=useState(false)
  const [dirty,mark]=useState(false)
  const plot=access?.plots.find(item=>item.id===active)
  const heading=useRef<HTMLDivElement>(null)
  const embedded=!!props.onBack
  useEffect(()=>{if(embedded)heading.current?.scrollIntoView?.({block:'start'})},[embedded])
  useEffect(()=>{
    const ctrl=new AbortController()
    grant(undefined); report('');mark(false)
    loadAccess({identity,plotId},ctrl.signal).then(data=>{
      if(!ctrl.signal.aborted){grant(data);select(old=>data.plots.some(p=>p.id===old)?old:data.plots[0].id)}
    }).catch(e=>{if(!ctrl.signal.aborted)report(fail(e))})
    return ()=>ctrl.abort()
  },[identity,plotId,epoch])
  function leave(){return !busy&&(!dirty||window.confirm('放弃未保存的定位器修改吗？'))}
  const header=<div className="fv-top">
    <div><span className="fv-kicker">{identity||connectedMode?'地块设备台账':'本机演示'} / XQ-T1</span><h1>定位器管理</h1></div>
    <div className="fv-controls">
      {plot&&<label className="xt-plot">地块<select disabled={!!plotId||busy} value={active} onChange={e=>{if(leave())select(e.target.value)}}>
        {access?.plots.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
      </select></label>}
      <button type="button" aria-label="刷新定位器清单" disabled={busy} onClick={()=>{if(leave())refresh(n=>n+1)}}><RefreshCw size={16}/></button>
    </div>
  </div>
  return <div ref={heading} className="fv-desk xt-desk">
    {props.onBack&&<button className="fv-link xt-back" type="button" disabled={busy} onClick={()=>{if(leave())props.onBack?.()}}><ArrowLeft size={16}/>{props.backLabel||'返回地块档案'}</button>}
    {access&&plot?<Register key={active} access={access} plot={plot} header={header} reportBusy={wait} reportDirty={mark}/>:<>
      {header}{error?<p role="alert" className="fv-error">{error}</p>:<p role="status">正在核对地块权限…</p>}
    </>}
  </div>
}

export function TrackerDesk(props:Props) {
  return <Workspace key={JSON.stringify([props.identity,props.plotId])} {...props}/>
}
