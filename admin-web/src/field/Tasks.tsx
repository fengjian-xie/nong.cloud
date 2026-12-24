import {useEffect,useState} from 'react'
import {ArrowUpRight,RefreshCw} from 'lucide-react'
import {request} from '../connected/client'
import './tasks.css'
import {Impact} from './Impact'

const rules=[
 ['disputes','交付异常','/?view=delivery&status=disputed','单'],
 ['records','待核农事','/?view=visits','条'],
 ['didi','待办工单','/services','单'],
 ['delivery','待办交付','/?view=delivery','单'],
 ['receivables','待收款','/?view=delivery&status=outstanding','批'],
] as const
type Key = typeof rules[number][0]
type Summary=Partial<Record<Key,number>>
export function Tasks({identity,role}:{identity:string;role?:string}){
  const [attempt,retry]=useState(0)
  const [state,setState]=useState<{identity:string,attempt:number,summary?:Summary}>()
  useEffect(()=>{
    if(!identity)return
    const controller=new AbortController(),signal=controller.signal
    request<Summary>('/work-summary',{identity,signal}).then(summary=>{
      if(signal.aborted)return
      if(!summary||typeof summary!=='object'||Array.isArray(summary)||rules.some(([key])=>{
        const n=summary[key]
        return n!==undefined&&(!Number.isSafeInteger(n)||n<0)
      }))throw new Error('无效的待办数量')
      setState({identity,attempt,summary})
    }).catch(()=>{if(!signal.aborted)setState({identity,attempt})})
    return ()=>controller.abort()
  },[identity,attempt])
  if(!identity)return null
  const loaded=state?.identity===identity&&state.attempt===attempt
  const data=loaded?state.summary:undefined
  const due=rules.filter(([key])=>data?.[key])
  if(data && !rules.some(([key])=>data[key]!==undefined))return null
  return <><section className="xqt" aria-label="待我处理">
    <div><h2>待我处理</h2>
      <button type="button" disabled={!loaded} onClick={()=>retry(n=>n+1)}><RefreshCw size={14}/>刷新待办</button>
    </div>
    {!loaded?<p role="status">正在查询当前身份的待办…</p>:!data?<p role="alert">暂时无法读取待办，请刷新重试。</p>:
      !due.length?<p role="status">当前身份暂无待处理事项。</p>:
      <nav aria-label="当前身份待办">{due.map(([key,title,href,unit])=><a key={key} href={href} className={key==='disputes'?'attention':''}><span>{title}</span><strong>{data[key]} {unit}</strong><ArrowUpRight size={17}/></a>)}</nav>}
  </section>
  {(role==='admin'||role==='center_admin')&&<Impact key={identity} identity={identity}/>}</>
}
