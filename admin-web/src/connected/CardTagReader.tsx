import {nfcMessage,nfcValue,readNfcRecords} from '../inputSales/codes'
import { useEffect, useRef, useState } from 'react'
import { Nfc } from 'lucide-react'
import { request, writeKey, type Row } from './client'
import './card-reader.css'

type Ndef = {
  scan:(options:{signal:AbortSignal})=>Promise<void>
  write:(data:ReturnType<typeof nfcMessage>,options:{signal:AbortSignal;overwrite:boolean})=>Promise<void>
  onreading:(event:{message:{records:{recordType:string;data:DataView;encoding?:string}[]}})=>void
  onreadingerror:()=>void
}
function validTag(s:string){try{return !!nfcValue(s)}catch{return false}}
function newTag(){
  const bytes=crypto.getRandomValues(new Uint8Array(24))
  return 'XQ1-'+Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('')
}
export function CardTagReader({identity,cards,manage}:{identity:string;cards:Row[];manage:boolean}){
  const [notice,say]=useState(''),[busy,wait]=useState(false),[id,select]=useState(''),[input,enter]=useState('')
  const scope=useRef<AbortController>()
  const available=cards.filter(c=>c.status==='active'),card=available.find(c=>c.id===id)
  const Reader=(window as Window&{NDEFReader?:new()=>Ndef}).NDEFReader
  useEffect(()=>()=>scope.current?.abort(),[])
  function cancel(){scope.current?.abort();scope.current=undefined;wait(false);say('已取消。')}
  async function run(write:boolean,manual?:string){
    if(busy || (write&&(!card||!manage)))return
    if(write&&!confirm('请确认所选卡和空白 NDEF 标签一一对应。关联成功后，原标识会失效。'))return
    const ctrl=new AbortController(),signal=ctrl.signal
    scope.current=ctrl;wait(true);enter('')
    const timeout=window.setTimeout(()=>ctrl.abort(),45000)
    let written=false
    try{
      let tag=manual?nfcValue(manual.trim()):undefined
      if(!tag){
        if(!Reader)throw Error('当前浏览器不支持 Web NFC，请使用支持此功能的设备。')
        const reader=new Reader()
        if(write){
          say('请将空白 NDEF 卡靠近设备，等待写入。')
          tag=newTag()
          await reader.write(nfcMessage(tag),{signal,overwrite:false});written=true
        }else{
          say('请将卡片靠近设备。')
          tag=await new Promise<string>((resolve,reject)=>{
            signal.addEventListener('abort',()=>reject(Error('读卡超时，请重试。')),{once:true})
            reader.onreadingerror=()=>reject(Error('读取失败，请重新贴卡。'))
            reader.onreading=e=>{
              try{resolve(readNfcRecords(e.message.records))}catch{reject(Error('请使用有效的乡桥农事卡。'))}
            }
            reader.scan({signal}).catch(reject)
          })
        }
      }
      if(!validTag(tag))throw Error('请使用已写入乡桥标识的 NDEF 农事卡。')
      if(write&&card){
        const receipt=await request<Row>('/cards/'+encodeURIComponent(String(card.id))+'/tag',{method:'PUT',body:{tag},identity,signal,key:writeKey(),version:Number(card.version)})
        if(!signal.aborted){say('已关联卡片尾号 '+String(receipt.id).slice(-6)+'。请刷新台账后再读卡核对。');select('')}
      }else{
        const receipt=await request<Row>('/cards/lookup-by-tag',{method:'POST',body:{tag},identity,signal})
        if(!signal.aborted)say('卡片状态有效 · 尾号 '+String(receipt.id).slice(-6)+' · 绑定版本 '+receipt.bindingVersion+'。仅用于核对，无授权或扣款操作。')
      }
    }catch(e){
      if(scope.current===ctrl)say((written?'实体标签已写，平台登记未确认。请先读卡核对，勿交付。':'')+(signal.aborted?'超时，请重试。':e instanceof Error?e.message:'读写失败。'))
    }finally{
      window.clearTimeout(timeout);ctrl.abort()
      if(scope.current===ctrl){scope.current=undefined;wait(false)}
    }
  }
  return <section className="xq-tag">
    <h3><Nfc size={20}/> 感应农事卡</h3>
    <p>读卡只查询当前身份可见的有效卡。挂失、换卡或撤销绑定后，旧标识失效。</p>
    {manage&&<p>新卡写入购货关联链接，手机碰卡即可识别入口。旧文本卡仍可在店员读卡页使用。</p>}
    <div>{Reader&&<button disabled={busy} onClick={()=>run(false)}>靠近读卡</button>}
      <input type="password" aria-label="NDEF 链接或文本" placeholder="外接读卡器输入 NDEF 链接或文本" maxLength={128} value={input} autoComplete="off" onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void run(false,input)}}} onChange={e=>enter(e.target.value)} disabled={busy}/>
      <button disabled={busy||!input} onClick={()=>run(false,input)}>查验</button></div>
    {manage&&<div><select aria-label="待关联的有效卡" disabled={busy} value={id} onChange={e=>select(e.target.value)}>
      <option value="">选择当前页有效卡</option>
      {available.map(c=><option value={String(c.id)} key={String(c.id)}>尾号 {String(c.id).slice(-6)} · 版本 {String(c.version)}</option>)}
    </select>
      {Reader&&<button disabled={!card||busy} onClick={()=>run(true)}>写入空白卡并关联</button>}
      <button disabled={!card||busy||!validTag(input.trim())} onClick={()=>run(true,input)}>关联外部已写标签</button>
    </div>}
    {!Reader&&<small>此浏览器未提供 Web NFC。外接读卡器需输出完整 NDEF 链接或文本，仅输出 UID 的设备无法查验。</small>}
    {busy&&<button onClick={cancel}>停止读写</button>}{notice&&<p role="status">{notice}</p>}
  </section>
}
