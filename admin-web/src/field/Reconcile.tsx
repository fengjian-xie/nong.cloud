import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { connectedMode, request, writeKey } from '../connected/client'
import {bookKey,type Batch,type Delivery} from './delivery'
import './receipt.css'

type Receipt={reference:string;paidFen:number;createdAt:string}
type Summary={version:number;paidFen:number;remainingFen:number|null;canRecord:boolean;receipts:Receipt[];initialKg:number;reservedKg:number;soldKg:number}
const money=(n:number)=>(n/100).toFixed(2)
const keyFor=(id:string)=>bookKey+'.receipts.'+id
const kg=(value:number)=>Number(value.toFixed(3))
function demo(o:Delivery,owner:boolean):Summary{
  const data=JSON.parse(localStorage.getItem(bookKey)||'null')
  const batch:Batch|undefined=data?.batches.find((item:Batch)=>item.id===o.batchId)
  const receipts:Receipt[]=JSON.parse(localStorage.getItem(keyFor(o.id))||'[]')
  const paidFen=receipts.reduce((n,r)=>n+r.paidFen,0)
  return {version:receipts.length+1,paidFen,receipts,remainingFen:o.status==='accepted'?o.amountFen-paidFen:null,
    canRecord:owner&&o.status==='accepted',initialKg:batch?.quantityKg??NaN,reservedKg:batch?.reservedKg??NaN,soldKg:batch?.soldKg??NaN}
}
function csv(data:unknown[][],id:string){
  const safe=(v:unknown)=>{const s=String(v??'');return '"'+((typeof v==='string'&&/^[\s=+@-]/.test(s)?"'":'')+s.replaceAll('"','""'))+'"'}
  const file=URL.createObjectURL(new Blob(['\ufeff'+data.map(row=>row.map(safe).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}))
  const a=document.createElement('a');a.href=file;a.download='交付对账-'+id+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(file),1200)
}
export function Reconcile({identity,role,order:o,settled}:{identity?:string;role?:string;order:Delivery;settled?:()=>void}){
  const [s,set]=useState<Summary>(),[error,alert]=useState(''),[reload,refresh]=useState(0)
  const [amount,change]=useState(''),[ref,reference]=useState(''),[busy,wait]=useState(false)
  const owner=role==='farmer'||role==='cooperative',read=owner||role==='admin'||role==='center_admin'
  const endpoint='/deliveries/'+encodeURIComponent(o.id)+'/receipts'
  useEffect(()=>{
    if(!read||connectedMode&&!identity)return
    const c=new AbortController();set(undefined);alert('')
    async function load(){
      const v=identity?await request<Summary>(endpoint,{identity,signal:c.signal}):demo(o,owner)
      if(!c.signal.aborted)set(v)
    }
    load().catch(e=>{if(!c.signal.aborted)alert(e.message)})
    return ()=>c.abort()
  },[endpoint,identity,o,owner,read,reload])
  if(!read||o.status==='cancelled'||connectedMode&&!identity)return null
  const diff=o.receivedKg==null?null:kg(o.quantityKg-o.receivedKg)
  const stock=s&&Number.isFinite(s.initialKg)?kg(s.initialKg-s.reservedKg-s.soldKg):null
  async function record(){
    if(!s?.canRecord||busy)return
    const paidFen=Math.round(Number(amount)*100),referenceId=ref.trim()
    if(!/^[0-9]+(?:\.[0-9]{1,2})?$/.test(amount)||paidFen<1||paidFen>(s.remainingFen??0)||!referenceId)return alert('请核对凭据号和本次金额，金额不能超过待收。')
    if(s.receipts.some(r=>r.reference===referenceId))return alert('同一凭据已登记。')
    wait(true);alert('')
    try{
      if(identity)await request(endpoint,{identity,method:'POST',body:{paidFen,reference:referenceId},version:s.version,key:writeKey()})
      else{
        if(demo(o,owner).version!==s.version)throw Error('账本已更新，请重新读取。')
        localStorage.setItem(keyFor(o.id),JSON.stringify([...s.receipts,{reference:referenceId,paidFen,createdAt:new Date().toISOString()}]))
      }
      reference('');change('');refresh(n=>n+1)
      if(paidFen===s.remainingFen)settled?.()
    }catch(e){alert(e instanceof Error?e.message:'保存未确认，请重新读取。')}finally{wait(false)}
  }
  return <section className="dr-ledger">
    <h3>交付对账</h3>
    <p>发货与签收差额 <strong>{diff==null?'待签收':diff+' 公斤'}</strong></p>
    {s&&<>
      <p>批次可分配库存 <strong>{stock==null?'见批次台账':stock+' 公斤'}</strong></p>
      {s.remainingFen!=null?<><p>应收 ¥{money(o.amountFen)} 已收 ¥{money(s.paidFen)} <strong>待收 ¥{money(s.remainingFen)}</strong></p>
        {s.receipts.map(r=><small key={r.reference}>{r.reference} ¥{money(r.paidFen)}</small>)}
        {s.canRecord&&s.remainingFen>0&&<>
          <label>回款凭据号<input placeholder="只填凭据编号" maxLength={100} value={ref} onChange={e=>reference(e.target.value)}/></label>
          <label>本次实收（元）<input inputMode="decimal" value={amount} onChange={e=>change(e.target.value)} placeholder="0.00"/></label>
          <button type="button" disabled={busy} onClick={record}>登记已收款</button>
        </>}</>:<p>{o.status==='disputed'?'短重或其他异常待协商，暂停对账。':'等采购方签收后核对回款。'}</p>}
      <button type="button" onClick={()=>csv([
        ['交付单号','批次','地块','产品','等级','包装','件数','承运方','运单','订单公斤','签收公斤','差异公斤','可分配公斤','应收元','实收元','待收元'],
        [o.id,o.batchId,o.plotName,o.product,o.grade,o.packingSpec,o.packageCount,o.carrier,o.trackingNo,o.quantityKg,o.receivedKg,diff,stock,s.remainingFen===null?'待确认':money(o.amountFen),money(s.paidFen),s.remainingFen===null?'待确认':money(s.remainingFen)],
        [],['凭据编号','实收元','记录时间'],...s.receipts.map(r=>[r.reference,money(r.paidFen),r.createdAt])],o.id)}><Download size={14}/> 导出对账单</button>
      <small>登记已实际收到的款项。系统不会扣款或转账。</small>
    </>}
    {error&&<p role="alert">{error} <button type="button" onClick={()=>refresh(n=>n+1)}>重新读取</button></p>}
  </section>
}
