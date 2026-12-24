import {useEffect,useRef,useState,type FormEvent} from 'react'
import { ArrowLeft,ArrowRight,ArrowUpRight,Plus,RefreshCw,Search,X } from 'lucide-react'
import {connectedMode,writeKey,type Page} from '../connected/client'
import {deliveryScope,type DeliveryScope} from './delivery'
import {catalogue} from './catalogue'
import {listings,publish,withdraw,listingKey,type Kind,type Listing,type ListingDraft} from './supply'
import './field.css'
import './catalogue.css'

const kindLabel={supply:'供应',demand:'求购'}
const stateLabel={active:'展示中',expired:'已到期',withdrawn:'已下架'}
const errorText=(e:unknown)=>e instanceof Error?e.message:'操作失败，请重试。'
type Props={identity?:string;role?:string;deliver:(batches:boolean)=>void}
function Editor({scope,row,close,saved}:{scope:DeliveryScope;row?:Listing;close:()=>void;saved:()=>void}){
  const ref=useRef<HTMLDialogElement>(null),pending=useRef<{fingerprint:string;key:string}>()
  const [busy,wait]=useState(false),[error,report]=useState('')
  const kind=scope.canBuy?'demand':'supply'
  const title=row?'下架信息':'发布'+kindLabel[kind]
  useEffect(()=>{
    const el=ref.current!
    if(el.showModal)el.showModal()
    else el.setAttribute('open','')
    return ()=>el.close?.()
  },[])
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    if(busy)return
    const form=new FormData(e.currentTarget)
    const text=(name:string)=>String(form.get(name)||'').trim()
    const fingerprint=JSON.stringify(Array.from(form.entries()))
    if(fingerprint!==pending.current?.fingerprint)pending.current={fingerprint,key:writeKey()}
    try{
      wait(true);report('')
      if(row)await withdraw(scope,row,pending.current.key)
      else {
        const body:ListingDraft={
          kind,product:text('product'),grade:text('grade'),quantityKg:Number(text('kg')),
          unitPriceFenKg:text('price')?Math.round(Number(text('price'))*100):null,
          expiresAt:new Date(text('expires')).toISOString(),contact:text('contact')||null,
        }
        await publish(scope,body,pending.current.key)
      }
      if(ref.current?.isConnected)saved()
    }catch(e){report(errorText(e))}finally{wait(false)}
  }
  const local=(time:number)=>{const date=new Date(time);return new Date(time-date.getTimezoneOffset()*60000).toISOString().slice(0,16)}
  return <dialog ref={ref} aria-label={title} className="fv-dialog" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <form onSubmit={submit} autoComplete="off">
      <div className="fv-between"><h2>{title}</h2><button type="button" className="fv-link" disabled={busy} aria-label="关闭窗口" onClick={close}><X size={20}/></button></div>
      {row?<p>下架“{row.product} · {row.grade}”并隐藏联系方式，已有采购和交付记录保留。</p>:<fieldset disabled={busy} className="fv-fields">
        <div className="fv-pair">
          <label>农产品名称<input name="product" required maxLength={40} placeholder="如巨峰葡萄"/></label>
          <label>等级与规格<input name="grade" required maxLength={40} placeholder="如一级果，每箱 5 千克"/></label>
          <label>数量（千克）<input name="kg" type="number" required min=".001" max="1000000" step=".001"/></label>
          <label>单价（元/千克，选填）<input name="price" type="number" min=".01" max="100000" step=".01" placeholder="留空表示面议"/></label>
        </div>
        <label>有效期至（最长 90 天）<input type="datetime-local" name="expires" required defaultValue={local(Date.now()+7*86400000)} max={local(Date.now()+90*86400000)}/></label>
        <label>联系方式（选填）<input name="contact" maxLength={80} autoComplete="off" placeholder="电话、微信号或邮箱"/></label>
        <p>仅本中心有供销权限的人可见，到期或下架后隐藏。请勿在品名和规格中填写个人信息。{!scope.identity&&'演示时请勿填写真实联系方式。'}</p>
      </fieldset>}
      {error&&<p className="fv-error" role="alert">{error}</p>}
      <div className="fv-controls"><button disabled={busy} type="button" onClick={close}>取消</button><button className="fv-primary" disabled={busy}>{row?'确认下架':'确认发布'}</button></div>
    </form>
  </dialog>
}
function Board({scope,deliver}:{scope:DeliveryScope;deliver:Props['deliver']}){
  const [filter,change]=useState<Kind|'all'|'mine'>('all')
  const [data,show]=useState<Page<Listing>>(),[page,go]=useState(1)
  const [error,report]=useState(''),[notice,tell]=useState(''),[epoch,refresh]=useState(0)
  const [editor,edit]=useState<{row?:Listing}>(),[query,search]=useState('')
  const mayPost=scope.canPublish||scope.canBuy
  useEffect(()=>{
    const ctrl=new AbortController()
    show(undefined);report('')
    listings(scope,filter,page,ctrl.signal).then(v=>{if(!ctrl.signal.aborted)show(v)}).catch(e=>{if(!ctrl.signal.aborted)report(errorText(e))})
    return ()=>ctrl.abort()
  },[scope,filter,page,epoch])
  useEffect(()=>{
    const changed=(e:StorageEvent)=>{if(!scope.identity&&(!e.key||e.key===listingKey))refresh(n=>n+1)}
    const visible=()=>{if(!document.hidden)refresh(n=>n+1)}
    window.addEventListener('storage',changed);document.addEventListener('visibilitychange',visible)
    const next=data?.items.map(r=>Date.parse(r.expiresAt)-Date.now()).filter(ms=>ms>0).sort((a,b)=>a-b)[0]
    const timer=next?window.setTimeout(()=>refresh(n=>n+1),Math.min(2147483647,next+100)):undefined
    return ()=>{window.removeEventListener('storage',changed);document.removeEventListener('visibilitychange',visible);window.clearTimeout(timer)}
  },[data,scope.identity])
  const shown=data?.items.filter(row=>(row.product+' '+row.grade).includes(query.trim()))
  return <>
    <div className="fv-top">
      <div><span className="fv-kicker">{scope.identity?'本中心':'本机演示'} / 农产品供应链</span><h1>{catalogue.supply.name}</h1></div>
      <div className="fv-controls">
        <button aria-label="刷新供销信息" onClick={()=>refresh(n=>n+1)}><RefreshCw size={16}/></button>
        {mayPost&&<button className="fv-primary" onClick={()=>edit({})}><Plus size={16}/>{scope.canBuy?'发布求购':'发布供应'}</button>}
      </div>
    </div>
    <div className="sv-handoff"><div><strong>产地交付</strong><small>供销信息不锁库存。确认合作后，按采收批次办理交接。</small></div>
      <div className="fv-controls"><button onClick={()=>deliver(true)}>{scope.canBuy?'选批采购':'采收批次'}</button><button onClick={()=>deliver(false)}>交付与对账 <ArrowUpRight size={15}/></button></div>
    </div>
    <div className="fv-toolbar">
      <div className="fv-tabs">{(['all','supply','demand','mine'] as const).filter(t=>t!=='mine'||mayPost).map(t=>
        <button key={t} aria-pressed={filter===t} onClick={()=>{change(t);go(1);search('');tell('')}}>{t==='mine'?'我发布的':t==='all'?'全部':kindLabel[t]}</button>)}</div>
      <label className="fv-search"><Search size={16}/><input placeholder="筛选本页品名或规格" aria-label="筛选供销信息" value={query} onChange={e=>search(e.target.value)}/></label>
    </div>
    {notice&&<p role="status" className="fv-notice">{notice}</p>}
    {error&&<p className="fv-error" role="alert">{error}</p>}
    {shown?<section className="sv-market" aria-label="供销信息">
      {shown.map(row=>{
        const state=row.status==='active'&&Date.parse(row.expiresAt)<=Date.now()?'expired':row.status
        return <article key={row.id}>
          <div className="fv-between"><span className={'fv-tag '+(row.kind==='supply'?'fv-assigned':'fv-pending')}>{kindLabel[row.kind]}</span>
            <small>{row.mine?'我发布的 · ':''}{stateLabel[state]}</small></div>
          <h2>{row.product}</h2><p>{row.grade}</p>
          <div className="sv-price"><strong>{row.quantityKg.toLocaleString('zh-CN')} 千克</strong><span>{row.unitPriceFenKg==null?'面议':'¥'+(row.unitPriceFenKg/100).toFixed(2)+' / 千克'}</span></div>
          {state==='active'&&<p>联系方式 {row.contact||'未公开'}</p>}
          <div className="fv-between"><small>有效至 {new Date(row.expiresAt).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}).slice(0,16)}（北京）</small>
            {state==='active'&&row.availableActions.includes('withdraw')&&<button className="fv-link" onClick={()=>edit({row})}>下架</button>}</div>
        </article>
      })}
      {!shown.length&&<p>暂无符合条件的信息。</p>}
    </section>:!error&&<p role="status">正在读取供销信息…</p>}
    {data&&(data.hasNext||page>1)&&<div className="fv-between fv-pagination">
      <button aria-label="上一页" disabled={page===1} onClick={()=>go(page-1)}><ArrowLeft size={15}/></button>第 {page} 页 · 共 {data.total} 条<button aria-label="下一页" disabled={!data.hasNext} onClick={()=>go(page+1)}><ArrowRight size={15}/></button>
    </div>}
    {editor&&<Editor scope={scope} row={editor.row} close={()=>edit(undefined)} saved={()=>{
      if(!editor.row){go(1);change('mine');search('')}
      tell(editor.row?'已下架，联系方式已隐藏。':'已发布到本中心。');edit(undefined);refresh(n=>n+1)
    }}/>}
  </>
}
function Access({role,identity,deliver}:Props){
  const [scope,set]=useState<DeliveryScope>(),[error,report]=useState('')
  useEffect(()=>{
    const ctrl=new AbortController()
    deliveryScope(role,identity,ctrl.signal).then(s=>{if(!ctrl.signal.aborted)set(s)}).catch(e=>{if(!ctrl.signal.aborted)report(errorText(e))})
    return ()=>ctrl.abort()
  },[role,identity])
  return <div className="fv-desk sv-page">{scope?<Board scope={scope} deliver={deliver}/>:error?<p role="alert">{error} {connectedMode&&<a href="/?view=supply">登录工作台</a>}</p>:<p>正在核对供销权限…</p>}</div>
}
export function SupplyBoard(props:Props){return <Access key={JSON.stringify([props.role,props.identity])} {...props}/>}
