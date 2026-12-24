import { request, pageRows, listPath, writeKey, type Page } from '../connected/client'
import type { DeliveryScope } from './delivery'

export type Kind='supply'|'demand'
export type ListingDraft={kind:Kind;product:string;grade:string;quantityKg:number;unitPriceFenKg:number|null;expiresAt:string;contact:string|null}
export type Listing=ListingDraft & {id:string;createdAt:string;status:'active'|'expired'|'withdrawn';version:number;mine:boolean;availableActions:'withdraw'[]}
type Sample=ListingDraft & Pick<Listing,'id'|'createdAt'|'version'> & {owner:string;withdrawn:boolean}
export const listingKey='xq.supply.demo.v1'
const endpoint='/supply-listings'
const allowed=(s:DeliveryScope)=>s.canPublish?'supply':s.canBuy?'demand':null
function samples():Sample[]{
  const saved=localStorage.getItem(listingKey)
  if(saved)return JSON.parse(saved)
  const now=Date.now()
  const rows:Sample[]=['farmer','buyer','cooperative'].map((owner,i)=>({
    id:'sample-'+i,kind:owner==='buyer'?'demand':'supply',owner,
    product:['巨峰葡萄','阳光玫瑰','夏黑葡萄'][i],grade:['一级 · 5 千克装','一级 · 产地直发','特级 · 散装'][i],
    quantityKg:[320,550,260][i],unitPriceFenKg:[1260,null,1490][i],contact:null,version:1,withdrawn:false,
    expiresAt:new Date(now+86400000*(5+i)).toISOString(),createdAt:new Date(now-3600000*i).toISOString(),
  }))
  localStorage.setItem(listingKey,JSON.stringify(rows))
  return rows
}
function project({owner,withdrawn,...row}:Sample,scope:DeliveryScope):Listing {
  const mine=owner===scope.role,status=withdrawn?'withdrawn':Date.parse(row.expiresAt)<=Date.now()?'expired':'active'
  return {...row,mine,status,contact:status==='active'?row.contact:null,availableActions:status==='active'&&(mine||scope.role==='admin')?['withdraw']:[]}
}
export async function listings(scope:DeliveryScope,filter:Kind|'mine'|'all',page:number,signal:AbortSignal):Promise<Page<Listing>>{
  if(scope.identity){
    const query=filter==='mine'?'?mine=true':filter==='all'?'':'?kind='+filter
    const result=await request<Page<Listing>>(listPath(endpoint+query,page),{identity:scope.identity,signal})
    pageRows(result)
    return result
  }
  const rows=samples().map(row=>project(row,scope)).filter(row=>filter==='mine'?row.mine:row.status==='active'&&(filter==='all'||filter===row.kind))
  return {items:rows.slice((page-1)*20,page*20),page,total:rows.length,hasNext:rows.length>page*20,size:20}
}
export async function publish(scope:DeliveryScope,body:ListingDraft,key:string) {
  if(body.kind!==allowed(scope))throw new Error('当前身份无法发布这类信息。')
  if([body.product,body.grade].some(x=>!x.trim()||x.length>40||/\d{7,}|电话|微信|地址|联系|@/.test(x)))throw new Error('请核对品名和等级，联系方式请单独填写。')
  if(body.contact&&!/^[a-zA-Z0-9 +._@()-]{1,80}$/.test(body.contact))throw new Error('请填写有效电话、微信号或邮箱，也可以留空。')
  const time=Date.parse(body.expiresAt)-Date.now()
  if(!(time>0&&time<=90*86400000))throw new Error('有效期须在未来 90 天内。')
  if(!(body.quantityKg>0&&body.quantityKg<=1e6&&Number(body.quantityKg.toFixed(3))===body.quantityKg))throw new Error('数量应大于 0 且不超过 100 万千克，最多三位小数。')
  if(body.unitPriceFenKg!==null&&!(Number.isInteger(body.unitPriceFenKg)&&body.unitPriceFenKg>=1&&body.unitPriceFenKg<=1e7))throw new Error('请核对价格，未定可留空。')
  if(scope.identity)return request<Listing>(endpoint,{identity:scope.identity,method:'POST',body,key})
  const row={...body,id:writeKey(),owner:scope.role,version:1,withdrawn:false,createdAt:new Date().toISOString()}
  localStorage.setItem(listingKey,JSON.stringify([row,...samples()]))
  return project(row,scope)
}
export async function withdraw(scope:DeliveryScope,row:Listing,key:string){
  if(!row.availableActions.includes('withdraw'))throw new Error('当前身份无法下架此信息。')
  if(scope.identity)return request<Listing>(endpoint+'/'+encodeURIComponent(row.id)+'/withdraw',{identity:scope.identity,method:'POST',body:{},version:row.version,key})
  const rows=samples(),target=rows.find(r=>r.id===row.id)
  if(!target||target.version!==row.version||!project(target,scope).availableActions.includes('withdraw'))throw new Error('当前信息已变更或无权下架。')
  target.version++;target.withdrawn=true;target.contact=null
  localStorage.setItem(listingKey,JSON.stringify(rows))
  return project(target,scope)
}
