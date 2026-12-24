import {useEffect,useRef,type ReactNode} from 'react'
import {Package,X} from 'lucide-react'
export function Photo({index=-1}:{index?:number}){
  return index<0?<span className="is-package"><Package size={27}/></span>:<span aria-hidden className="is-photo" style={{backgroundPosition:(index%4)*100/3+'% '+Math.floor(index/4)*50+'%'}}/>
}

export function Modal({title,close,lock,children}:{title:string;close:()=>void;lock?:boolean;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const el=ref.current!;el.showModal();return()=>el.close()},[])
  return <dialog ref={ref} className="is-modal" onCancel={e=>{e.preventDefault();if(!lock)close()}} aria-label={title}>
    <header><h2>{title}</h2><button type="button" aria-label="关闭" disabled={lock} onClick={close}><X/></button></header>{children}</dialog>
}
