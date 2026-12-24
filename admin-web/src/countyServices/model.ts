import {listPath,request,type Page} from '../connected/client'

export const views={finance:'供应链金融',training:'农事培训',repair:'设备维修',rankings:'分类排行榜'}
export type View=keyof typeof views
export type Scope={identity?:string;admin:boolean}
export type ActionProps=Scope&{demoPartner?:string;onLock:(busy:boolean)=>void}
export const devices=['喷雾器','定位器','灌溉设备','农机','植保无人机','冷链设备','其他设备'] as const
export type TicketInput={kind:'repair';title:string;detail:string;amountFen:null}
export type Ticket=TicketInput&{id:string;subjectName:string;status:'submitted'|'accepted'|'completed'|'rejected'|'cancelled';version:number;note:string;createdAt:string}
export type TicketAction='accept'|'complete'|'reject'|'cancel'
export type CourseInput={title:string;location:string;startsAt:string;capacity:number}
export type Course=CourseInput&{id:string;enrolled:number;attended:number;mine:'enrolled'|'attended'|null;version:number;status:'open'|'closed'}
export type Registration={id:string;subjectName:string;status:'enrolled'|'attended'}
export type CourseAction={action:'join'|'leave'|'close'}|{action:'attend';registrationId:string}
export const boards={
 produce:{label:'农产品交售',unit:'千克',basis:'按作物汇总已关联收购单的净重'},
 training:{label:'培训出席',unit:'人次',basis:'按培训类别汇总已登记的出席人次'},
 repair:{label:'设备维修',unit:'单',basis:'按设备类型汇总已完成的维修单'},
 services:{label:'农事服务',unit:'单',basis:'按服务类别汇总已验收的农服工单'}
}
export type BoardKind=keyof typeof boards
export type Rank={label:string;value:number}
export type Rankings={year:number;boards:{kind:BoardKind;rows:Rank[]}[]}
export const currentYear=()=>new Date(Date.now()+8*3600000).getUTCFullYear()
export const base='/county-services'
export async function allPages<T>(path:string,identity:string,signal?:AbortSignal){
 const items:T[]=[],seen=new Set<string>()
 for(let p=1;;p++){
  const page=await request<Page<T>>(listPath(base+path,p,100),{identity,signal})
  if(page.page!==p||!Array.isArray(page.items)||typeof page.hasNext!=='boolean'||page.hasNext&&!page.items.length)throw Error('列表页码异常，请刷新。')
  for(const row of page.items){
   const id=(row as {id?:string})?.id
   if(!id||seen.has(id))throw Error('数据已更新，请刷新列表。')
   seen.add(id);items.push(row)
  }
  if(!page.hasNext)return items
 }
}
export function send<T>(identity:string,path:string,body:unknown,key:string,version?:number){
 return request<T>(base+path,{identity,body,key,method:'POST',version})
}
export const route=(kind:'courses'|'tickets'|'finance',id:string)=>'/'+kind+'/'+encodeURIComponent(id)
export function verifyText(raw:string,limit:number,min=2){
 const value=raw.trim()
 if(value.length<min||value.length>limit)throw Error('请核对填写内容，长度应为 '+min+' 到 '+limit+' 字。')
 if(/[\p{Cc}\p{Cf}]|xqq?1-|:\/\/|\d{11,}|1[3-9]\d[ ._-]?\d{4}[ ._-]?\d{4}|@/iu.test(value))throw Error('请移除换行、链接、卡片标识和个人联系方式。')
 return value
}
export function validCourse(data:CourseInput){
 verifyText(data.title,60);verifyText(data.location,60)
 if(!Number.isInteger(data.capacity)||data.capacity<1||data.capacity>1000)throw Error('名额应为 1 至 1000 的整数。')
 if(!(Date.parse(data.startsAt)>Date.now()))throw Error('开课时间应晚于当前时间。')
}
export function offer(c:Course,now:number){
 if(c.status==='closed')return '已结课'
 if(Date.parse(c.startsAt)<=now)return '已开课'
 return c.enrolled<c.capacity?'报名中':'已满额'
}
export function validRankings(data:Rankings,year:number){
 if(!data||data.year!==year||!Array.isArray(data.boards)||data.boards.length!==4)throw Error('排行范围异常，请刷新。')
 const seen=new Set<string>()
 for(const b of data.boards){
  if(!Object.hasOwn(boards,b.kind)||seen.has(b.kind)||!Array.isArray(b.rows)||b.rows.length>10)throw Error('榜单类型或记录条数有误。')
  seen.add(b.kind)
  for(const [i,r] of b.rows.entries()){
   if(!r||typeof r.label!=='string'||!r.label.trim()||!Number.isFinite(r.value)||r.value<=0||
     (b.kind!=='produce'&&!Number.isSafeInteger(r.value))||i>0&&r.value>b.rows[i-1].value)throw Error('榜单数据尚未核实。')
  }
 }
 return data
}

export type Partners={partner:boolean;items:{id:string;name:string}[]}
export type FinanceInput={partnerId:string;title:string;detail:string;amountFen:number;consent:true}
export type Finance=Omit<Ticket,'kind'|'amountFen'>&Omit<FinanceInput,'consent'|'amountFen'>&{partnerName:string;amountFen:number|null}
export function toFen(value:string){
 const match=/^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(value.trim())
 const n=match?Number(match[1])*100+Number((match[2]||'').padEnd(2,'0')):0
 if(!n||n>100000000000)throw Error('意向金额应在 0.01 至 10 亿元之间，最多两位小数。')
 return n
}
