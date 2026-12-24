// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest'
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react'
import {CostWorkspace} from './CostWorkspace'
import {Operations} from '../intakes/Operations'
import {currentYear,csvHeader} from './model'
afterEach(()=>{cleanup();vi.unstubAllGlobals()})
const props={back:vi.fn(),go:vi.fn()}
it('groups both administrator links, keeping the grower flow separate',()=>{
 const p={delivery:false,open:vi.fn()}
 const view=render(<Operations {...p} role="center_admin" exchange/>)
 const group=within(screen.getByText('成本调查与 API').closest('section')!)
 expect(group.getAllByRole('button')).toHaveLength(2)
 fireEvent.click(group.getByText('地方特色农产品成本调查'))
 fireEvent.click(group.getByText('API 接口'))
 expect(p.open.mock.calls).toEqual([['local-cost'],['data-exchange']])
 view.rerender(<Operations {...p} role="farmer" exchange={false}/>)
 expect(screen.queryByText('API 接口')).toBeNull()
 expect(screen.getByText('农产品成本调查')).toBeTruthy()
})
it('preserves imported city data while only passing the applied filters to the API panel',async()=>{
 const {rerender}=render(<CostWorkspace {...props} view="local-cost"/>)
 const year=currentYear-2
 const main=screen.getByRole('main')
 fireEvent.change(within(main).getByLabelText(/截至年度/),{target:{value:year}})
 fireEvent.change(within(main).getByLabelText('品种'),{target:{value:'茶叶'}})
 fireEvent.click(within(main).getByText('查询'))
 const csv=csvHeader+'\n'+year+',茶叶,120,80,260,16,示例镇,20,10,50,原始凭证,种植业'
 const file={size:csv.length,arrayBuffer:async()=>new TextEncoder().encode(csv).buffer}
 fireEvent.change(await screen.findByLabelText('选择市级汇总 CSV'),{target:{files:[file]}})
 await screen.findByText('已导入 1 个年度')
 fireEvent.click(screen.getByRole('button',{name:'API 接口'}))
 expect(props.go).toHaveBeenCalledWith('data-exchange')
 rerender(<CostWorkspace {...props} view="data-exchange"/>)
 const api=within(screen.getByRole('main'))
 expect((api.getByLabelText('品种') as HTMLInputElement).value).toBe('茶叶')
 expect((api.getByLabelText('年度') as HTMLInputElement).value).toBe(String(year))
 expect((api.getByLabelText(/数据集/) as HTMLSelectElement).value).toBe('cost')
 rerender(<CostWorkspace {...props} view="local-cost"/>)
 expect(within(screen.getByRole('main')).getByText('已导入 1 个年度')).toBeTruthy()
})
it('a direct API link only requests an aggregate on explicit preview, with no survey roster query',async()=>{
 const fetch=vi.fn(async()=>({ok:true,json:async()=>({code:0,data:{scope:'current_center',minimumSubjects:3,suppressed:true,externalEnabled:false}})}))
 vi.stubGlobal('fetch',fetch)
 render(<CostWorkspace {...props} view="data-exchange" identity="center"/>)
 expect(fetch).not.toHaveBeenCalled()
 fireEvent.click(screen.getByText('预览本中心汇总'))
 await screen.findByText(/已隐藏小样本/)
 expect(fetch).toHaveBeenCalledTimes(1)
 expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/data-exchange/county/cost/preview?'),expect.objectContaining({method:'GET'}))
})
