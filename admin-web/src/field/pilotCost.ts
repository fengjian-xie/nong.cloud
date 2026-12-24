export const labels = [
  '可比作业数（次）','农户（分钟）','家庭代办（分钟）','农服队和合作社（分钟）','服务中心（分钟）','收购与运输人员（分钟）',
  '交通、能源和耗材（元）','设备折旧、联网与维护（元）','包装损失、退货与报损（元）','其他新增资源消耗（元）'
]
export const empty=()=>labels.map(()=>'')
export function estimate(values:string[],rate:string){
  if(values.length!==labels.length||[...values,rate].some(v=>!/^\d{1,10}(\.\d{1,2})?$/.test(v)))return
  const n=values.map(Number), hourly=Number(rate)
  if(!Number.isSafeInteger(n[0])||n[0]<=0||hourly<=0)return
  const minutes=n.slice(1,6).reduce((a,b)=>a+b,0)/n[0]
  const outlay=n.slice(6).reduce((a,b)=>a+b,0)/n[0]
  return {minutes,outlay,total:minutes*hourly/60+outlay,role:n.slice(1,6).map(v=>v/n[0])}
}
