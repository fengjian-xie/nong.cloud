import {useCallback,useEffect,useRef,useState} from 'react'
import type {Product,SalesStore} from './model'
export function useWrite(){
 const id=useRef({data:'',key:''}),mutex=useRef(false)
 const [busy,set]=useState(false),[error,warn]=useState('')
 async function run(data:unknown,fn:(key:string)=>Promise<void>){
   if(mutex.current)return
   mutex.current=true;set(true);warn('')
   const signature=JSON.stringify(data)
   if(id.current.data!==signature)id.current={data:signature,key:crypto.randomUUID()}
   try{await fn(id.current.key);id.current.data=''}catch(e){warn(e instanceof Error?e.message:'未确认写入，请重试。')}
   finally{mutex.current=false;set(false)}
 }
 return {busy,error,warn,run}
}
export function useProducts(store:SalesStore){
 const [rows,set]=useState<Product[]>([]),[version,reload]=useState(0),[issue,warn]=useState('')
 useEffect(()=>{let stale=false;store.products().then(list=>{if(!stale){set(list);warn('')}}).catch(e=>{if(!stale)warn(e.message)});return()=>{stale=true}},[store,version])
 return {rows,issue,reload:useCallback(()=>reload(v=>v+1),[])}
}
