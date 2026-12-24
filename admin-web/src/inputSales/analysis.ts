import {localDay,ticketId,type Ticket} from './model'
export function report(rows:Ticket[],start:string,end:string){
 const active=new Map<string,Ticket>()
 rows.forEach(t=>{const id=ticketId(t);if((active.get(id)?.revision??-1)<t.revision)active.set(id,t)})
 const included=[...active.values()].filter(t=>{
   const day=localDay(new Date(t.completedAt))
   return !['voided','returned'].includes(t.status)&&(!start||day>=start)&&(!end||day<=end)
 })
 const data=new Map<string,{name:string;barcode:string;spec:string;unit:string;maker:string;count:number;total:number;ids:Set<string>}>()
 let pending=0,known=0
 for(const t of included){
   if(t.netFen==null)pending++
   else known+=t.netFen
   for(const line of t.items){
     const {name,barcode,spec,unit,maker,quantity,returnedQuantity,amountFen,returnedFen}=line
     const qty=quantity-returnedQuantity
     if(qty<=0||amountFen==null||returnedQuantity>0&&returnedFen==null||![name,barcode,spec,unit,maker].every(v=>v?.trim()))continue
     const net=amountFen-(returnedFen||0)
     if(net<=0)continue
     const id=JSON.stringify([name,barcode,spec,unit,maker])
     const group=data.get(id)??{name,barcode,spec,unit,maker,count:0,total:0,ids:new Set<string>()}
     group.count+=qty;group.total+=net;group.ids.add(ticketId(t));data.set(id,group)
   }
 }
 const samples=[...data.values()].map(({ids,...v})=>({...v,samples:ids.size,weightedUnitFen:Math.round(v.total/v.count)}))
 return {known,pending,included,samples}
}
