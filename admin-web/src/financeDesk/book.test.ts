// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest'
import {history,list,totals,yuan,type Line} from './book'
const data:Line={id:'evt',direction:'income',category:'repair',businessDate:'2025-12-31',reference:'TEST-1',amountFen:9600,counterparty:'测试维修点',requestId:null,memo:'测试维修',status:'partial',recordedFen:6000,version:3}
afterEach(()=>{localStorage.clear();vi.unstubAllGlobals()})
it('keeps historical forecasts, net receipts, reversals and expenses separate, excluding void lines',()=>{
 const rows:Line[]=[data,{...data,status:'forecast',recordedFen:0},{...data,status:'void',recordedFen:0},
  {...data,direction:'expense',status:'settled',recordedFen:9600}]
 expect(totals(rows,'income')).toEqual({expected:9600n,confirmed:9600n,recorded:6000n,open:3600n})
 expect(totals(rows,'expense')).toEqual({expected:0n,confirmed:9600n,recorded:9600n,open:0n})
 expect(yuan(9021041321199401n)).toBe('¥90,210,413,211,994.01')
 expect(yuan(-29)).toBe('−¥0.29')
})
it('can read existing offline evidence without changing it or creating data',async()=>{
 const key='xiangqiao-ledger-29',saved=JSON.stringify({lines:[data],events:{evt:[{version:3,action:'record',amountFen:6000}]}})
 localStorage.setItem(key,saved)
 expect((await list('2025')).lines).toEqual([data])
 expect((await list('2024')).lines).toEqual([])
 expect((await history('evt'))[0].amountFen).toBe(6000)
 expect(localStorage.getItem(key)).toBe(saved)
})
it('counts the annual aggregate only once and rejects repeated ledger records',async()=>{
 const page=(page:number,id:string)=>({ok:true,json:async()=>({code:0,data:{page,hasNext:page===1,items:[{...data,id}],completedIntroductions:3}})})
 const fetch=vi.fn().mockResolvedValueOnce(page(1,'a')).mockResolvedValueOnce(page(2,'b'))
 vi.stubGlobal('fetch',fetch)
 const ledger=await list('2025','center')
 expect(ledger.completedIntroductions).toBe(3)
 expect(ledger.lines.map(x=>x.id)).toEqual(['a','b'])
 fetch.mockResolvedValueOnce(page(1,'a')).mockResolvedValueOnce(page(2,'a'))
 await expect(list('2025','center')).rejects.toThrow(/已变化/)
})
