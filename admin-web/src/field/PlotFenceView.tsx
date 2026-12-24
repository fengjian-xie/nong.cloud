import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import './field.css'

const FenceDesk = lazy(()=>import('./FenceDesk').then(module=>({default:module.FenceDesk})))

export function PlotFenceView({identity,plotId,back,close}:{identity?:string;plotId?:string;back:string;close:()=>void}) {
  const ref=useRef<HTMLDivElement>(null)
  const [busy,setBusy]=useState(false)
  const [dirty,setDirty]=useState(false)
  const edit=useCallback((changed:boolean,pending:boolean)=>{setDirty(changed);setBusy(pending)},[])
  useEffect(()=>{
    if (!dirty&&!busy) return
    function guard(e:MouseEvent) {
      if (!(e.target instanceof Element) || !e.target.closest('a[href],.connected-layout>nav button')) return
      if (e.ctrlKey||e.metaKey||e.shiftKey||e.defaultPrevented||e.target.closest('a[target="_blank"],a[download]'))return
      if (busy||!window.confirm('有未保存的围栏修改，确定放弃并离开吗？')) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    document.addEventListener('click',guard,true)
    return ()=>document.removeEventListener('click',guard,true)
  },[dirty,busy])
  useEffect(()=>{ref.current?.scrollIntoView?.({block:'start'})},[])
  return <>
    <div className="fv-fence-nav" ref={ref}>
      <button type="button" disabled={busy} onClick={()=>{if(!dirty||window.confirm('放弃未保存的围栏修改并返回吗？'))close()}}><ArrowLeft size={16}/>{back}</button>
      {!identity && !plotId && <span>选择回访示例地块练习划界，保存仅影响本机示例。</span>}
    </div>
    <Suspense fallback={<p role="status">正在加载电子围栏…</p>}>
      <FenceDesk key={JSON.stringify([identity,plotId])} identity={identity} plotId={plotId} onEditState={edit} embedded/>
    </Suspense>
  </>
}
