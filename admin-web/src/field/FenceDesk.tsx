import { useEffect, useRef, useState } from 'react'
import { Check, Download, Eraser, MapPinPlus, Pencil, Route, Save, Undo2, Upload, X } from 'lucide-react'
import { connectedMode, request, writeKey, type Me } from '../connected/client'
import { areaOf, checkTrack, contains, readFence, rounded, saveFence, testRoute, validGeo, validate, type Fence, type GeoPoint, type Evaluation, type Sample } from './fence'
import { getPlots, phaseName } from './visits'
import { PlotMap } from './PlotMap'
import './fence.css'

type Props={identity?:string;plotId?:string;embedded?:boolean;onEditState?:(dirty:boolean,busy:boolean)=>void}
const message=(e:unknown)=>e instanceof Error?e.message:'请检查网络后重试。'
const empty:GeoPoint[]=[]
const txt=(p:GeoPoint)=>p.lng.toFixed(7)+', '+p.lat.toFixed(7)
function download(row:Fence){
  const file=URL.createObjectURL(new Blob([JSON.stringify(row,null,2)],{type:'application/json'}))
  const a=document.createElement('a');a.href=file;a.download='plot-'+row.plotId+'-v'+row.version+'.json'
  a.click();setTimeout(()=>URL.revokeObjectURL(file),2000)
}
export function FenceDesk({identity,plotId,embedded,onEditState}:Props){
  const [plots,list]=useState<{name:string;id:string}[]>([]), [id,select]=useState(''), [warning,warn]=useState('')
  const [loading,wait]=useState(true),[rev,refresh]=useState(0),[scope,setScope]=useState('')
  const [dirty,setDirty]=useState(false),[busy,setBusy]=useState(false)
  useEffect(()=>{onEditState?.(dirty,busy)},[dirty,busy,onEditState])
  useEffect(()=>{
    const controller=new AbortController(), signal=controller.signal
    wait(true);warn('');select('');setScope('');setDirty(false);setBusy(false)
    async function init(){
      const who=identity||(connectedMode?(await request<Me>('/users/me',{signal})).activeIdentityId:undefined)
      if(connectedMode&&!who)throw Error('需要先登录')
      const rows=await getPlots({role:'farmer',identity:who},signal)
      if(signal.aborted)return
      if(plotId&&!rows.some(row=>row.id===plotId))throw Error('该地块不在可管理范围内。')
      setScope(who||'');list(rows);select(plotId||rows[0]?.id||'')
      if(!rows.length)warn('请先在地块档案中登记地块。')
    }
    init().catch(e=>{if(!signal.aborted)warn(message(e))}).finally(()=>{if(!signal.aborted)wait(false)})
    return ()=>controller.abort()
  },[identity,plotId,rev])
  useEffect(()=>{
    if(!dirty)return
    const leave=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
    window.addEventListener('beforeunload',leave)
    return ()=>window.removeEventListener('beforeunload',leave)
  },[dirty])
  return <section className={'gf-desk'+(embedded?' gf-embed':'')} aria-label="地块电子围栏">
    <div className="gf-title"><div><span>{connectedMode||identity?'地块档案 · 数据库联调':'地块档案 · 浏览器演示'}</span><h2>地块电子围栏</h2></div>
      {id&&!loading&&<label>地块<select value={id} disabled={busy||!!plotId} onChange={e=>{
        if(!dirty||confirm('切换地块将放弃未保存的编辑，继续吗？')){setDirty(false);select(e.target.value)}
      }}>{plots.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
    </div>
    {loading?<p role="status">正在读取地块…</p>:warning?<div className="gf-msg" role="alert">{warning} <button type="button" onClick={()=>refresh(rev+1)}>重试</button> {connectedMode&&<a href="/?view=visits">登录工作台 →</a>}</div>:id&&<Editor key={id+scope} id={id} identity={scope||undefined} dirty={dirty} mark={setDirty} busy={busy} wait={setBusy}/>}
  </section>
}
type EditorProps={id:string;identity?:string;dirty:boolean;mark:(v:boolean)=>void;busy:boolean;wait:(v:boolean)=>void}
function Editor({id,identity,dirty,mark,busy,wait}:EditorProps){
  const [saved,store]=useState<Fence|null>(), [readError,fail]=useState(''), [rev,refresh]=useState(0)
  const [ps,set]=useState<GeoPoint[]>([]),[alt,height]=useState(''),[source,cite]=useState(''),[enabled,toggle]=useState(true)
  const [track,trace]=useState<GeoPoint[]>([]),[device,setDevice]=useState('XQ-F01'),[flow,rate]=useState('0')
  const [isTest,test]=useState(false),[target,move]=useState(-1),[pos,input]=useState('')
  const [focus,fit]=useState(0),[notice,tell]=useState(''),[error,alert]=useState(''),[evaluation,result]=useState<Evaluation>()
  const [event,stamp]=useState<{id:string;points:Sample[]}>(), uploader=useRef<HTMLInputElement>(null)
  function restore(f:Fence|null){
    store(f);set(f?.boundary||[]);height(f?.altitudeMeters?.toString()||'');cite(f?.altitudeSource||'')
    toggle(f?.enabled??true);move(-1);test(false);trace([]);result(undefined);stamp(undefined);input('');fit(n=>n+1)
  }
  useEffect(()=>{
    const ctrl=new AbortController()
    fail('');store(undefined)
    readFence(id,identity,ctrl.signal).then(f=>{if(!ctrl.signal.aborted)restore(f)}).catch(e=>{if(!ctrl.signal.aborted)fail(message(e))})
    return ()=>ctrl.abort()
  },[id,identity,rev])
  const problem=validate(ps),area=!problem?areaOf(ps):0,points=isTest?track:ps
  function clearResult(){alert('');tell('');result(undefined);stamp(undefined)}
  function change(){clearResult();mark(true)}
  function edit(values:GeoPoint[]){
    if(busy)return
    if(values.length>128){alert('当前编辑器一次支持 128 个点。');return}
    move(-1);input('')
    if(isTest){clearResult();trace(values)}else{change();set(values)}
  }
  function add(p:GeoPoint){
    if(!validGeo(p))return alert('经纬度无效，请检查顺序。')
    if(target===-1)edit([...points,p])
    else edit(points.map((v,i)=>i===target?p:v))
  }
  async function save(){
    if(busy||problem||isTest)return
    wait(true);alert('');tell('')
    try{
      const row=await saveFence(id,{coordinateSystem:'GCJ-02',boundary:ps,altitudeMeters:alt.trim()?Number(alt):null,altitudeSource:alt.trim()?source.trim():'',enabled},identity,saved?.version)
      restore(row);mark(false);tell('围栏已保存 · 第 '+row.version+' 版'+(row.enabled?'，可以测试进出。':'，已停用。'))
    }catch(e){alert(message(e))}finally{wait(false)}
  }
  async function evaluate(report=false){
    if(!saved||busy||!device.trim()||track.length<1||evaluation?.visit)return
    const now=Date.now()
    const sample=event||{id:writeKey(),points:track.map((p,i)=>({...p,at:new Date(now-(track.length-i)*30000).toISOString(),ml:flow==='unknown'?null:Number(flow)}))}
    stamp(sample);wait(true);alert('');tell('')
    try{
      const out=await checkTrack(saved,sample.points,device.trim(),sample.id,report,identity)
      result(out)
      if(out.visit){window.dispatchEvent(new Event('xq-field-refresh'));tell('已生成一条模拟作业 · '+phaseName[out.visit.status])}
    }catch(e){alert(message(e))}finally{wait(false)}
  }
  async function importFile(file:File){
    wait(true)
    try{
      if(file.size>150000)throw Error('文件过大。')
      const data=JSON.parse(await file.text())
      if(data.coordinateSystem!=='GCJ-02'||!Array.isArray(data.boundary)||!data.boundary.every(validGeo))throw Error('请选择含 GCJ-02 坐标及 boundary 数组的地块 JSON。')
      const points=data.boundary.map(rounded)
      if(points.length>1&&txt(points[0])===txt(points.at(-1)))points.pop()
      const invalid=validate(points)
      if(invalid)throw Error(invalid)
      change();move(-1);set(points);height(data.altitudeMeters==null?'':String(data.altitudeMeters));cite(String(data.altitudeSource||''));fit(n=>n+1);tell('草稿已载入，核对地块和坐标后再保存。')
    }catch(e){alert(message(e))}finally{wait(false)}
  }
  if(readError)return <p role="alert">{readError} <button type="button" onClick={()=>refresh(rev+1)}>重新加载</button></p>
  if(saved===undefined)return <p role="status">正在读取围栏…</p>
  return <>
    <div className="gf-top">
      <button type="button" aria-pressed={!isTest} disabled={busy} onClick={()=>{move(-1);input('');test(false);clearResult()}}><Pencil size={15}/> 划定边界</button>
      <button type="button" aria-pressed={isTest} disabled={busy||!saved?.enabled||dirty} onClick={()=>{move(-1);input('');test(true);clearResult()}}><Route size={16}/> 测试进出</button>
      <span>{dirty?'草稿未保存':!saved?'请先保存围栏':(saved.enabled?'已启用':'已停用')+' · 第 '+saved.version+' 版'}</span>
    </div>
    <div className="gf-layout">
      <div className="gf-main"><PlotMap points={ps} track={isTest?track:empty} add={add} focus={focus} hint={target>=0?'点击新位置，替换第 '+(target+1)+' 个点。':isTest?'沿模拟行进方向点选，橙色线为测试轨迹。':'拖动平移，滚轮或双指缩放。沿地块依次单击加点，第三点开始自动闭合。'}/>
        <div className="gf-tools">
          <button type="button" disabled={busy||!points.length} onClick={()=>edit(points.slice(0,-1))}><Undo2 size={15}/> 撤销末点</button>
          <button type="button" disabled={busy||!points.length} onClick={()=>edit([])}><Eraser size={15}/> 清空草稿</button>
          {!isTest&&<><button type="button" disabled={busy} onClick={()=>uploader.current?.click()}><Upload size={15}/> 导入</button><input hidden type="file" accept=".json" ref={uploader} onChange={e=>{const file=e.target.files?.[0];if(file)void importFile(file);e.target.value=''}}/>
          <button type="button" disabled={busy||dirty||!saved} onClick={()=>saved&&download(saved)}><Download size={15}/> 导出</button></>}
        </div>
        <details className="gf-coords" open={target>=0||undefined}>
          <summary>{isTest?'轨迹采样':'查看与调整顶点'} · {points.length} 个点</summary>
          <div className="gf-input"><input aria-label="经度和纬度" value={pos} onChange={e=>input(e.target.value)} placeholder="经度, 纬度（GCJ-02）"/><button type="button" disabled={busy} onClick={()=>{
            const values=pos.trim().split(/[，,\s]+/)
            if(values.length!==2||values.some(x=>!x||!Number.isFinite(Number(x))))return alert('请按经度、纬度顺序填写两个数值。')
            add(rounded({lng:Number(values[0]),lat:Number(values[1])}))
          }}><MapPinPlus size={15}/>{target<0?'添加':'替换'}</button></div>
          <ol>{points.map((p,i)=><li key={i}><span>{i+1}. {txt(p)} {isTest?(contains(ps,p)?'内':'外'):''}</span><button type="button" disabled={busy} aria-label={'调整第'+(i+1)+'点'} onClick={()=>{move(target===i?-1:i);input(target===i?'':txt(p))}}>{target===i?'取消':'调整'}</button><button type="button" disabled={busy} aria-label={'移除第'+(i+1)+'点'} onClick={()=>edit(points.filter((_,k)=>i!==k))}><X size={14}/></button></li>)}</ol>
        </details>
      </div>
      <aside className="gf-side">
        <div className="gf-metrics"><span>围栏面积估算 · {ps.length} 个顶点</span><strong>{area?(area*.0015).toFixed(2):'—'} <small>亩</small></strong><span>{area?area.toFixed(1)+' 平方米':'尚未形成有效边界'}</span></div>
        {isTest?<><h3>模拟设备轨迹</h3>
          <button type="button" disabled={busy} onClick={()=>edit(testRoute(ps))}>生成一条穿越地块的轨迹</button>
          <label>设备编号<input value={device} maxLength={40} disabled={busy} onChange={e=>{setDevice(e.target.value);clearResult()}}/></label>
          <label>每个采样点出液量<select disabled={busy} value={flow} onChange={e=>{rate(e.target.value);clearResult()}}><option value="0">0 mL · 经过</option><option value="300">300 mL · 有出液</option><option value="unknown">缺失 · 待核实</option></select></label>
          <p>每点间隔 30 秒。先判断进出，选择生成记录后才写入台账。</p>
          {evaluation&&<div className="gf-eval" role="status">{evaluation.insideCount} / {track.length} 点在围栏内 · {evaluation.segments} 段<br/>围栏内出液 {evaluation.flowLiters===null?'未知':evaluation.flowLiters+' L'}</div>}
          {!evaluation?.visit&&<button type="button" className="gf-ok" disabled={busy||!track.length||!device.trim()||!!evaluation&&evaluation.insideCount<2} onClick={()=>evaluate(!!evaluation)}>{!evaluation?'判定进出':evaluation.insideCount<2?'至少需要两个入栏点':'生成模拟作业记录'}</button>}
        </>:<>
          <h3>围栏设置</h3>
          <label className="gf-on"><input type="checkbox" checked={enabled} disabled={busy} onChange={e=>{change();toggle(e.target.checked)}}/>启用进出判定</label>
          <label>海拔（米，选填）<input type="number" step="any" disabled={busy} value={alt} onChange={e=>{height(e.target.value);change()}} placeholder="未知留空"/></label>
          <label>海拔来源<input maxLength={80} disabled={busy} value={source} onChange={e=>{cite(e.target.value);change()}} placeholder="例如现场测量"/></label>
          {problem&&<p role="status">{problem}</p>}
          <button type="button" className="gf-ok" disabled={!dirty||!!problem||busy} onClick={save}><Save size={16}/>{busy?'正在处理…':'保存围栏'}</button>
          {dirty&&<button type="button" onClick={()=>{restore(saved);mark(false);clearResult()}} disabled={busy}>放弃本次修改</button>}
        </>}
        {notice&&<div className="gf-msg" role="status"><Check size={15}/> {notice}</div>}
        {error&&<div className="gf-error" role="alert">{error}{!isTest&&<button type="button" onClick={()=>{if(!dirty||confirm('放弃本次修改，重新读取围栏？')){mark(false);clearResult();refresh(rev+1)}}}>重新读取</button>}</div>}
      </aside>
    </div>
    <p className="gf-note">仅用于农事作业范围判定。地图估算面积不用于确权。设备和围栏必须使用相同的 GCJ-02 坐标系。{!identity?'当前数据仅保存在此浏览器。':''}</p>
  </>
}
