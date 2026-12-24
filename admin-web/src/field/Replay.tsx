import { useEffect, useState } from 'react'
import { ArrowRight, Play, Pause, RotateCcw, Radio } from 'lucide-react'
import { aggregate, boundary, fixture, scenarios } from './capture'
import { execute, getPlots, phaseName, type Visit } from './visits'
import { connectedMode, request, type Me, writeKey } from '../connected/client'
const fresh = () => ({ time: Date.now()-32*60000, key:writeKey() })
const hm = (n:number)=>new Date(n).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
export function Replay(){
  const [mode,choose]=useState(0), [run,reset]=useState(fresh)
  const [n,seek]=useState(16), [play,setPlay]=useState(false)
  const [identity,setIdentity]=useState<string>(), [plots,setPlots]=useState<{name:string;id:string}[]>([])
  const [id,setId]=useState(''), [device,setDevice]=useState('XQ-F01')
  const [problem,alert]=useState(''),[busy,setBusy]=useState(false), [result,done]=useState<Visit>()
  useEffect(()=>{
    const ctrl=new AbortController(), signal=ctrl.signal
    async function init() {
      const identity=connectedMode?(await request<Me>('/users/me',{signal})).activeIdentityId:undefined
      if(connectedMode&&!identity) throw Error('请先登录种植户账号')
      const data=await getPlots({role:'farmer',identity},signal)
      if(!signal.aborted){setIdentity(identity);setPlots(data);setId(data[0]?.id||'')}
    }
    init().catch(()=>{if(!signal.aborted)alert('请使用种植户账号登录后再打开采集演示。')})
    return ()=>ctrl.abort()
  },[])
  useEffect(()=>{
    if(!play)return
    const t=window.setTimeout(()=>{if(n>=16)setPlay(false);else seek(n+1)},310)
    return ()=>window.clearTimeout(t)
  },[play,n])
  const path=fixture(mode,run.time).slice(0,n), session=aggregate(path,boundary)[0]
  function change(k:number) {choose(k);reset(fresh());done(undefined);seek(16);setPlay(false);if(id)alert('')}
  async function submit(){
    if(!session||n!==16||!id||!device.trim()||busy||result||(connectedMode&&!identity)) return
    setBusy(true);alert('')
    try {
      const row=await execute({role:'farmer',identity},{action:'report',body:{
        plotId:id,deviceId:device.trim(),startedAt:new Date(session.first).toISOString(),endedAt:new Date(session.last).toISOString(),
        segments:session.segments.length,flowLiters:session.ml===null?null:session.ml/1000,eventId:run.key,note:'背负式电动喷雾器 · 围栏采样演示',
      }},run.key)
      done(row)
    }catch(e){alert(e instanceof Error?e.message:'上报失败，可重试')}
    finally{setBusy(false)}
  }
  return <section className="fp-replay">
    <div className="fp-lead"><div><span className="fp-tag"><Radio size={16}/> 背负式电动喷雾器 · 采集模拟</span><h1>从轨迹到一条记录</h1></div>
      <div className="fp-seg">{scenarios.map((t,k)=><button key={t} disabled={busy} aria-pressed={k===mode} onClick={()=>change(k)}>{t}</button>)}</div></div>
    <div className="fp-two">
      <div className="fp-map"><svg viewBox="0 0 480 278" role="img" aria-label="葡萄园电子围栏及设备模拟轨迹">
        <defs><pattern id="fp-vines" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(-7)"><path d="M0 5H14" stroke="#b8c79c" strokeWidth="5"/></pattern></defs>
        <rect width="480" height="278" fill="#e9ebd7"/><path d="M-8 54L420 4L521 266 M20 0L104 290 M28 266L500 205" stroke="#fffdf4" fill="none" strokeWidth="15"/>
        <polygon points={boundary.join(' ')} stroke="#47603d" strokeWidth="1.6" strokeDasharray="6 4" fill="url(#fp-vines)"/>
        <polyline points={path.map(p=>p.pos).join(' ')} fill="none" stroke="#767c6c" strokeWidth="2" strokeDasharray="3 4"/>
        {session?.segments.map((s,i)=><polyline key={i} points={s.join(' ')} stroke="#b9471a" strokeWidth="4" fill="none"/>)}
        {path.map(({pos:[x,y]},i)=><circle key={i} cx={x} cy={y} r={i===n-1?7:3.7} fill={i===n-1?'#bf491b':'#233821'} stroke="white" strokeWidth="1.7"/>)}
        <text x="15" y="24" fill="#46563d" fontSize="12">示意地块 · 非实测位置</text>
      </svg><div className="fp-player"><button aria-label={play?'暂停':'播放轨迹'} onClick={()=>{if(n===16)seek(1);setPlay(!play)}}>{play?<Pause size={15}/>:<Play size={15}/>}</button><input type="range" aria-label="轨迹采样点" min={1} max={16} value={n} onChange={e=>{setPlay(false);seek(Number(e.target.value))}}/><span>{hm(path[n-1].at)} · {n}/16</span></div></div>
      <div className="fp-side"><div className="fp-inputs">
        <label>所属地块<select disabled={busy||!!result} value={id} onChange={e=>{change(mode);setId(e.target.value)}}>{plots.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>设备编号<input disabled={busy||!!result} maxLength={40} value={device} onChange={e=>{change(mode);setDevice(e.target.value)}}/></label>
      </div><dl><div><dt>围栏内轨迹</dt><dd>{session?.segments.length||0} 段</dd></div><div><dt>合计出液</dt><dd>{session?.ml==null?'未知':Number((session.ml/1000).toFixed(2))+' L'}</dd></div><div><dt>作业线索</dt><dd>{session?1:0} 条</dd></div></dl>
      <h2>{result?phaseName[result.status]:n<16?'采样回放中':mode===0?'检测到出液，药品待核实':mode===1?'零出液，自动跳过回访':'缺失读数，保留未知'}</h2>
      <p>{result?result.plotName+' · '+(result.assigneeName||result.reason):'同一地块、同一设备，间隔不超过 10 分钟的片段合并。出液量不能代替配药时的加水量，购买记录只作线索。'}</p>
      {problem&&<p role="alert">{problem}</p>}
      {result?<div className="fp-controls"><a className="fp-action" href={connectedMode?'/?view=visits':'/field?role=farmer'}>查看作业记录 <ArrowRight size={17}/></a><button onClick={()=>change(mode)}><RotateCcw size={14}/> 新一轮</button></div>:!id&&connectedMode?<a className="fp-action" href="/?view=visits">登录并查看地块</a>:<button className="fp-action" onClick={submit} disabled={busy||n!==16||!id||!device.trim()}>{busy?'写入中…':connectedMode?'写入本机测试库':'模拟设备上报'} <ArrowRight size={16}/></button>}
      </div>
    </div>
    <p className="fp-foot"><a href="/fence"><strong>用已保存的地块测试进出 →</strong></a> 此页使用固定示意边界，仅供调试。真实作业由设备触发，农户无需点击上报。可在种植户端预设自动委托，未授权的记录只留给地块持有人。</p>
  </section>
}
