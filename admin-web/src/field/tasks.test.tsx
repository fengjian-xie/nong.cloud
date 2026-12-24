// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest'
import {cleanup,fireEvent,render,screen} from '@testing-library/react'
import {request} from '../connected/client'
import {Tasks} from './Tasks'
vi.mock('../connected/client',()=>({request:vi.fn()}))
afterEach(()=>{cleanup();vi.resetAllMocks()})
it('优先呈现异常并按业务单位显示已授权待办',async()=>{
 vi.mocked(request).mockResolvedValueOnce({records:2,delivery:0,disputes:4,receivables:2})
 render(<Tasks identity="first"/>)
 await screen.findByText('待核农事')
 expect(screen.getAllByRole('link').map(x=>x.textContent)).toEqual(['交付异常4 单','待核农事2 条','待收款2 批'])
 expect(screen.getByText('待核农事').closest('a')?.getAttribute('href')).toBe('/?view=visits')
 expect(vi.mocked(request).mock.calls[0][1]?.identity).toBe('first')
})
it('切换身份不残留上一个人的待办',async()=>{
 vi.mocked(request).mockResolvedValueOnce({records:8}).mockResolvedValueOnce({delivery:0})
 const view=render(<Tasks identity="a"/>)
 await screen.findByText('待核农事')
 view.rerender(<Tasks identity="b"/>)
 expect(screen.queryByText('待核农事')).toBeNull()
 await screen.findByText(/当前身份暂无/)
})
it('接口失败和无效数据不能显示为零',async()=>{
 vi.mocked(request).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({delivery:-1}).mockResolvedValueOnce({didi:1})
 render(<Tasks identity="a"/>)
 for(let n=0;n<2;n++){
   await screen.findByRole('alert')
   expect(screen.queryByText(/当前身份暂无/)).toBeNull()
   fireEvent.click(screen.getByText('刷新待办'))
 }
 await screen.findByText('待办工单')
})
