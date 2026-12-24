// @vitest-environment jsdom
import { afterEach,expect,it,vi } from 'vitest'
import { cleanup,fireEvent,render,screen,within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { DeliveryDesk } from './DeliveryDesk'
import ConnectedWorkspace from '../connected/ConnectedWorkspace'
import {deliveryScope,listBatches,listDeliveries,orderTotal,submitDelivery,type DeliveryRole} from './delivery'

afterEach(()=>{cleanup();localStorage.clear();vi.unstubAllGlobals()})
const {signal}=new AbortController()
async function getOrders(role:DeliveryRole){
  return (await listDeliveries(await deliveryScope(role),1,signal)).items
}

it('地块归属、批次库存、各角色交付与管理员只读',async()=>{
  const farmer=await deliveryScope('farmer'),buyer=await deliveryScope('buyer'),admin=await deliveryScope('admin')
  const cmd={action:'harvest' as const,body:{plotId:'demo-plot-1',grade:'一级',quantityKg:100,unitPriceFenKg:1234}}
  await expect(submitDelivery(buyer,cmd,'a')).rejects.toThrow()
  await expect(submitDelivery(await deliveryScope('cooperative'),cmd,'b')).rejects.toThrow()
  await submitDelivery(farmer,cmd,'c')
  const batch=(await listBatches(buyer,1,signal)).items[0]
  const purchase={action:'buy' as const,batch,body:{batchId:batch.id,quantityKg:12}}
  const {id}=await submitDelivery(buyer,purchase,'d')
  await expect(submitDelivery(buyer,purchase,'d2')).rejects.toThrow('变更')
  const read=async(role:DeliveryRole)=>(await getOrders(role)).find(o=>o.id===id)!
  expect(await read('cooperative')).toBeUndefined()
  expect((await read('admin')).availableActions).toEqual([])
  const confirm={action:'seller-confirm' as const,order:await read('farmer'),body:{packingSpec:'6 千克/箱',packageCount:2,note:'包装完成'}}
  await expect(submitDelivery(admin,confirm,'e')).rejects.toThrow()
  await submitDelivery(farmer,confirm,'f')
  await submitDelivery(farmer,{action:'dispatch',order:await read('farmer'),body:{carrier:'冷链',trackingNo:'DEMO-1',note:'已发运'}},'g')
  const order=await read('buyer')
  await expect(submitDelivery(buyer,{action:'accept',order,body:{receivedKg:11,note:'少一公斤'}},'h')).rejects.toThrow('反馈异常')
  await submitDelivery(buyer,{action:'accept',order,body:{receivedKg:12,note:'已签收'}},'i')
  expect(await read('farmer')).toMatchObject({status:'accepted',receivedKg:12,amountFen:14808})
  expect((await listBatches(farmer,1,signal)).items[0]).toMatchObject({availableKg:88,soldKg:12,reservedKg:0})
  expect(orderTotal(.125,100)).toBe(13)
})
it('异常锁库存，发运前取消精确释放库存',async()=>{
  const buyer=await deliveryScope('buyer')
  const orders=await getOrders('buyer')
  const order=orders.find(o=>o.status==='dispatched')!
  const pending=orders.find(o=>o.status==='reserved')!
  const stock=async(id:string)=>(await listBatches(buyer,1,signal)).items.find(b=>b.id===id)!
  const before=await stock(order.batchId)
  await submitDelivery(buyer,{action:'dispute',order,body:{receivedKg:null,note:'待复秤'}},'a')
  expect(await stock(order.batchId)).toEqual(before)
  const p=await stock(pending.batchId)
  await submitDelivery(buyer,{action:'cancel',order:pending,body:{note:'取消采购'}},'b')
  expect((await stock(pending.batchId)).availableKg).toBe(p.availableKg+pending.quantityKg)
})
it('采购方反馈实收异常，页面记录重量及原因',async()=>{
  render(<DeliveryDesk role="buyer"/>)
  fireEvent.click(await screen.findByRole('button',{name:'反馈异常'}))
  const modal=within(screen.getByRole('dialog'))
  fireEvent.change(modal.getByLabelText('实收量（千克）'),{target:{value:'68.25'}})
  fireEvent.change(modal.getByLabelText('异常说明'),{target:{value:'实收短重'}})
  fireEvent.click(modal.getByRole('button',{name:'反馈异常'}))
  expect(await screen.findByText('68.25 千克')).toBeTruthy()
  expect(screen.getByText('实收短重')).toBeTruthy()
  expect(screen.queryByText('登记已收款')).toBeNull()
})
it('联网交付操作使用订单版本和当前身份，不通过旧交接路径写入',async()=>{
  const buyer=await deliveryScope('buyer')
  const order=(await getOrders('buyer')).find(r=>r.status==='dispatched')!
  const fetch=vi.fn(async()=>({ok:true,json:async()=>({code:0,data:{id:order.id}})}))
  vi.stubGlobal('fetch',fetch)
  await submitDelivery({...buyer,identity:'member'},{action:'accept',order,body:{receivedKg:order.quantityKg,note:'签收'}},'same-key')
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/deliveries/'+order.id+'/accept'),expect.objectContaining({
    method:'POST',headers:expect.objectContaining({'X-XQ-Identity':'member','If-Match':String(order.version),'Idempotency-Key':'same-key'}),
  }))
})
it('双线工作台未授权角色只查本身份的业务，交付页不回退演示',async()=>{
  const fetch=vi.fn(async(url:string)=>({ok:true,json:async()=>({code:0,data:url.includes('/users/me')?{
    user:{name:'经办人'},activeIdentityId:'team',identities:[{id:'team',role:'team'}],permissions:['services.claim'],
  }:{items:[],total:0,page:1,size:3,hasNext:false}})}))
  vi.stubGlobal('fetch',fetch)
  render(<MemoryRouter><ConnectedWorkspace/></MemoryRouter>)
  await screen.findByRole('heading',{name:'农事服务'})
  expect(screen.getByRole('heading',{name:'农产品供应链'})).toBeTruthy()
  expect(screen.queryByText('查看交付单')).toBeNull()
  expect(fetch.mock.calls.some(([url])=>url.includes('/deliveries'))).toBe(false)
  await expect(deliveryScope('admin','team')).rejects.toThrow('交付权限')
})

it.each([['/stock-batches','采收批次','/stock-batches?'],['/trade-orders','交付单','/deliveries?']])('旧链接 %s 保持对应业务入口',async(path,tab,endpoint)=>{
  const fetch=vi.fn(async(url:string)=>({ok:true,json:async()=>({code:0,data:url.includes('/users/me')?{
    user:{name:'农户'},activeIdentityId:'f',identities:[{id:'f',role:'farmer'}],permissions:['trade.read','stock.write'],
  }:{items:[],total:0,page:1,size:20,hasNext:false}})}))
  vi.stubGlobal('fetch',fetch)
  render(<MemoryRouter initialEntries={[path]}><ConnectedWorkspace/></MemoryRouter>)
  await screen.findByText(/暂无交付单|暂无可查看的采收批次/)
  expect(screen.getByRole('button',{name:tab}).getAttribute('aria-pressed')).toBe('true')
  expect(fetch.mock.calls.some(([url])=>url.includes(endpoint))).toBe(true)
})
