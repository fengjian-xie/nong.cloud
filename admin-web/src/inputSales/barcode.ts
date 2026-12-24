import {groups,stockIssue,type StockEntry} from './model'
export type Profile=Pick<StockEntry,'barcode'|'category'|'name'|'spec'|'unit'|'maker'|'price'>
export function profile(p:Profile){const {barcode,category,name,spec,unit,maker,price}=p;return {barcode,category,name,spec,unit,maker,price}}
export function parseBarcode(input:string){
  let raw=input.trim().replace(/^\](C1|d2|Q3)/,'')
  let batch='',expiresOn:string|null=null
  if(!raw||/xqq?1-|https?:\/\//i.test(raw)) throw Error('请扫描包装上的商品条码。')
  if(/^\(01\)/.test(raw)||/^01\d{14}(10|17)/.test(raw)){
    const gtin=raw.match(/^(?:\(01\)|01)(\d{14})/)
    if(!gtin)throw Error('商品编码格式不完整。')
    raw=raw.slice(gtin[0].length)
    while(raw){
      const end=raw.match(/^(?:\(17\)|17)(\d{6})/),lot=raw.split('\x1D',1)[0].match(/^(?:\(10\)|10)([^()]{1,20})/)
      if(end&&!expiresOn){
        const date=end[1]
        expiresOn='20'+date.slice(0,2)+'-'+date.slice(2,4)+'-'+date.slice(4)
        const parsed=new Date(expiresOn)
        if(isNaN(parsed.getTime())||parsed.toISOString().slice(0,10)!==expiresOn)throw Error('请人工核对包装标注的有效日期。')
        raw=raw.slice(end[0].length)
      }else if(lot&&!batch){batch=lot[1];raw=raw.slice(lot[0].length)}
      else throw Error('组合码包含暂不支持的字段，请扫普通商品码并核对批次。')
      if(raw.startsWith('\x1D'))raw=raw.slice(1)
    }
    raw=gtin[1].replace(/^0/,'')
  }
  if(!/^[a-zA-Z0-9_.:/+-]{1,64}$/.test(raw))throw Error('条码无效，请重扫商品条码。')
  return {barcode:raw,batch,expiresOn}
}
export const csvHead='商品条码,商品名称,分类,规格,单位,零售价,生产厂家'
export function parseCsv(text:string){
  const rows=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/).filter(x=>x.trim())
  if(rows.shift()?.replace(/"/g,'')!==csvHead||!rows.length||rows.length>500)throw Error('请使用模板表头，每次导入 1 至 500 条。')
  const seen=new Set<string>()
  return rows.map((row,index)=>{
    const values:string[]=[];let item='',quote=false
    for(let i=0;i<row.length;i++){
      if(row[i]==='"'){
        if(quote&&row[i+1]==='"'){item+='"';i++}else quote=!quote
      }else if(!quote&&row[i]===','){values.push(item.trim());item=''}
      else item+=row[i]
    }
    values.push(item.trim())
    const [barcode,name,category,spec,unit,priceText,maker]=values
    const p={barcode,name,category,spec,unit,price:Number(priceText),maker}
    if(quote||values.length!==7||seen.has(barcode)||!groups.some(g=>g===category)||!/^\d+(\.\d{1,2})?$/.test(priceText)||/^\d+(\.\d+)?e[+-]?\d+$/i.test(barcode)||parseBarcode(barcode).barcode!==barcode||stockIssue({...p,stock:1,batch:'-',expiresOn:null}))throw Error('第 '+(index+2)+' 行格式错误或条码重复，请核对。')
    seen.add(barcode);return p
  })
}
