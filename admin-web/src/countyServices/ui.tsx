import type {ReactNode} from 'react'
import {RefreshCw,Inbox} from 'lucide-react'
export function Loading({error,refresh}:{error:string;refresh:()=>void}){
 return <div className="cs-empty">{error?<><span role="alert">{error}</span><button className="is-secondary" onClick={refresh}><RefreshCw size={16}/>重新读取</button></>:<span role="status">正在读取…</span>}</div>
}
export function Empty({children}:{children:ReactNode}){
 return <div className="cs-empty"><Inbox size={26}/>{children}</div>
}
export function Refresh({refresh}:{refresh:()=>void}){
 return <button className="cs-refresh" title="刷新" aria-label="刷新" onClick={refresh}><RefreshCw size={17}/></button>
}
export function Confirm({busy,error,label}:{busy:boolean;error:string;label:string}){
 return <>{error&&<p role="alert" className="cs-alert">{error}</p>}<button type="submit" className="is-primary" disabled={busy}>{busy?'正在提交…':label}</button></>
}
