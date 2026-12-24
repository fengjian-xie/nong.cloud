import {listPath,request,type Page} from '../connected/client'
import {localDay} from '../inputSales/model'
export const regions:Record<string,string>={
 '11':'北京市','12':'天津市','13':'河北省','14':'山西省','15':'内蒙古自治区','21':'辽宁省','22':'吉林省','23':'黑龙江省',
 '31':'上海市','32':'江苏省','33':'浙江省','34':'安徽省','35':'福建省','36':'江西省','37':'山东省',
 '41':'河南省','42':'湖北省','43':'湖南省','44':'广东省','45':'广西壮族自治区','46':'海南省','50':'重庆市','51':'四川省',
 '52':'贵州省','53':'云南省','54':'西藏自治区','61':'陕西省','62':'甘肃省','63':'青海省','64':'宁夏回族自治区','65':'新疆维吾尔自治区'
}
export type IntakeInput={orderNo:string;crop:string;variety:string;grade:string;netGrams:number;unitPriceFenKg:number|null;receivedAt:string;harvestDate:string|null;provinceCode:string}
export type Intake=IntakeInput&{id:string;version:number;amountFen:number|null;buyerName:string;status:'pending'|'linked';plotName:string|null;activityId:string|null}
export type Draft={intake:Intake;origin:string;sellerName:string;provinceCode:string;missing:string[];status:'draft'}
export type Field={id:string;name:string;crop:string}
export type IntakeStore={
 list:()=>Promise<Intake[]>
 create:(data:IntakeInput,key:string)=>Promise<Intake>
 match:(row:Intake,token:string,key:string)=>Promise<{plots:Field[]}>
 link:(row:Intake,token:string,plotId:string,key:string)=>Promise<Intake>
 draft:(id:string)=>Promise<Draft>
}
export const kg=(grams:number)=>(grams/1000).toLocaleString('zh-CN',{maximumFractionDigits:3})
export const total=(g:number,rate:number|null)=>rate===null?null:Math.floor((g*rate+500)/1000)
export function checkInput(data:IntakeInput){
 for(const [field,limit] of [[data.orderNo,80],[data.crop,80],[data.variety,80],[data.grade,40]] as const){
   if(!field.trim()||field.length>limit||/xqq?1-|https?:\/\//i.test(field))throw Error('请核对批号、作物、品种和等级，勿填入卡片标识。')
 }
 if(!Object.hasOwn(regions,data.provinceCode))throw Error('请确认产地省份。')
 if(!Number.isInteger(data.netGrams)||data.netGrams<1||data.netGrams>1e9)throw Error('净重应大于零，最多 3 位小数。')
 if(data.unitPriceFenKg!==null&&(!Number.isInteger(data.unitPriceFenKg)||data.unitPriceFenKg<0||data.unitPriceFenKg>1e7))throw Error('请核对单价，最多 2 位小数。')
 const at=new Date(data.receivedAt)
 if(!Number.isFinite(at.valueOf())||at.valueOf()>Date.now()+300000)throw Error('请核对收购时间。')
 if(data.harvestDate&&(!/^\d{4}-\d{2}-\d{2}$/.test(data.harvestDate)||data.harvestDate>localDay(at)))throw Error('采收日期不能晚于收购日期。')
}
export function intakeApi(identity:string):IntakeStore{
 const path=(id:string)=>'/intakes/'+encodeURIComponent(id)
 return {
  async list(){
   const rows:Intake[]=[],seen=new Set<string>()
   for(let page=1;;page++){
    const data=await request<Page<Intake>>(listPath('/intakes',page,100),{identity})
    if(data.page!==page||!Array.isArray(data.items)||typeof data.hasNext!=='boolean'||(data.hasNext&&!data.items.length))throw Error('收购批次分页异常。')
    for(const item of data.items){if(seen.has(item.id))throw Error('批次有变化，请刷新。');seen.add(item.id);rows.push(item)}
    if(!data.hasNext)return rows
   }
  },
  create:(body,key)=>{checkInput(body);return request<Intake>('/intakes',{identity,method:'POST',body,key})},
  match:(row,cardToken,key)=>request(path(row.id)+'/match',{identity,method:'POST',key,version:row.version,body:{cardToken,consent:true}}),
  link:(row,cardToken,plotId,key)=>request(path(row.id)+'/link',{identity,method:'POST',key,version:row.version,body:{cardToken,consent:true,plotId}}),
  draft:id=>request(path(id)+'/draft',{identity})
 }
}
