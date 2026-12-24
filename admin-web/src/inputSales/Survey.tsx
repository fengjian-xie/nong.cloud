import {demoStorage} from './demoStorage'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {ArrowLeft,Download} from 'lucide-react'
import {listPath,request,type Page} from '../connected/client'
import {localDay,money} from './model'
import {validEvidence} from './assistedLedger'
import {SurveyEntries} from './SurveyEntries'
import {currentAllocations,downloadBasis,metrics,keys,purchaseStore,reportValues,type Allocation,type Basis,type Metric} from './surveyAllocation'
import logo from './logo.svg?inline'
import {Modal} from './Parts'
import './survey.css'
type Report={assisted?:boolean;evidence?:string;selfEntered?:boolean;id:string;revision:number;status:'submitted'|'approved'|'returned';reviewNote:string;totalFen:number}&Partial<Record<Metric,number>>
type Participant={assist?:boolean;id:string;subjectName:string;crop:string;town:string;areaMu:number;year:number;status:'candidate'|'recommended'|'confirmed'|'withdrawn';reference?:string;sampleCode?:string;version:number;report?:Report|null}
type Mode='登记意愿'|'台账代录'|'推荐候选'|'登记确认'|'撤回参与'|'填报成本'|'查看填报'|'审核填报'|'导出草稿'
const sv='/cost-survey/'
const labels={candidate:'自愿候选',recommended:'已推荐待确认',confirmed:'已登记主管部门确认',withdrawn:'已撤回',approved:'审核通过',returned:'退回补充',submitted:'待审核'}
const yr=Number(localDay().slice(0,4))
function demoFill(form:HTMLFormElement|null,values:Record<string,string>){
 for(const [name,value] of Object.entries(values)){
  const input=form?.elements.namedItem(name)
  if(input instanceof HTMLInputElement&&!input.value)input.value=value
 }
}
function demoStep(p?:Participant):{name:string;admin:boolean;mode:Mode}{
 if(!p||p.status==='withdrawn')return {name:'登记参与意愿',admin:false,mode:'登记意愿'}
 if(p.status==='candidate')return {name:'中心登记推荐',admin:true,mode:'推荐候选'}
 if(p.status==='recommended')return {name:'中心登记确认依据',admin:true,mode:'登记确认'}
 if(!p.report||p.report.status==='returned')return p.assist?{name:'经办人代录台账',admin:true,mode:'台账代录'}:{name:'种植户填报成本',admin:false,mode:'填报成本'}
 if(p.report.status==='submitted')return {name:p.report.assisted?'独立复核员审核':'中心审核填报',admin:true,mode:'审核填报'}
 return {name:'中心导出草稿',admin:true,mode:'导出草稿'}
}
async function pages<T>(path:string,identity:string){
 const out:T[]=[]
 for(let i=1;;i++){const p=await request<Page<T>>(listPath(sv+path,i,100),{identity});if(p.page!==i||!Array.isArray(p.items)||typeof p.hasNext!=='boolean'||p.hasNext&&!p.items.length)throw Error('分页数据异常。');out.push(...p.items);if(!p.hasNext)return out}
}
const demoKey='xq-survey-preview-v1'
export function Survey({identity,center,demo=false,back,overview}:{identity:string;center:boolean;demo?:boolean;back:()=>void;overview?:()=>void}){
 const [admin,asAdmin]=useState(center),[list,set]=useState<Participant[]>([]),[error,fail]=useState(''),[busy,wait]=useState(false),[mode,show]=useState<Mode>(),[row,choose]=useState<Participant>()
 const [rows,setRows]=useState<Allocation[]>([]),[lastBasis,saveBasis]=useState<Basis>()
 const current=list.find(t=>t.status!=='withdrawn'),step=demoStep(current)
 const [refresh,reload]=useState(0),[msg,say]=useState(''),key=useRef({data:'',id:''}),locked=useRef(false)
 useEffect(()=>{let stale=false
   if(demo){
    try{const data=JSON.parse(demoStorage.getItem(demoKey)||'[]');if(!Array.isArray(data))throw Error();set(data)}
    catch{fail('本机演示数据无法读取。')}
    return
   }
   pages<Participant>('participants',identity).then(v=>{if(!stale)set(v)}).catch(e=>{if(!stale)fail(e.message)})
   return()=>{stale=true}
 },[demo,identity,refresh])
 function open(view:Mode,r?:Participant){setRows([]);show(view);choose(r);fail('');say('')}
 function close(){setRows([]);show(undefined);choose(undefined);fail('')}
 function nextDemo(){
   asAdmin(step.admin);open(step.mode,step.mode==='导出草稿'?undefined:current)
 }
 function persist(r:Participant){
   const next=[r,...list.filter(i=>i.id!==r.id)]
   if(demo)demoStorage.setItem(demoKey,JSON.stringify(next))
   set(next);close();say('已保存。'+(demo?'仅为本机流程演示。':''))
 }
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(locked.current)return
  const form=new FormData(e.currentTarget),read=(k:string)=>String(form.get(k)||'').trim()
  const action=(e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')
  locked.current=true;wait(true);fail('')
  try{
    if(mode==='导出草稿'){
      const year=Number(read('year')),crop=read('crop')
      if(!admin||!crop)throw Error('请核对导出条件。')
      const rows=demo?list.filter(p=>p.year===year&&p.crop.toLowerCase()===crop.toLowerCase()&&p.status==='confirmed'&&p.report?.status==='approved').map(p=>({...p.report,year,crop,sampleCode:p.sampleCode})):await pages<Record<string,unknown>>('export?year='+year+'&crop='+encodeURIComponent(crop),identity)
      if(!rows.length)throw Error('没有符合该年度和品种的已审核数据。')
      const records=rows.map(r=>Object.fromEntries(['year','crop','sampleCode',...keys,'totalFen'].map(k=>[k,(r as Record<string,unknown>)[k]])))
      const payload={schema:'xiangqiao.cost-survey.v1',preview:true,example:demo,currency:'CNY',records}
      const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));a.download='农产品成本调查-内部草稿-'+year+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
      close();say('已导出 '+records.length+' 条内部草稿，未向外部发送。');return
    }
    let body:Record<string,unknown>,path='participants'
    let next:Participant
    if(!row){
      const entry={...(read('assist')==='on'?{assist:true}:{}),town:read('town'),crop:read('crop'),year:Number(read('year')),areaMu:Number(read('areaMu'))}
      if(admin||!entry.crop||!entry.town)throw Error('请填写品种和乡镇。')
      if(!/^[\p{Script=Han}A-Za-z0-9（）()·._ -]{1,40}$/u.test(entry.crop)||/[0-9]{7,}/.test(entry.crop))throw Error('请只填写作物或品种名称。')
      if(list.some(t=>t.year===entry.year&&t.crop.toLowerCase()===entry.crop.toLowerCase()))throw Error('该年度已登记此品种。')
      body=entry;next={id:crypto.randomUUID(),subjectName:'示例种植户',status:'candidate',version:1,...entry}
    }else{
      path+='/'+encodeURIComponent(row.id)
      next={...row,version:row.version+1}
      if(mode==='填报成本'||mode==='台账代录'){
        const assisted=mode==='台账代录',evidence=read('evidence')
        if(assisted&&read('readingLedger'))throw Error('请等台账读取完成。')
        if(assisted&&(!row.assist||!validEvidence(evidence)))throw Error('请核实代录授权和台账编号。编号由 4 至 48 位字母、数字、点、横线或下划线组成，勿填写个人信息。')
        path+=assisted?'/assisted-reports':'/reports'
        if(admin!==assisted||row.status!=='confirmed'||row.report&&row.report.status!=='returned')throw Error('当前状态无法填报。')
        const report=reportValues(form,rows)
        if(rows.length&&!currentAllocations(rows,await purchaseStore(identity,demo).tickets(),row.year))throw Error('购入凭据已有变化，请移除受影响的分摊，更新凭据后再核对。')
        const totalFen=keys.filter(k=>k.endsWith('Fen')&&k!=='outputFen').reduce((a,k)=>a+report[k],0)
        body=assisted?{...report,evidence}:report;next.report={...report,assisted,evidence,id:crypto.randomUUID(),revision:(row.report?.revision||0)+1,status:'submitted',totalFen,reviewNote:''}
      }else if(mode==='审核填报'&&row.report){
        if(!admin||row.report.selfEntered||row.status!=='confirmed'||!['approve','return'].includes(action??''))throw Error('请选择明确的审核操作。')
        const status=action==='approve'?'approved':'returned',reviewNote=read('reviewNote')
        if(row.report.status!=='submitted'&&!(row.report.status==='approved'&&status==='returned'))throw Error('当前填报无法重复审核。')
        if(status==='returned'&&!reviewNote)throw Error('请填写需要补充的内容。')
        path+='/reports/'+encodeURIComponent(row.report.id)+'/review'
        body={status,reviewNote};next.report={...row.report,status,reviewNote}
      }else{
        path+='/status'
        const status=mode==='推荐候选'?'recommended':mode==='登记确认'?'confirmed':'withdrawn'
        if(status==='withdrawn'?admin||row.status==='withdrawn':!admin||row.status!==(status==='confirmed'?'recommended':'candidate'))throw Error('请按登记、推荐、确认的顺序办理。')
        body={status};next.status=status;if(status==='withdrawn')next.assist=false
        if(status==='confirmed'){
          if(!read('reference')||!/^[A-Za-z0-9._-]{1,48}$/.test(read('sampleCode')))throw Error('需填写正式确认依据和调查编码。')
          next.reference=read('reference');next.sampleCode=read('sampleCode')
          body={status,reference:next.reference,sampleCode:next.sampleCode}
        }
      }
    }
    const data=JSON.stringify([path,body,row?.version])
    if(key.current.data!==data)key.current={data,id:crypto.randomUUID()}
    const value=demo?next:await request<Participant>(sv+path,{identity,method:'POST',body,key:key.current.id,version:row?.version})
    if(mode==='填报成本'&&value.report)saveBasis(rows.length?{year:value.year,crop:value.crop,revision:value.report.revision,rows}:undefined)
    persist(value);key.current.data=''
  }catch(e){fail(e instanceof Error?e.message:'提交失败。')}
  finally{wait(false);locked.current=false}
 }
 const year=<label>调查年度<input name="year" type="number" min="2000" max={yr+1} required defaultValue={demo&&mode==='导出草稿'?current?.year??yr:yr}/></label>
 const crop=<label>调查品种<input name="crop" defaultValue={demo&&mode==='导出草稿'?current?.crop:''} placeholder="例如葡萄" maxLength={40} required/></label>
 const r=row?.report
 return <div className="is-app survey">
 <header className="is-head"><div className="is-head-in"><div className="is-logo"><img src={logo} alt="乡桥农业"/><b>农产品成本调查</b></div><button onClick={back}><ArrowLeft size={16}/>工作台</button></div></header>
 <main><section className="is-title"><h1>{admin?'辖区调查管理':'参与成本调查'}</h1><span>{demo?'本机演示 · 虚拟主体':'调查对象由主管部门选定'}</span>
 {demo&&<div className="is-switch"><button aria-pressed={!admin} onClick={()=>asAdmin(false)}>种植户</button><button aria-pressed={admin} onClick={()=>asAdmin(true)}>县域中心</button></div>}</section>
 <div className="is-paper"><div className="sv-actions"><strong>{admin?'候选与定点名册':'我的调查档案'}</strong>
 {overview&&<button onClick={overview}>地方特色调查</button>}<button onClick={()=>{reload(v=>v+1);fail('');say('')}}>刷新</button>{admin?<button className="is-primary" onClick={()=>open('导出草稿')}><Download size={17}/>导出草稿</button>:<button className="is-primary" onClick={()=>open('登记意愿')}>登记参与意愿</button>}</div>
 <p>{demo?'当前为模拟流程，不产生任何定点资格。':''}登记和推荐均不代表已入选。由主管部门确定调查品种和样本，平台仅记录确认依据。数据不会自动外发。</p>
  {demo&&<div className="sv-flow"><div><strong>模拟办理{current?' · '+current.crop:''}</strong><small>逐步切换种植户与中心，所有操作仅在本机演示。</small></div><button className="is-secondary" onClick={nextDemo}>下一步 · {step.name}</button></div>}
 {!admin&&lastBasis&&<button onClick={()=>downloadBasis(lastBasis,demo)}><Download size={16}/>下载本次个人分摊依据</button>}
 {msg&&<p role="status">{msg}</p>}{error&&!mode&&<p role="alert" className="is-error">{error}</p>}
 {list.map(p=><div className="sv-item" key={p.id}><div><strong>{p.year} 年 · {p.crop}</strong><small>{p.subjectName}&emsp;{p.town}&emsp;{p.areaMu} 亩</small></div>
 <div>{labels[p.status]}{p.assist&&p.status!=='withdrawn'&&<small>已授权年度代录</small>}{p.sampleCode&&<small>{p.sampleCode}</small>}{p.report&&<small>第 {p.report.revision} 版 · {labels[p.report.status]} · {money(p.report.totalFen)}</small>}</div>
 <div>
 {admin&&p.status==='candidate'&&<button className="is-secondary" onClick={()=>open('推荐候选',p)}>登记推荐</button>}
 {admin&&p.status==='recommended'&&<button className="is-secondary" onClick={()=>open('登记确认',p)}>登记确认依据</button>}
 {p.status==='confirmed'&&p.report&&<button onClick={()=>open(admin&&!p.report?.selfEntered&&p.report?.status!=='returned'?'审核填报':'查看填报',p)}>{admin&&!p.report.selfEntered&&p.report.status!=='returned'?'审核':'查看'}</button>}
 {admin&&p.report?.selfEntered&&p.report.status==='submitted'&&<small>等待另一位经办人复核</small>}
 {admin&&p.assist&&p.status==='confirmed'&&(!p.report||p.report.status==='returned')&&<button className="is-primary" onClick={()=>open('台账代录',p)}>代录年度台账</button>}
 {!admin&&p.status==='confirmed'&&(!p.report||p.report.status==='returned')&&<button className="is-primary" onClick={()=>open('填报成本',p)}>填报成本</button>}
 {!admin&&p.status!=='withdrawn'&&<button onClick={()=>open('撤回参与',p)}>撤回</button>}</div></div>)}
 {!list.length&&<div className="is-empty">暂无调查登记</div>}
 </div>
 {mode&&<Modal title={mode} close={close} lock={busy}><form className="is-form" onSubmit={submit}>
 {row&&<b>{row.subjectName} · {row.crop} · {row.year} 年</b>}
 {demo&&mode==='登记意愿'&&<button type="button" className="is-secondary" onClick={e=>demoFill(e.currentTarget.form,{crop:'葡萄',town:'溪潭镇',areaMu:'8'})}>填写模拟登记资料</button>}
 {mode==='登记意愿'&&<>{year}{crop}<label>乡镇<input required name="town" maxLength={60}/></label><label>种植面积（亩）<input type="number" name="areaMu" step="0.001" min="0.001" max={1e9} required/></label><label className="sv-wish"><input type="checkbox" required/>本人自愿参加候选，允许本中心用于调查选点。</label>
 <label className="sv-wish"><input type="checkbox" name="assist"/>可选 · 授权本中心经办人按已核对台账代录本年度、本品种的成本与产出。</label>
 <small>不开放个人购货明细。代录由另一人复核。请在首次登记时选择，当前不能事后补开。</small></>}
 {mode==='推荐候选'&&<p>仅登记推荐进度，不代为提交，不授予定点资格。</p>}
 {mode==='登记确认'&&<><p>仅在取得主管部门正式依据后登记。请核对年度、品种和调查对象。</p><label>确认文件或记录编号<input name="reference" maxLength={120} required/></label><label>调查编码<input name="sampleCode" maxLength={48} pattern="[a-zA-Z0-9._\-]+" required/></label>
 {demo&&<button type="button" className="is-secondary" onClick={e=>demoFill(e.currentTarget.form,{reference:'模拟确认依据，仅限演示',sampleCode:'DEMO-'+row?.year+'-'+list.length})}>填写模拟确认依据</button>}</>}
 {mode==='撤回参与'&&<p>撤回后停止参与、代录及后续导出，保留既有历史供核查。同一主体当年不能重新登记该品种。</p>}
 {mode==='导出草稿'&&<>{year}{crop}<p>只包含已确认、已审核的样本编码及调查数据。该文件用于授权核对，尚未提交给发改部门。</p></>}
 {(mode==='填报成本'||mode==='台账代录')&&row&&<SurveyEntries identity={identity} assisted={mode==='台账代录'} sampleCode={row.sampleCode} demo={demo} previous={r??undefined} busy={busy}
   basis={{year:row.year,crop:row.crop,revision:(r?.revision??0)+1,rows}} onRows={setRows}/>}
 {(mode==='查看填报'||mode==='审核填报')&&r&&<>{r.assisted&&<p>中心代录 · 核对凭据 {r.evidence}。须由其他人员复核。</p>}<div className="is-fields">{keys.map(k=><span key={k}>{metrics[k]}&emsp;{k.endsWith('Fen')?money(r[k]):r[k]}</span>)}</div><strong>成本合计&emsp;{money(r.totalFen)}</strong><p>{r.reviewNote}</p></>}
 {mode==='审核填报'&&<><label>复核意见<input name="reviewNote" maxLength={200}/></label><button className="is-secondary" value="return" disabled={busy}>退回补充</button></>}
 {mode==='台账代录'&&<label className="sv-wish"><input type="checkbox" required/>已核对获授权的年度台账和实际耗用，未把购入、交售直接视作成本或产量。</label>}
 {error&&<p className="is-error" role="alert">{error}</p>}
 {mode!=='查看填报'&&!(mode==='审核填报'&&r?.status==='approved')&&<button className="is-primary" disabled={busy} value="approve">{mode==='审核填报'?'审核通过':mode}</button>}
 </form></Modal>}</main></div>
}
