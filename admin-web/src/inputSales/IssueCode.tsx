import {drawBack} from './drawBack'
import {useEffect,useState} from 'react'
import {request,writeKey,type Row} from '../connected/client'
import {newCode} from './codes'
export function IssueCode({identity,cards,refresh}:{identity:string;cards:Row[];refresh:()=>void}){
 const [selected,pick]=useState(''),[busy,wait]=useState(false),[message,say]=useState(''),[file,set]=useState('')
 const card=cards.find(c=>c.id===selected&&c.status==='active')
 useEffect(()=>{if(file){const timer=setTimeout(()=>set(''),180000);return()=>{clearTimeout(timer);URL.revokeObjectURL(file)}}},[file])
 async function issue(){
   if(!card||busy||!confirm('确认给所选农事卡生成新背码？旧背码将失效，原 NFC 标识保留。'))return
   wait(true);set('');say('')
   try{
     const tag=newCode(),art=await drawBack(selected,tag)
     const r=await request<{registered:boolean}>('/cards/'+encodeURIComponent(selected)+'/qr',{method:'PUT',body:{tag},version:Number(card.version),key:writeKey(),identity})
     if(!r.registered)throw Error('生成未确认，请先核对卡片状态。')
     set(URL.createObjectURL(new Blob([art],{type:'image/svg+xml'})))
     say('已生成新背码，下载入口保留 3 分钟。请及时下载交由授权制卡人员。')
     refresh()
   }catch(e){say(e instanceof Error?e.message:'未确认发码结果，请先刷新。')}
   finally{wait(false)}
 }
 return <section className="xq-tag"><h3>生成农事卡背码</h3>
  <p>用于关联农资购买与产地交售记录。请核对卡片尾号，妥善保管印刷文件。</p>
  <div><select aria-label="选择印刷农事卡" disabled={busy} value={selected} onChange={e=>{pick(e.target.value);set('');say('')}}>
   <option value="">选择有效卡片</option>{cards.filter(c=>c.status==='active').map(c=><option key={String(c.id)} value={String(c.id)}>尾号 {String(c.id).slice(-6)} · 版本 {String(c.version)}</option>)}</select>
   <button disabled={busy||!card} onClick={issue}>生成或更换背码</button>
   {file&&<a download={'乡桥农事卡背面-'+selected.slice(-4)+'.svg'} href={file}>下载印刷文件</a>}</div>
   <p role="status">{message}</p></section>
}
