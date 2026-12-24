import {useState,type FormEvent} from 'react'
import {useWrite} from '../inputSales/hooks'
import {localDay,localTime,money} from '../inputSales/model'
import {Modal} from '../inputSales/Parts'
import {regions,checkInput,total,type Intake,type IntakeStore} from './model'
export function Create({store,demo,done,close}:{store:IntakeStore;demo:boolean;done:(v:Intake)=>void;close:()=>void}){
 const [stamp]=useState(()=>new Date()),[q,weight]=useState(''),[rate,price]=useState('')
 const [batch]=useState(()=>'SG-'+localDay().slice(2).replaceAll('-','')+'-'+crypto.randomUUID().slice(0,8).toUpperCase())
 const {run,busy,error,warn}=useWrite()
 const grams=Math.round(Number(q)*1000),unit=rate===''?null:Math.round(Number(rate)*100)
 const [time,received]=useState(localTime(stamp.toISOString()).replace(' ','T'))
 function create(e:FormEvent<HTMLFormElement>){
   e.preventDefault()
   try{
    const f=new FormData(e.currentTarget),v=(k:string)=>String(f.get(k)||'').trim()
    if(!/^\d+(?:\.\d{1,3})?$/.test(q)||rate&&!/^\d+(?:\.\d{1,2})?$/.test(rate))throw Error('请核对净重与单价的小数位。')
    const input={orderNo:v('orderNo'),crop:v('crop'),variety:v('variety'),grade:v('grade'),netGrams:grams,unitPriceFenKg:unit,receivedAt:new Date(time+':00+08:00').toISOString(),provinceCode:v('provinceCode'),harvestDate:v('harvestDate')||null}
    checkInput(input)
    if(!/^[\p{Script=Han}A-Za-z0-9._:/-]{1,80}$/u.test(input.orderNo))throw Error('请检查批号格式。')
    void run(input,async key=>done(await store.create(input,key)))
   }catch(e){warn((e as Error).message)}
 }
 return <Modal title="新建收购单" close={close} lock={busy}><form className="bi-create" onSubmit={create}>
  <fieldset disabled={busy} className="bi-fields">
   <label className="full">收购批号<input name="orderNo" maxLength={80} defaultValue={batch} required/></label>
   <label>作物<input required name="crop" maxLength={80} defaultValue={demo?'葡萄':''} placeholder="例如葡萄"/></label>
   <label>品种<input required name="variety" maxLength={80} defaultValue={demo?'巨峰':''} placeholder="例如巨峰"/></label>
   <label>等级<input name="grade" maxLength={40} defaultValue={demo?'一级':''} required/></label>
   <label>产地省份<select required name="provinceCode" defaultValue={demo?'35':''}><option value="">选择省份</option>{Object.entries(regions).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>
   <label>净重（千克）<input type="number" inputMode="decimal" min="0.001" max="1000000" step="0.001" required value={q} onChange={e=>weight(e.target.value)} placeholder="0.000"/></label>
   <label>单价（元 / 千克）<input type="number" inputMode="decimal" min="0" max="100000" step="0.01" value={rate} onChange={e=>price(e.target.value)} placeholder="未定可留空"/></label>
   <label className="full">收购时间（北京时间）<input type="datetime-local" value={time} required onChange={e=>received(e.target.value)}/></label>
   <label className="full">采收日期（未知可留空）<input type="date" name="harvestDate" max={time.slice(0,10)}/></label>
  </fieldset>
  <div className="bi-flex"><span>合计金额</span><strong>{!q||unit===null?'待核对':money(total(grams,unit))}</strong></div>
  <small>每个来源地块单独登记一批。仅保存收购凭据，不发起结款。</small>
  {error&&<p role="alert" className="is-error">{error}</p>}
  <button disabled={busy} className="is-primary">{busy?'正在保存…':'保存，关联农事卡'}</button>
 </form></Modal>
}
