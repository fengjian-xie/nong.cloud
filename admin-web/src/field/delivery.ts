import {connectedMode, listPath, pageRows, request, writeKey, type Me, type Page} from '../connected/client'

export type DeliveryRole='farmer'|'cooperative'|'buyer'|'admin'
export type DeliveryScope={role:DeliveryRole;identity?:string;canPublish:boolean;canBuy:boolean}
export type SupplyPlot={id:string;name:string;crop:string;status:string}
export type Batch={
  id:string;version:number;plotId:string;plotName:string;sellerName:string;subjectId:string;
  product:string;grade:string;quantityKg:number;availableKg:number;unitPriceFenKg:number|null;reservedKg:number;soldKg:number;createdAt:string
}
export const states={reserved:'待备货',seller_confirmed:'待发货',dispatched:'待签收',accepted:'已签收',disputed:'交付异常',cancelled:'已取消'}
export const verbs={'seller-confirm':'确认备货',dispatch:'登记发货',accept:'确认签收',dispute:'反馈异常',cancel:'取消交付'}
export type Status=keyof typeof states
export type DeliveryAction=keyof typeof verbs
export type Delivery={
  id:string;version:number;plotId:string;plotName:string;sellerName:string;sellerSubjectId:string;buyerName:string;buyerSubjectId:string;
  product:string;grade:string;quantityKg:number;unitPriceFenKg:number;amountFen:number;batchId:string;createdAt:string;
  packingSpec:string|null;packageCount:number|null;carrier:string|null;trackingNo:string|null;receivedKg:number|null
  status:Status;availableActions:DeliveryAction[];history:{action:string;note:string;createdAt:string}[]
}
type Handover={note:string;packingSpec?:string;packageCount?:number;carrier?:string;trackingNo?:string;receivedKg?:number|null}
export type Command=
  | {action:'harvest';body:{plotId:string;grade:string;quantityKg:number;unitPriceFenKg:number}}
  | {action:'buy';batch:Batch;body:{batchId:string;quantityKg:number}}
  | {action:DeliveryAction;order:Delivery;body:Handover}

export const bookKey='xq.delivery.book.demo.v1'
const sellers={farmer:'林春梅果园',cooperative:'赛岐农服合作社'}
const growerPlots: Record<keyof typeof sellers,SupplyPlot[]>={
  farmer:[{id:'demo-plot-1',name:'葡萄园01号地',crop:'巨峰葡萄',status:'verified'},{id:'demo-plot-2',name:'葡萄园02号地',crop:'阳光玫瑰',status:'verified'}],
  cooperative:[{id:'coop-plot-1',name:'溪尾村联营园',crop:'夏黑葡萄',status:'verified'}],
}
const next: Record<DeliveryAction,Status>={'seller-confirm':'seller_confirmed',dispatch:'dispatched',accept:'accepted',dispute:'disputed',cancel:'cancelled'}
const at=()=>new Date().toISOString()
const roundKg=(kg:number)=>Math.round(kg*1000)/1000
export function orderTotal(kg:number,fen:number) {return Math.floor((Math.round(kg*1000)*fen+500)/1000)}
export async function deliveryScope(role:string='farmer',identity?:string,signal?:AbortSignal):Promise<DeliveryScope> {
  let grants:string[]|undefined
  if(identity||connectedMode){
    const me=await request<Me>('/users/me',{identity,signal})
    if(!me.activeIdentityId||identity&&identity!==me.activeIdentityId)throw new Error('当前身份已改变，请重新进入工作台。')
    identity=me.activeIdentityId
    role=me.identities.find(i=>i.id===identity)?.role||''
    grants=me.permissions
    if(!grants.includes('trade.read')&&!grants.includes('trade.manage'))throw new Error('当前身份没有交付权限。')
  }
  if(role==='center_admin')role='admin'
  if(role!=='admin'&&role!=='farmer'&&role!=='cooperative'&&role!=='buyer')throw new Error('当前身份没有交付权限。')
  return {role,identity,canBuy:role==='buyer'&&(!grants||grants.includes('trade.buy')),canPublish:(role==='farmer'||role==='cooperative')&&(!grants||grants.includes('stock.write'))}
}

function batch(id:string,owner:keyof typeof sellers,plot:SupplyPlot,grade:string,quantityKg:number,unitPriceFenKg:number):Batch{
  return {id,version:1,plotId:plot.id,plotName:plot.name,sellerName:sellers[owner],subjectId:owner,product:plot.crop,grade,quantityKg,unitPriceFenKg,availableKg:quantityKg,reservedKg:0,soldKg:0,createdAt:at()}
}
function reserve(b:Batch,quantityKg:number,id:string):Delivery {
  if(!b.unitPriceFenKg||!(quantityKg>0&&quantityKg<=b.availableKg)||roundKg(quantityKg)!==quantityKg)throw new Error('请核对报价和剩余数量。')
  const amountFen=orderTotal(quantityKg,b.unitPriceFenKg)
  if(amountFen<1||amountFen>1e12)throw new Error('订单金额超出范围。')
  b.version++;b.availableKg=roundKg(b.availableKg-quantityKg);b.reservedKg=roundKg(b.reservedKg+quantityKg)
  return {id,version:1,plotId:b.plotId,plotName:b.plotName,batchId:b.id,sellerName:b.sellerName,sellerSubjectId:b.subjectId,buyerName:'宁德鲜果采购',buyerSubjectId:'buyer',
    product:b.product,grade:b.grade,quantityKg,unitPriceFenKg:b.unitPriceFenKg,amountFen,createdAt:at(),packingSpec:null,packageCount:null,carrier:null,trackingNo:null,
    receivedKg:null,status:'reserved',availableActions:[],history:[]}
}
function actions(role:DeliveryRole,order:Delivery):DeliveryAction[]{
  const seller=role===order.sellerSubjectId,buyer=role===order.buyerSubjectId
  const allowed:DeliveryAction[]=[]
  if(seller&&order.status==='reserved')allowed.push('seller-confirm')
  if(seller&&order.status==='seller_confirmed')allowed.push('dispatch')
  if(buyer&&order.status==='dispatched')allowed.push('accept','dispute')
  if((seller||buyer)&&['reserved','seller_confirmed'].includes(order.status))allowed.push('cancel')
  return allowed
}
function update(order:Delivery,b:Batch,action:DeliveryAction,body:Handover) {
  if(!body.note.trim())throw new Error('请填写交接说明。')
  if(action==='seller-confirm'){
    if(!body.packingSpec?.trim()||body.packageCount===undefined||!Number.isInteger(body.packageCount)||body.packageCount<1||body.packageCount>1_000_000)throw new Error('请填写包装规格和件数。')
    order.packingSpec=body.packingSpec;order.packageCount=body.packageCount
  }
  if(action==='dispatch'){
    if(!body.carrier?.trim()||!body.trackingNo?.trim())throw new Error('请填写承运方和运单号。')
    order.carrier=body.carrier;order.trackingNo=body.trackingNo
  }
  if(action==='accept'&&body.receivedKg!==order.quantityKg)throw new Error('实收与订单不一致，请反馈异常。')
  if(action==='accept'||action==='dispute'){
    const received=body.receivedKg
    if(received!=null&&(!(received>=0&&received<=1_000_000)||roundKg(received)!==received))throw new Error('实收量请按千克填写，最多三位小数。')
    order.receivedKg=received??null
  }
  if(action==='accept'||action==='cancel'){
    b.version++
    b.reservedKg=roundKg(b.reservedKg-order.quantityKg)
    if(action==='cancel')b.availableKg=roundKg(b.availableKg+order.quantityKg)
    else b.soldKg=roundKg(b.soldKg+order.quantityKg)
  }
  order.status=next[action];order.version++;order.history.push({action,note:body.note,createdAt:at()})
}
type Book={batches:Batch[];orders:Delivery[]}
function demo():Book {
  const stored=localStorage.getItem(bookKey)
  if(stored)return JSON.parse(stored) as Book
  const batches=[batch('PB-0829-01','farmer',growerPlots.farmer[0],'一级',320,1260),batch('PB-0829-02','farmer',growerPlots.farmer[1],'特级',400,2280),batch('PB-0829-03','cooperative',growerPlots.cooperative[0],'一级',560,1320)]
  const orders=[reserve(batches[0],100,'JD-0829-01'),reserve(batches[2],160,'JD-0829-02'),reserve(batches[1],80,'JD-0829-03'),reserve(batches[0],40,'JD-0829-04')]
  orders.forEach((order,i)=>{
    const b=batches.find(row=>row.id===order.batchId)!
    if(i>=1)update(order,b,'seller-confirm',{packingSpec:'5 千克 / 箱',packageCount:order.quantityKg/5,note:'按批次分级装箱。'})
    if(i>=2)update(order,b,'dispatch',{carrier:'产地冷链专车',trackingNo:'DEMO-08'+i,note:'已交承运方。'})
    if(i===3)update(order,b,'dispute',{receivedKg:35,note:'收货时少到一箱，待双方核对。'})
  })
  const book={orders,batches}
  localStorage.setItem(bookKey,JSON.stringify(book))
  return book
}
function localPage<T>(values:T[],page:number):Page<T>{
  return {items:values.slice((page-1)*20,page*20),total:values.length,size:20,page,hasNext:page*20<values.length}
}
export async function listDeliveries(scope:DeliveryScope,page:number,signal:AbortSignal,outstanding=false){
  if(scope.identity){
    const result=await request<Page<Delivery>>(listPath(outstanding?'/deliveries?outstanding=true':'/deliveries',page),{identity:scope.identity,signal})
    pageRows(result);return result
  }
  return localPage(demo().orders.filter(row=>scope.role==='admin'||row.sellerSubjectId===scope.role||row.buyerSubjectId===scope.role)
    .map(row=>({...row,availableActions:actions(scope.role,row)})),page)
}
export async function listBatches(scope:DeliveryScope,page:number,signal:AbortSignal){
  if(scope.identity){
    const result=await request<Page<Batch>>(listPath('/stock-batches',page),{identity:scope.identity,signal})
    pageRows(result);return result
  }
  return localPage(demo().batches.filter(b=>scope.role==='admin'||scope.role==='buyer'||b.subjectId===scope.role),page)
}
export async function harvestPlots(scope:DeliveryScope,signal:AbortSignal){
  if(!scope.canPublish||scope.role==='buyer'||scope.role==='admin')return []
  if(!scope.identity)return growerPlots[scope.role]
  const plots:SupplyPlot[]=[]
  for(let page=1;;page++){
    const result=await request<Page<SupplyPlot>>(listPath('/plots',page,100),{identity:scope.identity,signal})
    pageRows(result)
    plots.push(...result.items.filter(row=>row.status==='verified'))
    if(!result.hasNext)return plots
    if(result.page!==page||!result.items.length)throw new Error('地块分页异常，请重新加载。')
  }
}

export async function submitDelivery(scope:DeliveryScope,cmd:Command,key:string):Promise<{id:string}>{
  if(cmd.action==='harvest'?!scope.canPublish:cmd.action==='buy'?!scope.canBuy:scope.role==='admin'||!cmd.order.availableActions.includes(cmd.action))throw new Error('当前身份不能执行此操作。')
  if(scope.identity){
    const path=cmd.action==='harvest'?'/stock-batches':cmd.action==='buy'?'/trade-orders':'/deliveries/'+encodeURIComponent(cmd.order.id)+'/'+cmd.action
    const version=cmd.action==='harvest'?undefined:cmd.action==='buy'?cmd.batch.version:cmd.order.version
    return request<{id:string}>(path,{method:'POST',body:cmd.body,version,key,identity:scope.identity})
  }
  const data=demo()
  let id:string
  if(cmd.action==='harvest'){
    const {plotId,grade,quantityKg,unitPriceFenKg}=cmd.body
    const owner=scope.role
    if(owner!=='farmer'&&owner!=='cooperative')throw new Error('仅种植主体可登记批次。')
    const plot=growerPlots[owner].find(p=>p.id===plotId)
    if(!plot||!grade.trim()||grade.length>40||!(quantityKg>0&&Number.isFinite(quantityKg))||roundKg(quantityKg)!==quantityKg||!Number.isInteger(unitPriceFenKg)||unitPriceFenKg<1||unitPriceFenKg>1e7)throw new Error('请核对地块、数量和报价。')
    id=writeKey();data.batches.unshift(batch(id,owner,plot,grade,quantityKg,unitPriceFenKg))
  }else if(cmd.action==='buy'){
    const b=data.batches.find(item=>item.id===cmd.body.batchId)
    if(!b||b.id!==cmd.batch.id||b.version!==cmd.batch.version)throw new Error('批次已变更，请刷新。')
    id=writeKey();data.orders.unshift(reserve(b,cmd.body.quantityKg,id))
  }else{
    const order=data.orders.find(row=>row.id===cmd.order.id)
    if(!order||order.version!==cmd.order.version||!actions(scope.role,order).includes(cmd.action))throw new Error('交付单已变更，请刷新。')
    const b=data.batches.find(item=>item.id===order.batchId)
    if(!b)throw new Error('找不到关联批次。')
    id=order.id;update(order,b,cmd.action,cmd.body)
  }
  localStorage.setItem(bookKey,JSON.stringify(data))
  return {id}
}
