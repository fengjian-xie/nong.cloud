import {photoIndex} from './model'
import {useProducts,useWrite} from './hooks'
import {useCallback,useEffect,useRef,useState} from 'react'
import {Plus,Minus,ScanBarcode,Upload} from 'lucide-react'
import {buildTicket,contains,expired,fen,fresh,groups,localDay,money,stockIssue,type Product,type SalesStore,type StockEntry,type Ticket} from './model'
import {Photo,Modal} from './Parts'
import {SearchBox} from './Reader'
import {csvHead,parseBarcode,parseCsv,type Profile} from './barcode'

function Goods({p,demo}:{p:Product;demo:boolean}){
 return <span className="is-goods"><Photo index={photoIndex(p.barcode,demo)}/><span><strong>{p.name}&emsp;{p.spec}</strong><small>{p.barcode} · {p.batch}</small></span></span>
}
export function Inventory({store,say}:{store:SalesStore;say:(s:string)=>void}){
 const {rows,issue,reload}=useProducts(store)
 const [q,change]=useState(''),[mode,show]=useState(''),[initial,start]=useState('')
 const list=rows.filter(p=>contains([p.name,p.barcode,p.batch,p.maker,p.category],q))
 function scan(v=''){start(v);show('扫码入库')}
 function done(msg:string){change('');reload();show('');say(msg)}
 return <div className="is-paper">
   <div className="is-tools"><SearchBox value={q} change={change} submit={scan} placeholder="查名称、批次或扫条码入库"/>
   <button className="is-secondary" onClick={()=>show('导入商品档案')}><Upload size={17}/>导入档案</button>
   <button className="is-primary" onClick={()=>scan()}><ScanBarcode size={19}/>扫码入库</button></div>
   {issue&&<p role="alert">{issue}</p>}
   <div className="is-stock is-th"><span>商品 / 条码与批次</span><span>生产厂家</span><span>有效期</span><span>单价</span><span>库存</span></div>
   {list.map(p=><div key={p.id} className="is-stock"><Goods p={p} demo={!!store.demo}/><span>{p.maker}</span><span>{p.expiresOn||'未提供'}{expired(p)?' · 已过期':''}</span><span>{money(p.price==null?null:fen(p.price))}</span><b>{p.stock} {p.unit}</b></div>)}
   {!list.length&&<div className="is-empty">没有匹配商品，可扫码入库。</div>}
   {mode&&<Entry store={store} mode={mode} initial={initial} close={()=>show('')} done={done}/>}
 </div>
}
function Entry({store,initial,mode,close,done}:{store:SalesStore;initial:string;mode:string;close:()=>void;done:(msg:string)=>void}){
 const [draft,edit]=useState(fresh),[hint,say]=useState(''),[code,change]=useState(''),[profiles,imported]=useState<Profile[]>([])
 const {busy,error,warn,run}=useWrite()
 const scanned=useRef(''),count=useRef(0),[pending,wait]=useState(false)
 const scan=useCallback(async(text:string)=>{
   if(busy)return
   warn('')
   let started=false
   try{
     const item=parseBarcode(text)
     if(scanned.current){
       if(item.barcode!==scanned.current||item.batch&&draft.batch!==item.batch||item.expiresOn&&draft.expiresOn!==item.expiresOn)throw Error('另一条码或批次，请先保存本次入库。')
       count.current++;edit(p=>({...p,stock:p.stock+1}));change('');return
     }
     started=true;wait(true);change('');scanned.current=item.barcode;count.current=1
     const found=await store.lookup(item.barcode)
     edit({...fresh(),...found.product,...item,stock:count.current})
     say(found.found?'已带出商品档案，请核对本批次。':'新条码，首次补齐资料后可自动识别。')
   }catch(e){if(started)scanned.current='';warn((e as Error).message)}
   finally{if(started)wait(false)}
 },[busy,draft.batch,draft.expiresOn,store,warn])
 const first=useRef(false)
 useEffect(()=>{if(initial&&!first.current){first.current=true;void scan(initial)}},[initial,scan])
 const bulk=mode==='导入商品档案'
 function patch(values:Partial<StockEntry>){edit(p=>({...p,...values}))}
 function submit(){
   if(code.trim()){void scan(code);return}
   const issue=stockIssue(draft);if(issue)return warn(issue)
   void run(draft,async key=>{const p=await store.receive(draft,key);done(p.name+' 已入库 '+draft.stock+p.unit)})
 }
 return <Modal title={mode} lock={busy} close={close}><div className="is-form">
  {bulk?<><p>上传供应商的 UTF-8 CSV 表，条码列用文本格式。只更新商品资料，库存不变。</p>
   <a download="乡桥商品档案模板.csv" href={'data:text/csv;charset=utf-8,'+encodeURIComponent('\uFEFF'+csvHead+'\r\n')}>下载空白模板</a>
   <input aria-label="选择商品档案" type="file" accept=".csv" disabled={busy} onChange={async e=>{const f=e.target.files?.[0];imported([]);warn('');if(!f)return
    try{if(f.size>1000000)throw Error('请拆分文件，每次最多 500 行、1 MB。');imported(parseCsv(await f.text()))}catch(e){warn((e as Error).message)}}}/>
    {profiles.length>0&&<p>共 {profiles.length} 条，首条为 {profiles[0].name}&emsp;{profiles[0].barcode}</p>}
    <button className="is-primary" disabled={busy||!profiles.length} onClick={()=>run(profiles,async key=>done('已导入 '+(await store.importList(profiles,key)).count+' 条商品档案'))}>确认导入</button></>:<>
    <SearchBox placeholder="扫码或输入条码后按回车" value={code} change={change} submit={v=>void scan(v)} auto/>
    {store.demo&&!draft.barcode&&<button className="is-link" onClick={()=>scan('6900000000001')}>试扫示例商品 · 复合肥</button>}
    <p>{pending?'查询中…':hint||'扫码枪回车自动查档，再扫同码增加一件。'}</p>
    {draft.barcode&&<fieldset disabled={busy||pending} className="is-fields">
      <label>商品条码<input readOnly value={draft.barcode}/></label>
      <label>分类<select value={draft.category} onChange={e=>patch({category:e.target.value})}>{groups.map(g=><option key={g}>{g}</option>)}</select></label>
      {([['name','商品名称',80],['maker','生产厂家',100],['spec','规格',60],['unit','单位',12],['batch','本批批号',60]] as const).map(([key,label,len])=><label key={key}>{label}<input required maxLength={len} value={draft[key]} onChange={e=>patch({[key]:e.target.value})}/></label>)}
      <label>有效期（选填）<input type="date" min={localDay()} value={draft.expiresOn||''} onChange={e=>patch({expiresOn:e.target.value||null})}/></label>
      <label>单价（元）<input type="number" min=".01" step=".01" value={draft.price??''} onChange={e=>patch({price:e.target.value?Number(e.target.value):null})}/></label>
      <label>入库数量<input type="number" min={1} step={1} value={draft.stock||''} onChange={e=>patch({stock:Number(e.target.value)})}/></label>
    </fieldset>}
    <button disabled={busy||pending||!draft.barcode&&!code} className="is-primary" onClick={submit}>{code||!draft.barcode?'识别条码':'确认入库'}</button>
   </>}
   {error&&<p className="is-error" role="alert">{error}</p>}
 </div></Modal>
}
export function Register({store,close,saved}:{store:SalesStore;close:()=>void;saved:(t:Ticket)=>void}){
 const {rows,issue}=useProducts(store),[q,change]=useState(''),[cart,edit]=useState<Record<string,number>>({})
 const {error,warn,busy,run}=useWrite()
 const draft=useRef<{data:string;ticket:Ticket}>()
 const list=rows.filter(p=>!expired(p)&&contains([p.name,p.barcode,p.batch],q))
 const lines=rows.filter(p=>cart[p.id]>0).map(product=>({product,qty:cart[product.id]}))
 function adjust(p:Product,n:number){
   if(n>1000000)return warn('请核对数量。')
   edit(c=>({...c,[p.id]:Math.max(0,n)}));change('');warn('')
 }
 function scan(raw:string){
   try{
     const {barcode,batch,expiresOn}=parseBarcode(raw),matches=rows.filter(p=>p.barcode===barcode&&!expired(p)&&(!batch||p.batch===batch)&&(!expiresOn||p.expiresOn===expiresOn))
     if(matches.length!==1){change(barcode);warn(matches.length?'请选择实际批次。':'未找到在有效期内的商品。');return}
     const p=matches[0];adjust(p,(cart[p.id]||0)+1)
   }catch(e){warn((e as Error).message)}
 }
 function save(){
   const data=JSON.stringify(lines)
   if(draft.current?.data!==data)draft.current={data,ticket:buildTicket(lines,store.name)}
   const {ticket}=draft.current
   void run(ticket,async key=>{saved(await store.record(ticket,key))})
 }
 return <Modal title="扫码登记购买记录" lock={busy} close={close}><div className="is-form">
   <p>仅补登没有同步小票的购买。保存凭据，不重复扣库存。</p>
   <SearchBox value={q} change={change} submit={scan} auto/>
   {(issue||error)&&<p role="alert" className="is-error">{issue||error}</p>}
   <div className="is-picker">{list.map(p=><button key={p.id} disabled={busy} onClick={()=>adjust(p,(cart[p.id]||0)+1)}><Goods p={p} demo={!!store.demo}/>{money(p.price==null?null:fen(p.price))}<Plus size={18}/></button>)}</div>
   {lines.map(({product:p,qty})=><div className="is-qty" key={p.id}><strong>{p.name} · {p.batch}</strong><button aria-label="减少数量" disabled={busy} onClick={()=>adjust(p,qty-1)}><Minus size={16}/></button>{qty}{p.unit}<button aria-label="增加数量" disabled={busy} onClick={()=>adjust(p,qty+1)}><Plus size={16}/></button></div>)}
   <button className="is-primary" onClick={save} disabled={busy||!lines.length}>保存购买记录&emsp;{money(lines.some(l=>l.product.price==null)?null:lines.reduce((n,l)=>n+fen(l.product.price!)*l.qty,0))}</button>
 </div></Modal>
}
