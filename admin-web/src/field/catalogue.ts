import { BookOpenCheck, ChartColumn, ClipboardList, CreditCard, Handshake, MapPinned, Sprout, Tractor } from 'lucide-react'

export const catalogue = {
  records:{name:'农事记录',caption:'记作业、管地块，安排回访',Icon:ClipboardList},
  cards:{name:'农事记录卡',caption:'识别地块持有人，查看办卡记录',Icon:CreditCard},
  didi:{name:'农服嘀嘀',caption:'发布需求、接单和验收',Icon:Tractor},
  farm:{name:'云农场',caption:'按地块查看作物和近期农事',Icon:Sprout},
  products:{name:'农产品状态一览图',caption:'查看采收、预订与签收数量',Icon:ChartColumn},
  factors:{name:'农业生产要素一览图',caption:'了解地块、种植面积和作业分布',Icon:MapPinned},
  standards:{name:'农事作业标准',caption:'核对作业与交接信息',Icon:BookOpenCheck},
  supply:{name:'县域农产品供销信息共享',caption:'发布供应与求购，跟进采收、发货、签收和对账',Icon:Handshake},
} as const
export type Channel=keyof typeof catalogue
export const channels=Object.keys(catalogue) as Channel[]
export const farming=channels.filter(id=>id!=='supply')
export const isChannel=(id:string|null):id is Channel=>!!id&&Object.hasOwn(catalogue,id)
