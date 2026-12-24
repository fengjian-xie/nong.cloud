import {nfcTag} from './nfc'
import {photoIndex} from './model'
import {useEffect,useRef,useState} from 'react'
import {ArrowLeft,Boxes,ChevronRight,CircleCheck,Clock3,FileText,Nfc,ScanBarcode,ScanLine,SmartphoneNfc,Store,Wifi} from 'lucide-react'
import {contains,localTime,mayLink,money,ticketId,type SalesStore,type Ticket} from './model'
import {parseCard,type CardEntry} from './codes'
import {CameraScan,SearchBox} from './Reader'
import {Inventory,Register} from './Stock'
import {Photo} from './Parts'
import logo from './logo.svg?inline'
import card from '../brand/farm-card-front.svg?inline'
import './phone.css'
type Step='check'|'nfc'|'qr'|'binding'|'done'
export function LinkTicket({store,t,close,done,initial,clear,lock}:{store:SalesStore;t:Ticket;close:()=>void;done:()=>void;initial?:CardEntry;clear?:()=>void;lock?:(b:boolean)=>void}){
 const [step,goto]=useState<Step>('check'),[error,warn]=useState('')
 const scan=useRef<AbortController>(),busy=useRef(false)
 const key=useRef(crypto.randomUUID())
 function cancel(){scan.current?.abort();if(!busy.current)goto('check')}
 useEffect(()=>{
   const hidden=()=>{if(document.hidden)cancel()}
   document.addEventListener('visibilitychange',hidden)
   return()=>{document.removeEventListener('visibilitychange',hidden);scan.current?.abort()}
 },[])
 async function link(tag:string){
   if(busy.current)return
   if(initial&&Date.now()>=initial.until){clear?.();warn('读卡已超时，请重新碰卡或扫码。');return}
   busy.current=true;lock?.(true);scan.current?.abort();goto('binding');warn('')
   try{
    const result=await store.link(t,tag,key.current)
    if(!result.linked)throw Error('关联未确认，请先核对本单。')
    clear?.();goto('done')
   }catch(e){warn(e instanceof Error?e.message:'关联未完成，请核对小票。');goto('check')}
   finally{busy.current=false;lock?.(false)}
 }
 async function start(mode:'nfc'|'qr'){
   warn('');goto(mode)
   scan.current?.abort()
   const controller=scan.current=new AbortController()
   if(mode==='qr'||store.demo)return
   const timer=setTimeout(()=>{if(!controller.signal.aborted){cancel();warn('感应超时，请重新开始。')}},30000)
   try{
    const token=await nfcTag(controller.signal)
    if(!controller.signal.aborted)await link(token)
   }catch(e){if(!controller.signal.aborted){warn((e as Error).message);goto('check')}}
   finally{clearTimeout(timer);controller.abort()}
 }
 function qr(data?:string){
   if(scan.current?.signal.aborted)return
   if(!data){cancel();return}
   try{void link(parseCard(data))}catch(e){cancel();warn((e as Error).message)}
 }
 const scanning=step==='nfc'||step==='qr'
 const amount=money(t.netFen)
 return <div className="ph-link">
   {step==='check'?<>
    <div className="ph-ticket">
    <h3><FileText size={19}/>购买明细<small>{t.orderNo}</small></h3>
    {t.items.map(i=><div className="ph-line" key={i.lineId}><Photo index={photoIndex(i.barcode,!!store.demo)}/><div><strong>{i.name}</strong><small>{i.spec} · {money(i.unitPriceFen)}/{i.unit}</small><small>批次&emsp;{i.batch||'未提供'}{i.returnedQuantity?' · 已退 '+i.returnedQuantity+i.unit:''}</small></div><div><small>× {i.quantity}</small><b>{money(i.amountFen)}</b></div></div>)}
    <div className="ph-sum">合计（共 {t.items.length} 种）<b>{amount}</b></div></div>
    {mayLink(t)?<>
     <section className="ph-guide"><h3><SmartphoneNfc/> {initial?(initial.via==='nfc'?'已感应农事卡':'已读取卡背码'):'手机碰卡'}</h3><p>请先核对小票并征得持卡人同意</p><img src={card} alt="乡桥农事记录卡样式"/></section>
     {error&&<p role="alert" className="is-error">{error}</p>}
     <div className="ph-buttons">{initial?<button className="is-primary" onClick={()=>link(initial.token)}>已获同意，关联本单</button>:<>
       <button className="is-primary" onClick={()=>start('nfc')}><Nfc size={21}/>开始感应</button>
       <button className="is-secondary" onClick={()=>start('qr')}><ScanLine size={21}/>扫卡背码</button></>}</div></>:<button className="is-secondary" onClick={close}>返回记录</button>}
   </>:<section className="ph-scan">
    {step==='done'?<><CircleCheck size={66}/><h2>购买记录已关联</h2><p>本单已归入持卡主体的农资购买记录。</p></>:<><h2>{step==='binding'?'正在核验并关联':step==='qr'?'请对准农事卡背面二维码':'请将农事卡贴近手机背面'}</h2>
    <div className="ph-field">{step==='qr'?<ScanLine size={45}/>:<><Wifi size={52}/><b>NFC</b></>}<img src={card} alt="乡桥农事卡示意"/></div></>}
    <div className="ph-sum"><span>{t.items[0].name} 等{t.items.length}种<small>{t.orderNo}</small></span><b>{amount}</b></div>
    {scanning&&store.demo&&<button className="is-primary" onClick={()=>link('sample')}>{step==='qr'?'模拟扫描样卡':'模拟贴近样卡'}</button>}
    {step==='qr'&&!store.demo&&<CameraScan card done={qr}/>}
    {scanning&&<button className="is-secondary" onClick={cancel}>取消{step==='qr'?'扫码':'感应'}</button>}
    {step==='done'&&<button className="is-primary" onClick={done}>完成，返回列表</button>}
   </section>}
 </div>
}
export function StorePhone({store,back,initial,clear,onError,entryError}:{entryError?:string;store:SalesStore;back:()=>void;initial?:CardEntry;clear?:()=>void;onError?:(e:unknown)=>void}){
 const [tickets,set]=useState<Ticket[]>([]),[selected,choose]=useState<Ticket>(),[linked,switchList]=useState(false)
 const [add,register]=useState(false),[stock,inventory]=useState(false),[msg,say]=useState(''),[q,change]=useState(''),[version,reload]=useState(0),[locked,lock]=useState(false)
 const received=useRef<CardEntry>()
 useEffect(()=>{
  if(initial&&initial!==received.current){
    choose(undefined);switchList(false);change('');register(false);inventory(false);say('')
  }
 },[initial])
 useEffect(()=>{let stale=false,seq=0
  const load=async()=>{const id=++seq
   try{
     const rows=await store.tickets()
     if(stale||id!==seq)return
     set(rows)
     // Only pre-open a unique ticket at first arrival. Never link on page load or polling.
     if(initial&&initial!==received.current&&initial.until>Date.now()){
       received.current=initial
       const pending=rows.filter(mayLink)
       if(pending.length===1&&!selected)choose(pending[0])
     }
   }
   catch(e){if(!stale&&id===seq){set([]);say(e instanceof Error?e.message:'无法读取小票');onError?.(e)}}
  }
  void load();const tick=setInterval(()=>{if(!document.hidden&&!selected)void load()},20000)
  return()=>{stale=true;clearInterval(tick)}
 },[store,version,onError,selected,initial])
 function reset(){choose(undefined);inventory(false);change('');say('');reload(n=>n+1)}
 const need=tickets.filter(mayLink)
 const list=(linked?tickets.filter(t=>t.linked):need).filter(t=>contains([t.orderNo,...t.items.flatMap(i=>[i.name,i.batch,i.barcode])],q))
 const inside=!!selected||stock
 return <div className="is-app ph-app"><section className="ph-wrap">
  <header className="ph-bar">{inside?<><button aria-label="返回" disabled={locked} onClick={reset}><ArrowLeft/></button><h2>{stock?'商品库存':selected?.linked?'农资购买记录':'关联农事卡'}</h2><img src={logo} alt="乡桥农业"/></>:<>
   <img src={logo} alt="乡桥农业"/><b><Store size={19}/>{store.name}</b></>}</header>
  {store.demo&&<div className="ph-demo">本机体验 · 示例小票和模拟读卡</div>}
  {entryError&&<p role="alert" className="is-error">{entryError}</p>}
  {stock?<><Inventory store={store} say={say}/>{msg&&<p role="status">{msg}</p>}</>:selected?<LinkTicket store={store} t={selected} close={reset} done={reset} lock={lock} initial={initial} clear={clear}/>:<>
  <main className="ph-main">
   <div><h1>农资购货登记</h1><button className="is-link" onClick={back}>工作台</button></div>
   {initial&&<p className="ph-found" role="status">{initial.via==='nfc'?'已感应农事卡':'已读取卡背码'}，请选择对应小票。 <button className="is-link" onClick={clear}>取消关联</button></p>}
   <nav>{['待关联','已关联'].map((v,i)=><button key={v} aria-pressed={linked===!!i} onClick={()=>{switchList(!!i);change('')}}>{v}{!i&&<b>{need.length}</b>}</button>)}</nav>
   <SearchBox value={q} change={change} placeholder="查小票或商品"/>
   {msg&&<p className="is-error">{msg}</p>}
   <section>{list.map(t=><button className="ph-order" key={ticketId(t)} onClick={()=>choose(t)}>
    <Photo index={photoIndex(t.items[0].barcode,!!store.demo)}/>
    <div><strong>{t.items[0].name}{t.items.length>1?' 等'+t.items.length+'种':''}</strong><small><Clock3/>{localTime(t.completedAt).slice(5)}</small><small><FileText/>{t.orderNo}</small></div>
    <b>{money(t.netFen)}</b><ChevronRight size={18}/></button>)}
   {!list.length&&<div className="is-empty">{q?'未找到小票':linked?'暂无已关联记录':'暂无待关联小票'}</div>}
   </section>
  </main>
  <div className="ph-buttons"><button className="is-primary" onClick={()=>register(true)}><ScanBarcode/>扫码登记</button><button className="is-secondary" onClick={()=>inventory(true)}><Boxes size={19}/>商品库存</button></div>
  {add&&<Register store={store} close={()=>register(false)} saved={t=>{register(false);choose(t);switchList(false)}}/>}
  </>}
 </section></div>
}
