import {useState,type FormEvent} from 'react'
import {ArrowRight} from 'lucide-react'
import {FarmCard} from '../brand/FarmCard'
import {writeKey} from '../connected/client'
import './field.css'
import './catalogue.css'

export function DemoCard(){
  return <div className="fv-desk sv-page">
    <div className="fv-top"><div><span className="fv-kicker">本机演示 / 农事服务</span><h1>农事记录卡</h1></div></div>
    <div className="sv-pair">
      <section><div className="sv-demo-card"><FarmCard/></div><p>点按样卡可翻面查看持卡说明。</p></section>
      <section><h2>林春梅果园</h2><p>种植户 · 示范持卡主体</p>
        <article><strong>信用卡尺寸，无实体按键</strong><p>服务交接时出示记录卡。工作人员核验身份，按授权范围查看关联地块和农事记录。</p></article>
        <article><strong>手机办理作业</strong><p>在小程序开工、收工和确认作业。遗失后请及时挂失。</p></article>
        <a className="fp-action" href="/platform?view=records">查看农事记录 <ArrowRight size={16}/></a>
      </section>
    </div>
  </div>
}
const store='xq.services.demo.v1'
type Job={id:string;operation:string;plot:string;date:string;step:number}
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'})
const initial=():Job[]=>JSON.parse(localStorage.getItem(store)||'null')||[{id:'sample',operation:'果园修剪',plot:'葡萄园01号地',date:today(),step:0}]
const steps=['待接单','已接单','作业中','待验收','已验收']
const next=['接单','开工','提交完工','确认验收']
export function DemoRequests(){
  const [team,setTeam]=useState(false),[jobs,show]=useState<Job[]>(initial),[notice,tell]=useState('')
  function update(rows:Job[],message:string){localStorage.setItem(store,JSON.stringify(rows));show(rows);tell(message)}
  function post(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const form=new FormData(e.currentTarget)
    update([{id:writeKey(),operation:String(form.get('operation')),plot:String(form.get('plot')),date:String(form.get('date')),step:0},...initial()],'需求已发布，切换到农服队体验接单。')
  }
  function advance(job:Job){
    const rows=initial()
    if(rows.find(r=>r.id===job.id)?.step!==job.step){show(rows);tell('需求状态已改变，请重新核对。');return}
    update(rows.map(r=>r.id===job.id?{...r,step:r.step+1}:r),job.step===2?'已提交完工，切换到种植户验收。':steps[job.step+1])
  }
  return <div className="fv-desk sv-page">
    <div className="fv-top"><div><span className="fv-kicker">本机演示 / 农事服务</span><h1>农服嘀嘀</h1></div>
      <div className="fv-tabs">{['种植户','农服队'].map((label,i)=><button key={label} aria-pressed={team===!!i} onClick={()=>{setTeam(!!i);show(initial());tell('')}}>{label}</button>)}</div>
    </div>
    {notice&&<p className="fv-notice" role="status">{notice}</p>}
    <div className="sv-pair">
      <section>{team?<><h2>农服队接单</h2><p>核对作业项目、地块和计划日期，按实际进度登记开工和完工。</p></>:<>
        <h2>发布服务需求</h2><form onSubmit={post} className="fv-fields">
          <label>地块<select name="plot">{[1,2,3,4,5].map(i=><option key={i}>葡萄园0{i}号地</option>)}</select></label>
          <label>作业项目<select name="operation"><option>果园修剪</option><option>采收分级</option><option>田间巡查</option></select></label>
          <label>计划日期<input name="date" required type="date" defaultValue={today()} min={today()}/></label>
          <button className="fv-primary">发布需求</button>
        </form></>}
        <p><a href="/platform?view=standards">查看农事作业标准 →</a></p>
      </section>
      <section><h2>服务工单</h2>{jobs.map(j=><article key={j.id}>
        <div className="fv-between"><strong>{j.operation}</strong><span className="fv-tag">{steps[j.step]}</span></div>
        <p>{j.plot} · {j.date}</p>
        {j.step<4&&team===(j.step<3)&&<button className="fv-primary" onClick={()=>advance(j)}>{next[j.step]}</button>}
      </article>)}</section>
    </div>
  </div>
}
