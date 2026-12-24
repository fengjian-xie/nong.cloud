import {useEffect,useState} from 'react'
import type {CardEntry} from './codes'
import {StorePhone} from './Phone'
import {demoStore} from './demo'
export function DemoArrival(){
 const [sample]=useState(()=>demoStore(true))
 const [entry,showCard]=useState<CardEntry|undefined>(()=>({via:'nfc',token:'sample',until:Date.now()+120000}))
 useEffect(()=>{const timer=setTimeout(()=>showCard(undefined),120000);return()=>clearTimeout(timer)},[])
 return <StorePhone store={sample} initial={entry} clear={()=>showCard(undefined)} back={()=>{location.hash='desk'}}/>
}
