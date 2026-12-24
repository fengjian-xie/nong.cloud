import {useEffect,useState} from 'react'
import {useWrite} from '../inputSales/hooks'

export function useLoad<T>(get:(signal:AbortSignal)=>Promise<T>){
 const [data,setData]=useState<T>(),[error,setError]=useState(''),[reload,setReload]=useState(0)
 useEffect(()=>{
  const controller=new AbortController(),signal=controller.signal
  get(signal).then(next=>{if(!signal.aborted)setData(next)})
   .catch(e=>{if(!signal.aborted)setError(e instanceof Error?e.message:'暂时无法读取数据。')})
  return ()=>controller.abort()
 },[get,reload])
 function refresh(){setData(undefined);setError('');setReload(x=>x+1)}
 return {data,setData,error,refresh}
}
export function useAction(onLock:(busy:boolean)=>void){
 const write=useWrite()
 useEffect(()=>{onLock(write.busy)},[onLock,write.busy])
 return write
}
