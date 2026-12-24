import { useEffect, useRef, useState } from 'react'
import { Copy, ShieldCheck } from 'lucide-react'
import { request, writeKey } from '../connected/client'
import type { Tracker } from './trackers'

type Credential={plotId:string;deviceId:string;version:number;enabled:boolean;expiresAt:string|null;createdAt:string}
type Props={identity:string;row:Tracker;busy:boolean;wait:(v:boolean)=>void}

export function TrackerCredential({identity,row,busy,wait}:Props) {
  const path='/plots/'+encodeURIComponent(row.plotId)+'/trackers/'+encodeURIComponent(row.deviceId)+'/credential'
  const [meta,setMeta]=useState<Credential|null>()
  const [token,show]=useState('')
  const [days,setDays]=useState('90')
  const [error,setError]=useState('')
  const [notice,tell]=useState('')
  const [confirm,ask]=useState<'issue'|'revoke'>()
  const [epoch,refresh]=useState(0)
  const retry=useRef<{fingerprint:string;key:string}>()
  useEffect(()=>{
    const ctrl=new AbortController()
    request<Credential|null>(path,{identity,signal:ctrl.signal})
      .then(data=>{if(!ctrl.signal.aborted)setMeta(data)})
      .catch(e=>{if(!ctrl.signal.aborted)setError(e.message)})
    return ()=>ctrl.abort()
  },[path,identity,epoch])
  useEffect(()=>{
    if(!token)return
    const discard=()=>{show('');tell('凭证已隐藏。未保存时请重新签发。')}
    const timeout=window.setTimeout(discard,60000)
    window.addEventListener('pagehide',discard)
    return ()=>{window.clearTimeout(timeout);window.removeEventListener('pagehide',discard)}
  },[token])
  async function submit(){
    if(!confirm||busy||meta===undefined)return
    const enabled=confirm==='issue'
    const validDays=Number(days)
    if(enabled&&(!Number.isInteger(validDays)||validDays<1||validDays>365))return setError('有效期须为 1 至 365 天的整数。')
    const body=enabled?{enabled,validDays}:{enabled}
    const fingerprint=JSON.stringify([body,meta?.version])
    if(retry.current?.fingerprint!==fingerprint)retry.current={fingerprint,key:writeKey()}
    wait(true);setError('');tell('');show('')
    try {
      const {token:once,...data}=await request<Credential&{token:string|null}>(path,{
        identity,method:'POST',body,version:meta?.version,key:retry.current.key,
      })
      if(data.plotId!==row.plotId||data.deviceId!==row.deviceId)throw new Error('凭证与设备不匹配，请刷新。')
      retry.current=undefined
      setMeta(data);ask(undefined)
      if(!enabled)tell('已撤销网关上报凭证。')
      else if(once)show(once)
      else tell('凭证已签发。重复请求不返回明文，如未保存请重新签发。')
    } catch(e){setError(e instanceof Error?e.message:'操作失败，请重试。')}
    finally{wait(false)}
  }
  async function copy(){
    try{
      await navigator.clipboard.writeText(token)
      show('');tell('凭证已复制并隐藏，请立即配置到对应网关。')
    }catch{setError('浏览器无法自动复制，请选中凭证手动复制。')}
  }
  return <section className="xt-credentials" aria-label="网关上报凭证">
    <div className="fv-between">
      <h3><ShieldCheck size={17}/> 网关上报凭证</h3>
      {meta!==undefined&&<span className={'fv-tag '+(meta?.enabled?'fv-assigned':'')}>{meta?(meta.enabled?'有效':'已失效')+' · 版本 '+meta.version:'未签发'}</span>}
    </div>
    {error&&<div role="alert" className="fv-error">{error} <button type="button" disabled={busy} onClick={()=>{setMeta(undefined);setError('');show('');ask(undefined);refresh(n=>n+1)}}>刷新凭证</button></div>}
    {notice&&<p role="status">{notice}</p>}
    {meta===undefined?!error&&<p role="status">正在核对凭证…</p>:token?<div>
      <p>明文仅展示本次，60 秒后隐藏。请复制到喷雾器网关，切勿发送给他人。</p>
      <pre className="xt-secret" aria-label="一次性显示的网关凭证">{token}</pre>
      <div className="fv-controls"><button className="fv-primary" type="button" onClick={()=>void copy()}><Copy size={16}/>复制并隐藏</button>
        <button type="button" onClick={()=>{show('');setError('')}}>已保存，隐藏</button></div>
    </div>:<>
      {meta?.enabled&&meta.expiresAt&&<p>有效至 {new Date(meta.expiresAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}（北京时间）</p>}
      {row.enabled?<><p>仅供网关代此纽扣上报当前地块。重新签发或撤销会使旧凭证失效。</p>
        {!confirm?<div className="fv-controls">
          <button type="button" disabled={busy} onClick={()=>ask('issue')}>{meta?'重新签发':'签发凭证'}</button>
          {meta?.enabled&&<button type="button" disabled={busy} onClick={()=>ask('revoke')}>撤销凭证</button>}
        </div>:<>
          {confirm==='issue'?<label>有效天数（1–365）<input type="number" min={1} max={365} disabled={busy} value={days} onChange={e=>setDays(e.target.value)}/></label>:<p>撤销后该网关将无法继续上报。确认撤销吗？</p>}
          <div className="fv-controls">
            <button type="button" disabled={busy} onClick={()=>ask(undefined)}>取消</button>
            <button type="button" className={confirm==='issue'?'fv-primary':'xt-stop'} disabled={busy} onClick={()=>void submit()}>{confirm==='issue'?'确认签发':'确认撤销'}</button>
          </div>
        </>}
      </>:<p>定位器已停用，原凭证失效。重新启用后请签发新凭证。</p>}
    </>}
  </section>
}
