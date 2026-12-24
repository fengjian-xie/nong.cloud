import {useCallback,useState,type FormEvent} from 'react'
import {ClipboardList,Handshake,Plus,ShieldCheck,Wrench} from 'lucide-react'
import {request} from '../connected/client'
import {Modal} from '../inputSales/Parts'
import {localTime,money} from '../inputSales/model'
import {allPages,base,devices,route,send,toFen,verifyText,type ActionProps,type Finance,type FinanceInput,type Partners,type Ticket,type TicketAction,type TicketInput} from './model'
import {demo,demoPartners} from './demo'
import {Confirm,Empty,Loading,Refresh} from './ui'
import {useAction,useLoad} from './hooks'

type Row=Ticket|Finance
type Feed={partners:Partners;items:Row[]}
type Dialog={type:'create'}|{type:TicketAction;row:Row}
const actions={
 finance:{create:'发起对接',cancel:'撤回申请',accept:'接收申请',complete:'完成对接',reject:'退回申请'},
 repair:{create:'提交报修',cancel:'撤销报修',accept:'受理报修',complete:'登记完修',reject:'退回报修'}
}
const statuses={
 finance:{submitted:'待机构接收',accepted:'机构已接收',completed:'已完成对接',rejected:'已退回',cancelled:'已撤回'},
 repair:{submitted:'待受理',accepted:'维修中',completed:'已完修',rejected:'已退回',cancelled:'已撤销'}
}
const text=(form:FormData,name:string)=>String(form.get(name)??'').trim()
function Consent({partners}:{partners:Partners}){
 const [partner,select]=useState('')
 const name=partners.items.find(p=>p.id===partner)?.name
 return <>
  <label>合作机构<select name="partner" value={partner} required onChange={e=>select(e.target.value)}>
   <option value="">请选择一家合作机构</option>
   {partners.items.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
  </select></label>
  <label>融资用途<input required name="title" minLength={2} maxLength={60} placeholder="如 葡萄采收周转"/></label>
  <label>意向金额（元）<input required name="amount" inputMode="decimal" maxLength={13} placeholder="最多两位小数"/></label>
  <label>资料说明<textarea name="detail" required minLength={2} maxLength={300} rows={3} placeholder="简述已有交售凭据、采购或经营资料，不填账号和联系方式"/></label>
  <label className="cs-consent" key={partner}><input name="consent" type="checkbox" disabled={!name} required/>
   <span>同意将当前主体名称、意向金额、用途和资料说明提交给<b>{name||'所选机构'}</b>。本中心可查看对接进度和申请内容。</span></label>
 </>
}
function Repair(){
 return <>
  <label>设备类型<select name="title" defaultValue="" required>
   <option value="">请选择报修设备</option>{devices.map(d=><option key={d}>{d}</option>)}
  </select></label>
  <label>设备型号与故障<textarea name="detail" required minLength={2} maxLength={300} rows={4} placeholder="如 背负式喷雾器，开启后水泵运转但不出液"/></label>
 </>
}
function Record({row}:{row:Row}){
 const finance='partnerId' in row
 const status=statuses[finance?'finance':'repair'][row.status]
 return <div className="cs-record-main">
  <div className="cs-line"><h2>{row.title}</h2>
   <span className={'cs-tag '+(row.status==='submitted'?'cs-amber':['cancelled','rejected'].includes(row.status)?'cs-grey':'')}>{status}</span>
   {finance&&row.amountFen!==null&&<strong>{money(row.amountFen)}</strong>}</div>
  <small>{row.subjectName}{finance?' → '+row.partnerName:''} · {localTime(row.createdAt)}</small>
  <p>{row.detail}</p>
  {row.note&&<p className="cs-note"><ClipboardList size={16}/>{row.note}</p>}
 </div>
}
export function Requests({admin,identity,demoPartner,onLock,kind}:ActionProps&{kind:'finance'|'repair'}){
 const finance=kind==='finance',labels=actions[kind]
 const [filter,filterBy]=useState('全部'),[dialog,open]=useState<Dialog>(),[message,say]=useState('')
 const {busy,error,warn,run}=useAction(onLock)
 const get=useCallback(async (signal:AbortSignal):Promise<Feed>=>{
  const empty={partner:false,items:[]}
  if(identity===undefined)return finance?
   {partners:{partner:!!demoPartner,items:demoPartners},items:demo().getFinance(demoPartner)}:
   {partners:empty,items:demo().tickets.map(t=>({...t}))}
  if(!finance)return {partners:empty,items:await allPages<Ticket>('/tickets?kind=repair',identity,signal)}
  const [partners,items]=await Promise.all([request<Partners>(base+'/partners',{identity,signal}),allPages<Finance>('/finance',identity,signal)])
  if(typeof partners?.partner!=='boolean'||!Array.isArray(partners.items)||partners.items.some(p=>!p.id||!p.name))throw Error('机构信息不完整，请刷新后重试。')
  return {partners,items}
 },[finance,identity,demoPartner])
 const {data,setData,error:issue,refresh}=useLoad(get)
 const partner=finance&&data?.partners.partner,operator=finance?partner&&!admin:admin,owner=!admin&&!partner
 const enabled=data&&owner&&(!finance||data.partners.items.length>0)
 const filters=['全部',statuses[kind].submitted,statuses[kind].accepted,'已结束']
 const items=data?.items.filter(r=>filter===filters[0]||filter===filters[r.status==='submitted'?1:r.status==='accepted'?2:3])
 const heading=finance?'供应链金融':'设备维修'
 const desc=finance?admin?'查看本中心的机构对接记录。申请由受邀机构处理。':
  partner?'仅显示定向发给本机构的申请。请按实际进度回复。':'选择合作机构，授权提交资料，跟踪机构回执。':
  admin?'按设备和故障说明受理，维修完成后登记结果。':'提交设备故障，跟踪维修进度和处理结果。'
 function show(d?:Dialog){warn('');open(d);if(d)say('')}
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(!dialog||!data)return
  const form=new FormData(e.currentTarget)
  const type=dialog.type
  run({kind,type,row:dialog.type!=='create'?[dialog.row.id,dialog.row.version]:null,form:Object.fromEntries(form)},async key=>{
   let next:Row
   if(dialog.type==='create'){
    if(!enabled)throw Error('当前身份无法提交。')
    const detail=verifyText(text(form,'detail'),300),title=verifyText(text(form,'title'),60)
    if(finance){
     const partnerId=text(form,'partner')
     if(!data.partners.items.some(p=>p.id===partnerId)||!form.has('consent'))throw Error('请选择合作机构并确认授权。')
     const input:FinanceInput={partnerId,title,detail,amountFen:toFen(text(form,'amount')),consent:true}
     next=identity===undefined?demo().addFinance(admin,demoPartner,input):await send<Finance>(identity,'/finance',input,key)
    }else{
     const input:TicketInput={kind:'repair',title,detail,amountFen:null}
     next=identity===undefined?demo().addTicket(admin,input):await send<Ticket>(identity,'/tickets',input,key)
    }
    setData({...data,items:[next,...data.items]});filterBy('全部')
   }else{
    const {row,type:action}=dialog,note=verifyText(text(form,'note'),200,['complete','reject'].includes(action)?1:0)
    const path=route(finance?'finance':'tickets',row.id)+'/actions'
    next=identity!==undefined?await send<Row>(identity,path,{action,note},key,row.version):
     'partnerId' in row?demo().financeAction(admin,demoPartner,row,action,note):demo().ticketAction(admin,row,action,note)
    setData({...data,items:data.items.map(r=>r.id===row.id?next:r)})
   }
   show();say(next.title+' · '+statuses[kind][next.status])
  })
 }
 return <>
  <div className="cs-heading">
   <div><h1>{heading}</h1><p>{desc}</p></div>
   {data&&owner&&<button className="is-primary" disabled={!enabled} onClick={()=>show({type:'create'})}><Plus size={18}/>{labels.create}</button>}
  </div>
  {finance&&<aside className="cs-disclosure"><ShieldCheck size={20}/><span>
   {data&&owner&&!enabled&&<b>本中心暂未开通合作机构，可查历史记录。</b>}
   {identity===undefined?'当前为本地演示，资料不会对外发送。':''}平台不向农户收费，不办理贷款审批、放款或资金收付。机构回执只反映对接进度。
  </span></aside>}
  <section className="is-paper">
   <div className="cs-toolbar"><div className="cs-filter">{filters.map(f=><button key={f} aria-pressed={filter===f} onClick={()=>filterBy(f)}>{f}</button>)}</div>
    <Refresh refresh={()=>{say('');refresh()}}/></div>
   {message&&<p role="status" className="cs-success">{message}</p>}
   {!data?<Loading error={issue} refresh={refresh}/>:!items?.length?<Empty>{filter!=='全部'?'暂无符合条件的记录':finance?'暂无机构对接记录':'暂无报修记录'}</Empty>:
    items.map(r=>{
     const active=r.status==='submitted'||r.status==='accepted',forward=r.status==='submitted'?'accept':'complete'
     return <article className="cs-record" key={r.id}>
      <span className="cs-icon">{finance?<Handshake size={23}/>:<Wrench size={22}/>}</span>
      <Record row={r}/>
      {active&&<div className="cs-controls">{operator?<><button className="cs-subtle" onClick={()=>show({type:'reject',row:r})}>{labels.reject}</button>
       <button className="is-primary" onClick={()=>show({type:forward,row:r})}>{labels[forward]}</button></>:
       owner&&<button className="is-secondary" onClick={()=>show({type:'cancel',row:r})}>{labels.cancel}</button>}</div>}
     </article>
    })}
  </section>
  {dialog&&data&&<Modal title={labels[dialog.type]} lock={busy} close={()=>show()}>
   <form className="cs-form" onSubmit={submit}>
    {dialog.type==='create'?finance?<Consent partners={data.partners}/>:<Repair/>:<>
     <div className="cs-summary"><Record row={dialog.row}/></div>
     {finance&&dialog.type==='cancel'&&<p className="cs-alert">撤回后将停止对接，已经传给机构的资料不会自动删除。</p>}
     <label>{dialog.type==='reject'?'退回原因':dialog.type==='complete'?(finance?'对接结果':'维修结果'):'处理说明（选填）'}
      <textarea name="note" maxLength={200} rows={3} required={dialog.type==='complete'||dialog.type==='reject'}/></label>
    </>}
    <small>勿填写身份证号、卡号、联系方式等敏感信息。{finance?'本页仅用于对接，不涉及贷款审批与资金收付。':''}</small>
    <Confirm busy={busy} error={error} label={finance&&dialog.type==='create'?'授权并提交':'确认'+labels[dialog.type]}/>
   </form>
  </Modal>}
 </>
}
