// @vitest-environment jsdom
import {afterEach,beforeAll,expect,it,vi} from 'vitest'
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react'
import {ledgerLine,ledgerHeader,validEvidence} from './assistedLedger'
import {Survey} from './Survey'
import {allocate,currentAllocations,deliveries,keys,readCost,receipts,reportValues} from './surveyAllocation'
import {type Ticket} from './model'
import type {Intake} from '../intakes/model'
const ticket:Ticket={
 shopId:'shop-A',shopName:'模拟门店',orderNo:'receipt-A',completedAt:'2025-12-31T16:01:00Z',revision:2,linked:true,status:'partially_returned',
 items:[{lineId:'1',barcode:'',name:'示例肥',spec:'50kg',unit:'袋',quantity:4,returnedQuantity:1,batch:'FA',maker:'虚拟',unitPriceFen:800,amountFen:3099,returnedFen:880}]
}
const intake:Intake={orderNo:'EXAMPLE',crop:'葡萄',variety:'巨峰',grade:'一级',netGrams:16000,
 unitPriceFenKg:null,receivedAt:'2026-09-10T09:00:00+08:00',harvestDate:null,provinceCode:'35',
 id:'one',version:2,amountFen:null,buyerName:'模拟收购点',status:'linked',plotName:'模拟地块',activityId:'id'}
beforeAll(()=>{
 Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value(){this.setAttribute('open','')}})
 Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value(){this.removeAttribute('open')}})
})
afterEach(()=>{cleanup();localStorage.clear();vi.unstubAllGlobals();vi.restoreAllMocks()})
it('uses only the latest linked positive lines by China civil year, shop, order and line',()=>{
 const lines=receipts([ticket,ticket,{...ticket,revision:1,linked:false},{...ticket,shopId:'shop-B'},
  {...ticket,orderNo:'unlinked',linked:false},{...ticket,orderNo:'returned',status:'returned'},
  {...ticket,orderNo:'last-year',completedAt:'2025-12-31T15:59:59Z'}],2026)
 expect(lines).toHaveLength(2)
 expect(lines[0].netQuantity).toBe(3)
 expect(lines[0].netFen).toBe(2219)
 expect(receipts([ticket,{...ticket,revision:3,status:'voided'}],2026)).toEqual([])
 expect(()=>receipts([ticket,{...ticket,linked:false}],2026)).toThrow()
})
it('unpriced and partial returns without refund amounts stay unknown',()=>{
 for(const change of [{amountFen:null},{returnedFen:null}]){
  const row=receipts([{...ticket,items:[{...ticket.items[0],...change}]}],2026)[0]
  expect(row.netFen).toBeNull()
  expect(()=>allocate(row,'1','seedFen',[])).toThrow()
 }
 expect(()=>readCost('seedFen','',[])).toThrow()
 expect(readCost('seedFen','0',[])).toBe(0)
})
it('allocates at most the net quantity once, without replacing manual entries, and rejects stale revisions',()=>{
 const [row]=receipts([ticket],2026)
 const used=allocate(row,'1.5','fertilizerFen',[])
 expect(used.allocatedFen).toBe(1110)
 expect(readCost('fertilizerFen','8.99',[used])).toBe(2009)
 expect(currentAllocations([used],[ticket],2026)).toBe(true)
 expect(currentAllocations([used],[{...ticket,revision:3}],2026)).toBe(false)
 expect(currentAllocations([used],[{...ticket,linked:false}],2026)).toBe(false)
 for(const n of ['','1.0001','3.001','0','1e-2'])expect(()=>allocate(row,n,'fertilizerFen',[])).toThrow()
 expect(()=>allocate(row,'1','laborFen',[])).toThrow()
 expect(()=>allocate(row,'1','pesticideFen',[used])).toThrow()
 expect(allocate({...row,netQuantity:1e6,netFen:1e12},'999999.999','seedFen',[]).allocatedFen).toBe(999999999000)
})
it('compares linked deliveries by crop or variety and never fills yield or output',()=>{
 const cases=[intake,{...intake,id:'two',status:'pending' as const},{...intake,id:'three',receivedAt:'2025-12-01T16:00:00Z'}]
 for(const crop of ['葡萄','巨峰'])expect(deliveries(cases,2026,crop)).toEqual([intake])
 expect(deliveries(cases,2026,'水稻')).toEqual([])
 const form=new FormData()
 keys.filter(k=>k!=='yieldKg').forEach(k=>form.set(k,'1'))
 expect(()=>reportValues(form,[])).toThrow()
 form.set('yieldKg','1.005')
 expect(reportValues(form,[]).yieldKg).toBe(1.005)
})
const button=(name:string|RegExp)=>screen.getByRole('button',{name})
const click=(name:string|RegExp)=>fireEvent.click(button(name))
const update=(name:string|RegExp,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}})
const dialogButton=(name:string)=>fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name}))
it('demo advances one explicit step at a time, returns, resubmits and approves',async()=>{
 render(<Survey identity="demo" center={false} demo back={()=>{}}/>)
 click(/^下一步/)
 click('填写模拟登记资料')
 dialogButton('登记意愿')
 expect(screen.getByRole('dialog')).toBeTruthy()
 fireEvent.click(screen.getByRole('checkbox',{name:/本人自愿/}));dialogButton('登记意愿')
 click(/^下一步/);dialogButton('推荐候选')
 click(/^下一步/);click('填写模拟确认依据');dialogButton('登记确认')
 click(/^下一步/)
 update('人工成本','123.4')
 click('用模拟数据补齐空白项')
 expect((screen.getByLabelText('人工成本') as HTMLInputElement).value).toBe('123.4')
 dialogButton('填报成本')
 await screen.findByText(/第 1 版 · 待审核/)
 click(/^下一步/)
 dialogButton('退回补充')
 expect(screen.getByRole('alert').textContent).toContain('请填写')
 update('复核意见','请核对实际用工')
 dialogButton('退回补充')
 click(/^下一步/)
 expect((screen.getByLabelText('人工成本') as HTMLInputElement).value).toBe('123.4')
 update('人工成本','128');dialogButton('填报成本')
 await screen.findByText(/第 2 版 · 待审核/)
 click(/^下一步/);dialogButton('审核通过')
 expect(screen.getByText(/第 2 版 · 审核通过/)).toBeTruthy()
 click(/^下一步/)
 expect(screen.getByRole('dialog',{name:'导出草稿'})).toBeTruthy()
})
it('uses current identity for receipt and intake reads, submits only the ten survey fields with the version',async()=>{
 const participant={id:'p1',year:2026,crop:'葡萄',areaMu:9,status:'confirmed',version:3,subjectName:'模拟',town:'模拟乡'}
 let submitted:Record<string,number>|undefined
 const calls:string[]=[]
 vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit)=>{
  const headers=init.headers as Record<string,string>
  expect(headers['X-XQ-Identity']).toBe('my-identity')
  calls.push(url)
  let data:unknown
  if(init.method==='POST'){
   expect(url).toBe('/api/v1/cost-survey/participants/p1/reports')
   expect(headers['If-Match']).toBe('3')
   expect(headers['Idempotency-Key']).toBeTruthy()
   submitted=JSON.parse(String(init.body))
   data={...participant,report:{...submitted,status:'submitted',revision:1,totalFen:2100}}
  }else{
   const row=url.includes('/intakes?')?intake:url.includes('/receipts?')?ticket:participant
   data={items:[row],total:1,page:1,size:100,hasNext:false}
  }
  return {ok:true,json:async()=>({code:0,data})}
 }))
 render(<Survey identity="my-identity" center={false} back={()=>{}}/>)
 fireEvent.click(await screen.findByRole('button',{name:'填报成本'}))
 const opt=await screen.findByRole('option',{name:/示例肥/})
 expect(screen.getByText(/交售核对 · 1 批/).textContent).toContain('金额未齐')
 expect((screen.getByLabelText('产值') as HTMLInputElement).value).toBe('')
 update('肥料费','2.99')
 update('购入明细',(opt as HTMLOptionElement).value)
 update('实际用量（袋）','1.5')
 update('费用分类','fertilizerFen')
 click(/计入实际费用/)
 expect(screen.getByText('合计 ¥14.09')).toBeTruthy()
 const form=document.querySelector('form')!
 for(const k of keys)if(k!=='fertilizerFen')fireEvent.change(form.querySelector('[name='+k+']')!,{target:{value:'1'}})
 dialogButton('填报成本')
 await waitFor(()=>expect(submitted?.fertilizerFen).toBe(1409))
 expect(Object.keys(submitted!).sort()).toEqual([...keys].sort())
 expect(calls.filter(u=>u.includes('/receipts?'))).toHaveLength(2)
 expect(JSON.stringify(localStorage)).not.toContain('receipt-A')
 expect(button('下载本次个人分摊依据')).toBeTruthy()
})
it('a single ledger is strictly bound to the selected sample, time and crop and never interprets formulas',()=>{
 const target={crop:'葡萄',sampleCode:'S-FA-09',year:2025}
 const text=ledgerHeader+'\r\n2025,葡萄,S-FA-09,DATA-F-09,8,120,0,22.01,0,0,100,150,0,720.91\r\n'
 expect(ledgerLine(text,target).values.fertilizerFen).toBe('22.01')
 for(const bad of [text.replace('S-FA-09','OTHER'),text.replace('2025','2024'),text.replace('葡萄','桃'),text+text,text.replace('22.01','=SUM(1)'),text.replace('DATA-F-09','XQ1-secret')]){
  expect(()=>ledgerLine(bad,target)).toThrow()
 }
 expect(validEvidence('13912345678')).toBe(false)
})
it('authorized operator can only submit a ledger and must leave review to another person',async()=>{
 const base={id:'p',subjectName:'虚拟户',sampleCode:'TEST-1',town:'合成镇',crop:'葡萄',areaMu:6,year:2025,version:3,status:'confirmed'}
 const urls:string[]=[]
 vi.stubGlobal('fetch',vi.fn(async(url:string,opt:RequestInit)=>{
  urls.push(url)
  const response=(data:unknown)=>({ok:true,json:async()=>({code:0,data})})
  if(url.includes('participants?'))return response({items:[{...base,assist:true},{...base,id:'q',sampleCode:'TEST-2',assist:false}],page:1,size:100,hasNext:false})
  if(url.endsWith('participants/p/assisted-reports')){
   const body=JSON.parse(String(opt.body))
   expect(Object.keys(body).sort()).toEqual([...keys,'evidence'].sort())
   expect(body.evidence).toBe('DOC-001')
   expect(body.fertilizerFen).toBe(125)
   return response({...base,assist:true,version:4,report:{...body,assisted:true,selfEntered:true,revision:1,totalFen:875,status:'submitted',id:'r'}})
  }
  throw Error('unexpected URL')
 }))
 render(<Survey identity="admin" center back={()=>{}}/>)
 fireEvent.click(await screen.findByRole('button',{name:'代录年度台账'}))
 expect(screen.queryByText('从购入凭据分摊')).toBeNull()
 const dialog=screen.getByRole('dialog')
 for(const field of dialog.querySelectorAll('input[type=number]'))fireEvent.change(field,{target:{value:'1.25'}})
 update('台账凭据编号','DOC-001')
 fireEvent.click(screen.getByRole('checkbox',{name:/已核对获授权/}))
 dialogButton('台账代录')
 expect(await screen.findByText(/等待另一位经办人复核/)).toBeTruthy()
 expect(screen.queryByRole('button',{name:'审核'})).toBeNull()
 expect(urls).toHaveLength(2)
})
