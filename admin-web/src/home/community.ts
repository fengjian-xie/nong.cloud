export const memberGroups = ['平台与农资', '种植与农服', '技术与无人机', '检测与配套'] as const
// Public professional fields only; blank cells are not inferred from adjacent rows.
export const members = [
  { group: 0, name: '谢逢建', organization: '乡桥农业有限公司', service: '平台搭建、数据管理', area: '宁德全域' },
  { group: 0, name: '王泽强', organization: '主体待补充', service: '农资销售', area: '福安全域' },
  { group: 1, name: '缪贵雄', organization: '福安市果多多种植合作社', service: '葡萄种植、农服队、数据采集', area: '福安市湾坞镇' },
  { group: 1, name: '郑凯峰', organization: '主体待补充', service: '葡萄种植、农服队、数据采集', area: '福安市松罗乡' },
  { group: 1, name: '谢万柳', organization: '主体待补充', service: '葡萄种植、农服队、数据采集', area: '福安市晓阳镇' },
  { group: 2, name: '张富民', organization: '科特派（资料标注，待核验）', service: '葡萄种植技术顾问', area: '宁德全域' },
  { group: 2, name: '陈荣华', organization: '科特派（资料标注，待核验）', service: '葡萄种植技术顾问', area: '宁德全域' },
  { group: 2, name: '倪程鹏', organization: '主体待补充', service: '无人机手', area: '福安全域' },
  { group: 2, name: '林（姓名待补充）', organization: '主体待补充', service: '无人机调度长', area: '宁德全域' },
  { group: 3, name: '负责人待补充', organization: '主体待补充', service: '土壤检测', area: '福建全省' },
  { group: 3, name: '负责人待补充', organization: '主体待补充', service: '福安巨峰葡萄分拣、包装', area: '宁德全域' },
  { group: 3, name: '负责人待补充', organization: '植保公司（完整名称待补充）', service: '植保', area: '宁德全域' },
] as const

export const applicationRoles = [
  { id: 'grower', label: '种植户', standards: ['grower'] },
  { id: 'cooperative', label: '合作社', standards: ['cooperative'] },
  { id: 'inputs', label: '农资商', standards: ['inputs'] },
  { id: 'machine', label: '农机手', standards: ['machine'] },
  { id: 'service', label: '农服队', standards: ['service'] },
  { id: 'protection', label: '植保与无人机', standards: ['protection', 'drone'] },
  { id: 'laboratory', label: '检测机构', standards: ['laboratory'] },
  { id: 'trade', label: '采购与流通', standards: ['buyer', 'processing', 'logistics'] },
] as const

export const cardFeatures = [
  ['关联主体与地块', '出示农事卡，关联已授权的经营主体、地块和产季。'],
  ['农资采购交接', '交接农资名称、批号、数量、供应商和采购凭证。'],
  ['农服服务交接', '关联服务订单、作业范围、投入品与验收结果，双方确认后归档。'],
  ['产品收购交接', '按批登记等级、过磅净重与价格，核对交售地块。'],
] as const
export const cardScenarios = [
  { name: '农资采购', steps: ['查原小票', '征得同意', '碰卡或扫码', '查看凭据'], description: '已自动关联的小票无需再碰卡。仅在原单尚未关联时，店员核对本单并征得持卡人同意后，碰农事卡或扫卡背码。实际施用情况另行核实。' },
  { name: '农机农服', steps: ['确认委托', '关联作业', '交付验收', '同步记录'], description: '农机手、农服与植保队按授权关联服务订单，由委托方核对作业范围、投入品和完成情况；刷卡不自动扣款。' },
  { name: '收购销售', steps: ['登记批次', '获准读卡', '核对地块', '同步交售'], description: '收购商登记作物、等级、过磅净重与价格，经交售人同意后读卡。双方核对本批货物的来源地块，确认后交售人可查本批农事记录。收购商看不到其他农事记录。' },
] as const
