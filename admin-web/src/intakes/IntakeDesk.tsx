import {useEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,CheckCircle2,ChevronRight,Clock3,FileCheck2,Plus,RefreshCw,Scale,Store} from 'lucide-react'
import {localDay,localTime,money} from '../inputSales/model'
import {SearchBox} from '../inputSales/Reader'
import type {CardEntry} from '../inputSales/codes'
import {kg,regions,type IntakeStore,type Intake} from './model'
import {Create} from './Create'
import {Paper} from './Paper'
import {Match} from './Match'
import logo from '../inputSales/logo.svg?inline'
import '../inputSales/sales.css'
import './intakes.css'
export type IntakeProps={store:IntakeStore;name:string;owner?:boolean;identity?:string;demo?:boolean;entry?:CardEntry;entryError?:string;clear:()=>void;back:()=>void;go:(route:string)=>void;onError?:(e:unknown)=>void;showDraft?:boolean}
export function IntakeDesk({store,identity,demo=false,name,owner=false,entry,entryError,clear,back,go,onError,showDraft}:IntakeProps){
 const [data,rows]=useState<Intake[]>([]),[filter,setFilter]=useState(entry?'待关联':'全部'),[search,query]=useState(''),[selected,choose]=useState('')
 const [reload,tick]=useState(0),[loading,wait]=useState(true),[error,warn]=useState(''),[busy,lock]=useState(false)
 const [opened,expand]=useState(!!showDraft),[paper,view]=useState(!!showDraft),[adding,add]=useState(false),[success,say]=useState('')
 const seen=useRef<CardEntry>()
 useEffect(()=>{
   let off=false
   wait(true);warn('')
   store.list().then(r=>{
    if(off)return
    rows(r)
    if(entry&&seen.current!==entry){
     seen.current=entry;setFilter('待关联');view(false);query('');say('')
     const pending=r.filter(v=>v.status==='pending')
     choose(pending.length===1?pending[0].id:'');expand(pending.length===1)
    }
   }).catch(e=>{if(!off){rows([]);warn(e.message);onError?.(e)}}).finally(()=>{if(!off)wait(false)})
   return()=>{off=true}
 },[store,reload,onError,entry])
 const list=data.filter(r=>!owner||r.status==='linked')
 const pending=list.filter(t=>t.status==='pending')
 const today=list.filter(t=>localDay(new Date(t.receivedAt))===localDay())
 const shown=list.filter(t=>paper?t.status==='linked':filter==='全部'||(filter==='待关联')===(t.status==='pending')).filter(t=>[t.orderNo,t.crop,t.variety,t.plotName,t.grade,t.buyerName].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
 const current=shown.find(t=>t.id===selected)??(entry&&pending.length!==1&&!selected?undefined:shown[0])
 function reset(){query('');choose('');expand(false);say('');setFilter('全部')}
 function tab(v:boolean){reset();view(v);if(entry)clear()}
 function save(row:Intake){
   rows(d=>[row,...d.filter(a=>a.id!==row.id)]);add(false);reset();view(false);choose(row.id);expand(true)
   if(row.status==='linked')say(row.id)
 }
 const title=paper?'追溯资料':owner?'我的交售记录':'产地收购'
 const header=owner?'交售记录':'收购台账'
 const linked=current?.status==='linked'
 return <div className={'is-app bi'+(demo?' bi-demo':'')}>
  <header className="is-head"><div className="is-head-in"><div className="is-logo"><img src={logo} alt="乡桥农业"/><b>{owner?'种植主体':'收购商端'}</b></div>
   <nav>{[header,'追溯资料'].map((v,i)=><button key={v} disabled={busy} aria-current={paper===!!i?'page':undefined} onClick={()=>tab(!!i)}>{v}</button>)}
    {(owner||demo)&&<button disabled={busy} onClick={()=>go(demo?'local-cost':'cost-survey')}>{demo?'成本调查与 API':'成本调查'}</button>}
   </nav>
   <div className="is-shop"><Store size={20}/><strong>{name}</strong>{demo?<small>本机演示</small>:<button disabled={busy} onClick={back}><ArrowLeft size={16}/>工作台</button>}</div>
  </div></header>
  <main>
   <div className="bi-title"><div><h1>{title}</h1><small>{paper?'按已关联批次核对来源、采收日期与合格凭证':<>今日{owner?'交售':'收购'} <b>{today.length}</b> 批<span> · </span>净重 <b>{kg(today.reduce((a,t)=>a+t.netGrams,0))}</b> 千克</>}</small></div>
   {demo&&<div className="is-switch">{['收购商','种植户'].map((v,i)=><button key={v} disabled={busy} aria-pressed={owner===!!i} onClick={()=>go(i?'farmer':'desk')}>{v}</button>)}</div>}
   {!owner&&!paper&&<button className="is-primary" disabled={busy} onClick={()=>add(true)}><Plus size={22}/>新建收购单</button>}</div>
   {entry&&!opened&&<p className="bi-hint" role="status">已读取农事卡，{pending.length?'请选择对应批次。':'请先登记本次收购。'}<button onClick={clear}>取消读卡</button></p>}
   {(error||entryError)&&<p role="alert" className="is-error">{error||entryError}</p>}
   <div className={'bi-layout'+(current&&opened?' bi-open':'')}>
    <section className="bi-box bi-list">
     <div className="bi-filter">{!paper&&!owner&&<div className="bi-tabs">{['全部','待关联','已同步'].map(v=><button disabled={busy} key={v} aria-pressed={v===filter} onClick={()=>{choose('');expand(false);setFilter(v)}}>{v}{v==='待关联'&&<b>{pending.length}</b>}</button>)}</div>}
     <SearchBox value={search} change={v=>{if(!busy){query(v);choose('');expand(false)}}} placeholder="查批号、品种或地块"/>
     <button title="刷新收购单" aria-label="刷新收购单" disabled={loading||busy} onClick={()=>tick(n=>n+1)}><RefreshCw size={19}/></button></div>
     <div className="bi-grid bi-head"><span>品种 / 收购批号</span><span>收购时间</span><span>净重（千克）</span><span>金额（元）</span><span>农事记录</span></div>
     <div className="bi-lines">{shown.map(r=><button key={r.id} disabled={busy} className="bi-grid bi-row" aria-pressed={r.id===current?.id} onClick={()=>{choose(r.id);expand(true)}}>
     <span><strong>{r.variety} · {r.grade}</strong><small>{r.orderNo}</small></span>
     <span>{localTime(r.receivedAt).slice(5)}</span>
     <b>{kg(r.netGrams)}<i> 千克</i></b><b>{money(r.amountFen).replace('¥','')}</b>
     <span className={'bi-state '+r.status}>{r.status==='linked'?<><CheckCircle2/>已同步</>:<><Clock3/>待关联</>}</span><ChevronRight size={17}/></button>)}
      {!shown.length&&<div className="is-empty"><Scale size={28}/>{loading?'正在读取…':error?'请刷新重试':search?'没有匹配的批次':paper?'关联农事卡后，可核对本批次资料':'暂无收购批次'}</div>}</div>
     <div className="bi-count"><span>共 {shown.length} 批</span><span>合计净重 <b>{kg(shown.reduce((a,t)=>a+t.netGrams,0))}</b> 千克</span></div>
    </section>
    <aside className="bi-box bi-detail" key={current?.id||'empty'}>
     <button className="bi-back" disabled={busy} onClick={()=>{expand(false);choose('')}}><ArrowLeft size={18}/>返回列表</button>
     {current?paper?<Paper row={current} store={store} identity={identity} demo={demo} owner={owner}/>:<>
      <div className={'bi-product'+(demo&&current.crop==='葡萄'?' bi-grapes':'')}><span>{regions[current.provinceCode]} · {current.grade}</span><h2>{current.variety}{current.variety.endsWith(current.crop)?'':current.crop}</h2><span>{current.orderNo}</span></div>
      <div className="bi-metrics"><div><small>净重（千克）</small><b>{kg(current.netGrams)}</b></div><div><small>收购金额（元）</small><b>{money(current.amountFen).replace('¥','')}</b></div></div>
      <dl className="bi-dl"><dt>收购单价</dt><dd>{current.unitPriceFenKg===null?'未提供':money(current.unitPriceFenKg)+' / 千克'}</dd>
       <dt>收购时间</dt><dd>{localTime(current.receivedAt)}</dd>
       <dt>采收日期</dt><dd>{current.harvestDate||'待核实'}</dd>
       <dt>收购主体</dt><dd>{current.buyerName}</dd>
       <dt>来源地块</dt><dd>{current.plotName||'待碰卡核对'}</dd>
      </dl>
      {linked?<section className="bi-ready"><div className="bi-sync" role="status"><CheckCircle2 size={21}/>{success===current.id?'已同步至农户农事记录':'产地交售已同步'}</div><button className="is-primary" onClick={()=>{setFilter('全部');view(true);expand(true);choose(current.id)}}><FileCheck2 size={20}/>核对追溯资料<ArrowRight size={18}/></button></section>:
       !owner&&<Match row={current} store={store} demo={demo} entry={entry} clear={clear} done={save} lock={lock}/>}
     </>:<div className="is-empty"><Scale size={38}/>{shown.length?'选择本次交售的收购单':'暂无批次明细'}</div>}
    </aside>
   </div>
   {demo&&<footer><button onClick={()=>go('tap')}>体验碰卡直达</button> · 合成数据，未对外报送 · <button onClick={()=>go('reset')}>重置收购示例</button></footer>}
  </main>
  {adding&&<Create store={store} demo={demo} close={()=>add(false)} done={save}/>}
 </div>
}
