// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react'
import {afterEach,beforeAll,expect,it,vi} from 'vitest'
import {FinanceDesk} from './FinanceDesk'
import {currentYear} from '../countyServices/model'

beforeAll(()=>{
 Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value(){this.setAttribute('open','')}})
 Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value(){this.removeAttribute('open')}})
})
afterEach(()=>{cleanup();localStorage.clear();vi.unstubAllGlobals()})
const props={identity:'center',back:vi.fn(),go:vi.fn()}
const result=(items:unknown[],extra={})=>({ok:true,json:async()=>({code:0,data:{items,page:1,hasNext:false,...extra}})})
const date=currentYear()+'-01-01'
const line={id:'1',direction:'income',category:'partner',businessDate:date,reference:'TEST-1',amountFen:9600,counterparty:'合作单位',memo:'业务测试',status:'partial',recordedFen:6000,version:3}
const events=['record','confirm','forecast'].map((action,i)=>({action,version:3-i,eventDate:date,reference:'DOC-'+i,amountFen:i?0:6000}))
it('only reads ledger pages and events, supports filters, and presents no write action on any status',async()=>{
 const fetch=vi.fn().mockResolvedValueOnce(result([line],{completedIntroductions:2})).mockResolvedValueOnce(result(events))
 vi.stubGlobal('fetch',fetch)
 render(<FinanceDesk {...props}/>)
 await screen.findByText(/已完成对接 2 笔/)
 expect(screen.getByText('¥36.00')).toBeTruthy()
 expect(screen.queryByRole('button',{name:/新增|编辑/})).toBeNull()
 fireEvent.change(screen.getByRole('searchbox'),{target:{value:'无此凭据'}})
 expect(screen.getByText(/没有符合条件/)).toBeTruthy()
 fireEvent.change(screen.getByRole('searchbox'),{target:{value:'test-1'}})
 fireEvent.click(screen.getByRole('button',{name:'查看明细'}))
 const dialog=await screen.findByRole('dialog')
 expect(within(dialog).getAllByRole('button')).toEqual([within(dialog).getByRole('button',{name:'关闭'})])
 expect(dialog.querySelector('form,input,select,textarea,[contenteditable]')).toBeNull()
 expect(dialog.textContent).toContain('DOC-0')
 fireEvent.click(within(dialog).getByRole('button'))
 expect(fetch.mock.calls.map(([url,o])=>[url,o.method,o.headers['X-XQ-Identity'],o.body])).toEqual([
  ['/api/v1/county-services/ledger?year='+currentYear()+'&page=1&size=100','GET','center',undefined],
  ['/api/v1/county-services/ledger/1/events?page=1&size=100','GET','center',undefined]
 ])
})
it('keeps introduction counts out of income when no vouchers exist',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(result([],{completedIntroductions:7})))
 const {container}=render(<FinanceDesk {...props}/>)
 await screen.findByText(/已完成对接 7 笔/)
 expect(container.querySelector('.fd-in strong')?.textContent).toBe('¥0.00')
 expect((screen.getByText('导出筛选结果') as HTMLButtonElement).disabled).toBe(true)
})
it('rejects incomplete evidence instead of showing partial history',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(result([line])).mockResolvedValueOnce(result(events.slice(1))))
 render(<FinanceDesk {...props}/>)
 fireEvent.click(await screen.findByText('查看明细'))
 expect((await screen.findByRole('alert')).textContent).toContain('请刷新台账')
 expect(screen.queryByRole('dialog')).toBeNull()
})
it('does not show local ledger data in place of an inaccessible remote ledger',async()=>{
 localStorage.setItem('xiangqiao-ledger-29',JSON.stringify({lines:[line]}))
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:false,status:403,json:async()=>({code:403,message:'未获授权'})}))
 render(<FinanceDesk {...props}/>)
 expect((await screen.findByRole('alert')).textContent).toBe('未获授权')
 expect(screen.queryByText('合作单位')).toBeNull()
})
