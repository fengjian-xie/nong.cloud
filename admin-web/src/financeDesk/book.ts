import {listPath,request,type Page} from '../connected/client'
import {base} from '../countyServices/model'
import {demo} from '../countyServices/demo'
import {demoStorage} from '../inputSales/demoStorage'
export const categories={partner:'机构合作服务',training:'农事培训',repair:'设备维修',delivery:'产地交付',farm:'农事服务',operations:'日常运营',other:'其他'}
export const statuses={forecast:'预计',confirmed:'已确认',partial:'部分收付',settled:'已对清',void:'已作废'}
export const actions={forecast:'预计金额',confirm:'业务已确认',record:'收付入账',reverse:'流水已冲正',void:'记录已作废'}
export type Category=keyof typeof categories
export type Direction='income'|'expense'
export type Action=keyof typeof actions
export type Entry={direction:Direction;category:Category;amountFen:number;counterparty:string;reference:string;businessDate:string;memo:string;requestId:string|null}
export type Line=Entry&{id:string;recordedFen:number;version:number;status:keyof typeof statuses}
export type Item={version:number;reference:string;action:Action;amountFen:number;eventDate:string;reversedVersion:number|null}
export function yuan(f:number|bigint){
 const n=BigInt(f),v=n<0n?-n:n
 return (n<0n?'−':'')+'¥'+(v/100n).toLocaleString('zh-CN')+'.'+String(v%100n).padStart(2,'0')
}
export function totals(lines:Line[],side:Direction){
 const rows=lines.filter(t=>t.direction===side&&t.status!=='void')
 let expected=0n,confirmed=0n,recorded=0n
 for(const t of rows){
  if(t.status==='forecast')expected+=BigInt(t.amountFen)
  else{confirmed+=BigInt(t.amountFen);recorded+=BigInt(t.recordedFen)}
 }
 return {expected,confirmed,recorded,open:confirmed-recorded}
}
const storageKey='xiangqiao-ledger-29'
type Local={lines:Line[];events:Record<string,Item[]>}
function read():Local{return JSON.parse(demoStorage.getItem(storageKey)||'{"lines":[],"events":{}}')}
export type Ledger={lines:Line[];completedIntroductions?:number}

// The aggregate belongs to the whole year, not to each page of entries.
async function pages<T>(path:string,identity:string,key:(item:T)=>string|number,signal?:AbortSignal){
 const items:T[]=[],seen=new Set<string|number>()
 let completedIntroductions:number|undefined
 for(let p=1;;p++){
  const page=await request<Page<T>&{completedIntroductions?:number}>(listPath(base+path,p,100),{identity,signal})
  if(page.page!==p||!Array.isArray(page.items)||typeof page.hasNext!=='boolean'||page.hasNext&&!page.items.length)throw Error('台账分页异常，请刷新。')
  if(p===1&&page.completedIntroductions!==undefined){
   if(!Number.isSafeInteger(page.completedIntroductions)||page.completedIntroductions<0)throw Error('对接笔数异常，请刷新。')
   completedIntroductions=page.completedIntroductions
  }
  for(const row of page.items){
   const id=key(row)
   if(!id||seen.has(id))throw Error('台账已变化，请刷新。')
   seen.add(id);items.push(row)
  }
  if(!page.hasNext)return {items,completedIntroductions}
 }
}
export async function list(year:string,identity?:string,signal?:AbortSignal):Promise<Ledger>{
 if(!identity)return {lines:read().lines.filter(t=>t.businessDate.startsWith(year+'-')),completedIntroductions:demo().completedIntroductions(Number(year))}
 const {items,completedIntroductions}=await pages<Line>('/ledger?year='+year,identity,row=>row.id,signal)
 return {lines:items,completedIntroductions}
}
export async function history(id:string,identity?:string){
 if(!identity)return read().events[id]||[]
 return (await pages<Item>('/ledger/'+encodeURIComponent(id)+'/events',identity,row=>row.version)).items
}
