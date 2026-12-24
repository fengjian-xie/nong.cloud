import {useEffect, useRef, useState} from 'react'
import {ArrowLeft, ArrowRight, Box, Check, ChevronRight, ClipboardList, History, MapPin, Plus, RefreshCw, Search, Truck} from 'lucide-react'
import {connectedMode, type Page} from '../connected/client'
import {bookKey,deliveryScope,listBatches,listDeliveries,states,verbs,type Batch,type Delivery,type DeliveryScope,type DeliveryAction,type Status} from './delivery'
import {Reconcile} from './Reconcile'
import {DeliveryForm,type Intent} from './DeliveryForm'
import './field.css'
import './delivery.css'

const money=(fen:number|null)=>fen==null?'暂无报价':'¥'+(fen/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
const date=(value:string)=>new Date(value).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}).slice(0,16)
const rank=(row:Delivery)=>row.availableActions.some(a=>a!=='cancel')?0:row.status==='disputed'?1:row.status==='accepted'||row.status==='cancelled'?3:2
const tone=(state:Status)=>'fv-tag '+(state==='disputed'?'fv-blocked':state==='accepted'?'fv-assigned':state==='cancelled'?'':'fv-pending')
const handover=(name:string)=>verbs[name as DeliveryAction]||name
const shortId=(id:string)=>id.length>16?'…'+id.slice(-10):id
type Props={identity?:string;role?:string;initialBatches?:boolean;initialStatus?:string|null}

function OrderDetail({row,scope,open,settled}:{settled?:()=>void;row:Delivery;scope:DeliveryScope;open:(intent:Intent)=>void}){
  const step=['reserved','seller_confirmed','dispatched','accepted'].indexOf(row.status)
  const progress=row.status==='disputed'?3:step
  const actions=scope.role==='admin'?[]:row.availableActions
  return <>
    <div className="fv-between"><h2>{row.product} · {row.grade}</h2><span className={tone(row.status)}>{states[row.status]}</span></div>
    <p className="dl-route">{row.sellerName} <ArrowRight size={14}/> {row.buyerName}</p>
    <div className="dl-sum"><span><small>订单数量</small><strong>{row.quantityKg} 千克</strong></span><span><small>每千克</small><strong>{money(row.unitPriceFenKg)}</strong></span><span><small>订单货款</small><strong>{money(row.amountFen)}</strong></span></div>
    {progress>=0&&<ol className="dl-progress">{['已下单','已备货','已发货',row.status==='disputed'?'异常':'签收'].map((label,n)=><li key={n} className={n<=progress?'done':''}><i/>{n<=progress?label:label.replace('已','')}</li>)}</ol>}
    {actions.length>0&&<div className="fv-controls">{actions.map((action,i)=><button key={action} className={!i&&action!=='cancel'?'fv-primary':''} onClick={()=>open({action,order:row})}>{verbs[action]}</button>)}</div>}
    {row.status==='disputed'&&<p className="fv-error">实收与交付情况待核对。库存仍锁定，请双方保留凭据并联系中心。</p>}
    <dl className="dl-meta">
      <div><dt><MapPin size={15}/>来源地块</dt><dd>{row.plotName}</dd></div>
      <div><dt><Box size={15}/>分级包装</dt><dd>{row.packingSpec?row.packingSpec+' · '+row.packageCount+' 件':'未登记'}</dd></div>
      <div><dt><Truck size={15}/>承运信息</dt><dd>{row.carrier?row.carrier+' · '+row.trackingNo:'未登记'}</dd></div>
      <div><dt><Check size={15}/>实收数量</dt><dd>{row.receivedKg==null?'未登记':row.receivedKg+' 千克'}</dd></div>
    </dl>
    <Reconcile settled={settled} key={row.id+':'+row.version} order={row} identity={scope.identity} role={scope.role}/>
    <details className="fv-history" open={row.history.length>0}>
      <summary><History size={16}/>交接记录 · {row.history.length} 条 <span>版本 {row.version}</span></summary>
      <ol>{[...row.history].reverse().map((h,i)=><li key={i}><time>{date(h.createdAt)} · {handover(h.action)}</time>{h.note}</li>)}</ol>
      <small>下单时间 {date(row.createdAt)}（北京）<br/>交付单 {row.id}<br/>批次 {row.batchId}</small>
    </details>
  </>
}

function BatchDetail({row,scope,buy}:{row:Batch;scope:DeliveryScope;buy:()=>void}){
  return <>
    <div className="fv-between"><h2>{row.product} · {row.grade}</h2><span className="fv-tag">{row.availableKg>0?'可采购':'暂无余量'}</span></div>
    <p className="dl-route">{row.sellerName} · {row.plotName}</p>
    <div className="dl-sum"><span><small>可订数量</small><strong>{row.availableKg} 千克</strong></span><span><small>每千克</small><strong>{money(row.unitPriceFenKg)}</strong></span></div>
    {scope.canBuy&&<button className="fv-primary" disabled={!row.unitPriceFenKg||row.availableKg<=0} onClick={buy}>采购此批次 <ArrowRight size={15}/></button>}
    <dl className="dl-meta">
      <div><dt>采收总量</dt><dd>{row.quantityKg} 千克</dd></div>
      <div><dt>已锁定</dt><dd>{row.reservedKg} 千克</dd></div>
      <div><dt>已签收</dt><dd>{row.soldKg} 千克</dd></div>
      <div><dt>登记时间</dt><dd>{date(row.createdAt)}（北京）</dd></div>
      <div><dt>批次编号</dt><dd>{row.id}</dd></div>
    </dl>
  </>
}

function Desk({scope,initialBatches=false,initialStatus}:{scope:DeliveryScope;initialBatches?:boolean;initialStatus?:string|null}){
  const [batches,showBatches]=useState(initialBatches)
  const [page,setPage]=useState(1)
  const [data,setData]=useState<Page<Delivery>|Page<Batch>>()
  const canCheck=!!scope.identity&&scope.role!=='buyer'
  const [filter,setFilter]=useState(!initialBatches&&initialStatus&&(Object.hasOwn(states,initialStatus)||initialStatus==='outstanding'&&canCheck)?initialStatus:'all')
  const [query,find]=useState('')
  const [selected,select]=useState('')
  const [intent,open]=useState<Intent>()
  const [epoch,reload]=useState(0)
  const [error,report]=useState('')
  const [notice,tell]=useState('')
  const list=useRef<HTMLDivElement>(null),detail=useRef<HTMLElement>(null)
  useEffect(()=>{
    const ctrl=new AbortController()
    setData(undefined);report('')
    const load=async()=>{
      if(batches)return listBatches(scope,page,ctrl.signal)
      if(filter==='all'||filter==='outstanding')return listDeliveries(scope,page,ctrl.signal,filter==='outstanding')
      const orders:Delivery[]=[]
      for(let n=1;;n++){
        const result=await listDeliveries(scope,n,ctrl.signal)
        if(ctrl.signal.aborted||result.page!==n||result.hasNext&&!result.items.length)throw new Error('读取交付记录失败')
        orders.push(...result.items.filter(order=>order.status===filter))
        if(!result.hasNext)break
      }
      return {items:orders.slice((page-1)*20,page*20),total:orders.length,size:20,page,hasNext:page*20<orders.length}
    }
    load().then(result=>{if(!ctrl.signal.aborted)setData(result)})
      .catch(e=>{if(!ctrl.signal.aborted)report(e.message)})
    return ()=>ctrl.abort()
  },[batches,scope,page,epoch,filter])
  useEffect(()=>{
    function changed(e:StorageEvent){if(!scope.identity&&(!e.key||e.key===bookKey)&&!intent)reload(n=>n+1)}
    function visible(){if(!document.hidden&&!intent)reload(n=>n+1)}
    window.addEventListener('storage',changed);document.addEventListener('visibilitychange',visible)
    return ()=>{window.removeEventListener('storage',changed);document.removeEventListener('visibilitychange',visible)}
  },[scope.identity,intent])
  const rows=(data?.items||[]).filter(row=>{
    if(filter!=='all'&&filter!=='outstanding'&&('status' in row?row.status!==filter:row.availableKg<=0))return false
    return [row.id,row.plotName,row.sellerName,row.product,row.grade,...('status' in row?[row.trackingNo,row.buyerName,row.batchId]:[])].some(x=>x?.toLowerCase().includes(query.trim().toLowerCase()))
  }).sort((a,b)=>'status' in a&&'status' in b?rank(a)-rank(b):0)
  const current=rows.find(row=>row.id===selected)||rows[0]
  function tab(show:boolean){
    showBatches(show);setPage(1);select('');find('');setFilter('all');tell('')
  }
  function saved(id:string){
    if(intent?.action==='harvest'||intent?.action==='buy')tab(intent.action==='harvest')
    else setFilter('all')
    tell(intent?.action==='harvest'?'采收批次已登记。':intent?.action==='buy'?'采购已登记，库存已锁定。':'交付单已更新。')
    open(undefined);select(id);reload(n=>n+1)
  }
  return <>
    <div className="fv-top">
      <div><span className="fv-kicker">{scope.identity?'本中心':'本机演示'} / {scope.role==='admin'?'交付监管':scope.canBuy?'采购方':'供货方'}</span><h1>产地交付</h1></div>
      <div className="fv-controls">
        <button aria-label="刷新交付台账" onClick={()=>{tell('');reload(n=>n+1)}}><RefreshCw size={16}/></button>
        {scope.canPublish&&<button className="fv-primary" onClick={()=>open({action:'harvest'})}><Plus size={16}/>登记采收批次</button>}
        {scope.canBuy&&!batches&&<button className="fv-primary" onClick={()=>tab(true)}>选批采购 <ArrowRight size={16}/></button>}
      </div>
    </div>
    <div className="fv-toolbar">
      <div className="fv-tabs" role="group" aria-label="交付台账">
        <button aria-pressed={!batches} onClick={()=>tab(false)}><ClipboardList size={15}/>交付单</button>
        <button aria-pressed={batches} onClick={()=>tab(true)}><Box size={15}/>采收批次</button>
      </div>
      <label className="fv-search"><Search size={16}/><input aria-label="筛选交付" placeholder={batches?'产品、地块或供货方':'产品、买卖方或运单'} value={query} onChange={e=>find(e.target.value)}/></label>
      <select value={filter} onChange={e=>{setFilter(e.target.value);setPage(1)}} aria-label="交付状态">
        <option value="all">全部状态</option>
        {!batches&&canCheck&&<option value="outstanding">仅待收款</option>}
        {batches?<option value="ready">有余量</option>:Object.entries(states).map(([key,text])=><option key={key} value={key}>{text}</option>)}
      </select>
    </div>
    {filter==='outstanding'&&<p>仅显示已签收且尚未收清的订单。同一批次可拆成多张订单。</p>}
    {filter==='accepted'&&<p>这里列出全部已签收订单，含已收清订单。打开订单可核对批次实收和差额。</p>}
    {error&&<p className="fv-error" role="alert">{error}{scope.identity&&scope.canBuy&&batches&&<a href="/memberships"> 查看会员申请</a>}</p>}
    {notice&&<p className="fv-notice" role="status">{notice}</p>}
    {data?<div className="fv-columns">
      <div className="fv-list" ref={list}>
        <div className="fv-list-top"><strong>{data.total>20?'本页筛选 · ':''}{batches?'最新采收':scope.role==='admin'?'异常优先':'待办优先'}</strong><span>{rows.length} 条</span></div>
        {rows.map(row=><button className="fv-row" key={row.id} aria-current={row.id===current?.id?'true':undefined} onClick={()=>{
          select(row.id);if(list.current!.parentElement!.offsetWidth<740)detail.current?.scrollIntoView?.({block:'start'})
        }}>
          <span className="fv-between"><strong>{row.product} · {row.grade}</strong>
            {'status' in row?<span className={tone(row.status)}>{states[row.status]}</span>:<span>{row.availableKg} 千克可订</span>}
          </span>
          <span className="fv-between"><span>{'status' in row?row.quantityKg+' 千克 · '+money(row.amountFen):row.plotName+' · '+money(row.unitPriceFenKg)+'/千克'}</span><ChevronRight size={15}/></span>
          <span>{'buyerName' in row&&scope.canPublish?row.buyerName:row.sellerName} · {shortId(row.id)}</span>
        </button>)}
        {!rows.length&&<p className="fv-empty">{query||filter!=='all'?'没有符合条件的记录。':batches?'暂无可查看的采收批次。':'暂无交付单。'}</p>}
        {(data.total>20||page>1)&&<div className="fv-between fv-pagination"><button aria-label="上一页" disabled={page===1} onClick={()=>setPage(page-1)}><ArrowLeft size={15}/></button>第 {page} 页 · 共 {data.total} 条<button aria-label="下一页" disabled={!data.hasNext} onClick={()=>setPage(page+1)}><ArrowRight size={15}/></button></div>}
      </div>
      <article ref={detail} className="fv-detail" aria-label={batches?'采收批次详情':'交付单详情'}>
        {current?('status' in current?<OrderDetail settled={filter==='outstanding'?()=>{tell('已收清，可在已签收订单中查看。');setPage(1);select('');reload(n=>n+1)}:undefined} key={current.id} row={current} scope={scope} open={open}/>:<BatchDetail row={current} scope={scope} buy={()=>open({action:'buy',batch:current})}/>)
          :<p className="fv-empty">{scope.canPublish?'先登记已核验地块的采收批次，收到订单后再分级包装。':scope.canBuy?'选择采收批次，按需采购。':'当前没有可查看的详情。'}</p>}
        {current&&<button className="fv-return fv-link" onClick={()=>list.current?.scrollIntoView?.({block:'start'})}>返回列表</button>}
      </article>
    </div>:!error&&<p role="status">正在读取交付台账…</p>}
    <p className="dl-foot">等级由供货方申报。交付记录用于核对实物，款项另行结算。</p>
    {intent&&<DeliveryForm scope={scope} intent={intent} saved={saved} close={retry=>{open(undefined);if(retry)reload(n=>n+1)}}/>}
  </>
}

function Access({identity,role,initialBatches,initialStatus}:Props) {
  const [scope,setScope]=useState<DeliveryScope>()
  const [error,report]=useState('')
  const [epoch,retry]=useState(0)
  useEffect(()=>{
    const ctrl=new AbortController();report('')
    deliveryScope(role,identity,ctrl.signal).then(s=>{if(!ctrl.signal.aborted)setScope(s)}).catch(e=>{if(!ctrl.signal.aborted)report(e.message)})
    return ()=>ctrl.abort()
  },[identity,role,epoch])
  return <div className="fv-desk dl-desk">{scope?<Desk scope={scope} initialBatches={initialBatches} initialStatus={initialStatus}/>:error?<p className="fv-error" role="alert">{error} <button onClick={()=>retry(epoch+1)}>重试</button> {connectedMode&&<a href="/?view=delivery">登录工作台</a>}</p>:<p role="status">正在核对交付权限…</p>}</div>
}

export function DeliveryDesk(props:Props){
  return <Access key={JSON.stringify([props.identity,props.role,props.initialBatches,props.initialStatus])} {...props}/>
}
