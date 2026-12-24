import {SaleEntry} from './SaleEntry'
import {useCallback,useEffect,useRef,useState} from 'react'
import {ArrowLeft,CheckCircle2,ChevronLeft,CircleDashed,CircleX,Nfc,FileText,Info,Printer,RefreshCw,ScanBarcode,Store,UserRound} from 'lucide-react'
import {contains,localTime,mayLink,money,ticketId,type SalesStore,type Ticket} from './model'
import {LinkTicket} from './Phone'
import {SearchBox} from './Reader'
import {Inventory,Register} from './Stock'
import {CostView} from './Cost'
import logo from './logo.svg?inline'
import './sales.css'

import {Photo,Modal} from './Parts'
import {photoIndex} from './model'
const bad=(t:Ticket)=>['returned','voided'].includes(t.status)
function State({t}:{t:Ticket}){
 const Icon=bad(t)?CircleX:t.linked?CheckCircle2:CircleDashed
 return <span className={'is-state '+(!bad(t)&&t.linked?'ok':'')}><Icon size={18}/>{t.status==='returned'?'已退货':t.status==='voided'?'已作废':t.linked?'已关联':'未关联'}</span>
}
const filters=['全部状态','已关联','未关联','部分退货','已退货','已作废']
function passes(t:Ticket,s:string){return [true,t.linked&&!bad(t),mayLink(t),t.status==='partially_returned',t.status==='returned',t.status==='voided'][filters.indexOf(s)]}

export function SalesDesk({store,back,onError}:{store:SalesStore;back?:()=>void;onError?:(e:unknown)=>void}){
 const [buyer,setBuyer]=useState(store.buyer),[tab,view]=useState(store.buyer||location.hash==='#tickets'?'购买记录':'销售登记')
 const [rows,set]=useState<Ticket[]>([]),[query,change]=useState(''),[state,filter]=useState(filters[0])
 const [chosen,select]=useState(''),[expanded,expand]=useState(false)
 const [message,say]=useState(''),[loading,wait]=useState(false),[issue,warn]=useState('')
 const [link,open]=useState<Ticket|null>(null),[busy,lock]=useState(false),[add,register]=useState(false)
 const attempt=useRef({version:0}).current
 const refresh=useCallback(async(quiet=false)=>{
   const n=++attempt.version
   if(!quiet)wait(true)
   try{const r=await store.tickets();if(n!==attempt.version)return;set(r);warn('')}
   catch(e){if(n!==attempt.version)return;set([]);warn(e instanceof Error?e.message:'无法读取记录');onError?.(e)}
   finally{if(n===attempt.version)wait(false)}
 },[store,onError,attempt])
 useEffect(()=>{void refresh();const t=setInterval(()=>{if(!document.hidden)void refresh(true)},30000);return()=>{clearInterval(t);attempt.version++}},[refresh,attempt])
 useEffect(()=>{if(message){const t=setTimeout(()=>say(''),3500);return()=>clearTimeout(t)}},[message])
 const all=buyer?rows.filter(t=>t.linked):rows
 const shown=all.filter(t=>passes(t,state)&&contains([t.orderNo,t.shopName,...t.items.flatMap(i=>[i.name,i.barcode,i.batch,i.maker])],query))
 const current=shown.find(t=>ticketId(t)===chosen)??(!expanded?shown[0]:undefined)
 function switchTab(s:string){view(s);expand(false);change('');filter(filters[0]);select('')}
 function linked(){open(null);filter(filters[0]);say('已关联农户购买档案');void refresh()}
 const demo=!!store.demo
 return <div className="is-app">
   <header className="is-head"><div className="is-head-in">
     <div className="is-logo"><img src={logo} alt="乡桥农业"/><b>{buyer?'农户档案':'农资销售端'}</b></div>
     <nav>{[...(buyer?[]:['销售登记']),'购买记录',...buyer?[]:['商品库存',...(demo?['手机碰卡']:[])],buyer?'购入成本':'价格样本',...(buyer&&demo?['成本调查']:[])].map(v=><button aria-current={v===tab?'page':undefined} key={v} onClick={()=>{if(v==="手机碰卡")location.hash="phone";else if(v==="成本调查")location.hash="survey";else switchTab(v)}}>{v}</button>)}</nav>
     <div className="is-shop">{buyer?<UserRound/>:<Store/>}<strong>{demo&&buyer?'示例农户':store.name}</strong>{demo&&<small>本机体验</small>}{back&&<button onClick={back}><ArrowLeft size={16}/>工作台</button>}</div>
   </div></header>
   <main>
     {!buyer&&<div hidden={tab!=='销售登记'}><SaleEntry store={store} active={tab==='销售登记'} inventory={()=>switchTab('商品库存')} saved={t=>{switchTab('购买记录');select(ticketId(t));expand(true);say('购买记录已保存，可碰卡或扫码关联');void refresh()}}/></div>}
     {tab!=='销售登记'&&<><section className="is-title"><h1>{tab==='购买记录'?'农资购买记录':tab==='商品库存'?'商品库存':buyer?'农资购入成本':'农资价格样本'}</h1>
      <span>{tab==='购买记录'?'来自门店销售小票 · 购买与实际施用分开记录':tab==='商品库存'?'按商品条码与批次登记到货':buyer?'扣除退货，待按作物、地块和产季分摊':'本店内部预览 · 尚未对外报送'}</span>
      {demo&&<div className="is-switch">{['门店视角','农户视角'].map((label,i)=><button key={label} aria-pressed={buyer===!!i} onClick={()=>{setBuyer(!!i);switchTab('购买记录')}}>{label}</button>)}</div>}
     </section>
     {issue&&<p className="is-error" role="alert">{issue}</p>}
     {tab==='购买记录'?<div className={'is-panel '+(expanded?'expanded':'')}>
       <section className="is-list">
        <div className="is-tools"><SearchBox value={query} change={change} placeholder="搜索商品、条码或单号"/>
         <select value={state} aria-label="档案状态" onChange={e=>filter(e.target.value)}>{filters.filter(x=>!buyer||x!=='未关联').map(v=><option key={v}>{v}</option>)}</select>
         <button aria-label="刷新购买记录" title="刷新" disabled={loading} onClick={()=>void refresh()}><RefreshCw size={21}/></button>
         {!buyer&&<button className="is-secondary" onClick={()=>register(true)}><ScanBarcode size={18}/>扫码登记</button>}
        </div>
        <div className="is-grid is-th"><span>商品明细</span><span>购买时间</span><span>金额</span><span>档案状态</span></div>
        <div className="is-scroll">
        {shown.map(t=><button className="is-grid is-row" key={ticketId(t)} aria-pressed={current===t} onClick={()=>{select(ticketId(t));expand(true)}}>
          <span className="is-goods"><Photo index={photoIndex(t.items[0].barcode,demo)}/><span><strong>{t.items[0].name}{t.items.length>1?' 等'+t.items.length+'种':''}</strong><small>小票 {t.orderNo}</small></span></span>
          <time>{localTime(t.completedAt).slice(5).replace('-','月').replace(' ','日 ')}</time><b>{money(t.netFen)}</b><State t={t}/>
        </button>)}
        {!shown.length&&<div className="is-empty"><FileText size={35}/>{loading?'正在读取购买记录…':issue?'暂时无法读取':query||state!==filters[0]?'没有匹配的小票':buyer?'暂无已关联的购买记录':'暂无小票，可接入门店销售记录或扫码登记。'}</div>}
        </div>
       </section>
       <section className="is-detail">
         <header><button className="is-return" onClick={()=>expand(false)}><ChevronLeft/>返回</button><h2>购买明细</h2>{current&&<button title="打印凭据" aria-label="打印凭据" onClick={()=>window.print()}><Printer/></button>}</header>
         {current?<TicketDetail t={current} buyer={buyer} demo={demo} tap={()=>open(current)}/>:<div className="is-empty">请选择购买记录</div>}
       </section>
     </div>:tab==='商品库存'?<Inventory store={store} say={say}/>:<CostView data={all} buyer={buyer}/>}
     </>}
     {demo&&<footer><button onClick={()=>{location.hash="survey"}}>农产品成本调查</button> · <button onClick={()=>{location.hash="tap"}}>体验碰卡直达</button> · 示例商品与小票仅供本机体验 <button onClick={()=>{if(confirm('将本机体验数据恢复为初始示例？'))store.demo!.reset()}}>重置示例</button></footer>}
   </main>
   {link&&<Modal title="手机感应农事卡" lock={busy} close={()=>open(null)}><LinkTicket store={store} t={link} close={()=>open(null)} lock={lock} done={linked}/></Modal>}
   {add&&<Register store={store} close={()=>register(false)} saved={t=>{register(false);change('');filter(filters[0]);select(ticketId(t));expand(true);say('购买记录已保存');void refresh()}}/>}
   {message&&<div className="is-toast" role="status">{message}</div>}
 </div>
}
function TicketDetail({t,buyer,demo,tap}:{t:Ticket;buyer:boolean;demo:boolean;tap:()=>void}){
 return <>
  <div className={'is-banner '+(t.linked?'ok':'')}><UserRound/>{t.linked?'已关联农户档案':'未关联农户档案'}{!buyer&&mayLink(t)&&<button className="is-primary" onClick={tap}><Nfc size={18}/>碰卡 / 扫码</button>}</div>
  <dl><dt>来源门店</dt><dd>{t.shopName}</dd><dt>原单号</dt><dd>{t.orderNo}</dd><dt>购买时间</dt><dd>{localTime(t.completedAt)}</dd>
  {t.status!=='completed'&&<><dt>单据状态</dt><dd>{t.status==='returned'?'全部退货':t.status==='voided'?'单据已作废':'部分退货'}</dd></>}
  </dl>
  {t.items.map(i=><article key={i.lineId}><Photo index={photoIndex(i.barcode,demo)}/><div><strong>{i.name}</strong><small>{i.spec||'规格未提供'} · {i.quantity}{i.unit} × {money(i.unitPriceFen)}</small><small>批次&emsp;{i.batch||'未提供'}</small>
   {i.returnedQuantity>0&&<small>已退 {i.returnedQuantity}{i.unit}&emsp;{money(i.returnedFen)}</small>}
   <details><summary>商品信息</summary><small>{i.maker||'厂家未提供'}<br/>{i.barcode||'条码未提供'}</small></details></div><b>{money(i.amountFen)}</b></article>)}
  {t.returnedFen!=null&&t.returnedFen>0&&<p>原单 {money(t.grossFen)}&emsp;退货 {money(t.returnedFen)}</p>}
  <div className="is-total">金额合计<strong>{money(t.netFen)}</strong></div>
  <p className="is-foot"><Info size={16}/>此凭据仅记录购买，不代表实际施用。{demo?'示例数据。':''}</p>
 </>
}
