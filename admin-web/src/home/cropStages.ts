// 平台展示分段，非官方统一十阶段标准；需按县域、品种与产季校准。
export const cropStages = {
  grape: ['萌芽', '展叶', '新梢生长', '花序发育', '开花', '坐果', '果实膨大', '转色', '成熟评估', '适采'],
  peach: ['芽膨大', '萌芽', '现蕾', '开花', '坐果', '幼果生长', '硬核', '果实膨大', '着色成熟', '适采'],
  orange: ['春芽萌动', '春梢抽生', '现蕾', '开花', '谢花坐果', '生理落果', '稳果', '果实膨大', '着色成熟', '适采'],
} as const

export const cropSources = {
  grape: { title: '农业农村部：葡萄全程质量安全风险管控指南', url: 'https://jgs.moa.gov.cn/fxpg/202306/t20230630_6431218.htm' },
  peach: { title: '烟台市农业农村局：设施水果生产技术指导意见', url: 'https://nongye.yantai.gov.cn/art/2024/1/3/art_107463_2919647.html' },
  orange: { title: '湖北省农业农村厅：春季果园管理技术', url: 'https://nyt.hubei.gov.cn/bmdt/yw/ywtz/sgcbgs_9007/202603/t20260302_5883302.shtml' },
} as const
