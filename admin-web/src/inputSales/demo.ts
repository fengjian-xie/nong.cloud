import {demoStorage} from './demoStorage'
import {profile,type Profile} from './barcode'
import {buildTicket,mayLink,stockIssue,type Product,type SalesStore,type Ticket} from './model'
const goods=[
  ['复合肥','肥料','50kg','袋',128,86,'fert'],['海藻精','肥料','1L','瓶',36,142,'sea'],
  ['水溶肥','肥料','10kg','袋',68,63,'pack'],['叶面肥','肥料','500mL','瓶',25,118,'drops'],
  ['杀菌剂','农药','1L','瓶',32,97,'bio'],['杀虫剂','农药','500mL','瓶',18,156,'urea'],
  ['番茄种子','种子','10g','袋',12,320,'tomato'],['园艺剪','农具','标准款','把',45,48,'shears'],
  ['豌豆种子','种子','50g','袋',15,72,'pea'],['辣椒种子','种子','10g','袋',16,104,'pepper'],
  ['防护手套','其他','均码','双',8,210,'gloves'],['手压喷壶','农具','2L','个',32,36,'spray']
] as const
const shopName='福安农资店'
const sample=():Product[]=>goods.map(([name,category,spec,unit,price,stock,art],i)=>({id:'sample-'+i,name,category,spec,unit,price,stock,art,
  maker:'乡桥样品厂（示例）',barcode:String(6900000000001+i),batch:'FA26-'+String(i+1).padStart(2,'0'),expiresOn:i<7?'2029-12-31':null}))
type State={catalog?:Profile[];products:Product[];tickets:Ticket[]}
function initial():State{
 const products=sample()
 const tickets=[[0,1],[1,2],[6],[7],[2,3],[4],[5],[9]].map((idx,k)=>{
   const t=buildTicket(idx.map(n=>({product:products[n],qty:k===2?3:k===4?2:1})),shopName)
   t.orderNo='FA2612'+String(2401-k)
   t.completedAt=['24T10:42','23T16:20','22T09:15','21T14:08','20T11:27','18T15:33','17T13:21','16T08:42'][k]
   t.completedAt='2026-12-'+t.completedAt+':00+08:00'
   t.linked=![1,4,7].includes(k)
   if(k===5){t.status='returned';t.returnedFen=t.grossFen;t.netFen=0;t.items[0].returnedQuantity=1;t.items[0].returnedFen=t.grossFen}
   return t
 })
 return {products,tickets}
}
const storage='xq-input-receipts-v2'
export function demoStore(single=false):SalesStore{
 const isolated=single?initial():null
 if(isolated)isolated.tickets=isolated.tickets.filter((_t,i)=>i===1)
 const load=():State=>{if(isolated)return isolated;const raw=demoStorage.getItem(storage);return raw?JSON.parse(raw):initial()}
 const save=(data:State)=>{if(!isolated)demoStorage.setItem(storage,JSON.stringify(data))}
 return {name:shopName,buyer:false,demo:{reset:()=>{save(initial());demoStorage.removeItem("xq-sold-example");location.reload()}},
   products:async()=>load().products,tickets:async()=>load().tickets,
   async lookup(code){
    const data=load(),found=data.catalog?.find(p=>p.barcode===code)||data.products.find(p=>p.barcode===code)
    return found?{found:true,product:profile(found)}:{found:false}
   },
   async importList(items){
     const data=load(),list=new Map((data.catalog||[]).map(x=>[x.barcode,x]))
     items.forEach(p=>list.set(p.barcode,p));save({...data,catalog:[...list.values()]});return {count:items.length}
   },
   async receive(entry){
     const problem=stockIssue(entry);if(problem)throw Error(problem)
     const data=load(),p=data.products.find(x=>x.barcode===entry.barcode&&x.batch===entry.batch)
     if(p){
       if((['name','category','maker','unit','price','spec','expiresOn'] as const).some(k=>p[k]!==entry[k]))throw Error('同一批次资料不一致，请核对。')
       if(p.stock+entry.stock>1000000)throw Error('超出库存上限。')
       p.stock+=entry.stock;save(data);return p
     }
     const product={...entry,id:crypto.randomUUID()}
     data.products.unshift(product);save(data);return product
   },
   async record(t){const data=load();if(!data.tickets.some(x=>x.orderNo===t.orderNo)){data.tickets.unshift(t);save(data)}return t},
   async link(t,tag){
     const data=load(),order=data.tickets.find(o=>o.orderNo===t.orderNo)
     if(!order||order.revision!==t.revision||!mayLink(order)||tag!=='sample')throw Error('小票已变化，请刷新。')
     order.linked=true;save(data);return {linked:true}
   }}
}
