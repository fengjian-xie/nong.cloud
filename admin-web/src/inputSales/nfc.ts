import {readNfcRecords} from './codes'
type Reader={scan:(opts:{signal:AbortSignal})=>Promise<void>;onreading:(event:{message:{records:{data:DataView;encoding?:string;recordType:string}[]}})=>void;onreadingerror:()=>void}
export async function nfcTag(signal:AbortSignal){
 const NFC=(window as Window&{NDEFReader?:new()=>Reader}).NDEFReader
 if(!NFC)throw Error('此浏览器不支持网页 NFC。可直接扫描卡背二维码。')
 const reader=new NFC()
 return new Promise<string>((resolve,reject)=>{
   signal.addEventListener('abort',()=>reject(Error('感应已停止。')),{once:true})
   reader.onreadingerror=()=>reject(Error('读卡失败，请调整卡片位置后重试。'))
   reader.onreading=e=>{
     try{
       resolve(readNfcRecords(e.message.records))
     }catch{reject(Error('卡片格式错误。'))}
   }
   reader.scan({signal}).catch(()=>reject(Error('请开启手机 NFC 并允许网页读取，或改扫卡背二维码。')))
 })
}
