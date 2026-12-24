// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest'
import {render,cleanup,screen,fireEvent,waitFor} from '@testing-library/react'
import {MemoryRouter} from 'react-router-dom'
import ConnectedWorkspace from '../connected/ConnectedWorkspace'
import {mockIntakes} from './demo'
import {regions,total,checkInput} from './model'
import {IntakeDesk} from './IntakeDesk'
import {Exchange} from './Exchange'
afterEach(()=>{cleanup();vi.unstubAllGlobals();localStorage.clear()})
it('net grams and fen use integer half-up with a nullable unit price',async()=>{
 const sample=(await mockIntakes(true).list())[0]
 expect(total(128500,860)).toBe(110510)
 expect(total(500,1)).toBe(1)
 expect(total(500,null)).toBeNull()
 expect(()=>checkInput({...sample,provinceCode:'00'})).toThrow()
 expect(()=>checkInput({...sample,harvestDate:'2099-01-01'})).toThrow()
 expect(Object.keys(regions)).toHaveLength(31)
})
it('buyer opens NFC address, can only link after consent, no duplicate write or leakage',async()=>{
 const tag='XQ1-'+'a'.repeat(48)
 const store=mockIntakes(true),sample=(await store.list())[0]
 const state={user:{id:'u',name:'本地测试'},identities:[{id:'b',role:'buyer',org:'收购站'}],activeIdentityId:'b',permissions:['trade.read']}
 const fetch=vi.fn(async(url:string,opts:RequestInit)=>{
   const path=url.split('?')[0],body=opts.body&&JSON.parse(String(opts.body))
   let data:unknown
   if(path.endsWith('/users/me'))data=state
   else if(path.endsWith('/intakes'))data={items:await store.list(),page:1,size:100,hasNext:false}
   else if(path.endsWith('/match'))data=await store.match(sample,'sample','m')
   else if(path.endsWith('/link'))data=await store.link(sample,'sample',body.plotId,'l')
   else if(path.endsWith('/draft'))data=await store.draft(sample.id)
   else throw Error('unexpected fetch')
   return {ok:true,status:200,json:async()=>({code:0,data})}
 })
 vi.stubGlobal('fetch',fetch)
 render(<MemoryRouter initialEntries={['/?view=store-tap#card='+tag]}><ConnectedWorkspace/></MemoryRouter>)
 const start=await screen.findByText('已获同意，核对地块')
 expect(fetch.mock.calls.every(([,opts])=>opts.method==='GET')).toBe(true)
 fireEvent.click(start)
 const submit=await screen.findByText('确认并同步交售')
 expect(fetch.mock.calls.filter(([url])=>url.endsWith('/link'))).toHaveLength(0)
 fireEvent.click(submit)
 await screen.findByText('已同步至农户农事记录')
 fireEvent.click(screen.getByText('核对追溯资料'))
 await screen.findByText('福建一品一码')
 const writes=fetch.mock.calls.filter(([,opts])=>opts.method==='POST')
 expect(writes).toHaveLength(2)
 expect(JSON.parse(String(writes[1][1].body))).toEqual({cardToken:tag,consent:true,plotId:'0'})
 expect(writes[1][1].headers).toMatchObject({'X-XQ-Identity':'b','If-Match':'1'})
 expect(fetch.mock.calls.every(([url])=>!url.includes(tag)&&!url.includes('/input-sync'))).toBe(true)
 expect(document.body.textContent).not.toContain(tag)
 expect(localStorage.length).toBe(0)
})
it('a second eligible plot requires an explicit choice, one activity per batch, repeated link refused',async()=>{
 const store=mockIntakes(true),row=(await store.list())[0]
 const another=await store.create({...row,orderNo:'NEW'},'n')
 render(<IntakeDesk store={store} demo name="收购点" go={()=>{}} back={()=>{}} clear={()=>{}}/>)
 fireEvent.click(await screen.findByText('扫卡背码'))
 fireEvent.click(screen.getByText('模拟扫背码'))
 const next=await screen.findByText('确认并同步交售')
 expect(next.hasAttribute('disabled')).toBe(true)
 fireEvent.change(screen.getByRole('combobox'),{target:{value:'1'}})
 fireEvent.click(next)
 await screen.findByText('已同步至农户农事记录')
 expect((await store.draft(another.id)).intake.plotName).toBe('南坡葡萄园')
 await expect(store.link(another,'sample','1','r')).rejects.toThrow()
})
it('no automatic data exchange and target changes never leave stale totals on screen',async()=>{
 const fetch=vi.fn(async()=>({ok:true,json:async()=>({code:0,data:{scope:'current_center',year:2026,crop:'葡萄',minimumSubjects:3,suppressed:true,externalEnabled:false,aggregate:null}})}))
 vi.stubGlobal('fetch',fetch)
 render(<Exchange identity="center" back={()=>{}}/>)
 expect(fetch).not.toHaveBeenCalled()
 fireEvent.click(screen.getByText('预览本中心汇总'))
 await screen.findByText(/已隐藏小样本/)
 fireEvent.click(screen.getByText('国家数据中心'))
 await waitFor(()=>expect(screen.queryByText(/已隐藏小样本/)).toBeNull())
 expect(fetch).toHaveBeenCalledTimes(1)
})
it('a demonstration tap shares the grower ledger and keeps earlier batches',async()=>{
 const shop=mockIntakes(false,true)
 const row=(await shop.list())[0]
 const linked=await shop.link(row,'sample','0','1')
 expect((await mockIntakes().list())[0].activityId).toEqual(linked.activityId)
 const next=await mockIntakes(false,true).list()
 expect(next[0].status).toBe('pending')
 expect(next[1].activityId).toEqual(linked.activityId)
 expect((await mockIntakes(false,true).list()).length).toBe(next.length)
})
