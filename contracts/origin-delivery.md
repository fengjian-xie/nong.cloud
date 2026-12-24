# 产地交付接口

接口相对 `/api/v1`，统一使用登录会话及当前身份。页面侧写请求须有 `Idempotency-Key`，并按当前操作对象传 `If-Match`。版本过期返回 409，缺失返回 428。金额以人民币分为单位，重量单位为千克，最多 3 位小数。所有示例只说明格式。

## 批次与采购单

1. 拥有 `stock.write` 的种植户或合作社以本主体已核验地块创建真实批次。`POST /stock-batches` 提交 `{plotId,grade,quantityKg,unitPriceFenKg}`，无需版本。产品从地块作物读取。等级为用户登记信息，不代表检测结论。
2. `GET /stock-batches?page=1&size=20` 返回批次、地块名称、当前作物、卖方名称、等级、可用量、锁定量、已售量和单价。卖方看自身，已获有效会员资格的采购方和本中心交付管理员可查本中心。可用量等于批次总量减锁定量及已售量。
3. 获准采购且会员有效的主体使用 `POST /trade-orders` 提交 `{batchId,quantityKg}`，`If-Match` 为批次版本。禁止购买本人或本主体的批次。成功后锁定库存，并以批次单价计算冻结金额。金额按分四舍五入。原采购单 ID 即交付单 ID。

## 交付与历史

`GET /deliveries?page=1&size=20` 返回当前身份可查看的交付单分页，`GET /deliveries/{id}` 返回单据详情。只呈现能通过同中心、同卖方主体核实地块的批次订单。卖方与买方只看本主体单据，管理员在本中心监管。使用 `availableActions` 控制页面入口，服务端重复校验。

响应保留采购单字段，并附带 `plotId`、`plotName`、`sellerName`、`buyerName`、`packingSpec`、`packageCount`、`carrier`、`trackingNo`、`receivedKg` 和正序 `history: [{action,note,createdAt}]`。未登记的明细为空。历史采购单保留原交接记录，不补造包装、物流或实到重量。完整字段见 [可执行字段契约](connected-data-v1.json)。

提交 `POST /deliveries/{id}/{action}` 时带交付单版本。所有动作的 `note` 必填，限 2000 字符。成功返回更新后的单据。生产配置拒绝旧的 `POST /trade-orders/{id}/{action}` 动作，统一进入交付单流程。原采购单创建和读取仍可用。本机兼容入口也不能跳过已经开始的结构化交付校验。

| 动作 | 操作人 | 当前状态 | 表单字段 | 成功状态 |
|---|---|---|---|---|
| `seller-confirm` | 卖方 | `reserved` | `packingSpec` 1–160 字，`packageCount` 1–1000000 整件，`note` | `seller_confirmed` |
| `dispatch` | 卖方 | `seller_confirmed` | `carrier` 1–120 字，`trackingNo` 1–128 字，`note` | `dispatched` |
| `accept` | 买方 | `dispatched` | `receivedKg` 必须等于订单重量，`note` | `accepted` |
| `dispute` | 买方 | `dispatched` | `receivedKg` 填实际到货重量，未知时可留空，`note` 写明异常 | `disputed` |
| `cancel` | 买方或卖方 | `reserved` 或 `seller_confirmed` | `note` | `cancelled` |

签收由买方独立执行，卖方与中心管理员不得代签。签收后按订单量将锁定库存转为已售。发运前取消只释放一次。异常单保留实际到货记录，锁定库存，不能登记回款或进入结算。争议解决需线下协商，当前未提供自动解冻。发运信息由卖方录入，系统未向承运方发起下单。

## 卖方回款核对

`GET /deliveries?outstanding=true&page=1&size=20` 仅供卖方查看本主体、本中心交付管理员查看本中心已签收且累计回款小于订单金额的单据。采购方无此权限，返回 403。先筛选再分页，`total` 按交付单计，工作台 `receivables` 则按批次去重。省略 `outstanding` 或传 `false` 使用常规交付列表。重复或非法取值返回 422。

`GET /deliveries/{id}/receipts` 限卖方及本中心管理员查看。返回订单状态、批次、等级、数量、冻结单价及金额、实到重量、已收 `paidFen`、待收 `remainingFen`、凭据历史 `receipts`、操作标记 `canRecord` 和独立的对账版本 `version`。未签收订单的待收额为空。

`POST /deliveries/{id}/receipts` 只允许卖方在签收后提交 `{paidFen,reference}`。使用对账版本，与交付单版本独立。单次金额为正整数分且不能大于余额，凭据参考号限 100 字符，在该订单内不得重复。成功返回递增后的对账版本。提交后重新查询余额和历史。此功能登记外部已发生的回款，系统不代收、划款或出具支付凭证。
