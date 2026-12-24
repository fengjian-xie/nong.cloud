// 本主体自愿登记和查看。没有经办人、报送或购货明细接口。
const api=require('./connection')
const session=require('./session')
const {money}=require('./input-sales')
const route='/pages/cost-survey/cost-survey'
const base='/cost-survey/participants'
const stage={candidate:'自愿候选',recommended:'已推荐，待确认',confirmed:'已登记主管部门确认',withdrawn:'已撤回'}
const review={submitted:'待审核',returned:'退回补充',approved:'审核通过'}
const costs={seedFen:'种苗费',fertilizerFen:'肥料费',pesticideFen:'农药费',otherInputsFen:'其他投入品',
  laborFen:'人工成本',rentFen:'土地成本',otherFen:'其他成本'}
const owns=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key)
const safe=s=>typeof s==='string'&&s.trim()&&!/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\ufeff]|xqq?1-|[0-9]{7,}|:\/\/|@/i.test(s)
const check=(ok,text='档案信息不完整，请重新读取。')=>{if(!ok)throw Error(text)}
function allowed(ctx){
  const i=ctx&&ctx.identity
  return !!(ctx&&ctx.mode==='backend'&&ctx.account&&ctx.account.id&&i&&i.id&&i.subjectId&&i.centerId&&
    ['farmer','cooperative'].includes(i.role))
}
function current(ctx){
  const now=session.current()
  return allowed(ctx)&&allowed(now)&&now.account.id===ctx.account.id&&
    ['id','subjectId','role','centerId'].every(k=>ctx.identity[k]===now.identity[k])
}
function open(){
  if(!this.data.busy&&current(this.data.context))wx.navigateTo({url:route})
}
function year(){return new Date(Date.now()+8*3600000).getUTCFullYear()}
function payload(form,agree,assist){
  const crop=String(form.crop||'').trim(),town=String(form.town||'').trim(),area=String(form.areaMu||'').trim()
  check(Number.isInteger(form.year)&&form.year>=2000&&form.year<=year()+1,'请核对调查年度。')
  check(safe(crop)&&/^[\u3400-\u9fffA-Za-z0-9（）()·._ -]{1,40}$/.test(crop),'请只填写作物或品种名称，如葡萄。')
  check(safe(town)&&town.length<=60,'请填写乡镇或街道名称，勿填个人信息。')
  check(/^\d{1,10}(\.\d{1,3})?$/.test(area)&&Number(area)>=0.001&&Number(area)<=1e9,
    '请用亩填写种植面积，至少 0.001 亩，最多三位小数。')
  check(agree===true,'请先确认自愿参与。')
  const fields={year:form.year,crop,town,areaMu:Number(area)}
  if(assist===true)fields.assist=true
  return fields
}
function reportData(r){
  if(!r)return null
  check(Number.isInteger(r.revision)&&r.revision>0&&owns(review,r.status)&&r.actualAreaMu>0&&
    Number.isFinite(r.actualAreaMu)&&Number.isFinite(r.yieldKg)&&r.yieldKg>=0)
  const entries=Object.keys(costs).map(k=>({name:costs[k],value:money(r[k])}))
  check(Object.keys(costs).reduce((sum,k)=>sum+r[k],0)===r.totalFen)
  return {entries,revision:r.revision,label:review[r.status],note:r.reviewNote||'',assisted:r.assisted===true,
    evidence:r.assisted===true?r.evidence||'':'',total:money(r.totalFen),output:money(r.outputFen),
    area:r.actualAreaMu,kg:r.yieldKg}
}
function participant(p){
  check(p&&typeof p.id==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(p.id)&&Number.isInteger(p.version)&&p.version>0&&
    owns(stage,p.status)&&Number.isInteger(p.year)&&typeof p.crop==='string'&&p.crop&&typeof p.town==='string'&&p.town&&
    Number.isFinite(p.areaMu)&&p.areaMu>0&&typeof p.subjectName==='string'&&p.subjectName)
  const closed=p.status==='withdrawn'
  return {id:p.id,version:p.version,subject:p.subjectName,year:p.year,crop:p.crop,town:p.town,area:p.areaMu,
    status:p.status,label:stage[p.status],closed,assist:!closed&&p.assist===true,report:reportData(p.report)}
}
async function request(ctx,path,opts={}){
  check(current(ctx),'请核对当前种植身份。')
  const result=await api.request(base+path,{...opts,identity:ctx.identity.id})
  check(current(ctx),'当前身份已变更。')
  return result
}
async function list(ctx,page){
  check(Number.isInteger(page)&&page>0)
  const result=await request(ctx,'?page='+page+'&size=20')
  const rows=api.pageRows(result)
  check(result.page===page&&(!result.hasNext||rows.length))
  return {items:rows.map(participant),more:result.hasNext}
}
async function register(ctx,form,agree,assist,key){
  const body=payload(form,agree,assist)
  check(key)
  const row=participant(await request(ctx,'',{method:'POST',body,key}))
  check(row.status==='candidate'&&row.year===body.year&&row.crop===body.crop&&row.town===body.town&&
    row.area===body.areaMu&&row.assist===(assist===true))
  return row
}
async function withdraw(ctx,old,key){
  check(old&&owns(stage,old.status)&&old.status!=='withdrawn'&&key&&Number.isInteger(old.version)&&old.version>0)
  const row=participant(await request(ctx,'/'+encodeURIComponent(old.id)+'/status',{
    method:'POST',version:old.version,key,body:{status:'withdrawn'}}))
  check(row.closed&&row.id===old.id&&row.year===old.year&&row.crop===old.crop&&row.version===old.version+1)
  return row
}
module.exports={route,allowed,current,open,year,payload,participant,list,register,withdraw}
