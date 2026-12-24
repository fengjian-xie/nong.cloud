import { useEffect } from 'react'
import { ArrowRight, ArrowUpRight, BookOpen, Boxes, Building2, Leaf, Smartphone, Users } from 'lucide-react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { BrandLockup } from '../brand/BrandLockup'
import { connectedMode } from '../connected/client'
import { DeliveryDesk } from './DeliveryDesk'
import { TrackerDesk } from './TrackerDesk'
import { FenceDesk } from './FenceDesk'
import { FieldDesk } from './FieldDesk'
import { FarmPanels } from './FarmPanels'
import { DemoCard, DemoRequests } from './ExampleServices'
import { ServiceOverview } from './ServiceOverview'
import { SupplyBoard } from './SupplyBoard'
import { catalogue, channels, isChannel } from './catalogue'
import { Replay } from './Replay'
import { roleName, type VisitRole } from './visits'
import './platform.css'

const roles:VisitRole[]=['farmer','family','cooperative','team','protection','admin']
const salesRoles=[['farmer','种植户'],['cooperative','合作社'],['buyer','采购商'],['admin','中心管理员']]
const sites=[
  ['县域首页','了解县域农事服务和农产品供应链','/home-preview',Building2],
  ['主体工作台','切换身份，处理受托的作业','/work-preview/',Users],
  ['中心管理后台','管理生产记录与服务权限','/',Boxes],
  ['微信小程序','查作业、管委托、核对交付',connectedMode?'http://127.0.0.1:4331/':'http://127.0.0.1:4329/',Smartphone],
  ['乡桥云农场','查看面向消费者的公开示例','/cloud-preview',Leaf],
  ['接口文档','查看地块围栏、作业与交付接口','/api-portal?tab=field',BookOpen],
] as const
const link=(id:string)=>(connectedMode?'/':'/platform')+'?view='+id
function Hub(){
  const go=useNavigate()
  return <>
    <section className="fp-hero">
      <div className="fp-tag"><span/> 福安 · 葡萄产区</div>
      <h1>县域农事与<br/>产地交付服务商</h1>
      <p>在福安，帮种植户记好每一次农事，<br/>帮采购商核对每一批货从采收到签收的去向。</p>
      <div className="fp-controls"><a className="fp-action" href="#farm-services">农事服务 <ArrowRight size={16}/></a><a className="fp-action fp-ship" href={link('supply')}>农产品供应链 <ArrowRight size={16}/></a></div>
    </section>
    <ServiceOverview enabled={channels} open={id=>go(link(id))}/>
    <div className="fp-heading"><h2>各端入口</h2><a href={link('cards')}>农事记录卡 <ArrowUpRight size={15}/></a></div>
    <nav className="fp-sites" aria-label="各端入口">{sites.map(([label,text,href,Icon])=><a key={href} href={href}>
      <Icon size={25} strokeWidth={1.55}/><div><strong>{label}</strong><small>{text}</small></div><ArrowUpRight size={17}/>
    </a>)}</nav>
    <p className="fp-foot">{connectedMode?'登录工作台查看当前身份获准使用的服务。':'这里使用示例数据。网页各身份共用本浏览器的演示记录，小程序独立演示。'} 采集演示使用模拟轨迹，语音回访只接收文字，不会拨打电话。</p>
  </>
}
export default function Platform(){
  const {pathname,search}=useLocation(),go=useNavigate(),params=new URLSearchParams(search)
  const view=params.get('view'),who=params.get('role'), hub=pathname==='/platform', replay=pathname==='/capture',fence=pathname==='/fence',delivery=pathname==='/delivery',trackers=pathname==='/trackers'
  const channel=hub&&isChannel(view)?view:undefined
  const role=roles.find(r=>r===who)||(hub?'farmer':'team')
  const sale=salesRoles.find(([r])=>r===who)?.[0]||'farmer'
  const title=channel?catalogue[channel].name:hub?'县域农事与产地交付服务商':delivery?'产地交付':trackers?'纽扣定位器':fence?'地块围栏':replay?'采集演示':'农事记录'
  const supply=channel==='supply'||delivery
  const landing=hub&&!channel
  useEffect(()=>{document.title=title+' · 乡桥农业'},[title])
  if(connectedMode&&!landing&&!replay)return <Navigate replace to={channel?link(channel):delivery?params.get('tab')==='batches'?'/stock-batches':'/?view=delivery':trackers?'/plots?view=trackers':fence?'/plots?view=fence':'/?view=visits'}/>
  return <div className="fp-shell">
    <header className="fp-header"><div className="fp-wrap"><a href="/platform" aria-label="乡桥服务入口"><BrandLockup/></a>
      <nav aria-label="作业导航"><a href="/platform" aria-current={landing?'page':undefined}>总览</a><a href="/platform#farm-services" aria-current={!landing&&!supply?'page':undefined}>农事服务</a><a href={link('supply')} aria-current={supply?'page':undefined}>农产品供应链</a></nav>
      <span className="fp-state">{connectedMode?'登录办理':'本地演示'}</span></div>
    </header>
    <main className="fp-wrap">{landing?<Hub/>:trackers?<TrackerDesk/>:fence?<FenceDesk/>:replay?<Replay/>:
    supply?<><nav className="fp-role" aria-label="交付身份">{salesRoles.map(([r,name])=><a key={r} href={delivery?'/delivery?role='+r+(params.get('tab')==='batches'?'&tab=batches':''):link('supply')+'&role='+r} aria-current={sale===r?'page':undefined}>{name}</a>)}
      {delivery&&<a href={link('supply')+'&role='+sale}>返回供销信息</a>}</nav>
      {delivery?<DeliveryDesk initialBatches={params.get('tab')==='batches'} initialStatus={params.get('status')} key={sale} role={sale}/>:
        <SupplyBoard role={sale} deliver={batches=>go('/delivery?role='+sale+(batches?'&tab=batches':''))}/>}</>:
    channel==='cards'?<DemoCard/>:channel==='didi'?<DemoRequests/>:channel==='farm'||channel==='products'||channel==='factors'||channel==='standards'?<FarmPanels view={channel} go={go}/>:<>
      <nav className="fp-role" aria-label="演示身份">{roles.map(r=><a key={r} href={link('records')+'&role='+r} aria-current={role===r?'page':undefined}>{roleName[r]}</a>)}</nav>
      {channel==='records'&&<div className="fp-heading"><h2>农事记录</h2>{['farmer','admin'].includes(role)&&<div className="fp-controls"><a href="/fence">地块围栏</a><a href="/trackers">定位器台账</a><a href="/capture">采集演示</a></div>}</div>}
      <FieldDesk key={role} role={role}/>
    </>}</main>
  </div>
}
