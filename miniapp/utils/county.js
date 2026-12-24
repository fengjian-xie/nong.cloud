const api=require('./connection')
const session=require('./session')
const {money}=require('./input-sales')
const base='/county-services'
const route='/pages/county/county?view='
const users=['farmer','cooperative','buyer','supplier','machine','team','protection','warehouse','processor']
const entries=[
  {id:'training',title:'农业培训',sub:'课程与报名',icon:'/assets/种植.png'},
  {id:'repair',title:'设备维修',sub:'报修与进度',icon:'/assets/农机.png'},
  {id:'finance',title:'供应链金融',sub:'合作机构对接',icon:'/assets/对账.png'},
  {id:'rankings',title:'排行榜',sub:'年度分类前十',icon:'/assets/分级.png'}
]
const devices=['喷雾器','定位器','灌溉设备','农机','植保无人机','冷链设备','其他设备']
const boards={
  produce:['产地收购','公斤','按作物汇总已关联收购净重'],
  training:['农业培训','人次','按课程汇总已签到人次'],
  repair:['设备维修','单','按设备类型汇总已完成维修单'],
  services:['农事服务','单','按服务类型汇总已完成工单']
}
const actionLabels={accept:'受理',reject:'退回申请',complete:'登记完成',cancel:'撤销申请',
  join:'报名',leave:'取消报名',attend:'登记出席',close:'结课'}
const nextStatus={accept:'accepted',reject:'rejected',complete:'completed',cancel:'cancelled'}
const statuses={submitted:'待受理',accepted:'已受理',completed:'已完成',rejected:'已退回',cancelled:'已撤销'}
const check=(ok,text='数据不完整，请刷新后再试。')=>{if(!ok)throw Error(text)}
const owns=(obj,k)=>Object.prototype.hasOwnProperty.call(obj,k)
const positive=v=>Number.isSafeInteger(v)&&v>0
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(v)
const partnerId=v=>typeof v==='string'&&v.trim()&&v.length<=64
const simple=v=>typeof v==='string'&&v.trim()&&!/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\ufeff]|xqq?1-|1[3-9][0-9][ ._-]?[0-9]{4}[ ._-]?[0-9]{4}|[0-9]{11,}|:\/\/|@/i.test(v)
function field(v,min,max,title){
  const text=typeof v==='string'?v.trim():''
  check(text.length>=min&&text.length<=max,'请填写'+title+'，限 '+min+' 至 '+max+' 字。')
  check(!text||simple(text),'请移除链接、个人联系方式或卡片标识。')
  return text
}
function beijing(when=Date.now()){
  const t=new Date(when).getTime()
  check(Number.isFinite(t))
  const iso=new Date(t+28800000).toISOString()
  return {date:iso.slice(0,10),time:iso.slice(11,16),stamp:iso.slice(0,16).replace('T',' '),year:Number(iso.slice(0,4))}
}
function admin(ctx){
  return !!(ctx&&ctx.identity&&ctx.identity.role==='center_admin'&&(ctx.permissions||[]).includes('center.manage'))
}
function allowed(ctx,view){
  const i=ctx&&ctx.identity
  return !!(ctx&&ctx.mode==='backend'&&ctx.account&&ctx.account.id&&i&&i.id&&i.centerId&&i.subjectId&&
    (users.includes(i.role)||admin(ctx))&&entries.some(v=>v.id===view))
}
function current(ctx,view){
  const now=session.current()
  return allowed(ctx,view)&&allowed(now,view)&&ctx.account.id===now.account.id&&
    ['id','subjectId','centerId','role'].every(k=>ctx.identity[k]===now.identity[k])
}
function menu(ctx){return entries.filter(v=>allowed(ctx,v.id))}
function open(e){
  const id=e.currentTarget.dataset.id
  if(!this.data.busy&&current(this.data.context||this.ctx,id))wx.navigateTo({url:route+id})
}
const destinations={}
for(const item of entries)destinations['county-'+item.id]={title:item.title,url:route+item.id,allowed:ctx=>allowed(ctx,item.id)}
async function request(ctx,view,path,opts={}){
  check(current(ctx,view),'身份已变化，请回工作台。')
  const value=await api.request(base+path,{identity:ctx.identity.id,...opts})
  check(current(ctx,view),'身份已变化，请回工作台。')
  return value
}
function mappedPage(result,n,fn){
  const rows=api.pageRows(result)
  check(result.page===n&&(!result.hasNext||rows.length))
  const items=rows.map(fn)
  check(new Set(items.map(item=>item.id)).size===items.length)
  return {items,page:n,total:result.total,more:result.hasNext}
}
function course(v){
  check(v&&validId(v.id)&&positive(v.version)&&['open','closed'].includes(v.status)&&
    [null,'enrolled','attended'].includes(v.mine)&&v.title&&v.location&&v.startsAt&&
    positive(v.capacity)&&v.capacity<=1000&&Number.isInteger(v.enrolled)&&Number.isInteger(v.attended)&&
    v.attended>=0&&v.attended<=v.enrolled&&v.enrolled<=v.capacity)
  const stamp=beijing(v.startsAt).stamp,started=Date.parse(v.startsAt)<=Date.now()
  return {id:v.id,version:v.version,title:v.title,location:v.location,startsAt:v.startsAt,stamp,
    capacity:v.capacity,enrolled:v.enrolled,attended:v.attended,mine:v.mine,status:v.status,started,
    label:v.status==='closed'?'已结课':started?'已开课':v.enrolled>=v.capacity?'名额已满':'报名中',
    mineText:v.mine==='attended'?'已出席':v.mine==='enrolled'?'已报名':''}
}
async function partners(ctx){
  const result=await request(ctx,'finance','/partners')
  check(result&&Array.isArray(result.items)&&typeof result.partner==='boolean'&&!(admin(ctx)&&result.partner))
  const items=result.items.map(v=>{
    check(v&&partnerId(v.id)&&typeof v.name==='string'&&v.name.trim())
    return {id:v.id,name:v.name}
  })
  check(new Set(items.map(v=>v.id)).size===items.length)
  return {partner:result.partner,items}
}
const financial={submitted:'已转交',accepted:'机构已接收',completed:'对接完成',rejected:'机构退回',cancelled:'已撤回'}
function finance(v){
  check(v&&validId(v.id)&&partnerId(v.partnerId)&&positive(v.version)&&owns(financial,v.status)&&
    v.title&&v.detail&&v.subjectName&&v.partnerName&&v.createdAt&&positive(v.amountFen)&&v.amountFen<=1e11)
  return {id:v.id,partnerId:v.partnerId,partnerName:v.partnerName,title:v.title,detail:v.detail,subject:v.subjectName,
    stamp:beijing(v.createdAt).stamp,status:v.status,label:financial[v.status],note:v.note||'',version:v.version,
    amount:money(v.amountFen)}
}
function amount(raw){
  const s=String(raw||'').trim()
  check(/^\d{1,10}(\.\d{1,2})?$/.test(s),'按元填写意向金额，最多两位小数。')
  const [a,b='']=s.split('.'),fen=Number(a)*100+Number((b+'00').slice(0,2))
  check(fen>=1&&fen<=1e11,'请核对意向金额范围。')
  return fen
}
function ticket(v,view){
  check(v&&validId(v.id)&&positive(v.version)&&v.kind===view&&owns(statuses,v.status)&&
    v.title&&v.detail&&v.createdAt&&v.subjectName)
  const row={id:v.id,version:v.version,title:v.title,detail:v.detail,subject:v.subjectName,status:v.status,
    label:statuses[v.status],note:v.note||'',stamp:beijing(v.createdAt).stamp}
  if(view==='repair')check(devices.includes(v.title)&&v.amountFen==null)
  return row
}
function actions(ctx,view,row){
  if(!allowed(ctx,view)||!row)return []
  const center=admin(ctx)
  if(view==='training'){
    if(row.status!=='open')return center?['roster']:[]
    if(Date.parse(row.startsAt)<=Date.now())return center?['roster','close']:[]
    if(center)return ['roster']
    if(row.mine==='enrolled')return ['leave']
    return !row.mine&&row.enrolled<row.capacity?['join']:[]
  }
  if(!['repair','finance'].includes(view)||!['submitted','accepted'].includes(row.status))return []
  if(view==='finance'&&(center||typeof ctx.partner!=='boolean'))return []
  if(!(view==='finance'?ctx.partner:center))return ['cancel']
  return [row.status==='submitted'?'accept':'complete','reject']
}
function build(ctx,view,form){
  check(allowed(ctx,view),'当前身份无权办理。')
  if(view==='training'){
    check(admin(ctx),'仅中心可开设课程。')
    const title=field(form.title,2,60,'课程名称'),location=field(form.location,2,60,'上课地点')
    check(/^\d{4}-\d\d-\d\d$/.test(form.date)&&/^\d\d:\d\d$/.test(form.time),'请选择开课日期和时间。')
    const t=new Date(form.date+'T'+form.time+':00+08:00')
    check(t.getTime()>Date.now()&&beijing(t).date===form.date,'请选择将来的开课时间。')
    check(/^[1-9]\d{0,3}$/.test(form.capacity)&&Number(form.capacity)<=1000,'名额须为 1 至 1000 个主体。')
    return {title,location,startsAt:t.toISOString(),capacity:Number(form.capacity)}
  }
  if(view==='finance'){
    check(!admin(ctx)&&ctx.partner===false,'当前身份不能发起申请。')
    const linked=ctx.partners&&ctx.partners.find(p=>p.id===form.partnerId)
    check(linked&&partnerId(linked.id)&&linked.name===form.partnerName,'请选择可用的合作机构。')
    check(form.consent===true,'请先阅读并同意将本次资料转给选定的合作机构。')
    return {partnerId:linked.id,title:field(form.title,2,60,'用途'),detail:field(form.detail,2,300,'资料说明'),
      amountFen:amount(form.amount),consent:true}
  }
  check(!admin(ctx)&&view==='repair'&&devices.includes(form.title),'请选择设备类别。')
  return {kind:view,title:form.title,detail:field(form.detail,2,300,'型号与故障'),amountFen:null}
}
async function list(ctx,view,n){
  check(positive(n)&&['training','finance','repair'].includes(view))
  const teaching=view==='training'
  const path=(teaching?'/courses?':view==='finance'?'/finance?':'/tickets?kind=repair&')+'page='+n+'&size=100'
  const value=await request(ctx,view,path)
  return mappedPage(value,n,v=>teaching?course(v):view==='finance'?finance(v):ticket(v,view))
}
async function roster(ctx,row,n){
  check(positive(n)&&admin(ctx)&&validId(row.id))
  const result=await request(ctx,'training','/courses/'+row.id+'/roster?page='+n+'&size=100')
  return mappedPage(result,n,v=>{
    check(v&&validId(v.id)&&v.subjectName&&['enrolled','attended'].includes(v.status))
    return {id:v.id,subject:v.subjectName,attended:v.status==='attended'}
  })
}
async function ranking(ctx,year){
  check(Number.isInteger(year)&&year>=2000&&year<=beijing().year)
  const response=await request(ctx,'rankings','/rankings?year='+year)
  check(response&&response.year===year&&Array.isArray(response.boards)&&response.boards.length===4)
  return Object.keys(boards).map(kind=>{
    const board=response.boards.find(b=>b.kind===kind)
    check(board&&Array.isArray(board.rows)&&board.rows.length<=10)
    const [title,unit,hint]=boards[kind]
    const rows=board.rows.map((r,i)=>{
      check(r&&simple(r.label)&&!/[0-9]{7,}/.test(r.label)&&
        (kind!=='repair'||devices.includes(r.label))&&Number.isFinite(r.value)&&r.value>=0&&
        (kind==='produce'||Number.isSafeInteger(r.value))&&(!i||board.rows[i-1].value>=r.value))
      const top=board.rows[0].value
      return {rank:i+1,label:r.label,value:r.value,width:top>0?Math.round(r.value/top*100):0}
    })
    return {kind,title,unit,hint,rows}
  })
}
function decision(ctx,view,row,action,note,person){
  check(row&&validId(row.id)&&positive(row.version)&&owns(actionLabels,action),'请刷新后核对原单。')
  if(action==='attend'){
    check(view==='training'&&admin(ctx)&&row.status==='open'&&Date.parse(row.startsAt)<=Date.now()&&
      person&&validId(person.id)&&!person.attended,'请核对上课时间和签到状态。')
    return {action,registrationId:person.id}
  }
  check(actions(ctx,view,row).includes(action),'当前进度不允许此操作，请刷新。')
  if(view==='training')return {action}
  return {action,note:field(note,['complete','reject'].includes(action)?1:0,200,'办理说明')}
}
async function write(ctx,view,job){
  const {row,action,person,form,key}=job
  check(key&&['training','repair','finance'].includes(view))
  const body=row?decision(ctx,view,row,action,form.note,person):build(ctx,view,form)
  const path=(view==='training'?'/courses':view==='finance'?'/finance':'/tickets')+(row?'/'+row.id+'/actions':'')
  const result=await request(ctx,view,path,{method:'POST',body,key,version:row?row.version:undefined})
  const next=view==='training'?course(result):view==='finance'?finance(result):ticket(result,view)
  if(view==='finance')check(next.title===(row||body).title&&next.detail===(row||body).detail&&next.partnerId===(row||body).partnerId&&
    next.partnerName===(row?row.partnerName:form.partnerName)&&next.amount===(row?row.amount:money(body.amountFen)))
  if(row){
    check(next.id===row.id&&next.version===row.version+1)
    if(view!=='training')check(next.status===nextStatus[action])
    else if(action==='close')check(next.status==='closed')
    else if(action==='attend')check(next.attended===row.attended+1)
    else check(next.mine===(action==='join'?'enrolled':null))
  }else check(next.title===body.title&&next.status===(view==='training'?'open':'submitted'))
  return next
}
module.exports={route,entries,menu,open,destinations,admin,allowed,current,devices,actionLabels,
  beijing,partners,list,actions,decision,build,write,roster,ranking}
