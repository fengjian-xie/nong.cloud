// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest'
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react'
import {demoStore} from './demo'
import {SalesDesk} from './SalesDesk'
import {StorePhone} from './Phone'
import {parseBarcode,parseCsv,csvHead} from './barcode'
import {cardRoute,newCode,parseCard} from './codes'
import {report} from './analysis'
import {buildTicket,recordBody} from './model'
import {drawBack} from './drawBack'
import {nfcTag} from './nfc'
afterEach(()=>{cleanup();localStorage.clear();vi.unstubAllGlobals()})
it('manual registration retains explicit price and quantity without collecting money',async()=>{
  const store=demoStore()
  render(<SalesDesk store={store}/>)
  const plus=await screen.findByRole('button',{name:'增加复合肥'})
  fireEvent.click(plus)
  expect(screen.getByText('¥392.00')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('复合肥单价'),{target:{value:'127.50'}})
  expect(screen.getByText('¥391.00')).toBeTruthy()
  fireEvent.click(screen.getByText('保存购买记录'))
  await waitFor(()=>expect(screen.getByText('购买明细')).toBeTruthy())
  const t=(await store.tickets())[0]
  expect(t.netFen).toBe(39100)
  expect(t.items[0].quantity).toBe(2)
  expect((await store.products())[0].stock).toBe(86)
  expect(JSON.stringify(recordBody(t))).not.toContain('payment')
})
it('one specific unassigned original record can be selected, canceled and linked by QR',async()=>{
  const store=demoStore();render(<StorePhone store={store} back={()=>{}}/>)
  fireEvent.click(await screen.findByText('海藻精 等2种'))
  fireEvent.click(screen.getByText('开始感应'));fireEvent.click(screen.getByText('取消感应'))
  const before=await store.tickets()
  fireEvent.click(screen.getByText('扫卡背码'));fireEvent.click(screen.getByText('模拟扫描样卡'))
  await screen.findByText('购买记录已关联')
  fireEvent.click(screen.getByText('完成，返回列表'))
  const after=await store.tickets()
  expect(after.filter(t=>t.linked)).toHaveLength(before.filter(t=>t.linked).length+1)
  expect(after[1].linked).toBe(true)
  await expect(store.link(before[1],'sample','x')).rejects.toThrow()
})
it('supplier master data and product receipt are separate',async()=>{
 const store=demoStore(),before=await store.products()
 const rows=parseCsv(csvHead+'\n00017,园艺工具,农具,88mm,个,21.30,乡桥样品厂')
 await store.importList(rows,'one')
 expect((await store.lookup('00017')).product).toEqual(rows[0])
 expect(await store.products()).toEqual(before)
 await store.receive({...rows[0],stock:5,batch:'241',expiresOn:null},'two')
 expect((await store.products())[0].stock).toBe(5)
 expect(()=>parseCsv(csvHead+'\n00017,园艺工具,农具,88mm,个,21.30,乡桥样品厂\n00017,园艺工具,农具,88mm,个,21.30,乡桥样品厂')).toThrow()
})
it('barcodes do not infer batches or expiry from previous shipments',()=>{
 expect(parseBarcode('000123')).toEqual({barcode:'000123',batch:'',expiresOn:null})
 expect(parseBarcode('(01)06900000000001(17)291224(10)ABC1')).toEqual({barcode:'6900000000001',batch:'ABC1',expiresOn:'2029-12-24'})
 expect(()=>parseBarcode('https://example.invalid/')).toThrow()
})
it('QR card tags are opaque, distinct from NFC and accepted only in the specified format',async()=>{
 const value=newCode()
 expect(parseCard(cardRoute+value)).toBe(value)
 expect(()=>parseCard('https://example.com/?view=store-tap#card='+value)).toThrow()
 expect(()=>parseCard(cardRoute+'XQQ1-'+'0'.repeat(48))).toThrow()
 expect(()=>parseCard('XQ1-'+'a'.repeat(48))).toThrow()
 const svg=await drawBack('ID1234',value)
 expect(svg).toContain('1234')
 expect(svg).not.toContain('{{QR}}')
 expect(svg).not.toContain(value)
 expect(svg).toContain('x="490"')
})
it('NDEF reader accepts exactly one NFC text, cancels cleanly',async()=>{
 const sample='XQ1-'+'7'.repeat(48)
 const ctrl=new AbortController()
 class Reader{
  onreading!:(x:unknown)=>void
  scan(){this.onreading({message:{records:[{recordType:'text',data:new TextEncoder().encode(sample)}]}});return Promise.resolve()}
 }
 vi.stubGlobal('NDEFReader',Reader)
 await expect(nfcTag(ctrl.signal)).resolves.toBe(sample)
 vi.stubGlobal('NDEFReader',class{scan(){return Promise.resolve()}})
 const p=nfcTag(ctrl.signal);ctrl.abort();await expect(p).rejects.toThrow('停止')
})
it('costs exclude canceled and superseded tickets, unknown monetary values stay missing',async()=>{
 const store=demoStore(),rows=await store.products()
 const order=buildTicket([{product:rows[0],qty:2}],store.name)
 const next={...order,revision:2,status:'partially_returned' as const,netFen:12800,returnedFen:12800,items:[{...order.items[0],returnedQuantity:1,returnedFen:12800}]}
 const a=report([next,order,{...next,orderNo:'x',status:'voided'},{...order,orderNo:'y',netFen:null,items:[{...order.items[0],amountFen:null}]}],'','')
 expect(a.known).toBe(12800);expect(a.pending).toBe(1)
 expect(a.samples).toHaveLength(1);expect(a.samples[0].count).toBe(1)
})
