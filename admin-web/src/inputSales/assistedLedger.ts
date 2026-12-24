import {keys,metrics,reportValues} from './surveyAllocation'

export type Target={year:number;crop:string;sampleCode:string}
export const ledgerHeader=['年度','品种','调查编码','台账凭据编号',...keys.map(k=>metrics[k]+(k.endsWith('Fen')?'（元）':''))].join(',')
export function validEvidence(s:string){
 return /^[A-Za-z0-9][A-Za-z0-9._-]{3,47}$/.test(s)&&!/[0-9]{7,}|xqq?1-/i.test(s)&&!/1[3-9][0-9]{9}/.test(s.replace(/[._-]/g,''))
}
export function ledgerLine(raw:string,target:Target){
 const lines=raw.replace(/^\uFEFF/,'').split(/\r?\n/).filter(x=>x.trim())
 if(lines[0]!==ledgerHeader||lines.length!==2)throw Error('请保留原表头，使用单户单行的 UTF-8 CSV。')
 const cols=lines[1].split(',').map(s=>s.trim())
 const [year,crop,sampleCode,evidence,...values]=cols
 if(cols.length!==keys.length+4||year!==String(target.year)||crop!==target.crop||sampleCode!==target.sampleCode)
   throw Error('请核对年度、品种、调查编码与列数。')
 if(!validEvidence(evidence))throw Error('请核对台账凭据编号，勿含个人信息。')
 const form=new FormData()
 keys.forEach((k,i)=>form.set(k,values[i]))
 reportValues(form,[])
 return {evidence,values:Object.fromEntries(keys.map((k,i)=>[k,values[i]]))}
}
export function ledgerTemplate(t:Target){
 if(!/^[a-z0-9._][a-z0-9._-]*$/i.test(t.sampleCode)||/^[=+@-]|[,\r\n]/.test(t.crop))throw Error('编号或品种含特殊符号，请直接在页面核对。')
 const csv='\uFEFF'+ledgerHeader+'\r\n'+[t.year,t.crop,t.sampleCode,...Array(keys.length+1).fill('')].join(',')+'\r\n'
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}))
 link.download='单户台账-'+t.year+'.csv'
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),2000)
}
