import {mockIntakes} from '../intakes/demo'
import {type Finance,type FinanceInput,boards,devices,validCourse,verifyText,type BoardKind,type Course,type CourseAction,type CourseInput,type Rankings,type Registration,type Ticket,type TicketAction,type TicketInput} from './model'

const stamp=(mins=0)=>new Date(Date.now()+mins*60_000).toISOString()
const subject='模拟种植户'
const changed=()=>Error('记录已变化，请刷新后再操作。')
const forbidden=()=>Error('当前身份或业务状态不允许此操作。')
const nowYear=(time:string)=>new Date(Date.parse(time)+8*3600_000).getUTCFullYear()

// Demonstration data live only in this tab's module. No real operator data is mirrored.
export const demoPartners=[{id:'pilot-a',name:'演示机构甲'},{id:'pilot-b',name:'演示机构乙'}]
export function makeDemo(){
 const course=(id:string,title:string,location:string,offset:number,capacity:number):Course=>({
   id,title,location,startsAt:stamp(offset),capacity,enrolled:0,attended:0,mine:null,version:1,status:'open'
 })
 const courses=[course('one','果园水肥管理与冬季修剪','溪潭镇农事服务站',1440,24),
   course('two','农事记录与产地追溯实操','县域农事服务中心',2880,30),
   {...course('started','农机维修','农机服务实训室',-30,12),enrolled:1,mine:'enrolled' as const}]
 type Checked=Registration&{at?:string}
 const people=new Map<string,Checked[]>([['started',[{id:'learner',subjectName:subject,status:'enrolled'}]]])
 const tickets:(Ticket&{finishedAt?:string})[]=[
  {id:'sprayer',kind:'repair',title:'喷雾器',detail:'背负式电动喷雾器，水泵运转但不出液。',amountFen:null,subjectName:subject,status:'submitted',version:1,note:'',createdAt:stamp(-14)},
  {id:'locator',kind:'repair',title:'定位器',detail:'农具定位器连续两次作业未回传轨迹。',amountFen:null,subjectName:subject,status:'accepted',version:2,note:'已收件，等待检测。',createdAt:stamp(-90)}
 ]
 const completedAt=new Map([['demo-introduction',stamp()]])
 const finance:Finance[]=[{
  id:'demo-introduction',partnerId:demoPartners[0].id,partnerName:demoPartners[0].name,subjectName:subject,
  title:'模拟 · 葡萄采收周转',detail:'已整理交售凭据，模拟资料对接。',amountFen:null,
  createdAt:stamp(-1440),status:'completed',version:3,note:'模拟机构已完成资料对接，无放款或资金交易。'
 }]
 function getFinance(partner?:string){
  return finance.filter(t=>!partner||partner===t.partnerId&&t.status!=='cancelled').map(t=>({...t}))
 }
 function addFinance(admin:boolean,partner:string|undefined,input:FinanceInput){
  const org=demoPartners.find(t=>t.id===input.partnerId)
  if(!org||admin||partner||input.consent!==true)throw forbidden()
  const {title,detail,partnerId,amountFen}=input
  if(!Number.isSafeInteger(amountFen)||amountFen<=0||amountFen>1e11)throw Error('请核对意向金额。')
  verifyText(title,60);verifyText(detail,300)
  const t:Finance={id:crypto.randomUUID(),title,detail,partnerId,partnerName:org.name,amountFen,subjectName:subject,
   status:'submitted',version:1,createdAt:stamp(),note:''}
  finance.unshift(t)
  return {...t}
 }
 function financeAction(admin:boolean,partner:string|undefined,item:Finance,action:TicketAction,note:string){
  const t=finance.find(x=>x.id===item.id)
  if(!t||t.version!==item.version)throw changed()
  if(admin||partner&&partner!==t.partnerId||!['submitted','accepted'].includes(t.status))throw forbidden()
  if(action==='complete'||action==='reject'||note)verifyText(note,200,1)
  if(!partner&&action==='cancel')t.status='cancelled'
  else if(partner&&action==='accept'&&t.status==='submitted')t.status='accepted'
  else if(partner&&action==='complete'&&t.status==='accepted'){t.status='completed';completedAt.set(t.id,stamp())}
  else if(partner&&action==='reject')t.status='rejected'
  else throw forbidden()
  t.version++;t.note=note
  return {...t}
 }
 const trainingNames=new Set('安全用药 农机安全 农机操作 农机维修 设备维修 农事培训 田间管理 果树修剪 葡萄修剪 葡萄种植 葡萄栽培 病虫害防治 绿色防控 测土配方施肥 水肥管理 茶园管理 茶叶加工 农产品电商 农产品质量安全 农产品溯源 农产品追溯 农事记录 成本调查 安全生产 农事卡使用 植保无人机操作'.split(' '))
 const crops=new Set('葡萄 巨峰葡萄 阳光玫瑰 茶叶 茶树 白茶 红茶 绿茶 水稻 稻谷 玉米 小麦 大豆 甘薯 马铃薯 花生 油菜 蔬菜 水果 苹果 香蕉 猕猴桃 蓝莓 草莓 西瓜 柑橘 柑桔 柚子 蜜柚 脐橙 桃 梨 李子 枇杷 杨梅 龙眼 荔枝 百香果 火龙果 食用菌 香菇 银耳 竹笋 黄瓜 辣椒 番茄 西红柿 白菜 萝卜 花菜 姜 大蒜'.split(' '))
 function getCourses(admin:boolean){
  return courses.map(c=>({...c,mine:admin?null:c.mine}))
 }
 function addCourse(admin:boolean,input:CourseInput){
   if(!admin)throw forbidden()
   validCourse(input)
   const next={...input,id:crypto.randomUUID(),enrolled:0,attended:0,mine:null,version:1,status:'open' as const}
   courses.unshift(next)
   return {...next}
 }
 function roster(admin:boolean,id:string){
  if(!admin)throw forbidden()
  return (people.get(id)??[]).map(({id,subjectName,status})=>({id,subjectName,status}))
 }
 function courseAction(admin:boolean,item:Course,body:CourseAction){
  const c=courses.find(x=>x.id===item.id)
  if(!c||item.version!==c.version)throw changed()
  if(c.status==='closed')throw forbidden()
  const started=Date.parse(c.startsAt)<=Date.now()
  const list=people.get(c.id)??[]
  if(body.action==='join'){
   if(admin||started||c.mine||list.length>=c.capacity)throw forbidden()
   list.push({id:crypto.randomUUID(),subjectName:subject,status:'enrolled'})
   c.mine='enrolled'
  }else if(body.action==='leave'){
   const idx=list.findIndex(t=>t.subjectName===subject)
   if(admin||started||c.mine!=='enrolled'||idx<0)throw forbidden()
   list.splice(idx,1);c.mine=null
  }else if(body.action==='attend'){
   const r=list.find(x=>x.id===body.registrationId)
   if(!admin||!started||!r||r.status!=='enrolled')throw forbidden()
   r.status='attended';r.at=stamp()
   if(r.subjectName===subject)c.mine='attended'
  }else if(body.action==='close'&&admin&&started)c.status='closed'
  else throw forbidden()
  people.set(c.id,list)
  c.enrolled=list.length;c.attended=list.filter(r=>r.status==='attended').length;c.version++
  return {...c,mine:admin?null:c.mine}
 }
 function addTicket(admin:boolean,input:TicketInput){
  if(admin)throw forbidden()
  if(input.kind==='repair'&&(!devices.some(t=>input.title===t)||input.amountFen!==null))throw Error('请选择设备类型。')
  verifyText(input.detail,300);verifyText(input.title,60)
  const t={...input,id:crypto.randomUUID(),subjectName:subject,status:'submitted' as const,createdAt:stamp(),version:1,note:''}
  tickets.unshift(t)
  return {...t}
 }
 function ticketAction(admin:boolean,ticket:Ticket,action:TicketAction,note:string){
  const t=tickets.find(x=>x.id===ticket.id)
  if(!t||t.version!==ticket.version)throw changed()
  if(!['submitted','accepted'].includes(t.status))throw forbidden()
  if(action==='complete'||action==='reject'||note)verifyText(note,200,1)
  if(action==='cancel'&&!admin)t.status='cancelled'
  else if(action==='reject'&&admin)t.status='rejected'
  else if(action==='accept'&&admin&&t.status==='submitted')t.status='accepted'
  else if(action==='complete'&&admin&&t.status==='accepted'){t.status='completed';t.finishedAt=stamp()}
  else throw forbidden()
  t.note=note;t.version++
  return {...t}
 }
 async function rankings(year:number):Promise<Rankings>{
  const values:Record<BoardKind,Map<string,number>>={produce:new Map(),training:new Map(),repair:new Map(),services:new Map()}
  function collect(kind:BoardKind,label:string,at:string,count=1){
    if(nowYear(at)===year)values[kind].set(label,(values[kind].get(label)??0)+count)
  }
  for(const r of await mockIntakes().list())if(r.status==='linked'&&r.activityId)collect('produce',crops.has(r.crop)?r.crop:'其他作物',r.receivedAt,r.netGrams)
  for(const c of courses)for(const p of people.get(c.id)??[])if(p.status==='attended'&&p.at)collect('training',trainingNames.has(c.title)?c.title:'其他培训',p.at)
  for(const t of tickets)if(t.kind==='repair'&&t.status==='completed'&&t.finishedAt)collect('repair',t.title,t.finishedAt)
  // Legacy demo work orders have only a planned date. Leave this board empty without a dated acceptance.
  return {year,boards:(Object.keys(boards) as BoardKind[]).map(kind=>({kind,rows:Array.from(values[kind],([label,n])=>({label,value:kind==='produce'?n/1000:n}))
    .sort((a,b)=>b.value-a.value||a.label.localeCompare(b.label,'zh')).slice(0,10)}))}
 }
 function completedIntroductions(year:number){
  return [...completedAt.values()].filter(date=>nowYear(date)===year).length
 }
 return {completedIntroductions,getFinance,addFinance,financeAction,getCourses,roster,addCourse,courseAction,rankings,tickets,addTicket,ticketAction}
}
let memory:ReturnType<typeof makeDemo>|undefined
export function demo(){return memory??=makeDemo()}
