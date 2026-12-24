export type GiProduct = {
  id: string; name: string; crop: string; region: string; countyCode: string | null;
  source: string; sourceDate: string; harvest: string | null;
  stages: string[]; status: string;
}

// 仅保存结构化事实摘要；来源记载不等于当前有效资质核验。
export const giProducts: GiProduct[] = [
  { id: 'cpgi-1367', name: '烟台苹果', crop: '苹果', region: '山东省烟台市（跨县域）', countyCode: null, source: 'https://www.cpgi.org.cn/?a=detail&c=index&id=1367', sourceDate: '2019-01-22', harvest: null, stages: [], status: '产品资料已核对，生长模型待补充' },
  { id: 'cpgi-265', name: '安吉白茶', crop: '茶树', region: '浙江省湖州市安吉县', countyCode: '330523', source: 'https://www.cpgi.org.cn/?a=detail&c=i&cataid=5&id=265', sourceDate: '2023-09-06', harvest: null, stages: [], status: '产品资料已核对，采摘轮次模型待补充' },
  { id: 'cpgi-3377', name: '仙居杨梅', crop: '杨梅', region: '浙江省台州市仙居县', countyCode: '331024', source: 'https://www.cpgi.org.cn/?a=detail&c=i&cataid=15&id=3377', sourceDate: '2023-02-01', harvest: '来源记载约6—7月上市，品种与海拔影响采收窗口；非当季预测。', stages: [], status: '采收参考已录入，完整生长模型待补充' },
]

export const giCollection = { collectedAt: '2026-11-19', source: 'https://www.cpgi.org.cn/?a=lList&c=i&cataid=15', scope: '首批已核对详情，非全国完整名录', pending: ['崇州牛尾笋', '亳菊', '横山大明绿豆', '仙居蜜梨', '临海蜜橘', '萧山大青梅', '平阳马蹄笋'], excluded: ['道明竹编（工艺）', '汤麻饼（加工食品）', '崇阳酒（加工产品）', '洞头羊栖菜（水产）', '千岛湖鱼（水产）', '南麂岛大黄鱼（水产）', '诸暨山下湖淡水珍珠及其首饰（非种植）'] }
