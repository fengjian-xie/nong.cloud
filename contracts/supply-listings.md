# 县域农产品供销信息共享

以下路径相对 `/api/v1`。服务端从登录会话确定当前中心和身份。供销公告独立于地块、批次库存、采购单、回款和结算。发布意向不会锁定库存、替双方成交或向外部渠道发送消息。

| 接口 | 用途 |
|---|---|
| `GET /supply-listings?page=1&size=20` | 查看当前中心生效且发布身份仍有效的供求公告，按发布时间倒序 |
| `GET /supply-listings?kind=supply` 或 `?kind=demand` | 分别查看供应、求购公告，支持分页 |
| `GET /supply-listings?mine=true` | 查看当前发布身份自己的历史，可与 `kind` 组合使用，包含已到期和已下架 |
| `POST /supply-listings` | 提交 `ListingInput`，返回 `Listing`。首次发布不传版本 |
| `POST /supply-listings/{id}/withdraw` | 提交空对象 `{}`，带当前 `If-Match`。原发布身份或本中心管理员可下架生效中的公告，返回更新后的 `Listing` |

列表为标准分页 `{items,total,page,size,hasNext}`，每页最多 100 条。写入均传 `Idempotency-Key`。重复提交同键时重新按当前身份和有效状态返回公告，不从幂等缓存恢复已隐藏的联络方式。

```ts
type ListingInput = {
  kind: 'supply' | 'demand'
  product: string
  grade: string
  quantityKg: number
  unitPriceFenKg?: number | null
  expiresAt: string
  contact?: string | null
}
type Listing = ListingInput & {
  id: string
  createdAt: string
  version: number
  mine: boolean
  unitPriceFenKg: number | null
  contact: string | null
  status: 'active' | 'expired' | 'withdrawn'
  availableActions: ('withdraw')[]
}
```

- 具备库存写入和交易读取权限的种植户、合作社发布供应。具备采购和交易读取权限的采购商发布求购。上述已批准身份及同中心具备中心和交易管理权限的管理员可查看。管理员可监管下架，不能代替双方发布。供销权限不取代采购所需的会员和库存校验。
- 品名、等级规格各 1–40 字符，用于填写农产品名称与商品规格，禁止在其中填写电话、地址、地块等敏感内容。系统拦截常见敏感格式，仍需发布人核实输入。数量为 0.001–1000000 千克，最多 3 位小数。单价为 1–10000000 整数分/千克，未填表示面议。
- 到期时间须带时区，精度最多微秒，晚于服务器当前时间且不超过 90 天。到期后从共享列表自动隐藏，不能再次下架。下架后版本从 1 变为 2，保留公告及下架动作。
- 联络方式仅允许发布者主动输入。可选电话、微信号或邮箱，1–80 字符。省略、空白或传 `null` 均不公开。只有公告生效期间本中心具备供销权限的用户可查看。到期和下架后包括发布者历史在内均返回 `null`。下架时删除对应联络信息行，到期时查询即时屏蔽，未设置自动物理清除期限。
- 仅允许输入约定字段，不会自动读取用户资料或地块信息。返回数据不含账号、发布者身份和主体编号、地址、批次、卡片、设备或定位坐标。
