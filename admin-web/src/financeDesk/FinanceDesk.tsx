import {useEffect,useState} from 'react'
import {ArrowLeft,ArrowUpRight,BookOpen,Download,LockKeyhole,RefreshCw,Search} from 'lucide-react'
import logo from '../inputSales/logo.svg?inline'
import {Modal} from '../inputSales/Parts'
import {currentYear} from '../countyServices/model'
import {actions,categories,history,list,statuses,totals,yuan,type Item,type Ledger,type Line} from './book'
import '../inputSales/sales.css'
import './finance.css'
type Props={identity?:string;back:()=>void;go:(v:string)=>void}
const current=String(currentYear())
const message=(e:unknown)=>e instanceof Error?e.message:'读取失败，请刷新后重试。'
function summary(title:string,t:ReturnType<typeof totals>,inc:boolean){
 return <section className={inc?'fd-in':'fd-out'}>
  <h2>{title}<span>已确认</span></h2><strong>{yuan(t.confirmed)}</strong>
  <dl>{[['预计未确认',t.expected],[inc?'已实收':'已实付',t.recorded],[inc?'尚未收回':'尚未支付',t.open]].map(([name,n])=>
   <div key={name}><dt>{String(name)}</dt><dd>{yuan(n as bigint)}</dd></div>)}</dl>
 </section>
}
function output(rows:Line[],year:string,demo:boolean){
 const records=rows.map(r=>({业务日期:r.businessDate,分类:categories[r.category],方向:r.direction==='income'?'收入':'支出',业务凭证:r.reference,
  往来方:r.counterparty,状态:statuses[r.status],约定金额分:r.amountFen,实际收付分:r.recordedFen,未结金额分:['void','forecast'].includes(r.status)?null:r.amountFen-r.recordedFen,版本:r.version}))
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify({year,demo,说明:'按业务发生年度归集，实际收付为截至导出时点的累计净额。',records},null,2)],{type:'application/json'}))
 a.download=(demo?'演练-':'')+'乡桥收支核对-'+year+'.json'
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
export function FinanceDesk({identity,back,go}:Props){
 const [year,setYear]=useState(current),[book,setBook]=useState<Ledger>(),[filter,choose]=useState('all'),[search,setSearch]=useState('')
 const [detail,setDetail]=useState<{row:Line;events:Item[]}>()
 const [busy,lock]=useState(false),[error,warn]=useState(''),[reload,refresh]=useState(0)
 useEffect(()=>{
  const controller=new AbortController()
  const {signal}=controller
  list(year,identity,signal).then(v=>{if(!signal.aborted)setBook(v)}).catch(e=>{if(!signal.aborted)warn(message(e))})
  return()=>controller.abort()
 },[year,identity,reload])
 function update(y=year){warn('');setBook(undefined);setYear(y);refresh(i=>i+1)}
 async function open(row:Line){
  if(busy)return
  lock(true);warn('')
  try{
   const events=await history(row.id,identity)
   if(events.length!==row.version||events.some((v,i)=>v.version!==row.version-i))throw Error('流水已有更新，请刷新台账。')
   setDetail({row,events})
  }catch(e){warn(message(e))}
  finally{lock(false)}
 }
 const rows=book?.lines??[],loading=!book&&!error
 const income=totals(rows,'income'),expense=totals(rows,'expense'),partner=totals(rows.filter(r=>r.category==='partner'),'income')
 const filtered=rows.filter(r=>(filter==='all'||filter===r.category||filter===r.direction||filter==='open'&&['confirmed','partial'].includes(r.status))&&
 [r.reference,r.counterparty,r.memo].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
 const disabled=busy||loading
 return <div className="is-app fd">
  <header className="is-head"><div className="is-head-in"><div className="is-logo"><img src={logo} alt="乡桥农业"/><b>财务管理</b></div><button disabled={disabled} onClick={back}><ArrowLeft size={16}/>工作台</button></div></header>
  <main>
   <div className="fd-caption"><div><small>{identity?'县域管理后台':'本机演练 · 合成数据'}</small><h1>经营收支<span className="fd-readonly"><LockKeyhole size={14} aria-hidden/>只读</span></h1></div>
   <div className="fd-tools"><select aria-label="业务年度" value={year} disabled={disabled} onChange={e=>update(e.target.value)}>{Array.from({length:Number(current)-1999},(_,i)=><option key={i} value={Number(current)-i}>{Number(current)-i} 年</option>)}</select>
   <button aria-label="刷新台账" onClick={()=>update()} disabled={disabled}><RefreshCw size={16}/></button>
   </div></div>
   {error&&<p className="is-error" role="alert">{error}</p>}
   {loading?<p role="status">正在读取收支记录…</p>:book&&<>
    <div className="fd-figures">{summary('服务收入',income,true)}{summary('经营支出',expense,false)}</div>
    <div className="fd-link"><BookOpen size={21}/><div><b>机构合作服务费</b>
     <small>{book.completedIntroductions!==undefined&&<>{year} 年已完成对接 {book.completedIntroductions} 笔。 </>}仅按服务费凭证汇总，融资意向金额不计入收入。</small></div>
     <div><small>已确认 / 已实收</small><strong>{yuan(partner.confirmed)} / {yuan(partner.recorded)}</strong></div>
     <button disabled={busy} onClick={()=>go('finance')}>查看机构对接<ArrowUpRight size={16}/></button></div>
   </>}
   <section className="fd-sheet"><div className="fd-tools"><h2>收支台账</h2>
    <button disabled={!filtered.length||disabled} onClick={()=>output(filtered,year,!identity)}><Download size={16}/>导出筛选结果</button></div>
    <div className="fd-tools fd-filters"><label><Search size={16}/><input type="search" value={search} onChange={e=>setSearch(e.target.value)} aria-label="查找业务" placeholder="查往来单位、业务凭证或摘要"/></label>
    <select aria-label="筛选收支" value={filter} onChange={e=>choose(e.target.value)}><option value="all">全部收支</option><option value="open">未结清</option><option value="income">收入</option><option value="expense">支出</option>
    {Object.entries(categories).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></div>
    {!loading&&!filtered.length&&<p className="fd-zero">{error?'暂时无法读取台账':rows.length?'没有符合条件的收支记录':year+' 年暂无收支记录'}</p>}
    {filtered.map(r=><div className="fd-line" key={r.id}><div><b>{r.counterparty}</b><small>{r.businessDate} · {r.reference}</small></div>
     <div>{categories[r.category]}<small>{r.memo}</small></div><div><b>{r.direction==='income'?'收':'支'} {yuan(r.amountFen)}</b><small>{r.direction==='income'?'实收':'实付'} {yuan(r.recordedFen)}</small></div>
     <span>{statuses[r.status]}</span><button className="is-secondary" disabled={busy} onClick={()=>void open(r)}>查看明细</button></div>)}
    <small>按业务发生年度汇总已有凭证。实收、实付已扣除冲正金额，未接入银行流水。</small>
   </section>
  </main>
  {detail&&<Modal title="收支明细" close={()=>setDetail(undefined)}>
   <div className="fd-detail">
    <div><b>{detail.row.counterparty} · {detail.row.reference}</b>
     <small>{categories[detail.row.category]} · {detail.row.memo}</small></div>
    <div className="fd-amount"><b>{detail.row.direction==='income'?'收入':'支出'} {yuan(detail.row.amountFen)}</b>
     <span>{statuses[detail.row.status]}</span></div>
    {detail.events.map(v=><div className="fd-event" key={v.version}>
     <b>{v.eventDate} · {actions[v.action]} {v.amountFen!==0&&yuan(v.amountFen)}</b>
     <small>第 {v.version} 笔 · {v.reference}{v.reversedVersion?' · 冲正第 '+v.reversedVersion+' 笔':''}</small>
    </div>)}
   </div>
  </Modal>}
 </div>
}
