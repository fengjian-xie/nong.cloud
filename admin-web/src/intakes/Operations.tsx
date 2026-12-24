import {GraduationCap,Handshake,Landmark,Wrench,ChartColumn,ArrowUpRight,Boxes,ClipboardCheck,Database,FileChartColumn,HandCoins,ScanLine,Scale,Truck,Warehouse} from 'lucide-react'
import './operations.css'
export function Operations({role,delivery,exchange,open,entitled,financial}:{entitled?:boolean;financial?:boolean;role:string;delivery:boolean;exchange:boolean;open:(view:string)=>void}){
 const grower=['farmer','cooperative'].includes(role),buyer=role==='buyer',supplier=role==='supplier'
 const survey=[
  {allowed:exchange,view:'local-cost',label:'地方特色农产品成本调查',Icon:FileChartColumn,note:'市级统计、三年变化与调查户储备'},
  {allowed:exchange,view:'data-exchange',label:'API 接口',Icon:Database,note:'预览成本调查与溯源汇总'},
 ]
 const items=[
  {allowed:supplier,view:'input-sales',label:'农资销售登记',Icon:Boxes,note:'扫条码入库，核对小票与单价'},
  {allowed:supplier,view:'store-tap',label:'手机碰卡与扫码',Icon:ScanLine,note:'在原始小票上关联购买主体'},
  {allowed:grower,view:'input-sales',label:'农资购买记录',Icon:HandCoins,note:'核对购入、退货及实际用量'},
  {allowed:buyer||grower,view:'intakes',label:buyer?'收购登记':'我的交售记录',Icon:Scale,note:buyer?'录净重与单价，碰卡核对来源地块':'核对交售批号与地块农事'},
  {allowed:buyer||grower,view:'trace-draft',label:'追溯资料',Icon:ClipboardCheck,note:'按批次核对日期、产地和凭证'},
  {allowed:delivery,view:'delivery',label:'产地交付',Icon:Truck,note:'跟踪备货、发运与签收'},
  {allowed:grower||exchange,view:'cost-survey',label:grower?'农产品成本调查':'调查档案与复核',Icon:FileChartColumn,note:grower?'凭据分摊与年度填报':'核对调查名册，复核申报数据'},
  {allowed:financial,view:'financial-desk',label:'财务管理',Icon:Landmark,note:'查看收支记录、凭证与年度汇总'},
  {allowed:entitled,view:'finance',label:'供应链金融',Icon:Handshake,note:'授权对接合作机构，跟踪机构回执'},
  {allowed:entitled,view:'training',label:'农事培训',Icon:GraduationCap,note:'查看课程、培训报名和出席情况'},
  {allowed:entitled,view:'repair',label:'设备维修',Icon:Wrench,note:'提交故障，跟踪受理与完工'},
  {allowed:entitled,view:'rankings',label:'分类排行榜',Icon:ChartColumn,note:'农服、交售、培训和维修年度排行'},
  {allowed:exchange,view:'cards',label:'农事卡管理',Icon:Warehouse,note:'发卡、挂失与补卡'}
 ].filter(t=>t.allowed)
 if(!items.length)return null
 const group=(title:string,links:typeof items)=><section className="sv-catalog ops"><h2>{title}</h2>
 <div>{links.map(({view,label,note,Icon})=><button key={view} onClick={()=>open(view)}><Icon size={24}/><span><strong>{label}</strong><small>{note}</small></span><ArrowUpRight size={16}/></button>)}</div></section>
 return <div className="cx-home">
  {exchange&&group('成本调查与 API',survey)}
  {group(supplier?'农资门店':exchange?'县域运营':buyer?'产地收购与交付':'投入与交售',items)}
 </div>
}
