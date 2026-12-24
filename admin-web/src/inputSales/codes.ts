export const cardRoute='https://work.nong.cloud/?view=store-tap#card='
export const qrPattern=/^XQQ1-[0-9a-f]{48}$/
export function parseCard(text:string){
 const tag=text.startsWith(cardRoute)?text.slice(cardRoute.length):text
 if(!qrPattern.test(tag)||tag.length!==53||tag==='XQQ1-'+'0'.repeat(48))throw Error('该码不是有效的乡桥农事卡背码。')
 return tag
}
export function newCode(){
 const bytes=crypto.getRandomValues(new Uint8Array(24))
 return 'XQQ1-'+Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('')
}

// Keep the physical NFC credential separate from the independently revocable printed code.
const nfcPattern=/^XQ1-[0-9a-f]{48}$/
export function nfcValue(text:string){
 const value=text.startsWith(cardRoute)?text.slice(cardRoute.length):text
 if(value.length!==52||!nfcPattern.test(value)||value==='XQ1-'+'0'.repeat(48))throw Error('请使用有效的乡桥 NFC 农事卡。')
 return value
}
export function nfcMessage(token:string){
 return {records:[{recordType:'url' as const,data:cardRoute+nfcValue(token)}]}
}
export function readNfcRecords(records:{recordType:string;data:DataView;encoding?:string}[]){
 if(records.length!==1)throw Error('请使用只有一条乡桥标识的农事卡。')
 const r=records[0]
 const raw=new TextDecoder(r.recordType==='text'?r.encoding||'utf-8':'utf-8',{fatal:true}).decode(r.data)
 if((r.recordType==='url'&&raw.startsWith(cardRoute))||(r.recordType==='text'&&raw.startsWith('XQ1-')))return nfcValue(raw)
 throw Error('请使用乡桥农事卡，或改扫卡背二维码。')
}
export type CardEntry={token:string;until:number;via:'nfc'|'qr'}
export function parseEntry(hash:string):CardEntry{
 if(!hash.startsWith('#card='))throw Error('农事卡链接无效。')
 const raw=hash.slice(6)
 const via=raw.startsWith('XQ1-')?'nfc':'qr'
 if(!raw.startsWith('XQ1-')&&!raw.startsWith('XQQ1-'))throw Error('农事卡链接无效。')
 return {via,token:via==='nfc'?nfcValue(raw):parseCard(raw),until:Date.now()+120000}
}
