import type {Profile} from './barcode'
import {listPath,request,type Page} from '../connected/client'
export const groups=['肥料','农药','种子','农具','其他'] as const
export type Product={id:string;name:string;category:string;spec:string;unit:string;price:number|null;stock:number;barcode:string;batch:string;maker:string;expiresOn:string|null;art?:string}
export type StockEntry=Omit<Product,'id'>
export type Line={lineId:string;barcode:string;name:string;spec:string;unit:string;quantity:number;returnedQuantity:number;batch:string;maker:string;unitPriceFen?:number|null;amountFen?:number|null;returnedFen?:number|null}
export type Ticket={shopId:string;shopName:string;orderNo:string;completedAt:string;revision:number;linked:boolean;status:'completed'|'partially_returned'|'returned'|'voided';grossFen?:number|null;returnedFen?:number|null;netFen?:number|null;items:Line[]}
export type SalesStore={
  name:string
  buyer:boolean
  lookup:(barcode:string)=>Promise<{found:boolean;product?:Profile}>
  importList:(items:Profile[],key:string)=>Promise<{count:number}>
  products:()=>Promise<Product[]>
  tickets:()=>Promise<Ticket[]>
  record:(t:Ticket,key:string)=>Promise<Ticket>
  link:(t:Ticket,cardToken:string,key:string)=>Promise<{linked:boolean}>
  receive:(entry:StockEntry,key:string)=>Promise<Product>
  demo?:{reset:()=>void}
}
export const fen=(value:number)=>Math.round(value*100)
export const money=(n?:number|null)=>n==null?'未提供':'¥'+(n/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
export const localDay=(d=new Date())=>new Date(d.valueOf()+28800000).toISOString().slice(0,10)
export const localTime=(time:string)=>new Date(new Date(time).valueOf()+28800000).toISOString().slice(0,16).replace('T',' ')
export const expired=(p:Product)=>Boolean(p.expiresOn&&p.expiresOn<localDay())
export const contains=(values:(string|undefined)[],q:string)=>values.join(' ').toLowerCase().includes(q.toLowerCase().trim())
export const fresh=():StockEntry=>({name:'',category:groups[0],spec:'',unit:'',price:null,stock:1,barcode:'',batch:'',maker:'',expiresOn:null,art:''})
export function stockIssue(entry:StockEntry){
  if(![entry.name,entry.spec,entry.unit,entry.barcode,entry.batch,entry.maker].every(x=>x.trim()))return '请填写完整的商品、厂家、批次与条码。'
  if(!Number.isInteger(entry.stock)||entry.stock<1||entry.stock>1e6)return '请输入 1 至 100 万的整数数量。'
  if(entry.price!=null&&(!Number.isFinite(entry.price)||entry.price<0.01||entry.price>1e6||fen(entry.price)/100!==entry.price))return '单价应为 0.01 至 100 万元，最多两位小数。'
  if(entry.expiresOn&&entry.expiresOn<localDay())return '该批次已过期，不能入库。'
}
export const recordBody=(t:Ticket)=>({memberRef:'',orderNo:t.orderNo,completedAt:t.completedAt,revision:t.revision,status:t.status,items:t.items,grossFen:t.grossFen,returnedFen:t.returnedFen,netFen:t.netFen})
export function shopApi(identity:string,name:string,buyer:boolean):SalesStore{
  const path='/input-sales/'
  async function all<T>(resource:string){
    const rows:T[]=[]
    for(let page=1;;page++){
      const res=await request<Page<T>>(listPath(resource,page,100),{identity})
      if(res.page!==page||!Array.isArray(res.items)||typeof res.hasNext!=='boolean'||(res.hasNext&&!res.items.length))throw Error('门店分页数据异常，请刷新。')
      rows.push(...res.items)
      if(!res.hasNext)return rows
    }
  }
  return {name,buyer,
    lookup:barcode=>request(path+'catalog?barcode='+encodeURIComponent(barcode),{identity}),
    importList:(items,key)=>request(path+'catalog',{method:'POST',identity,body:{items},key}),
    products:()=>all<Product>(path+'products'),tickets:()=>all<Ticket>('/input-sync/receipts'),
    record:(t,key)=>request<Ticket>('/input-sync/receipts',{method:'POST',body:recordBody(t),key,identity}),
    link:(t,cardToken,key)=>request('/input-sync/link',{method:'POST',body:{orderNo:t.orderNo,revision:t.revision,cardToken},key,identity}),
    receive:(body,key)=>request<Product>(path+'products',{method:'POST',identity,body,key})}
}
export const ticketId=(t:Ticket)=>JSON.stringify([t.shopId,t.orderNo])
export const mayLink=(t:Ticket)=>!t.linked&&['completed','partially_returned'].includes(t.status)
export function buildTicket(rows:{product:Product;qty:number}[],name:string):Ticket{
 const items=rows.map(({product:p,qty},i)=>{
   const unitPriceFen=p.price==null?null:fen(p.price)
   return {lineId:String(i+1),barcode:p.barcode,name:p.name,spec:p.spec,unit:p.unit,quantity:qty,returnedQuantity:0,batch:p.batch,maker:p.maker,unitPriceFen,amountFen:unitPriceFen==null?null:unitPriceFen*qty,returnedFen:0}
 })
 const grossFen=items.every(x=>x.amountFen!=null)?items.reduce((n,x)=>n+Number(x.amountFen),0):null
 return {shopId:'preview',shopName:name,orderNo:'NS-'+crypto.randomUUID().slice(0,13).toUpperCase(),completedAt:new Date().toISOString(),revision:1,status:'completed',linked:false,grossFen,netFen:grossFen,returnedFen:0,items}
}

export function photoIndex(barcode:string,demo?:boolean){return demo&&/^69000000000(0[1-9]|1[012])$/.test(barcode)?Number(barcode.slice(-2))-1:-1}
