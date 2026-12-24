import {useEffect,useState} from 'react'
import {CountyServices} from '../countyServices/CountyServices'
import {views,type View} from '../countyServices/model'
import {FinanceDesk} from '../financeDesk/FinanceDesk'
import {CostWorkspace} from '../localCost/CostWorkspace'
import {Survey} from '../inputSales/Survey'
import type {CardEntry} from '../inputSales/codes'
import {IntakeDesk} from './IntakeDesk'
import {mockIntakes,resetDemo,demoBuyer} from './demo'
export function Preview({route}:{route:string}){
 const [store]=useState(()=>mockIntakes(false,route==='tap'))
 const [entry,set]=useState<CardEntry|undefined>(()=>route==='tap'?{via:'nfc',until:Date.now()+120000,token:'sample'}:undefined)
 useEffect(()=>{const timer=setTimeout(()=>set(undefined),120000);return()=>clearTimeout(timer)},[])
 const back=()=>{location.hash='desk'}
 function go(key:string){
  if(key==='reset'){
    if(confirm('只重置收购端的本机示例数据？')){resetDemo();location.hash='desk';location.reload()}
  }else if(key==='tap'&&key===route)location.reload()
  else location.hash=key
 }
 if(route==='financial-desk')return <FinanceDesk back={back} go={go}/>
 if(Object.hasOwn(views,route))return <CountyServices view={route as View} admin={false} canFinance back={back} go={go}/>
 if(route==='local-cost'||route==='data-exchange')return <CostWorkspace view={route} back={back} go={go}/>
 if(route==='cost-survey')return <Survey demo identity="sample" center={false} overview={()=>go('local-cost')} back={back}/>
 const owner=route==='farmer'
 return <IntakeDesk store={store} name={owner?'示例种植户':demoBuyer} owner={owner} demo entry={entry} clear={()=>set(undefined)} back={back} go={go} showDraft={route==='trace-draft'}/>
}
