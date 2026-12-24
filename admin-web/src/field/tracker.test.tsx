// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup,fireEvent,render,screen } from '@testing-library/react'
import { TrackerDesk } from './TrackerDesk'
import { TrackerCredential } from './TrackerCredential'
import { availableCards,listTrackers,saveTracker } from './trackers'
import { execute } from './visits'

afterEach(()=>{cleanup();localStorage.clear();vi.unstubAllGlobals()})
const plot='demo-plot-1',device='XQ-F01'
const settings={cardId:null,toolName:'背负式电动喷雾器',enabled:true,flowSensor:false}
const report=(eventId:string,flowLiters:number|null)=>execute({role:'farmer'},{action:'report',body:{
  plotId:plot,deviceId:device,eventId,note:'核对',flowLiters,startedAt:'2026-08-15T08:30:00Z',endedAt:'2026-08-15T09:00:00Z',segments:1,
}},eventId)

it('无外置流量计只能报未知，停用拦截新作业，重复事件保留原始记录',async()=>{
  await saveTracker(plot,device,settings,'first')
  await expect(report('meter',0)).rejects.toThrow('流量计')
  const first=await report('one',null)
  await saveTracker(plot,device,{...settings,enabled:false},'stop',1)
  await expect(report('two',null)).rejects.toThrow('停用')
  expect((await report('one',null))?.id).toEqual(first?.id)
  await expect(saveTracker(plot,device,settings,'old',1)).rejects.toThrow('刷新')
  await saveTracker(plot,device,{...settings,flowSensor:true},'third',2)
  expect((await report('new',0))?.status).toBe('passage')
})
it('关联设备可以不绑卡，不捏造电量或心跳，不签发演示凭证',async()=>{
  render(<TrackerDesk/>)
  expect((await screen.findByLabelText('蓝牙纽扣编号') as HTMLInputElement).value).toBe(device)
  fireEvent.click(screen.getByRole('button',{name:'确认关联'}))
  await screen.findByText('未上报')
  expect(screen.getByText('未知')).toBeTruthy()
  expect(screen.queryByText('签发凭证')).toBeNull()
  expect((await listTrackers(plot))[0]).toMatchObject({...settings,version:1})
  fireEvent.click(screen.getByText('停用定位器'))
  fireEvent.click(screen.getByText('确认停用'))
  expect(await screen.findByText('保存并启用')).toBeTruthy()
})
it('联网卡片仅允许同主体有效卡，更新送设备版本、独立幂等键和身份',async()=>{
  const items=[{id:'one',subjectId:'s',status:'active'},{id:'outside',subjectId:'o',status:'active'},{id:'lost',subjectId:'s',status:'lost'}]
  const fetch=vi.fn(async(url:string)=>({ok:true,json:async()=>({code:0,data:url.includes('/cards?')?{items,page:1,total:3,size:100,hasNext:false}:{...settings,plotId:plot,deviceId:'abc:1',version:3}})}))
  vi.stubGlobal('fetch',fetch)
  expect(await availableCards({id:plot,name:'地块',subjectId:'s'},'identity',new AbortController().signal)).toEqual(['one'])
  await saveTracker(plot,'abc:1',settings,'retry-key',2,'identity')
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/trackers/abc%3A1'),expect.objectContaining({
    method:'PUT',headers:expect.objectContaining({'If-Match':'2','X-XQ-Identity':'identity','Idempotency-Key':'retry-key'}),
  }))
  expect(localStorage.length).toBe(0)
})
it('受托人无法越权进入定位器管理，联网失败不载入演示',async()=>{
  const fetch=vi.fn(async()=>({ok:true,json:async()=>({code:0,data:{activeIdentityId:'team',identities:[{id:'team',role:'team'}],permissions:['plots.read']}})}))
  vi.stubGlobal('fetch',fetch)
  render(<TrackerDesk identity="team"/>)
  expect((await screen.findByRole('alert')).textContent).toContain('仅地块持有人')
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(screen.queryByText('确认关联')).toBeNull()
})
it('网关凭证使用独立版本，单次显示后清除，不写浏览器持久层',async()=>{
  const metadata={plotId:plot,deviceId:device,enabled:false,version:7,expiresAt:null}
  const fetch=vi.fn(async(_url:string,options:RequestInit)=>({ok:true,json:async()=>({code:0,data:options.method==='POST'?{...metadata,version:8,enabled:true,token:'mock-only'}:metadata})}))
  vi.stubGlobal('fetch',fetch)
  render(<TrackerCredential row={{...settings,version:4,plotId:plot,deviceId:device}} identity="admin" busy={false} wait={()=>{}}/>)
  fireEvent.click(await screen.findByText('重新签发'))
  fireEvent.click(screen.getByText('确认签发'))
  await screen.findByText('mock-only')
  expect(fetch.mock.calls.at(-1)?.[1].headers).toMatchObject({'If-Match':'7'})
  fireEvent.click(screen.getByText('已保存，隐藏'))
  expect(screen.queryByText('mock-only')).toBeNull()
  expect(localStorage.length).toBe(0)
})
