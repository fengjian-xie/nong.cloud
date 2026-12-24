// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from '@testing-library/react'
import {afterEach,expect,it,vi} from 'vitest'
import {MemoryRouter} from 'react-router-dom'
import ConnectedWorkspace from '../connected/ConnectedWorkspace'
import {deliveryScope} from './delivery'
import {channels} from './catalogue'
import {ServiceOverview} from './ServiceOverview'
import {DemoRequests} from './ExampleServices'
import {listings,publish,withdraw,type ListingDraft} from './supply'

const {signal}=new AbortController()
const draft=():ListingDraft=>({kind:'supply',product:'夏黑',grade:'一级',quantityKg:30.666,unitPriceFenKg:null,contact:'sample@example.invalid',expiresAt:new Date(Date.now()+90000).toISOString()})
afterEach(()=>{cleanup();localStorage.clear();vi.unstubAllGlobals();vi.useRealTimers()})

it('七个农事服务和一个县域供销入口各自可达',()=>{
  const open=vi.fn()
  render(<ServiceOverview open={open} enabled={channels}/>)
  const buttons=screen.getAllByRole('button')
  expect(buttons.map(b=>b.getAttribute('aria-label'))).toEqual(['农事记录','农事记录卡','农服嘀嘀','云农场','农产品状态一览图','农业生产要素一览图','农事作业标准','县域农产品供销信息共享'])
  buttons.forEach(btn=>fireEvent.click(btn))
  expect(open.mock.calls.flat()).toEqual(['records','cards','didi','farm','products','factors','standards','supply'])
})

it('供销信息按身份发布，只有发布者和本中心管理员可以下架，历史不公开联系方式',async()=>{
  const seller=await deliveryScope('farmer'),buyer=await deliveryScope('buyer'),admin=await deliveryScope('admin')
  const post=await publish(seller,draft(),'post')
  const [visible]=(await listings(buyer,'supply',1,signal)).items
  expect(visible).toMatchObject({id:post.id,contact:draft().contact,mine:false,availableActions:[]})
  await expect(withdraw(buyer,post,'not-owner')).rejects.toThrow()
  await expect(publish(buyer,draft(),'wrong-kind')).rejects.toThrow()
  await expect(publish(seller,{...draft(),product:'电话 10000000000'},'pii')).rejects.toThrow()
  await expect(publish(seller,{...draft(),quantityKg:0.0001},'kg')).rejects.toThrow()
  await expect(publish(seller,{...draft(),contact:null},'no-contact')).resolves.toMatchObject({contact:null})
  const item=(await listings(admin,'all',1,signal)).items.find(i=>i.id===post.id)!
  expect(await withdraw(admin,item,'remove')).toMatchObject({contact:null,status:'withdrawn'})
  await expect(withdraw(seller,post,'stale')).rejects.toThrow()
  expect((await listings(seller,'mine',1,signal)).items.find(i=>i.id===post.id)?.contact).toBeNull()
  expect((await listings(buyer,'all',1,signal)).items.find(i=>i.id===post.id)).toBeUndefined()
})

it('过期求购仅保留本人历史，移除联系方式',async()=>{
  vi.useFakeTimers()
  const buyer=await deliveryScope('buyer')
  const post=await publish(buyer,{...draft(),kind:'demand'},'buyer')
  vi.advanceTimersByTime(90001)
  expect((await listings(buyer,'mine',1,signal)).items.find(i=>i.id===post.id)).toMatchObject({contact:null,status:'expired',availableActions:[]})
  expect((await listings(buyer,'all',1,signal)).items.find(i=>i.id===post.id)).toBeUndefined()
})

it('联网供销读写使用身份、版本和幂等键，失败不回退演示',async()=>{
  const scope={...await deliveryScope('cooperative'),identity:'org'}
  const post={...draft(),id:'api-post',version:9,mine:true,availableActions:['withdraw']}
  const fetch=vi.fn(async(url:string)=>({ok:true,status:200,json:async()=>({code:0,data:url.includes('?')?{page:2,size:20,items:[post],hasNext:false,total:21}:post})}))
  vi.stubGlobal('fetch',fetch)
  const row=await publish(scope,draft(),'key')
  expect((await listings(scope,'mine',2,signal)).items).toEqual([post])
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('supply-listings?mine=true&page=2&size=20'),expect.objectContaining({headers:expect.objectContaining({'X-XQ-Identity':'org'})}))
  await withdraw(scope,row,'remove')
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('supply-listings/api-post/withdraw'),expect.objectContaining({method:'POST',headers:expect.objectContaining({'If-Match':'9','Idempotency-Key':'remove','X-XQ-Identity':'org'})}))
  fetch.mockRejectedValueOnce(new Error('失去连接'))
  await expect(listings(scope,'all',1,signal)).rejects.toThrow('失去连接')
  expect(localStorage.length).toBe(0)
})

it('未开通供销的身份深链不能加载列表',async()=>{
  const fetch=vi.fn(async()=>({ok:true,status:200,json:async()=>({code:0,data:{user:{name:'测试'},activeIdentityId:'team',identities:[{id:'team',role:'team'}],permissions:['services.claim']}})}))
  vi.stubGlobal('fetch',fetch)
  render(<MemoryRouter initialEntries={['/?view=supply']}><ConnectedWorkspace/></MemoryRouter>)
  expect(await screen.findByText(/当前身份未开通县域农产品供销信息共享/)).toBeTruthy()
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('农服嘀嘀演示按发布方和执行方分开验收',()=>{
  render(<DemoRequests/>)
  const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}))
  expect(screen.queryByRole('button',{name:'接单'})).toBeNull()
  for(const label of ['农服队','接单','开工','提交完工'])click(label)
  expect(screen.queryByRole('button',{name:'确认验收'})).toBeNull()
  click('种植户');click('确认验收')
  expect(screen.getByRole('status').textContent).toEqual('已验收')
})
