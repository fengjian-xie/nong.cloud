import {useEffect,useState} from 'react'
import {ArrowLeft,Database,FileChartColumn} from 'lucide-react'
import logo from '../inputSales/logo.svg?inline'
import {Exchange} from '../intakes/Exchange'
import {LocalCost} from './LocalCost'
import {currentYear,type Query} from './model'
import './workspace.css'

type Props={
 identity?:string
 view:'local-cost'|'data-exchange'
 back:()=>void
 go:(view:string)=>void
}
function Workspace({view,identity,back,go}:Props){
 const survey=view==='local-cost'
 const [query,setQuery]=useState<Query>({year:currentYear-1,crop:'葡萄'})
 // An API deep link must never load the survey roster. Once opened, keep the
 // survey in this identity's session so switching panels preserves local CSVs.
 const [visited,markVisited]=useState(survey)
 useEffect(()=>{if(survey)markVisited(true)},[survey])
 return <div className="lc-workspace">
  <header className="lc-switch">
   <div>
    <img src={logo} alt="乡桥农业"/>
    <nav aria-label="成本调查与 API 接口">
     <button type="button" aria-current={survey?'page':undefined} onClick={()=>{if(!survey)go('local-cost')}}><FileChartColumn/>成本调查</button>
     <button type="button" aria-current={!survey?'page':undefined} onClick={()=>{if(survey)go('data-exchange')}}><Database/>API 接口</button>
    </nav>
    <button type="button" className="lc-return" onClick={back}><ArrowLeft/>工作台</button>
   </div>
  </header>
  {(survey||visited)&&<div hidden={!survey}>
   <LocalCost identity={identity} manage={()=>go('cost-survey')} onQuery={setQuery}/>
  </div>}
  {!survey&&<Exchange identity={identity} initial={query}/>}
 </div>
}
export function CostWorkspace(props:Props){
 return <Workspace key={JSON.stringify([props.identity===undefined,props.identity])} {...props}/>
}
