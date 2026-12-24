import {useCallback,useState} from 'react'
import {GraduationCap,Grape,Tractor,Wrench} from 'lucide-react'
import {request} from '../connected/client'
import {base,boards,currentYear,validRankings,type Rankings as RankData,type Scope} from './model'
import {demo} from './demo'
import {Empty,Loading,Refresh} from './ui'
import {useLoad} from './hooks'

const icons={produce:Grape,training:GraduationCap,repair:Wrench,services:Tractor}
function Annual({identity,year}:{identity?:string;year:number}){
 const get=useCallback(async (signal:AbortSignal)=>validRankings(identity===undefined?await demo().rankings(year):
  await request<RankData>(base+'/rankings?year='+year,{identity,signal}),year),[identity,year])
 const {data,error,refresh}=useLoad(get)
 if(!data)return <div className="is-paper"><Loading error={error} refresh={refresh}/></div>
 return <>
 <div className="cs-rank-title"><span>本中心 · 按北京时间统计 · 每榜最多十项</span><Refresh refresh={refresh}/></div>
 <section className="cs-boards">
 {data.boards.map(({kind,rows})=>{
   const {label,unit,basis}=boards[kind],Icon=icons[kind]
   return <article key={kind} className="is-paper">
    <div className="cs-line"><span className="cs-icon"><Icon size={23}/></span><div><h2>{label}</h2><small>{basis}</small></div></div>
    {!rows.length?<Empty>本年度暂无符合条件的记录</Empty>:<ol>{rows.map(({label,value},i)=><li key={i}>
     <span className="cs-no">{i+1}</span><div><div className="cs-rank-line"><b>{label}</b><strong>{value.toLocaleString('zh-CN',{maximumFractionDigits:3})} <span>{unit}</span></strong></div>
     <progress value={value} max={rows[0].value} aria-label={label+'相对首位'}/></div></li>)}</ol>}
   </article>
 })}
 </section>
 </>
}
export function Rankings({identity}:Scope){
 const top=currentYear(),[year,setYear]=useState(top)
 return <>
  <div className="cs-heading"><div><h1>分类排行榜</h1><p>各榜独立统计，不对个人或融资申请排名。</p></div>
   <select aria-label="统计年度" value={year} onChange={e=>setYear(Number(e.target.value))}>
    {Array.from({length:top-1999},(_,i)=><option key={top-i} value={top-i}>{top-i} 年</option>)}
   </select>
  </div>
  <Annual key={year} year={year} identity={identity}/>
 </>
}
