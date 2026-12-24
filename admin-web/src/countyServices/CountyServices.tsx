import {useState} from 'react'
import {ArrowLeft,BookOpen,ChartColumn,GraduationCap,Handshake,Wrench} from 'lucide-react'
import logo from '../inputSales/logo.svg?inline'
import {views,type Scope,type View} from './model'
import {Training} from './Training'
import {Requests} from './Requests'
import {Rankings} from './Rankings'
import {demoPartners} from './demo'
import '../inputSales/sales.css'
import './county.css'

const icons={training:GraduationCap,finance:Handshake,repair:Wrench,rankings:ChartColumn}
type Props=Scope&{view:View;canFinance?:boolean;back:()=>void;go:(view:string)=>void}
function Screen({view,identity,admin,canFinance,back,go}:Props){
 const local=identity===undefined
 const [role,set]=useState(admin?'center':'user'),[locked,lock]=useState(false)
 const center=local?role==='center':admin
 const demoPartner=local&&view==='finance'&&role!=='center'&&role!=='user'?role:undefined
 const props={identity,admin:center,demoPartner,onLock:lock}
 return <div className="is-app cs">
  <header className="cs-header"><div className="cs-wrap">
   <img src={logo} alt="乡桥农业"/>
   <nav aria-label="县域服务">{(Object.keys(views) as View[]).map(key=>{
    const Icon=icons[key]
    return <button key={key} aria-current={view===key?'page':undefined} disabled={locked} onClick={()=>go(key)}><Icon size={18}/>{views[key]}</button>
   })}</nav>
   <button className="cs-back" onClick={back} disabled={locked}><ArrowLeft size={18}/>返回工作台</button>
  </div></header>
  <main>
   <div className="cs-context">
    {local?<label>本地演示<select aria-label="切换演示身份" value={role} disabled={locked} onChange={e=>set(e.target.value)}>
     <option value="user">经营主体</option><option value="center">县域中心</option>
     {view==='finance'&&demoPartners.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
    </select></label>:<span>{admin?'县域中心':'县域服务'} / {views[view]}</span>}
    {center&&canFinance&&<button disabled={locked} onClick={()=>go('financial-desk')}><BookOpen size={16}/>财务管理</button>}
   </div>
   {identity!==undefined&&!identity.trim()?<p role="alert">身份无效，请重新登录。</p>:
    view==='training'?<Training key={role} {...props}/>:view==='rankings'?<Rankings {...props}/>:<Requests key={role} kind={view} {...props}/>}
  </main>
 </div>
}
export function CountyServices(props:Props){
 return <Screen key={JSON.stringify([props.identity===undefined,props.identity,props.admin,props.view])} {...props}/>
}
