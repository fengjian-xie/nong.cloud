import {useCallback,useEffect,useState,type FormEvent} from 'react'
import {Check,MapPin,Plus,Users} from 'lucide-react'
import {Modal} from '../inputSales/Parts'
import {localTime} from '../inputSales/model'
import {allPages,offer,route,send,validCourse,verifyText,type ActionProps,type Course,type CourseAction,type Registration} from './model'
import {demo} from './demo'
import {Confirm,Empty,Loading,Refresh} from './ui'
import {useAction,useLoad} from './hooks'

const prompts={join:'确认报名',leave:'取消报名',close:'确认结课',roster:'报名与签到'}
type Dialog={id:string;type:keyof typeof prompts}|{type:'create'}
const field=(f:FormData,k:string)=>String(f.get(k)??'').trim()
function Roster({identity,c,canAttend,attend,busy,error}:{identity?:string;c:Course;canAttend:boolean;attend:(r:Registration)=>void;busy:boolean;error:string}){
 const get=useCallback(async (signal:AbortSignal)=>identity===undefined?demo().roster(true,c.id):
  allPages<Registration>(route('courses',c.id)+'/roster',identity,signal),[identity,c.id])
 const {data,refresh,error:issue}=useLoad(get)
 return <>
  <small>已报名 {c.enrolled} 家 · 已签到 {c.attended} 家{canAttend?'':c.status==='closed'?' · 已结课':' · 开课后可登记签到'}</small>
  {error&&<p className="cs-alert" role="alert">{error}</p>}
  {!data?<Loading error={issue} refresh={refresh}/>:!data.length?<Empty>还没有主体报名</Empty>:data.map(r=>
   <div key={r.id} className="cs-person"><b>{r.subjectName}</b>
    {r.status==='attended'?<span className="cs-tag"><Check size={15}/>已签到</span>:canAttend?
     <button disabled={busy} className="is-primary" onClick={()=>attend(r)}>登记签到</button>:<small>未签到</small>}
   </div>)}
 </>
}
export function Training({admin,identity,onLock}:ActionProps){
 const [filter,filterBy]=useState('全部'),[dialog,open]=useState<Dialog>(),[now,tick]=useState(Date.now),[message,say]=useState('')
 useEffect(()=>{const id=setInterval(()=>tick(Date.now()),15000);return()=>clearInterval(id)},[])
 const get=useCallback(async (signal:AbortSignal)=>identity===undefined?demo().getCourses(admin):
   allPages<Course>('/courses',identity,signal),[identity,admin])
 const {data,refresh,setData,error:issue}=useLoad(get)
 const {busy,error,run,warn}=useAction(onLock)
 const filters=admin?['全部','未开课','已开课','已结课']:['全部','可报名','我已报名','已结课']
 const rows=data?.filter(c=>{
   if(filter==='我已报名')return !!c.mine
   if(filter==='未开课')return c.status==='open'&&Date.parse(c.startsAt)>now
   if(filter==='可报名')return offer(c,now)==='报名中'&&!c.mine
   return filter==='全部'||offer(c,now)===filter
 })??[]
 const target=dialog&&dialog.type!=='create'?data?.find(c=>c.id===dialog.id):undefined
 function show(d?:Dialog){warn('');open(d);if(d)say('')}
 function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const form=new FormData(e.currentTarget)
  run(Object.fromEntries(form),async key=>{
   const raw=field(form,'start')
   if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(raw))throw Error('请选择开课日期与时间。')
   const input={title:verifyText(field(form,'title'),60),location:verifyText(field(form,'location'),60),capacity:Number(field(form,'capacity')),startsAt:new Date(raw+':00+08:00').toISOString()}
   validCourse(input)
   const added=identity===undefined?demo().addCourse(admin,input):await send<Course>(identity,'/courses',input,key)
   setData(list=>[added,...(list??[])]);filterBy('全部');show();say('已发布培训班。')
  })
 }
 function action(c:Course,body:CourseAction){
  const path=route('courses',c.id)+'/actions'
  run({path,body,version:c.version},async key=>{
   const next=identity===undefined?demo().courseAction(admin,c,body):await send<Course>(identity,path,body,key,c.version)
   setData(list=>list?.map(x=>x.id===c.id?next:x));tick(Date.now())
   if(body.action!=='attend'){
    show();say({join:'报名成功，请按时到场。',leave:'已取消报名。',close:'已结课。'}[body.action])
   }
  })
 }
 return <>
 <div className="cs-heading"><div><h1>农事培训</h1><p>{admin?'发布培训班，开课后按到场主体登记签到。':'每个经营主体占一个名额，开课前可取消报名。'}</p></div>
  {admin&&<button className="is-primary" disabled={!data} onClick={()=>show({type:'create'})}><Plus size={18}/>发布培训班</button>}
 </div>
 <section className="is-paper">
  <div className="cs-toolbar"><div className="cs-filter">{filters.map(f=><button key={f} aria-pressed={filter===f} onClick={()=>filterBy(f)}>{f}</button>)}</div>
   <Refresh refresh={()=>{say('');refresh()}}/></div>
  {message&&<p role="status" className="cs-success">{message}</p>}
  {!data?<Loading error={issue} refresh={refresh}/>:rows.length===0?<Empty>暂无符合条件的培训班</Empty>:rows.map(c=>{
   const status=offer(c,now),time=localTime(c.startsAt)
   return <article className="cs-course" key={c.id}>
    <div className="cs-date"><b>{time.slice(5,10).replace('-',' / ')}</b><span>{time.slice(11,16)}</span></div>
    <div className="cs-course-main">
     <div className="cs-line"><h2>{c.title}</h2><span className={'cs-tag '+(status==='已结课'?'cs-grey':status==='已开课'?'cs-amber':'')}>{status}</span>
      {c.mine&&<span className="cs-tag"><Check size={14}/>{c.mine==='attended'?'已签到':'已报名'}</span>}
     </div>
     <p className="cs-location"><MapPin size={16}/>{c.location} · {time.slice(0,4)} 年</p>
    </div>
    <div className="cs-capacity"><span><Users size={15}/>报名 {c.enrolled} / {c.capacity}</span>
      {admin&&<small>已签到 {c.attended} 家</small>}<progress max={c.capacity} value={c.enrolled} aria-label="报名名额"/></div>
    <div className="cs-controls">
     {admin?<><button className="is-secondary" onClick={()=>show({type:'roster',id:c.id})}>{status==='已开课'?'现场签到':'报名名单'}</button>
      {status==='已开课'&&<button className="is-primary" onClick={()=>show({type:'close',id:c.id})}>结课</button>}</>:
       (status==='报名中'||status==='已满额')&&(c.mine?<button className="is-secondary" onClick={()=>show({type:'leave',id:c.id})}>取消报名</button>:
        <button className="is-primary" disabled={status==='已满额'} onClick={()=>show({type:'join',id:c.id})}>{status==='已满额'?'已满额':'立即报名'}</button>)}
    </div>
   </article>
  })}
 </section>
 {dialog?.type==='create'&&admin&&<Modal title="发布培训班" lock={busy} close={()=>show()}>
   <form className="cs-form" onSubmit={save}>
    <label>课程名称<input required name="title" minLength={2} maxLength={60} placeholder="如 果园水肥管理实操"/></label>
    <label>培训地点<input required name="location" minLength={2} maxLength={60} placeholder="服务站或实训室"/></label>
    <label>开课时间（北京时间）<input required name="start" type="datetime-local" min={localTime(new Date(now+60000).toISOString()).replace(' ','T')}/></label>
    <label>报名名额（家）<input required name="capacity" type="number" inputMode="numeric" min={1} max={1000} defaultValue={30}/></label>
    <small>课程名称将用于培训出席榜。请勿填写个人姓名、联系方式或卡片信息。</small>
    <Confirm busy={busy} error={error} label="确认发布"/>
   </form>
 </Modal>}
 {target&&dialog&&dialog.type!=='create'&&<Modal title={prompts[dialog.type]} lock={busy} close={()=>show()}>
  <div className="cs-summary"><b>{target.title}</b><p>{localTime(target.startsAt)} · {target.location}</p></div>
  {dialog.type==='roster'&&admin?<Roster key={target.version} c={target} identity={identity} busy={busy} error={error} canAttend={offer(target,now)==='已开课'}
    attend={r=>action(target,{action:'attend',registrationId:r.id})}/>:
   dialog.type!=='roster'&&<form className="cs-form" onSubmit={e=>{e.preventDefault();if(dialog.type!=='roster')action(target,{action:dialog.type})}}>
   <p>{dialog.type==='close'?'已签到 '+target.attended+' / '+target.enrolled+' 家。结课后无法补签，请确认名单无误。':dialog.type==='leave'?'取消后名额将释放。':'使用当前主体报名，签到由中心在现场登记。'}</p>
   <Confirm busy={busy} error={error} label={dialog.type==='leave'?'确认取消报名':prompts[dialog.type]}/>
  </form>}
 </Modal>}
 </>
}
