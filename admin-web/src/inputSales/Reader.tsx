import {useEffect,useRef,useState} from 'react'
import {Camera,ScanBarcode,Search,X} from 'lucide-react'


export function SearchBox({value,change,submit,placeholder='搜索商品名称或扫描条码',auto=false}:{value:string;change:(q:string)=>void;submit?:(s:string)=>void;placeholder?:string;auto?:boolean}){
  const [camera,show]=useState(false),input=useRef<HTMLInputElement>(null)
  return <div className="is-search"><Search size={22}/><input type="text" inputMode="search" ref={input} autoFocus={auto} autoComplete="off" aria-label={placeholder} placeholder={placeholder} value={value}
    onChange={e=>{if(!/xqq?1-/i.test(e.target.value))change(e.target.value)}} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();if(value.trim())submit?.(value)}}}/>
    {value&&<button type="button" aria-label="清除搜索" onClick={()=>{change('');input.current?.focus()}}><X size={17}/></button>}
    {submit&&<button type="button" title="用摄像头扫描商品条码" aria-label="打开相机扫码" onClick={()=>show(true)}><ScanBarcode size={27}/></button>}
    {camera&&<CameraScan done={value=>{show(false);input.current?.focus();if(value)submit?.(value)}}/>}
  </div>
}
export function CameraScan({done,card=false}:{done:(s?:string)=>void;card?:boolean}){
  const video=useRef<HTMLVideoElement>(null),[error,setError]=useState(''),cb=useRef(done)
  cb.current=done
  useEffect(()=>{
    let stop:(()=>void)|undefined,stale=false
    const el=video.current!
    async function start(){
      const {BrowserMultiFormatReader}=await import('@zxing/browser')
      if(stale)return
      const reader=new BrowserMultiFormatReader()
      const controls=await reader.decodeFromConstraints({video:{facingMode:{ideal:'environment'}},audio:false},el,(res,_error,controller)=>{
        if(res&&!stale){controller.stop();stale=true;cb.current(res.getText())}
      })
      stop=()=>controls.stop()
      if(stale)stop()
    }
    start().catch(()=>{if(!stale)setError('相机不可用。请允许相机权限，在安全连接下重试。')})
    return ()=>{stale=true;stop?.();(el.srcObject as MediaStream|null)?.getTracks?.().forEach(t=>t.stop())}
  },[])
  return <div className="is-camera" onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();done()}}}>
    <div><h2><Camera size={22}/> {card?'扫描农事卡背码':'扫描商品条码'}</h2>{error?<p role="alert">{error}</p>:<video ref={video} autoPlay playsInline muted/>}<button type="button" className="is-secondary" autoFocus onClick={()=>done()}>关闭相机</button></div>
  </div>
}
