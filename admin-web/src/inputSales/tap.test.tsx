// @vitest-environment jsdom
import {StrictMode} from 'react'
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react'
import {MemoryRouter,useLocation} from 'react-router-dom'
import {afterEach,expect,it,vi} from 'vitest'
import {cardRoute,nfcMessage,parseEntry,readNfcRecords} from './codes'
import {demoStore} from './demo'
import ConnectedWorkspace from '../connected/ConnectedWorkspace'
import {CardTagReader} from '../connected/CardTagReader'
const nfc='XQ1-'+'a'.repeat(48),qr='XQQ1-'+'b'.repeat(48)
const encode=(value:string,recordType='url')=>({recordType,data:new DataView(new TextEncoder().encode(value).buffer)})
afterEach(()=>{cleanup();vi.unstubAllGlobals();localStorage.clear()})
it('NFC issue registers the raw value and writes one link readable from the phone',async()=>{
 const write=vi.fn().mockResolvedValue(undefined)
 vi.stubGlobal('NDEFReader',class{write=write})
 vi.stubGlobal('confirm',()=>true)
 const fetch=vi.fn().mockResolvedValue({ok:true,status:200,json:async()=>({code:0,data:{id:'one',registered:true}})})
 vi.stubGlobal('fetch',fetch)
 render(<CardTagReader manage identity="seller" cards={[{id:'one',status:'active',version:3}]}/>)
 fireEvent.change(screen.getByLabelText('待关联的有效卡'),{target:{value:'one'}})
 fireEvent.click(screen.getByText('写入空白卡并关联'))
 await screen.findByText(/已关联卡片尾号/)
 const {tag}=JSON.parse(fetch.mock.calls[0][1].body)
 expect(tag).toMatch(/^XQ1-[a-f0-9]{48}$/)
 expect(write.mock.calls[0][0]).toEqual({records:[{recordType:'url',data:cardRoute+tag}]})
 expect(write.mock.calls[0][1].overwrite).toBe(false)
 expect(readNfcRecords([encode(cardRoute+tag)])).toBe(tag)
 expect(parseEntry('#card='+tag).token).toBe(tag)
})
it('rejects ambiguous identifiers, sample values and arbitrary URLs, retains text NFC',()=>{
 expect(nfcMessage(nfc).records[0].data).toBe(cardRoute+nfc)
 expect(readNfcRecords([encode(nfc,'text')])).toBe(nfc)
 for(const records of [[encode('https://example.org/#card='+nfc)],[encode(cardRoute+qr)],[encode(cardRoute+nfc),encode(nfc,'text')],[encode(cardRoute+nfc,'text')],[encode(nfc)]])expect(()=>readNfcRecords(records)).toThrow()
 for(const hash of ['#card='+cardRoute+nfc,'#card='+qr+'&other=x','#card=XQ1-'+'0'.repeat(48)])expect(()=>parseEntry(hash)).toThrow()
})
function Trace(){const loc=useLocation();return <output data-testid="hash">{loc.hash}</output>}
async function launch(token:string,single:boolean,role='supplier',login=false){
 const items=await demoStore(single).tickets()
 const user={user:{name:'测试'},identities:[{id:'one',org:'门店',role}],activeIdentityId:'one',permissions:[]}
 const fetch=vi.fn().mockImplementation(async(url:string)=>{
   const path=url.split('?')[0]
   if(login&&path.endsWith('/users/me'))return {status:401,ok:false,json:async()=>({code:1,message:'登录'})}
   const data=path.endsWith('/login')||path.endsWith('/users/me')?user:path.endsWith('/receipts')?{items,page:1,hasNext:false}:{linked:true}
   return {ok:true,status:200,json:async()=>({code:0,data})}
 })
 vi.stubGlobal('fetch',fetch)
 render(<StrictMode><MemoryRouter initialEntries={['/?view=store-tap#card='+token]}><Trace/><ConnectedWorkspace/></MemoryRouter></StrictMode>)
 await waitFor(()=>expect(screen.getByTestId('hash').textContent).toBe(''))
 return fetch
}
it.each([nfc,qr])('opens a unique receipt, waits for consent, sends only the extracted token',async token=>{
 const fetch=await launch(token,true)
 const confirm=await screen.findByText('已获同意，关联本单')
 expect(screen.getByText(token===nfc?'已感应农事卡':'已读取卡背码')).toBeTruthy()
 expect(screen.queryByText('开始感应')).toBeNull()
 expect(fetch.mock.calls.every(([url,opts])=>opts.method==='GET'&&!url.includes(token))).toBe(true)
 fireEvent.click(confirm)
 await screen.findByText('购买记录已关联')
 const calls=fetch.mock.calls.filter(([url])=>url.endsWith('/input-sync/link'))
 expect(calls).toHaveLength(1)
 expect(JSON.parse(calls[0][1].body)).toEqual({orderNo:'FA26122400',revision:1,cardToken:token})
 expect(localStorage.length).toBe(0)
})
it('never guesses a receipt in a queue and clears the pending card on cancel',async()=>{
 const fetch=await launch(nfc,false)
 await screen.findByText('海藻精 等2种')
 expect(screen.queryByText('已获同意，关联本单')).toBeNull()
 fireEvent.click(screen.getByText('取消关联'))
 fireEvent.click(screen.getByText('海藻精 等2种'))
 await screen.findByText('开始感应')
 expect(fetch.mock.calls.every(([,opts])=>opts.method==='GET')).toBe(true)
})
it('requires a store identity, never reads receipts for a farmer',async()=>{
 const fetch=await launch(nfc,true,'farmer')
 await screen.findByText(/请切换到已授权的农资门店身份/)
 expect(fetch.mock.calls.every(([url])=>url.endsWith('/users/me'))).toBe(true)
})
it('preserves the pending read across store login with the address cleaned',async()=>{
 const fetch=await launch(nfc,true,'supplier',true)
 const login=await screen.findByText(/请在两分钟内用门店账号登录/)
 expect(fetch.mock.calls.every(([url])=>url.endsWith('/users/me'))).toBe(true)
 fireEvent.submit(login.closest('.connected-page')!.querySelector('form')!)
 await screen.findByText('已获同意，关联本单')
 expect(fetch.mock.calls.every(([url])=>!url.endsWith('/input-sync/link'))).toBe(true)
})
