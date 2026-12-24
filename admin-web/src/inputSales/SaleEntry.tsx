import {photoIndex} from './model'
import {demoStorage} from './demoStorage'
import {useEffect,useRef,useState} from 'react'
import {ArrowRight,Check,LayoutGrid,List,Minus,Plus,Trash2} from 'lucide-react'
import {useProducts,useWrite} from './hooks'
import {Photo} from './Parts'
import {SearchBox} from './Reader'
import {parseBarcode} from './barcode'
import {buildTicket,contains,expired,fen,groups,money,type Product,type SalesStore,type Ticket} from './model'
import './entry.css'
export function SaleEntry({store,saved,inventory,active}:{store:SalesStore;saved:(t:Ticket)=>void;inventory:()=>void;active:boolean}){
 const {rows,issue,reload}=useProducts(store)
 const {busy,error,warn,run}=useWrite()
 const [cart,set]=useState<Record<string,number>>(()=>store.demo&&!demoStorage.getItem('xq-sold-example')?{'sample-0':1,'sample-2':2}:{} as Record<string,number>)
 const [prices,override]=useState<Record<string,string>>({})
 const [q,change]=useState(''),[category,choose]=useState('全部商品'),[compact,list]=useState(false)
 const [open,show]=useState(false)
 const retry=useRef<{signature:string;ticket:Ticket}>()
 useEffect(()=>{if(active)reload()},[active,reload])
 const lines=Object.keys(cart).flatMap(id=>{
   const p=rows.find(x=>x.id===id)
   return p&&cart[id]>0?[{product:{...p,price:prices[id]===undefined?p.price:prices[id]?Number(prices[id]):null},qty:cart[id]}]:[]
 })
 const n=lines.reduce((v,x)=>v+x.qty,0)
 const total=lines.some(l=>l.product.price==null)?null:lines.reduce((v,x)=>v+x.qty*fen(x.product.price!),0)
 function adjust(p:Product,amount:number){
   warn('')
   if(amount>p.stock||amount>1e6||amount<0||!Number.isInteger(amount))return warn('请核对库存与件数。')
   if(!cart[p.id]&&lines.length>=100)return warn('每张凭据最多登记 100 种商品批次。')
   set(c=>({...c,[p.id]:amount}))
 }
 function scan(raw:string){
  if(busy)return
  try{
   const {barcode,batch,expiresOn}=parseBarcode(raw)
   const matches=rows.filter(p=>p.barcode===barcode&&p.stock&&!expired(p)&&(!batch||p.batch===batch)&&(!expiresOn||p.expiresOn===expiresOn))
   choose('全部商品')
   if(matches.length!==1){change(barcode);warn(matches.length?'有多个批次，请选择实际批号。':'未找到可登记批次，请到商品库存核对。');return}
   const p=matches[0];adjust(p,(cart[p.id]||0)+1);change('')
  }catch(e){warn((e as Error).message)}
 }
 function save(){
   if(!n||lines.some(l=>l.qty>l.product.stock||expired(l.product)))return warn('请核实库存与效期。')
   if(lines.some(({product:p})=>p.price!=null&&(!Number.isFinite(p.price)||p.price<=0||p.price>1e6||fen(p.price)/100!==p.price)))return warn('请输入有效单价，最多两位小数。')
   if(total!=null&&total>1e12)return warn('金额超出范围。')
   const signature=JSON.stringify(lines)
   if(retry.current?.signature!==signature)retry.current={signature,ticket:buildTicket(lines,store.name)}
   const t=retry.current.ticket
   void run(t,async key=>{
    const savedTicket=await store.record(t,key)
    retry.current=undefined;set({});override({});show(false)
    if(store.demo)demoStorage.setItem('xq-sold-example','1')
    saved(savedTicket)
   })
 }
 const filtered=rows.filter(p=>(category==='全部商品'||p.category===category)&&contains([p.name,p.maker,p.barcode,p.batch,p.spec],q))
 return <div className={'se-desk '+(open?'se-open':'')}>
 <section className="se-catalog">
   <div className="se-top"><h1>销售登记</h1><SearchBox value={q} change={v=>{change(v);warn('')}} submit={scan}/></div>
   <div className="se-options">{['全部商品',...groups].map(g=><button key={g} aria-pressed={category===g} onClick={()=>{choose(g);change('');warn('')}}>{g}</button>)}<div>
   <button aria-label="卡片视图" aria-pressed={!compact} onClick={()=>list(false)}><LayoutGrid size={19}/></button><button aria-label="列表视图" aria-pressed={compact} onClick={()=>list(true)}><List size={20}/></button></div></div>
   {(issue||error)&&<p role="alert" className="is-error">{issue||error}</p>}
   <div className={'se-items '+(compact?'se-list':'')}>
   {filtered.map(p=><button key={p.id} disabled={expired(p)||!p.stock||busy} className="se-product" onClick={()=>{adjust(p,(cart[p.id]||0)+1);change('')}}>
     <Photo index={photoIndex(p.barcode,!!store.demo)}/>
     <span><strong>{p.name}</strong><small>{p.spec}/{p.unit}&emsp;库存 {p.stock}{p.unit}</small>
     {(!store.demo||compact||filtered.some(x=>x.barcode===p.barcode&&x.id!==p.id))&&<small>批号 {p.batch}</small>}</span>
     <b>{expired(p)?'已过期':money(p.price==null?null:fen(p.price))}<i>{cart[p.id]?<><Check size={14}/>{cart[p.id]}</>:<Plus size={20}/>}</i></b>
   </button>)}</div>
   {!filtered.length&&<div className="is-empty">暂无匹配的商品批次<button className="is-secondary" onClick={inventory}>前往扫码入库</button></div>}
 </section>
 <section className="se-order">
   <div className="se-top"><h2>当前销售单 <span>{lines.length}</span></h2><button disabled={!n||busy} onClick={()=>{if(confirm('清空当前未保存的商品？')){set({});override({});warn('')}}}><Trash2 size={17}/>清空</button></div>
   <div className="se-order-lines">{lines.map(({product:p,qty})=><div className="se-line" key={p.id}>
     <Photo index={photoIndex(p.barcode,!!store.demo)}/><div><strong>{p.name}</strong><small>{p.spec}/{p.unit} · {p.batch}</small>
     <label>单价 ¥ <input type="number" disabled={busy} aria-label={p.name+'单价'} step=".01" min=".01" value={prices[p.id]??p.price??''} placeholder="未提供" onChange={e=>override({...prices,[p.id]:e.target.value})}/></label>
     <div className="se-step"><button aria-label={'减少'+p.name} disabled={busy} onClick={()=>adjust(p,qty-1)}><Minus size={18}/></button><input aria-label={p.name+'数量'} disabled={busy} type="number" min={1} max={p.stock} value={qty} onChange={e=>{if(e.target.value)adjust(p,Number(e.target.value))}}/><button aria-label={'增加'+p.name} disabled={busy||qty>=p.stock} onClick={()=>adjust(p,qty+1)}><Plus size={18}/></button></div></div>
     <b>{money(p.price==null?null:qty*fen(p.price))}</b>
   </div>)}
   {!n&&<div className="is-empty">扫描条码或点选左侧商品</div>}</div>
   <p>仅补登未同步的购买凭据，不收款、不重复扣库存。</p>
   <div className="se-tally"><span>{n} 件</span>合计 <b>{money(total)}</b></div>
   <button className="is-primary" onClick={save} disabled={busy||!n}>保存购买记录 <ArrowRight size={21}/></button>
   <button className="se-back" onClick={()=>show(false)}>继续选商品</button>
   {open&&error&&<p role="alert">{error}</p>}
 </section>
 <button className="se-mobile is-primary" onClick={()=>show(true)}>查看本单 · {n}件&emsp;{money(total)} <ArrowRight size={19}/></button>
 </div>
}
