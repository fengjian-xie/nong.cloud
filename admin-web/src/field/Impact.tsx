import {useEffect,useState} from 'react'
import {request} from '../connected/client'
import {empty,estimate,labels} from './pilotCost'
import './impact.css'

const names={visits:'获授权的线索',unresolved:'尚待核实',unknown:'无法核实',documented:'有用药明细',orders:'交付单',accepted:'已签收',disputed:'交付异常'}
type Stats = Record<keyof typeof names|'days',number>
function Outcomes({identity}:{identity:string}){
 const [days,period]=useState(30),[epoch,update]=useState(0)
 const [result,show]=useState<{identity:string;days:number;epoch:number;data?:Stats}>()
 useEffect(()=>{
   const controller=new AbortController(),signal=controller.signal
   request<Stats>('/impact-summary?days='+days,{identity,signal}).then(data=>{
     if(data.days!==days||Object.keys(names).some(k=>!Number.isSafeInteger(data[k as keyof Stats])||data[k as keyof Stats]<0))throw Error()
     if(!signal.aborted)show({identity,days,epoch,data})
   }).catch(()=>{if(!signal.aborted)show({identity,days,epoch})})
   return ()=>controller.abort()
 },[days,epoch,identity])
 const done=result?.identity===identity&&result.days===days&&result.epoch===epoch
 const data=done?result?.data:undefined
 return <>
   <div className="impact-top"><strong>作业与交接核对</strong><select aria-label="统计时间" value={days} onChange={e=>period(Number(e.target.value))}>{[7,30,90].map(n=><option key={n} value={n}>近 {n} 天</option>)}</select><button onClick={()=>update(n=>n+1)}>更新</button></div>
   {!done?<p role="status">正在汇总本中心数据…</p>:!data?<p role="alert">无法取得本中心统计，请重试。</p>:<div className="impact-stats">{Object.entries(names).map(([k,name])=><div key={k}><span>{name}</span><strong>{data[k as keyof Stats]}</strong></div>)}</div>}
   <p>按创建时间选取本中心记录，统计当前状态。已撤回授权的作业不计入。途经地块也会留下线索。交付总单数含取消单。</p>
   <p>用药明细只说明记录里有产品与用量。用药合规、采收条件和食用安全仍需分别核查。不能为了提高记录率把未知填成已确认。</p>
 </>
}
const fmt=(n:number)=>n.toFixed(2)
const example=[['100','900','50','420','280','150','220','0','95','0'],['100','320','240','210','170','150','140','150','80','40']]
export function Pilot(){
 const [values,fill]=useState([empty(),empty()]),[rate,hourly]=useState(''),[illustration,demo]=useState(false)
 const [before,after]=values.map(series=>estimate(series,rate))
 const diff=before&&after?Math.round((before.total-after.total)*100)/100:undefined
 const extra=before&&after?after.role.flatMap((n,i)=>n>before.role[i]+0.005?[labels[i+1].split('（')[0]+'增加 '+fmt(n-before.role[i])+' 分钟']:[]):[]
 function edit(side:number,index:number,value:string){
   fill(values.map((v,j)=>j===side?v.map((x,i)=>i===index?value:x):v))
 }
 function reset(sample:boolean){fill(sample?example:[empty(),empty()]);hourly(sample?'25':'');demo(sample)}
 return <div className="impact-cost">
  <h3>每次作业，全链条花了多少？</h3>
  <p>选同一作物、相近面积和相同作业类型，比较两个时段的合计投入。由服务中心抽样核对，农户无需逐笔填写。没有发生的填 0，未知留空。</p>
  <div className="impact-top"><button onClick={()=>reset(true)}>载入试算示例</button><button onClick={()=>reset(false)}>清空</button><button onClick={()=>window.print()}>打印或存为 PDF</button></div>
  {illustration&&<p className="impact-warn">当前为示例或基于示例的试算。正式对照前请清空。</p>}
  <label className="impact-rate">统一时间估值（元／人时）<input inputMode="decimal" value={rate} onChange={e=>hourly(e.target.value)} placeholder="待填写"/></label>
  <table><thead><tr><th>样本合计</th><th>原做法</th><th>试点做法</th></tr></thead><tbody>
  {labels.map((label,index)=><tr key={label}><th scope="row">{label}</th>{values.map((items,side)=><td key={side}><input value={items[index]} inputMode="decimal" aria-label={(side?'试点做法':'原做法')+label} onChange={e=>edit(side,index,e.target.value)}/></td>)}</tr>)}
  {before&&after&&<><tr><th>每次合计用时</th><td>{fmt(before.minutes)} 分</td><td>{fmt(after.minutes)} 分</td></tr><tr><th>每次可计成本</th><td>{fmt(before.total)} 元</td><td>{fmt(after.total)} 元</td></tr></>}
  </tbody></table>
  <div className="impact-result" role="status">{diff===undefined?'两列填完后再计算。次数为正整数，时间估值须大于零，投入不得为负，最多两位小数。':diff===0?'两组每次可计成本相同。':'试点每次可计成本'+(diff>0?'降低 ':'增加 ')+fmt(Math.abs(diff))+' 元。'}
  {extra.length>0&&<p>每次作业中，{extra.join('，')}。请核对是否转嫁了负担。</p>}</div>
  <p>每次可计成本等于全体工时估值加实际资源消耗，再除以作业次数。家庭无偿劳动同样计时。已折算的人力不重复计工资或服务费。货款、补贴等各方之间的转账不计作社会成本。</p>
  <p>健康与生态影响单独观察。比较同等面积的用水、投入品浪费、人员暴露、包装回收和异常处置，未核实的项目保留未知。节省工时无法抵消安全风险。</p>
  <small>试算在当前页面完成，不上传。切换页面前可打印留档。</small>
 </div>
}
export function Impact({identity}:{identity:string}){
 const [open,toggle]=useState(false)
 return <details className="impact" onToggle={e=>toggle(e.currentTarget.open)}><summary>县域服务成效 · 作业核验、交付异常与成本测算</summary>
 {open&&<><Outcomes identity={identity}/><Pilot/></>}</details>
}
