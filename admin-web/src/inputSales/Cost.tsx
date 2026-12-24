import {useState} from 'react'
import {Download} from 'lucide-react'
import {report} from './analysis'
import {localTime,money,type Ticket} from './model'
export function CostView({data,buyer}:{data:Ticket[];buyer:boolean}){
 const [start,from]=useState(''),[end,to]=useState('')
 const {known,pending,included,samples}=report(data,start,end)
 const eligible=samples.filter(s=>s.samples>=3)
 function download(){
  const body={schema:'xiangqiao.input-price-preview.v1',from:start,through:end,currency:'CNY',rows:eligible.map(({name,barcode,spec,unit,maker,weightedUnitFen,samples})=>({name,barcode,spec,unit,maker,weightedUnitFen,samples}))}
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(body,null,2)],{type:'application/json'}));a.download='乡桥农资价格样本-内部预览.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)
 }
 return <section className="is-paper">
  <div className="is-dates"><label>购买日期&emsp;<input type="date" aria-label="起始日期" value={start} max={end} onChange={e=>from(e.target.value)}/></label>至<input type="date" aria-label="结束日期" value={end} min={start} onChange={e=>to(e.target.value)}/><button className="is-link" onClick={()=>{from('');to('')}}>全部日期</button>
  {!buyer&&<button className="is-secondary" disabled={!eligible.length||!start||!end} onClick={download}><Download size={17}/>导出脱敏样本</button>}</div>
  {start&&end&&start>end&&<p role="alert">结束日期应不早于起始日期。</p>}
  {buyer?<><div className="is-summary"><span>已知净购入金额<strong>{pending===included.length&&pending?'未提供':money(known)}</strong></span><span>有效凭据<strong>{included.length} 笔</strong></span><span>金额待核<strong>{pending} 笔</strong></span></div>
  <p>按购买日期归集原单最新状态，扣除退货。缺失金额不计入合计。尚未按地块和产季分摊，不能直接算作已施用成本。</p>
  {included.map(t=><div className="is-count" key={t.shopId+t.orderNo}><strong>{t.items.map(i=>i.name).join('、')}</strong><span>{localTime(t.completedAt)}</span><span>{t.shopName}</span><b>{money(t.netFen)}</b></div>)}</>:
  <><p>按同条码、名称、规格、单位和厂家汇总，用退货后的净金额除以净数量。缺少关键资料、零价或已作废的明细不采样。选择起止日期后，仅导出至少 3 张有效小票的分组。这是乡桥内部试用规则。</p>
  <div className="is-count is-th"><span>商品 / 规格</span><span>厂家</span><span>样本量</span><span>加权单价</span></div>
  {samples.map(s=><div className="is-count" key={JSON.stringify(s)}><strong>{s.name} · {s.spec}<small>{s.barcode}</small></strong><span>{s.maker}</span><span>{s.samples} 张 · {s.count}{s.unit}</span><b>{money(s.weightedUnitFen)}/{s.unit}</b></div>)}
  {!samples.length&&<div className="is-empty">暂无完整的价格样本。</div>}</>}
 </section>
}
