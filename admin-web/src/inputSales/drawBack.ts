import QRCode from 'qrcode'
import {cardRoute} from './codes'
import template from './back-template.svg?raw'

export async function drawBack(id:string,token:string){
 const qr=await QRCode.toString(cardRoute+token,{type:'svg',errorCorrectionLevel:'Q',margin:4})
 const inner=qr.replace('<svg ','<svg x="490" y="55" width="320" height="320" ')
 return template.replace('{{SUFFIX}}',id.replace(/[^a-zA-Z0-9]/g,'').slice(-4)).replace('{{QR}}',()=>inner)
}
