import {useEffect,useState,type FormEvent} from 'react'
import {CheckCircle2,Download,FileCheck2,Printer} from 'lucide-react'
import {localTime,money} from '../inputSales/model'
import {request} from '../connected/client'
import {kg,regions,type Intake,type IntakeStore,type Draft} from './model'
type Log={id:string;note:string;operation:string;occurredAt:string;plotName:string}
export function Paper({row,store,demo,identity,owner}:{row:Intake;store:IntakeStore;demo:boolean;identity?:string;owner:boolean}){
 const [draft,set]=useState<Draft>(),[error,warn]=useState(''),[msg,say]=useState(''),[log,record]=useState<Log>()
 useEffect(()=>{
  let active=true
  store.draft(row.id).then(d=>{
   if(!active)return
   if(!row.activityId||d.status!=='draft'||d.intake.status!=='linked'||d.intake.id!==row.id||d.intake.activityId!==row.activityId||d.provinceCode!==row.provinceCode||!Object.hasOwn(regions,d.provinceCode))throw Error('关联资料不一致，请刷新批次。')
   set(d)
  }).catch(e=>{if(active)warn(e.message)})
  return()=>{active=false}
 },[store,row])
 async function read(){
   try{
    const data=demo?{id:row.activityId!,plotName:row.plotName!,operation:'产地交售',occurredAt:row.receivedAt,note:row.orderNo+' · '+row.variety+' · '+kg(row.netGrams)+' 千克'}:
      await request<Log>('/intakes/'+encodeURIComponent(row.id)+'/activity',{identity})
    if(data.id!==row.activityId)throw Error('农事记录不一致。')
    record(data)
   }catch(e){warn((e as Error).message)}
 }
 function download(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(!draft)return
  const form=new FormData(e.currentTarget)
  const review=Object.fromEntries(['harvestDate','certificateRef','buyerCreditCode','buyerAddress','buyerContact','saleDate'].map(name=>[name,String(form.get(name)??'').trim()]))
  if(Object.values(review).some(v=>/xqq?1-|https?:\/\//i.test(v))){warn('请移除链接或卡片标识。');return}
  if(review.saleDate&&review.harvestDate&&review.saleDate<review.harvestDate){warn('销售日期不能早于采收日期。');return}
  const body={...draft,review,demo}
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(body,null,2)],{type:'application/json'}))
  a.download=(demo?'示例-':'')+'追溯核对稿-'+row.orderNo.replace(/[^\p{L}\p{N}_.-]+/gu,'-')+'.json'
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
  warn('');say('已导出本地核对稿，请妥善保管。未对外报送。')
 }
 if(!draft)return <p role="status">{error||'正在核对关联的交售记录…'}</p>
 const fujian=draft.provinceCode==='35'
 return <form className="bi-paper" onSubmit={download}>
  <div className="bi-flex"><h2><FileCheck2/>{fujian?'福建一品一码':'产地追溯资料'}</h2><span className="bi-chip">内部草稿</span></div>
  <p>{demo?'模拟数据 · ':''}{regions[row.provinceCode]} · {row.orderNo}</p>
  <dl className="bi-dl">
    <dt>交售主体</dt><dd>{draft.sellerName}</dd><dt>来源地块</dt><dd>{row.plotName}</dd>
    <dt>产地</dt><dd>{draft.origin||'待核对'}</dd><dt>品名</dt><dd>{row.variety} · {row.crop} · {row.grade}</dd>
    <dt>收购方</dt><dd>{row.buyerName}</dd><dt>收购时间</dt><dd>{localTime(row.receivedAt)}</dd>
    <dt>交售净重</dt><dd>{kg(row.netGrams)} 千克</dd><dt>收购金额</dt><dd>{money(row.amountFen)}</dd>
  </dl>
  <div className="bi-sync"><CheckCircle2 size={19}/>已同步产地交售{owner&&!log&&<button type="button" onClick={read}>查看农事记录</button>}</div>
  {log&&<p>{localTime(log.occurredAt)} · {log.plotName} · {log.operation}<br/>{log.note}</p>}
  {draft.missing.length>0&&<p className="bi-warn">原始资料待核对 · {draft.missing.join('、')}</p>}
  <details open><summary>补充本次交售资料</summary>
   <div className="bi-fields">
    <label>实际采收日<input type="date" name="harvestDate" defaultValue={row.harvestDate||''} readOnly={!!row.harvestDate} max={localTime(row.receivedAt).slice(0,10)}/></label>
    <label>实际销售日<input type="date" name="saleDate" max={localTime(new Date().toISOString()).slice(0,10)}/></label>
    <label className="full">合格凭证编号或存档索引<input name="certificateRef" maxLength={120} placeholder="核对原件后填写"/></label>
    <label className="full">本次购货方统一社会信用代码<input name="buyerCreditCode" maxLength={18} placeholder="据实核对"/></label>
    <label>购货方地址<input name="buyerAddress" maxLength={300}/></label><label>联系方式<input name="buyerContact" maxLength={60}/></label>
   </div>
  </details>
  <small>补充项只随本次导出，离开后不保存。请留存实际凭证，再销售需另行核对去向。{fujian?'':'本省要求待核实。'}未生成官方追溯码。</small>
  {error&&<p role="alert">{error}</p>}{msg&&<p role="status">{msg}</p>}
  <div className="bi-actions"><button className="is-primary"><Download size={18}/>导出核对稿</button><button type="button" className="is-secondary" onClick={()=>window.print()}><Printer size={18}/>打印</button></div>
 </form>
}
