import { useState } from 'react'
import './guide.css'
const steps=[
  ['定位器关联','GET · PUT /plots/{id}/trackers/{deviceId}','按地块、主体、农具号登记设备。可选关联同主体的有效农事卡，未安装流量计时 ml 必须为空。GET 列表省略末尾的设备编号。',{toolName:'背负式电动喷雾器',flowSensor:false,enabled:true,cardId:null}],
  ['设备直报','POST /device/trackers/report','仅使用网关的独立凭证。重试保留事件编号和点位，心跳通过同级 heartbeat 上报。',{coordinateSystem:'GCJ-02',eventId:'example-001',tagBatteryPct:65,points:[{lat:27.088,lng:119.647,at:'2026-08-29T08:10:00+08:00',ml:null}]}],
  ['供销信息共享','GET · POST /supply-listings','限同中心有供销权限的身份。供应或求购可选公开联系方式。到期或下架后隐藏。POST /supply-listings/{id}/withdraw 须带当前版本。发布信息不扣库存。',{kind:'supply',product:'巨峰葡萄',grade:'一级',quantityKg:120,unitPriceFenKg:1250,contact:null,expiresAt:'<未来 90 天内的 ISO 时间，需带时区>'}],
  ['产地交付','GET /deliveries · POST /deliveries/{id}/{action}','以采收批次建立订单。卖方 seller-confirm 备货、dispatch 发运。采购方 accept 签收，dispute 提交异常。此处为备货请求。',{packingSpec:'每箱 5 公斤',packageCount:2,note:'分级装箱完成'}],
  ['交付对账','GET · POST /deliveries/{id}/receipts','已签收订单由卖方核对实际回款。单位为分，使用对账版本。异常单不登记收款，中心只读。',{paidFen:8000,reference:'示例收款凭据'}],
  ['电子围栏','GET · PUT /plots/{id}/fence','仅允许管理本地块的持有人或中心人员访问。使用 GCJ-02 坐标，3 至 128 个顶点。服务端校验边界并重算面积，海拔未知留空。',{coordinateSystem:'GCJ-02',boundary:[{lat:27.088,lng:119.647},{lat:27.088,lng:119.648},{lat:27.089,lng:119.648}],altitudeMeters:null,altitudeSource:'',enabled:true}],
  ['轨迹判定','POST /plots/{id}/fence/evaluate','使用当前已启用的围栏。ml 是每点出液增量。report 为 false 仅计算，true 才会生成作业线索。多次提交同一事件须复用 eventId。',{coordinateSystem:'GCJ-02',points:[{lat:27.088,lng:119.647,at:'2026-08-29T08:10:00+08:00',ml:0},{lat:27.088,lng:119.648,at:'2026-08-29T08:11:00+08:00',ml:0}],deviceId:'XQ-F01',eventId:'evt-fence-001',report:false}],
  ['采集上报','POST /field-visits','本地模拟上报。按地块、设备和事件编号去重。出液量为零时跳过回访，缺测用 null。', {plotId:'<地块 ID>',deviceId:'XQ-F01',eventId:'evt-001',startedAt:'2026-08-29T08:10:00+08:00',endedAt:'2026-08-29T08:36:00+08:00',segments:3,flowLiters:12.6}],
  ['自动委托','GET · POST /field-visits/rules','只允许地块持有人设置。首次创建省略 If-Match，修改时带规则版本。关闭只影响未来记录。',{plotId:'<地块 ID>',deviceId:'XQ-F01',assigneeId:'<受托身份 ID>',enabled:true}],
  ['记录查询','GET /field-visits?page=1&size=20','通过 GET /field-visits/{id} 单独查询。按当前身份返回允许执行的 actions。未授权记录仅对所属主体开放。', {items:[],page:1,size:20,total:0,hasNext:false}],
  ['单次授权','POST /field-visits/{id}/consent','持有人可单独授权。传 false 立即撤销该条访问并解除指派。',{enabled:true}],
  ['指定代办','POST /field-visits/{id}/assign','从 GET /field-visits/handlers 获取同中心可委托的身份。每条只允许一名负责人。',{assigneeId:'<受托身份 ID>'}],
  ['口述结果','POST /field-visits/{id}/voice','仅提交已获授权的回访文字。信息不足时保留待核状态。此接口不会拨打电话。',{outcome:'unknown',note:'记不清第二桶用了什么。',products:[]}],
  ['人工核实','POST /field-visits/{id}/resolve','核实后选择 recorded、unknown 或 passage。同一桶各产品的加水量须一致。样例仅说明字段格式。',{outcome:'recorded',note:'已核对原始记录。',products:[{batch:'1',name:'示例物料',amount:1,unit:'g',waterLiters:15}]}],
  ['申请更正','POST /field-visits/{id}/reopen','更正时写入原因，旧版本留存。重新核实后才能再次归档。',{note:'原记录漏填一桶，请重新核对。'}],
] as const
export function VisitGuide(){
  const [index,set]=useState(0)
  const [,path,desc,body]=steps[index]
  return <section className="xq-guide">
    <h2>田间作业与回访</h2>
    <p>内部接口使用 /api/v1，仅供已登录的第一方客户端联调。第三方开放平台无法读取作业轨迹或原话。</p>
    <div className="xq-guide-list">{steps.map(([title],i)=><button key={title} type="button" aria-pressed={i===index} onClick={()=>set(i)}>{title}</button>)}</div>
    <div aria-live="polite"><strong>{path}</strong><p>{desc}</p><pre tabIndex={0}>{JSON.stringify(body,null,2)}</pre></div>
    <p>网页请求携带登录会话、X-XQ-Client 和 X-XQ-Identity。写操作提供 Idempotency-Key，修改现有记录还需提供 If-Match 版本。示例不会发送请求。</p>
  </section>
}
