import {useEffect,useRef,useState} from 'react'
import {Nfc,ScanLine,MapPin,SmartphoneNfc} from 'lucide-react'
import {nfcTag} from '../inputSales/nfc'
import {parseCard,type CardEntry} from '../inputSales/codes'
import {CameraScan} from '../inputSales/Reader'
import type {Field,Intake,IntakeStore} from './model'
type Mode='check'|'nfc'|'qr'|'reading'|'match'|'writing'
export function Match({row,store,demo,entry,clear,done,lock}:{row:Intake;store:IntakeStore;demo:boolean;entry?:CardEntry;clear:()=>void;done:(r:Intake)=>void;lock:(state:boolean)=>void}){
 const [mode,step]=useState<Mode>('check'),[plots,set]=useState<Field[]>([]),[plot,pick]=useState(''),[error,warn]=useState('')
 const session=useRef<CardEntry>(),scan=useRef<AbortController>(),expire=useRef<number>(),busy=useRef(false)
 const retry=useRef({plot:'',key:''})
 function cancel(){
  scan.current?.abort()
  if(expire.current)window.clearTimeout(expire.current)
  session.current=undefined;set([]);pick('');step('check')
 }
 useEffect(()=>{
  function hide(){if(document.hidden&&!busy.current)cancel()}
  document.addEventListener('visibilitychange',hide)
  return()=>{document.removeEventListener('visibilitychange',hide);scan.current?.abort();window.clearTimeout(expire.current);session.current=undefined}
 },[])
 async function match(card:CardEntry){
   if(busy.current)return
   if(Date.now()>=card.until){warn('已超时，请重新读卡。');clear();return}
   scan.current?.abort()
   busy.current=true;lock(true);step('reading');warn('')
   const active=session.current=card
   retry.current={plot:'',key:''}
   try{
     const {plots}=await store.match(row,card.token,crypto.randomUUID())
     if(session.current!==active)return
     if(!plots.length)throw Error('没有与作物相符的已核验地块，请核对作物与持卡主体。')
     if(card.until<=Date.now()||document.hidden)throw Error('读卡已结束，请重新碰卡或扫码。')
     set(plots);pick(plots.length===1?plots[0].id:'');step('match')
     expire.current=window.setTimeout(()=>{if(!busy.current){cancel();warn('核对超时，请重新读卡。')}},card.until-Date.now())
   }catch(e){cancel();warn((e as Error).message)}
   finally{busy.current=false;lock(false);clear()}
 }
 async function start(v:'nfc'|'qr'){
   warn('');step(v)
   scan.current?.abort();const scope=scan.current=new AbortController()
   expire.current=window.setTimeout(()=>{if(!scope.signal.aborted){cancel();warn('未读到卡，请重试。')}},30000)
   if(v==='qr'||demo)return
   try{const token=await nfcTag(scope.signal);if(!scope.signal.aborted)await match({token,via:v,until:Date.now()+120000})}
   catch(e){if(!scope.signal.aborted){cancel();warn((e as Error).message)}}
 }
 function barcode(raw?:string){
  if(!raw){cancel();return}
  if(scan.current?.signal.aborted)return
  try{void match({token:parseCard(raw),via:'qr',until:Date.now()+120000})}catch(e){cancel();warn((e as Error).message)}
 }
 async function submit(){
   if(!plot||!session.current||busy.current)return
   if(Date.now()>=session.current.until){cancel();warn('读卡已超时，请重试。');return}
   if(retry.current.plot!==plot)retry.current={plot,key:crypto.randomUUID()}
   busy.current=true;lock(true);step('writing');warn('')
   try{
    const data=await store.link(row,session.current.token,plot,retry.current.key)
    if(!data.activityId||data.status!=='linked')throw Error('同步未确认，请刷新核对。')
    cancel();done(data)
   }catch(e){warn((e as Error).message);if(!session.current||Date.now()>=session.current.until)cancel();else step('match')}
   finally{busy.current=false;lock(false)}
 }
 return <section className="bi-match">
  {mode==='check'?<>
   <h3><SmartphoneNfc/>{entry?entry.via==='nfc'?'已感应农事卡':'已读取卡背码':'关联农事卡'}</h3>
   <p>请先征得持卡人同意，再核对本批次的来源地块。</p>
   <div className="bi-actions">{entry?<><button className="is-primary" onClick={()=>match(entry)}>已获同意，核对地块</button><button onClick={clear}>取消</button></>:<>
    <button className="is-primary" onClick={()=>start('nfc')}><Nfc/>碰农事卡</button>
    <button className="is-secondary" onClick={()=>start('qr')}><ScanLine size={21}/>扫卡背码</button></>}</div>
   </>:mode==='match'?<>
    <h3><MapPin/>确认来源地块</h3>
    <label>持卡主体名下的{row.crop}地块<select value={plot} onChange={e=>pick(e.target.value)}><option value="">请选择本次交售地块</option>{plots.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <div className="bi-actions"><button className="is-primary" onClick={submit} disabled={!plot}>确认并同步交售</button><button onClick={cancel}>取消</button></div>
   </>:mode==='reading'||mode==='writing'?<p role="status">{mode==='writing'?'正在同步交售…':'正在匹配已核验地块…'}</p>:<>
    <h3>{mode==='nfc'?<><Nfc/>请贴近手机背面</>:<><ScanLine/>请对准卡背二维码</>}</h3>
    {!demo&&mode==='qr'&&<CameraScan card done={barcode}/>}
    <div className="bi-actions">{demo&&<button className="is-primary" onClick={()=>match({via:mode,token:'sample',until:Date.now()+120000})}>{mode==='nfc'?'模拟贴近样卡':'模拟扫背码'}</button>}<button onClick={cancel}>取消</button></div></>}
  {error&&<p role="alert" className="is-error">{error}</p>}
 </section>
}
