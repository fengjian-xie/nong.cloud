import {useEffect,useRef,useState,type FormEvent} from 'react'
import {X} from 'lucide-react'
import {BackendError,writeKey} from '../connected/client'
import {harvestPlots,orderTotal,submitDelivery,verbs,type Batch,type Command,type Delivery,type DeliveryAction,type DeliveryScope,type SupplyPlot} from './delivery'

export type Intent={action:'harvest'}|{action:'buy';batch:Batch}|{action:DeliveryAction;order:Delivery}
type Props={scope:DeliveryScope;intent:Intent;close:(reload?:boolean)=>void;saved:(id:string)=>void}

export function DeliveryForm({scope,intent,close,saved}:Props){
  const ref=useRef<HTMLDialogElement>(null)
  const pending=useRef<{fingerprint:string;key:string}>()
  const [plots,setPlots]=useState<SupplyPlot[]>()
  const [error,report]=useState('')
  const [busy,wait]=useState(false)
  const [stale,setStale]=useState(false)
  const [kg,quantity]=useState('')
  const action=intent.action
  const title=action==='harvest'?'登记采收批次':action==='buy'?'确认采购':verbs[action]
  const order='order' in intent?intent.order:undefined
  const stock='batch' in intent?intent.batch:undefined
  useEffect(()=>{
    const dlg=ref.current!,ctrl=new AbortController()
    if(dlg.showModal)dlg.showModal()
    else dlg.setAttribute('open','')
    if(action==='harvest')harvestPlots(scope,ctrl.signal).then(data=>{if(!ctrl.signal.aborted)setPlots(data)}).catch(e=>{if(!ctrl.signal.aborted)report(e.message)})
    return ()=>{ctrl.abort();dlg.close?.()}
  },[action,scope])
  function build(form:FormData):Command{
    const text=(name:string)=>String(form.get(name)||'').trim()
    const quantityKg=Number(text('kg'))
    if(intent.action==='harvest'){
      if(!text('grade'))throw new Error('请填写批次等级。')
      return {action:'harvest',body:{plotId:text('plot'),grade:text('grade'),quantityKg,unitPriceFenKg:Math.round(Number(text('price'))*100)}}
    }
    if(intent.action==='buy')return {...intent,body:{batchId:intent.batch.id,quantityKg}}
    const note=text('note')
    if(!note)throw new Error('请填写本次交接说明。')
    if(intent.action==='seller-confirm')return {...intent,body:{note,packingSpec:text('spec'),packageCount:Number(text('count'))}}
    if(intent.action==='dispatch')return {...intent,body:{note,carrier:text('carrier'),trackingNo:text('tracking')}}
    if(intent.action==='accept'||intent.action==='dispute'){
      const receivedKg=text('received')?Number(text('received')):null
      if(intent.action==='accept'&&receivedKg!==intent.order.quantityKg)throw new Error('实收与订单数量不同，请使用“反馈异常”登记差额。')
      return {...intent,body:{note,receivedKg}}
    }
    return {...intent,body:{note}}
  }
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    if(busy||stale)return
    try{
      const cmd=build(new FormData(e.currentTarget))
      const fingerprint=JSON.stringify([cmd.action,cmd.body])
      if(pending.current?.fingerprint!==fingerprint)pending.current={fingerprint,key:writeKey()}
      wait(true);report('')
      const result=await submitDelivery(scope,cmd,pending.current.key)
      if(ref.current?.isConnected)saved(result.id)
    }catch(err){
      if(err instanceof BackendError&&[403,404,409,412].includes(err.status))setStale(true)
      report(err instanceof Error?err.message:'提交失败，请重试。')
    }finally{wait(false)}
  }
  return <dialog ref={ref} aria-label={title} className="fv-dialog" onCancel={e=>{e.preventDefault();if(!busy)close(stale)}}>
    <form onSubmit={submit}>
      <div className="fv-between"><h2>{title}</h2><button type="button" className="fv-link" aria-label="关闭窗口" onClick={()=>close(stale)} disabled={busy}><X size={20}/></button></div>
      <fieldset className="fv-fields" disabled={busy||stale}>
        {action==='harvest'&&<>
          <label>已核验地块<select name="plot" required><option value="">选择地块与作物</option>{plots?.map(p=><option key={p.id} value={p.id}>{p.name} · {p.crop}</option>)}</select></label>
          {!plots?.length&&!error&&<p>{plots?'未找到已核验地块，请先完成地块核验。':'正在读取可用地块…'}</p>}
          <label>采收等级<input name="grade" maxLength={40} required placeholder="如一级果，单果 150–180 克"/></label>
          <div className="fv-pair">
            <label>采收量（千克）<input name="kg" type="number" min=".001" step=".001" required/></label>
            <label>单价（元/千克）<input name="price" type="number" min=".01" max="100000" step=".01" required/></label>
          </div>
          <p>登记后，采购方可按本批报价预订。等级由供货方填写。</p>
        </>}
        {stock&&<>
          <p>{stock.product} · {stock.grade} · {stock.sellerName}<br/>可订 {stock.availableKg} 千克，每千克 ¥{((stock.unitPriceFenKg||0)/100).toFixed(2)}</p>
          <label>采购量（千克）<input name="kg" type="number" min=".001" max={stock.availableKg} step=".001" required value={kg} onChange={e=>quantity(e.target.value)}/></label>
          <strong>预计货款 ¥{(orderTotal(Number(kg),stock.unitPriceFenKg||0)/100).toFixed(2)}</strong><p>提交后锁定库存，货款另行结算。</p>
        </>}
        {order&&<>
          <p>{order.product} · {order.grade} · {order.quantityKg} 千克<br/>{order.sellerName} → {order.buyerName}</p>
          {action==='seller-confirm'&&<div className="fv-pair"><label>包装规格<input required name="spec" maxLength={160} placeholder="如 5 千克 / 箱"/></label><label>包装件数<input required name="count" type="number" max={1000000} min={1} step={1}/></label></div>}
          {action==='dispatch'&&<>
            <label>承运方<input required name="carrier" maxLength={120}/></label>
            <label>运单号<input required name="tracking" maxLength={128}/></label>
          </>}
          {(action==='accept'||action==='dispute')&&<>
            <label>实收量（千克）<input name="received" type="number" max={1000000} min="0" step=".001" defaultValue={action==='accept'?order.quantityKg:''} required={action==='accept'} placeholder="无法确认时留空"/></label>
            <p>{action==='accept'?'请核对实收重量。数量有差异或存在货损时，改用“反馈异常”。':'异常提交后库存继续锁定，等待双方核对处理。'}</p>
          </>}
          {action==='cancel'&&<p>取消后将释放该笔预订的库存。</p>}
          <label>{action==='dispute'?'异常说明':action==='cancel'?'取消原因':'交接说明'}<textarea name="note" required maxLength={2000} rows={3} placeholder="如实填写，双方均可查阅。"/></label>
        </>}
      </fieldset>
      {error&&<p role="alert" className="fv-error">{error}</p>}
      <div className="fv-controls"><button type="button" disabled={busy} onClick={()=>close(stale)}>{stale?'关闭并刷新':'返回'}</button>
        <button className="fv-primary" disabled={stale||busy||(action==='harvest'&&!plots?.length)}>{busy?'正在保存…':title}</button>
      </div>
    </form>
  </dialog>
}
