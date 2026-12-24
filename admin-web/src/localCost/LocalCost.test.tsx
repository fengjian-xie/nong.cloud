// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest'
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react'
import {LocalCost} from './LocalCost'
import {changeBy,costMu,csvHeader,currentYear,missingEvidence,overviewExport,readCity,recoverCity,reserveExport,salePrice,synthetic,template,validate} from './model'

const q={year:currentYear-1,crop:'葡萄'}
const record=synthetic(q)
const sample=(year=q.year,basis='示例口径',income='-3.5',cost='210',price='6.35')=>
 [year,q.crop,'120.25','0','','31','"甲镇,乙乡"',cost,price,income,'合成示例',basis].join(',')
const csv=[csvHeader,sample(),sample(q.year-2),sample(q.year-1,'示例口径','-4','209.69','7.31')].join('\r\n')
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks()})

it('provides a blank three year template and distinguishes zero, losses, missing metrics and quoted text',()=>{
 expect(template(q).trim().split('\r\n').map(s=>s.split(',').length)).toEqual([12,12,12,12])
 const city=readCity('\uFEFF'+csv,q)
 expect(city.map(c=>c.year)).toEqual([q.year-2,q.year-1,q.year])
 expect(city[2]).toMatchObject({area:'120.25',outputTons:'0',valueWan:null,netIncome:'-3.5',towns:'甲镇,乙乡'})
 expect(()=>readCity(template(q),q)).toThrow()
})
it('rejects duplicate years, unsupported scope, formulas, contact markers, malformed records and extra columns',()=>{
 for(const line of [sample()+'\n'+sample(),sample(q.year-3),sample().replace('葡萄','稻谷'),
   sample(q.year,''),sample(q.year,'=T1'),sample(q.year,'联系人'),sample(q.year,'样例','2','-5'),
   sample().replace('"甲镇,乙乡"','"缺引号'),sample()+',多余']){
  expect(()=>readCity(csvHeader+'\n'+line,q)).toThrow()
 }
})
it('only compares consecutive like-for-like city figures and computes signed changes without floating point errors',()=>{
 const [a,b,c]=readCity(csv,q)
 expect(changeBy(c,b,'costPerMu')).toBe('+0.31')
 expect(changeBy(c,b,'marketPrice')).toBe('-0.96')
 expect(changeBy(c,b,'netIncome')).toBe('+0.5')
 expect(changeBy(c,a,'marketPrice')).toBeNull()
 expect(changeBy(c,{...b,basis:'另一口径'},'marketPrice')).toBeNull()
 expect(changeBy(c,{...b,marketPrice:null},'marketPrice')).toBeNull()
})
it('computes platform averages using approved area and priced weight only, preserving exact fen',()=>{
 const data=record.years[0]
 expect(costMu(data)).toBe('3,000.00')
 expect(salePrice(data)).toBe('8.10')
 expect(salePrice({...data,pricedGrams:null})).toBe('—')
 expect(salePrice({...data,deliveryFen:'0'})).toBe('0.00')
 expect(salePrice({...data,deliveryFen:'99999999999999999999999',pricedGrams:'1000'})).toBe('999,999,999,999,999,999,999.99')
 expect(costMu({...data,actualAreaMu:0})).toBe('—')
})
it('excludes cooperatives from household gaps and counts households lacking either source only once',()=>{
 const farmer=record.reserve[0]
 const rows=[{...farmer,hasDelivery:false,hasInputs:false},{...farmer,hasDelivery:false,hasInputs:true},
  {...farmer,hasDelivery:true,hasInputs:false},{...farmer,kind:'cooperative' as const,hasDelivery:false,hasInputs:false}]
 expect(missingEvidence(rows)).toEqual({absentInputs:2,absentDelivery:2,absentBoth:1,unique:3})
})
it('allows only active reserve records, validates scope and excludes contacts from both exports',()=>{
 const contaminated={...record,years:record.years.map(y=>({...y,contact:'MUST_NOT_EXPORT'})),
  reserve:record.reserve.map(r=>({...r,note:'MUST_NOT_EXPORT'}))}
 expect(()=>validate({...record,reserve:[{...record.reserve[0],status:'withdrawn'}]} as unknown as typeof record,q)).toThrow()
 expect(()=>validate(record,{...q,year:q.year-1})).toThrow()
 for(const output of [overviewExport(contaminated,[],true),reserveExport(contaminated,true)]){
  expect(JSON.stringify(output)).not.toMatch(/MUST_NOT_EXPORT|subjectName|areaMu|模拟主体|示例甲镇/)
 }
})
it('restores city fields only from matching files, refuses foreign regions, mixed modes and extra private data',()=>{
 const city=readCity(csv,q)
 const good=overviewExport(record,city,true)
 const mock={...good,platform:[{totalFen:'1',subjectName:'MUST_NOT_IMPORT'}],reserve:record.reserve}
 expect(recoverCity(JSON.stringify(mock),record,true)).toEqual(city)
 expect(()=>recoverCity(JSON.stringify(good),record,false)).toThrow()
 for(const change of [{countyCode:'000000'},{year:q.year+1},{city:[]},{city:[{...city[0],name:'额外明细'}]}]){
  expect(()=>recoverCity(JSON.stringify({...good,...change}),record,true)).toThrow()
 }
})
it('defaults to three full years, clears private rows on filter change and does not call the backend in demo',async()=>{
 const fetch=vi.fn()
 vi.stubGlobal('fetch',fetch)
 const manage=vi.fn()
 render(<LocalCost back={()=>{}} manage={manage}/>)
 await screen.findByText(q.year+' 年 · 葡萄')
 expect(screen.queryByText('模拟主体 01')).toBeNull()
 fireEvent.click(screen.getByText('查看授权名单'))
 expect(screen.getByText('模拟主体 01')).toBeTruthy()
 fireEvent.click(screen.getByText('管理调查档案'));expect(manage).toHaveBeenCalledOnce()
 fireEvent.change(screen.getByLabelText('截至年度'),{target:{value:String(currentYear)}})
 fireEvent.click(screen.getByText('查询'))
 await screen.findByText(currentYear+' 年（在途） · 葡萄')
 expect(screen.queryByText('模拟主体 01')).toBeNull()
 expect(fetch).not.toHaveBeenCalled()
 expect(localStorage.length).toBe(0)
})
it('sends identity and exact filters, clears the prior identity on denial and never falls back to samples',async()=>{
 const fetch=vi.fn().mockResolvedValueOnce({ok:true,json:async()=>({code:0,data:{...record,centerName:'合成授权中心'}})})
  .mockResolvedValueOnce({ok:false,status:403,json:async()=>({code:403,message:'暂无该中心权限'})})
 vi.stubGlobal('fetch',fetch)
 const props={back:()=>{},manage:()=>{}}
 const app=render(<LocalCost identity="center-X" {...props}/>)
 await screen.findByText(/合成授权中心/)
 expect(fetch.mock.calls[0][0]).toContain('/local-cost?year='+q.year+'&crop='+encodeURIComponent('葡萄'))
 expect(fetch.mock.calls[0][1].headers['X-XQ-Identity']).toBe('center-X')
 app.rerender(<LocalCost identity="center-Y" {...props}/>)
 await waitFor(()=>expect(screen.getByRole('alert').textContent).toContain('暂无该中心权限'))
 expect(screen.queryByText(/合成授权中心|福安演示中心/)).toBeNull()
})
