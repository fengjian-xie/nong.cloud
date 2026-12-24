import {useEffect,useState} from 'react'
import {Download,Plus,RefreshCw,Trash2} from 'lucide-react'
import {localDay,money} from './model'
import {mockIntakes} from '../intakes/demo'
import {intakeApi,kg,type Intake} from '../intakes/model'
import {allocate,deliveries,downloadBasis,inputs,keys,metrics,purchaseStore,readCost,receipts,share,type Allocation,type Basis,type Metric,type Source} from './surveyAllocation'
import {ledgerLine,ledgerTemplate} from './assistedLedger'
import './surveyEntries.css'

type FormProps={
 assisted?:boolean;sampleCode?:string
 identity:string;demo:boolean;basis:Basis;busy:boolean;onRows:(rows:Allocation[])=>void
 previous?:Partial<Record<Metric,number>> & {reviewNote:string}
}
const examples:Record<Metric,string>={
 actualAreaMu:'8',seedFen:'320',fertilizerFen:'2150',pesticideFen:'920',otherInputsFen:'370',laborFen:'7800',
 rentFen:'3600',otherFen:'185',yieldKg:'8320',outputFen:'64800'
}
function fields(previous:FormProps['previous']){
 return Object.fromEntries(keys.map(k=>[k,previous?.[k]==null?'':String(previous[k]!/(k.endsWith('Fen')?100:1))]))
}
function reference(items:Intake[]){
 const unknown=items.some(i=>i.amountFen==null)
 return items.length+' 批 · '+kg(items.reduce((s,i)=>s+i.netGrams,0))+' 千克 · '+(unknown?'金额未齐':money(items.reduce((s,i)=>s+i.amountFen!,0)))
}
function SourcePicker({sources,basis,demo,onRows}:Pick<FormProps,'basis'|'demo'|'onRows'>&{sources:Source[]|null}){
 const {rows}=basis
 const [lineId,pick]=useState(''),[usage,setUsage]=useState(''),[category,assign]=useState(''),[notice,warn]=useState('')
 const line=sources?.find(l=>l.id===lineId)
 function preview(){
  if(!line||!category||!usage||line.netFen===null)return
  try{return allocate(line,usage,category,rows)}catch{return}
 }
 const next=preview()
 function add(){
  if(!line)return
  try{
   const chosen=allocate(line,usage,category,rows)
   onRows([...rows,chosen]);pick('');assign('');setUsage('');warn('')
  }catch(e){warn(e instanceof Error?e.message:'请核对用量。')}
 }
 return <section className="sv-source" aria-label="购入凭据分摊">
  <strong>从购入凭据分摊</strong>
  <small>只选本年实际用于该品种的部分，库存留存和其他品种用量请剔除。每行可计入一次。</small>
  {sources===null?<p>正在读取本人凭据…</p>:!sources.length?<p>暂无本年已关联的有效购入明细。</p>:
   <><label>购入明细<select value={lineId} onChange={e=>{pick(e.target.value);warn('');assign('');setUsage('')}}>
    <option value="">请选择一行凭据</option>
    {sources.map(l=><option key={l.id} value={l.id} disabled={rows.some(r=>r.line.id===l.id)}>{l.day.slice(5)} · {l.name} {l.spec} · 净购 {l.netQuantity}{l.unit} · {l.netFen===null?'金额待核实':money(l.netFen)}（{l.orderNo} / {l.lineId}）</option>)}
   </select></label>
   {line&&<><small>{line.shopName} · {line.orderNo} / {line.lineId}<br/>购入 {line.quantity}{line.unit}，已退 {line.returnedQuantity}{line.unit}。净购 {line.netQuantity}{line.unit}，净额 {money(line.netFen)}。</small>
    {line.netFen===null?<p>金额资料不全，无法分摊。请核实实际费用后手动填报。</p>:
     <><div className="is-fields"><label>实际用量（{line.unit}）<input inputMode="decimal" placeholder={'最多 '+line.netQuantity} value={usage} onChange={e=>{setUsage(e.target.value.trim());warn('')}}/></label>
     <label>费用分类<select value={category} onChange={e=>{assign(e.target.value);warn('')}}>
      <option value="">请选择</option>{Object.entries(inputs).map(([k,v])=><option key={k} value={k}>{v}</option>)}
     </select></label></div>
     <button type="button" className="is-secondary" onClick={add}><Plus size={15}/>计入实际费用{next?' '+money(next.allocatedFen):''}</button></>}
   </>}
   {notice&&<small role="alert" className="is-error">{notice}</small>}</>}
  {rows.map(({line:l,category:c,allocatedFen,used})=><div className="sv-share" key={l.id}>
   <div><strong>{inputs[c]} · {money(allocatedFen)}</strong><small>{l.day} · {l.name} <span>{used}/{l.netQuantity}{l.unit}</span></small></div>
   <button type="button" aria-label={'移除'+l.name} onClick={()=>onRows(rows.filter(x=>x.line.id!==l.id))}><Trash2 size={16}/>移除</button></div>)}
  {!!rows.length&&<><button type="button" onClick={()=>downloadBasis(basis,demo)}><Download size={16}/>下载个人分摊依据</button>
   <small>仅留在本次页面，可下载自存。提交只带费用合计，跨品种与历史填报请自行核对，避免重复。</small></>}
 </section>
}
export function SurveyEntries({identity,demo,basis,busy,onRows,previous,assisted=false,sampleCode}:FormProps){
 const {year,crop,rows}=basis
 const [imported,setImported]=useState(false)
 const [fileError,setFileError]=useState(''),[reading,read]=useState(false),[evidence,setEvidence]=useState('')
 const target={year,crop,sampleCode:sampleCode??''}
 async function importLedger(blob:File){
  setFileError('');setImported(false);read(true)
  try{
   if(blob.size>16384)throw Error('只接受 16 KB 以内的单户年度台账。')
   const row=ledgerLine(new TextDecoder('utf-8',{fatal:true}).decode(await blob.arrayBuffer()),target)
   if((evidence||Object.values(manual).some(Boolean))&&!window.confirm('要用台账替换本次填写的内容吗？'))return
   setManual(row.values);setEvidence(row.evidence);setImported(true)
  }catch(e){setFileError(e instanceof Error?e.message:'请核对台账文件。')}
  finally{read(false)}
 }
 const [manual,setManual]=useState(()=>fields(previous))
 const [sources,load]=useState<Source[]|null>(null),[sold,list]=useState<Intake[]|null>(null)
 const [purchaseError,warn]=useState(false),[salesError,alert]=useState(false),[refresh,reload]=useState(0)
 useEffect(()=>{
  if(assisted)return
  let stale=false
  Promise.resolve().then(()=>purchaseStore(identity,demo).tickets()).then(t=>receipts(t,year)).then(data=>{if(!stale)load(data)}).catch(()=>{if(!stale)warn(true)})
  Promise.resolve().then(()=>(demo?mockIntakes():intakeApi(identity)).list()).then(t=>deliveries(t,year,crop)).then(data=>{if(!stale)list(data)}).catch(()=>{if(!stale)alert(true)})
  return()=>{stale=true}
 },[identity,demo,year,crop,refresh,assisted])
 function populate(){
  if(assisted&&!evidence)setEvidence('TEST-LEDGER-01')
  setManual(Object.fromEntries(keys.map(k=>[k,manual[k]||share(rows,k)!==null?manual[k]:examples[k]])))
 }
 function retry(){warn(false);alert(false);load(null);list(null);reload(i=>i+1)}
 return <fieldset className="sv-entry" disabled={busy}>
  <p>费用和产值按元填报。确无发生填 0，未知请先核实。</p>
  {previous&&<p className="sv-attention">退回意见 · {previous.reviewNote}。上版金额已保留，重新分摊前请先扣除已填的相同费用。</p>}
  {assisted?<section className="sv-source">
   <strong>年度台账 · {sampleCode}</strong>
   <small>仅用于本户和本品种。可导入已核实的单户汇总，缺项集中核对后再提交。中心不读取农户的个人原单。</small>
   <button type="button" onClick={()=>{try{ledgerTemplate(target)}catch(e){setFileError((e as Error).message)}}}>下载单户模板</button>
   <label>导入单户年度台账<input type="file" accept=".csv,text/csv" disabled={reading} onChange={e=>{
    const file=e.target.files?.[0];e.target.value='';if(file)void importLedger(file)
   }}/></label>
   {reading&&<input type="hidden" name="readingLedger" value="1"/>}
   <label>台账凭据编号<input name="evidence" value={evidence} onChange={e=>setEvidence(e.target.value)} required minLength={4} maxLength={48} placeholder="如 FA-2025-018，不含姓名、电话"/></label>
   {imported&&<p role="status">已读入本户台账。请核对下方各项，再交独立复核。</p>}
   {fileError&&<p role="alert">{fileError}</p>}
   {reading&&<p role="status">正在读取台账…</p>}
  </section>:<>
  {purchaseError?<p role="alert">购入凭据暂时无法读取，可手动填报。</p>:<SourcePicker key={refresh} sources={sources} basis={basis} demo={demo} onRows={onRows}/>}
  {salesError?<p role="alert">交售记录暂时无法读取，请核对原始凭证。</p>:
   <details className="sv-evidence">
    <summary>交售核对 · {sold===null?'读取中':!sold.length?'暂无同品种批次':reference(sold)}</summary>
    <small>按本年交售日期和相同作物或品种筛选。交售量、交售金额仅供核对，请单独填报产量和产值。</small>
    {sold?.map(i=><div key={i.id}><span>{localDay(new Date(i.receivedAt))} · {i.variety}<small>{kg(i.netGrams)} 千克</small></span><b>{money(i.amountFen)}</b></div>)}
   </details>}
  {(purchaseError||salesError)&&<button type="button" onClick={retry}>重新读取凭据</button>}
  <div className="sv-entry-header"><strong>本期实际投入与产出</strong>
   {!purchaseError&&!salesError&&<button type="button" onClick={retry} disabled={!sources||!sold}><RefreshCw size={14}/>更新凭据</button>}
  </div>
  </>}
  {rows.length>0&&<small>手填费用会与分摊金额相加。已有分摊的项目，只填其余实际费用。</small>}
  {demo&&<button type="button" className="is-secondary" onClick={populate}>用模拟数据补齐空白项</button>}
  <div className="is-fields">{keys.map(k=>{
   const assigned=share(rows,k)
   let total=''
   if(assigned!==null){
    try{total=money(readCost(k,manual[k],rows))}catch{total='请核对'}
   }
   return <label key={k}>{metrics[k]}{assigned!==null?'（另填）':''}
    <input name={k} type="number" required={assigned===null} value={manual[k]}
     onChange={e=>setManual({...manual,[k]:e.target.value})} inputMode="decimal" min={k==='actualAreaMu'?'0.001':'0'}
     step={k.endsWith('Fen')?'.01':'.001'} max={k==='actualAreaMu'?1e9:k==='yieldKg'?1e12:1e10} placeholder={assigned!==null?'无其余费用留空':undefined}/>
    {assigned!==null&&<small>分摊 {money(assigned)}<br/><b>合计 {total}</b></small>}
   </label>
  })}</div>
 </fieldset>
}
