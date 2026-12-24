# 田间作业与回访 V1

本契约对应 Spring 联网接口，路径均相对 `/api/v1`。离线演示在本机保留独立数据，不能作为实际授权或服务端回执。

## 登录、幂等与版本

沿用平台登录、身份切换及响应信封。客户端传入当前 `X-XQ-Identity` 以防切换身份后误写。服务端从有效会话确定账号、身份、主体与中心，不接受客户端代填。Cookie 写入沿用已允许的 Origin 与 `X-XQ-Client: web-v1` 校验。

每次写操作都须传 `Idempotency-Key`，长度 8–128，允许英文字母、数字和 `_.:-`。重试时沿用原方法、路径、请求体和版本。回访及持续授权的幂等记录只保存对象引用，再次读取时会按当前权限取最新状态。围栏操作的回执规则见下文。撤回和改派后，旧幂等键不能恢复访问权。

已有对象的变更还须传 `If-Match`，值为该对象当前的正整数版本。缺少版本返回 428，过期返回 409。未登录返回 401，角色不允许返回 403，对象不存在或不可见返回 404，业务字段错误返回 422。错误与成功均使用平台信封，以下结构指成功时的 `data`。

## 隔离和授权

- 地块所属主体下已批准的种植户 `farmer` 或合作社 `cooperative` 是持有人。只有持有人能授予、撤回本次授权或维护自动委托规则。
- 本中心拥有 `center.manage` 的管理员可模拟上报，在得到授权后可派单、整理语音文本或提出更正。管理员不能代替持有人授权，也不能以管理员身份填报人工回访结论。
- 经办人限同中心、账号有效且身份已获批准的 `team`、`family`、`cooperative`、`protection`，按身份 ID 指派。每条最多一人。被指派的身份可查看已获授权的本次记录，其他同组织人员不会自动获得访问权。
- 已撤回或未获授权的记录仅持有人可读。管理员代为上报时仅取得本次初始回执，不因此获得查询权。改派、撤回或更正解除原指派，原经办身份失去访问权。持有人与已授权管理员能对照历史原话和分桶明细，经办人的历史只含动作摘要。

## 查询

| 方法及路径 | 返回 |
|---|---|
| `GET /field-visits?page=1&size=20` | `{items: Visit[], total, page, size, hasNext}`，先按权限筛选，再按开始时间倒序、ID 排序分页。页码从 1 起，最大 100000，每页 1–100 条 |
| `GET /field-visits/{id}` | 单条 `Visit` |
| `GET /field-visits/handlers` | 持有人类身份或管理员可查的同中心服务身份数组 `[{id,name,role}]`，不返回登录名或手机号 |
| `GET /field-visits/rules` | 持有人所属主体的最新委托规则数组 `Rule[]`，含已关闭规则 |

```ts
type Visit = {
  id: string
  version: number
  plotId: string
  plotName: string
  deviceId: string
  startedAt: string
  endedAt: string
  segments: number
  flowLiters: number | null
  status: 'blocked' | 'pending' | 'assigned' | 'recorded' | 'unknown' | 'passage'
  reason: string
  consent: boolean
  assigneeId: string | null
  assigneeName: string | null
  source: 'device' | 'voice' | 'manual'
  note: string
  products: Product[]
  history: {at: string, action: string}[]
  actions: ('consent' | 'assign' | 'resolve' | 'voice' | 'reopen')[]
}

type Product = {
  batch: string
  name: string
  amount: number
  unit: 'g' | 'mL'
  waterLiters: number
}

type Rule = {
  id: string
  version: number
  plotId: string
  plotName: string
  deviceId: string
  assigneeId: string
  assigneeName: string | null
  enabled: boolean
}
```

界面以当前行 `actions` 为可用操作依据。显示名可能为空，例如经办身份已撤销。服务端提交时会重新校验版本、中心、身份和状态。时间为带时区的 ISO 字符串。

## 上报设备线索

`POST /field-visits` 仅供持有人或本中心管理员向可管理的待核验或已核验地块模拟上报，返回 `Visit`。

```json
{
  "plotId": "plot-local-001",
  "deviceId": "DEMO-01",
  "eventId": "local-example-001",
  "startedAt": "2026-08-29T08:10:00+08:00",
  "endedAt": "2026-08-29T08:36:00+08:00",
  "segments": 3,
  "flowLiters": null,
  "note": "仅有购买线索，实际用途待回访"
}
```

时间精度最多微秒，结束须晚于开始。设备号、事件编号分别最多 128 字符。`segments` 是上游已归并的轨迹段数，须为正整数。按中心、地块、设备和事件编号去重，同编号上报不同原始数据返回 409。购买线索可选，不能据此认定实际作业或使用了某种产品。

| 条件 | 初始结果 |
|---|---|
| 流量为 0 | `passage`，不触发委托 |
| 流量大于 0，或缺失、为 null | 仅表示有出液线索或流量不明。无有效规则时为 `blocked`，等待持有人授权 |
| 非零或未知流量且匹配有效的持续授权 | `assigned`，关联规则版本、已授权地块和唯一经办人 |

## 单条操作

`POST /field-visits/{id}/{action}` 返回更新后的 `Visit`。持有人单条撤回与关闭持续委托是两个独立操作。

| action | 请求体 | 权限与效果 |
|---|---|---|
| `consent` | `{enabled: boolean}` | 持有人同意使 `blocked` 变为 `pending`。撤回后立即变为 `blocked`，解除指派并保留历史 |
| `assign` | `{assigneeId: string}` | 已授权的 `pending` 或 `assigned` 可由持有人或管理员指派、改派。新经办人须在同中心且有有效服务身份 |
| `resolve` | `{outcome, note, products}` | 已授权且处于 `pending` 或 `assigned` 时，持有人或当前经办人可登记人工回访。来源 `manual`，结果为 `recorded`、`unknown` 或 `passage` |
| `voice` | `{outcome, note, products}` | 已授权且处于 `pending` 或 `assigned` 时，持有人或管理员可整理口述文本。来源 `voice`。信息不足选 `unknown`，原待办状态与负责人保留，不关闭 |
| `reopen` | `{note: string}` | 对 `recorded`、`unknown`、`passage` 提出更正，仅持有人或已授权管理员可用。保留旧版本，记录原因，清空本版产品及指派，按授权状态回到 `pending` 或 `blocked` |

`note` 在回访或更正时必填，最多 4000 字符，保留原文。回访可填写的 `outcome` 如下。

- `recorded` 需要完整的 `Product[]`，每次 1–100 行。每行对应一桶中的一种产品。`batch` 是本次的桶号，同一桶可含多种产品，但 `waterLiters` 必须一致，汇总时同桶加水量只计一次。产品名最多 160 字符，桶号最多 80 字符。
- `unknown` 表示未能确认，`passage` 表示路过或非喷洒，均须提交空数组 `products: []`。未确认信息仅保留在原话中。
- 用量和每桶加水量必须大于 0。流量、用量和加水量最多 6 位小数，最大为 999999999999.999999。系统不发起电话、不合成语音、不推导产品或推荐用量。

## 指定地块和设备的持续授权

`POST /field-visits/rules` 仅限持有人，返回 `Rule`。

```json
{"plotId":"plot-local-001","deviceId":"DEMO-01","assigneeId":"identity-provider","enabled":true}
```

- 首次开启须传 `enabled: true`，不传 `If-Match`。同一地块、设备此后只能修改已有规则。重新开启、改派和关闭均使用该规则最新的 `If-Match`，与单条回访版本独立。
- 关闭时传 `enabled: false`，可省略 `assigneeId`。关闭只影响之后收到的新事件。已生成的任务须逐条撤回或改派。重复事件不因新规则再次指派。
- 新线索只匹配当前主体、地块和设备号的最新规则。关闭、授权人失权或经办人失权时不再自动指派，也不会沿用被替换的旧规则。

## 地块电子围栏

围栏以地块为单位，每块地只使用最新一版围栏。地块登记信息、围栏、持续授权和单条回访分别管理版本。绘制和修改围栏不改变地块登记面积，也不追溯重算既有作业线索。

| 接口 | 访问范围与返回 |
|---|---|
| `GET /plots/{id}/fence` | 地块持有人或本中心管理员须有 `plots.read`。返回 `Fence`，尚未绘制时为 `null`，停用后仍可查看 |
| `PUT /plots/{id}/fence` | 地块持有人或本中心管理员须有 `plots.write`。提交 `FenceInput`，返回保存的 `Fence` |
| `POST /plots/{id}/fence/evaluate` | 地块持有人或本中心管理员须有 `plots.read`，上报还需 `plots.write`。提交 `Track`，返回 `Evaluation` |

地块归属和中心由服务端按当前身份核实。指派作业、授权回访不会授予其他人读取地块边界或轨迹的权限。经办人仅可读取授权范围内的回访记录。

### 坐标和面积

```ts
type Point = {lat: number, lng: number}

type FenceInput = {
  coordinateSystem: 'GCJ-02'
  boundary: Point[]
  altitudeMeters: number | null
  altitudeSource: string
  enabled: boolean
}

type Fence = FenceInput & {
  plotId: string
  version: number
  areaSquareMeters: number
  areaMu: number
}
```

- 一次提交一个单环多边形，按顺时针或逆时针依次给出 3–128 个不同顶点，最后一条边由服务端闭合。允许再重复首点作为闭合点，保存时去除该点。支持凹多边形，不支持洞、多部件或跨日界线的地块。
- 全部顶点和轨迹点必须使用 GCJ-02 十进制度数。纬度 `lat` 取 −90 至 90，经度 `lng` 取 −180 至 180，各最多 18 位小数。接口不转换坐标系。禁止只修改坐标系标签并直接混用其他坐标。
- 经纬度越界、重复顶点、自交、折返重叠、边的经度跨度达到 180 度或面积舍入为零时返回 422。海拔单位为米，范围 −12000 至 100000，最多 6 位小数。未知传 `null`，来源可传空字符串。填写海拔须注明非空来源，最多 200 字符。
- 服务端采用球面梯形面积估算，地球参考半径 R = 6378137 米。经度 λ 和纬度 φ 先转成弧度，再以首尾相接的边求和。面积为 `R² / 2 × |Σ ((λ₂ − λ₁) × (sin φ₁ + sin φ₂))|`，结果以平方米为单位四舍五入保留 4 位小数。亩数取该值乘以 0.0015。客户端传入的面积不参与计算。此估算仅供业务参考，不能替代测绘和确权数据。
- 首次 PUT 省略 `If-Match`，保存后版本从 1 开始。修改边界、海拔、启停均提交完整对象并携带最新围栏版本。已有围栏缺少版本返回 428，版本不一致返回 409，请刷新并确认最新边界。停用后保留历史，判定不会回退到曾启用的版本。
- PUT 必须携带 `Idempotency-Key`。幂等表只存版本引用，使用原键重试时会重新校验权限并返回该次保存的版本。要取得当前版本，请另行 GET。

### 判定轨迹与生成线索

```ts
type Track = {
  coordinateSystem: 'GCJ-02'
  points: (Point & {at: string, ml: number | null})[]
  deviceId: string
  eventId: string
  report: boolean
}

type Evaluation = {
  insideCount: number
  segments: number
  flowLiters: number | null
  startedAt: string | null
  endedAt: string | null
  visit: Visit | null
}
```

POST 预判与上报均须携带 `Idempotency-Key`，两次使用不同的键。建议同时传 `If-Match` 锁定页面显示的围栏版本。未建、已停用或指定的围栏版本过期均返回 409。判定只依据当前有效围栏和本次请求中的定位点。

1. 每次提交 1–10000 个点。`at` 必须是带时区的 ISO 时间，精度最多微秒。按实际时刻升序处理。同一时刻坐标和流量相同只计一次，数据矛盾返回 422。
2. 使用经纬度平面射线法判定，边和顶点算入栏。只统计实际采样点，不对两点之间的路径插值。首个入栏点开启一段，出现栏外点后再次进入另计一段。相邻入栏点间隔不超过 10 分钟时归并成一条线索，`segments` 仍保留进入的段数。超过 10 分钟返回 422，须按时间拆开并分别使用独立事件编号提交。
3. `insideCount` 是去重后的入栏点数。`startedAt` 和 `endedAt` 分别是最早、最晚的入栏时间。没有入栏点时，两者和流量均为 `null`，点数与段数均为 0。
4. `ml` 为当前点对应的出液增量，单位毫升，须为 0–999999999999999 的整数或 `null`。只加总入栏点，除以 1000 得到升数。任一入栏点的流量缺失时总量为 `null`。已知总量沿用设备线索的范围校验，不能从定位或出液量推断产品与作业内容。
5. 仅 `report: true` 且至少两个不同时刻入栏才写入设备线索。预判、全程在外或仅一个有效入栏时刻均返回 `visit: null`。上报地块须待核验或已核验，设备和事件编号各为 1–128 字符。生成的 `visit` 遵循前述持续授权与流量分流，零流量按路过归档。有流量或流量未知时，未授权不派单。
6. 同中心、地块、设备、事件编号与直接上报接口共享去重范围。保留相同编号重试时，只有与已登记围栏版本及去重、排序后的整条轨迹一致才复用原线索，不重新派单。改变轨迹、修改围栏后复用同一事件编号或与不同来源的已登记事件冲突均返回 409。
7. 服务端保留围栏版本和操作审计。判定不保存原始轨迹，实际生成线索时保留围栏版本引用、轨迹摘要哈希与入栏点数。幂等记录只保留判定汇总及可选线索引用。原请求重试时重新校验访问权，按当前权限返回线索，不能凭旧回执恢复已撤销的授权。

## 本机演示

仅在 `local` profile 下同时显式启用 `XQ_LOCAL_BOOTSTRAP=true` 和 `XQ_VISIT_DEMO=true` 时追加演示数据。启动不会覆盖已有账号或重复创建已载入的样例。

五条样例使用葡萄园 01–05 号地，依次为 3 段 12.6 L 已派给农服队、已按口述记录、无出液路过、流量不明待指派、未授权。联调样例和本机前端演示的编号、主体和数值可不同，均为示例，不产生外部调用。

## 定位器台账与农事卡

`GET /plots/{id}/trackers` 返回当前地块每台设备的最新关联，包括停用项。访问者须为地块持有人或本中心管理员，并有 `plots.read`。未关联时返回空数组。

`PUT /plots/{id}/trackers/{deviceId}` 由上述身份中具备 `plots.write` 的用户提交 `TrackerInput`，返回 `Tracker`。首次省略 `If-Match`，后续使用该地块与设备关联的最新版本。两个不同地块的关联版本独立。设备号区分大小写，须符合 `^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$`，作为路径段时须编码。

```ts
type TrackerInput = {
  toolName: string
  cardId: string | null
  flowSensor: boolean
  enabled: boolean
}
type Tracker = TrackerInput & {
  plotId: string
  deviceId: string
  version: number
  lastSeenAt: string | null
  tagBatteryPct: number | null
}
```

- 农具名称 `toolName` 为 1–120 个字符。同一设备可以在同一主体的多块地启用。移交其他主体前须先将原主体下该设备的所有关联停用。跨地块并发使用同一设备时，服务端通过事务锁检查归属。
- `GET /cards` 返回卡片内部 `id` 和 `subjectId`。仅有 `cards.read` 权限且属于地块主体、状态为 `active` 的卡片可选。省略 `cardId` 或传 `null` 表示无关联。失效卡在台账中显示为 `null`。服务端不返回标签明文或实物卡号。关联卡片不会授予登录、回访、设备上报或其他业务权限。
- 未关联的设备可用于原有模拟上报。已在其他主体启用、或已在该地块明确停用的设备不能生成新线索。已登记设备未接流量计时，模拟上报的流量和围栏内的 `ml` 须为空，即使 0 也会被拒绝。已接受的原始事件复用旧回执，不能借新关联重复派单。
- `lastSeenAt` 取服务端收到最近一次有效设备直报或独立心跳的时间。标签剩余电量 `tagBatteryPct` 是该次上报的 0–100 整数百分比，未上报为 `null`。不依据电量推断位置、在线状态或续航。模拟上报、重复事件和台账修改均不会刷新心跳。

### 机构签发设备凭证

`GET /plots/{id}/trackers/{deviceId}/credential` 仅同中心管理员可访问，沿用地块读取权限。未签发返回 `null`，其余返回 `{plotId,deviceId,version,enabled,expiresAt,createdAt}`。失效、已撤销或对应定位器曾停用时 `enabled` 为 `false`。撤销版本的 `expiresAt` 可为空。

`POST /plots/{id}/trackers/{deviceId}/credential` 还需地块写入权限。首次签发提交 `{"enabled":true,"validDays":90}`，有效期须为 1–365 整天。首次不传 `If-Match`，轮换和撤销均须传凭证当前版本。撤销提交 `{"enabled":false}`。签发需先启用定位器。

首次成功签发或轮换的响应额外包含一次性展示的 `token`。数据库只存摘要，幂等重试或撤销时 `token` 为 `null`。遗失后重新签发即可。新凭证替换旧凭证，定位器停用后原凭证不能在重新启用时复活。签发人失权、账号停用、所属中心或上级中心停用时拒绝设备接入。凭证只允许向绑定的单块地发送采样与心跳，不允许读取用户或业务记录。

### 设备与网关上报

在 HTTPS 通道使用 `Authorization: Bearer <token>` 和 `Content-Type: application/json`。设备不要携带浏览器 Cookie 或 Origin，不使用个人密码或登录令牌。以下两个接口按设备事件去重，无需用户侧的 `Idempotency-Key`。设备编号与地块由凭证确定，客户端不能另行指定。

`POST /device/trackers/report` 要求该地块处于待核验或已核验状态，且已启用围栏。请求示例如下，坐标和时刻仅作格式示意。

```json
{
  "eventId":"sample-run-001",
  "coordinateSystem":"GCJ-02",
  "points":[
    {"lat":27.0001,"lng":119.0001,"at":"2026-09-12T05:00:00Z","ml":null},
    {"lat":27.0002,"lng":119.0002,"at":"2026-09-12T05:01:00Z","ml":null}
  ],
  "tagBatteryPct":86
}
```

- 响应为 `{eventId,insideCount,segments,flowLiters,startedAt,endedAt,reported,duplicate}`。判定算法、时间、单位及十分钟间隔与围栏判定一致，未接流量计的设备所有点均须将 `ml` 留空。有持续时间的有效入栏才会生成线索，此时 `reported` 为 `true`。未入栏或仅一个有效入栏点也会记录判定回执并刷新心跳，`reported` 为 `false`。
- 设备号、地块和 `eventId` 确定直报事件。事件编号须为 1–128 个字符。重试相同轨迹和电量时返回原判定及 `duplicate: true`，不再次累计、刷新心跳或重派。改变内容后重复编号、与同号模拟记录冲突均返回 409。设备端仅收到判定汇总，服务端不保存原始轨迹。
- `POST /device/trackers/heartbeat` 请求为 `{eventId,tagBatteryPct?}`，响应为 `{eventId,lastSeenAt,tagBatteryPct,duplicate}`。独立心跳与轨迹上报使用各自的事件编号空间。心跳不要求启用围栏，不产生作业线索。相同编号重发不会使旧设备显示为刚刚上线。
- 两个接口的 `tagBatteryPct` 均可省略或为 `null`。凭证无效返回 401，业务字段错误返回 422，冲突返回 409。设备接入只能证明凭证有效，不能证明硬件型号、位置、传感器数据或实际作业真实。

### 非接触式农事卡标识

- `PUT /cards/{id}/tag` 由具备 `cards.manage` 的本中心管理员为有效卡片登记 `{tag}`，使用卡片自身版本和幂等键。接口只收原始标识，格式为 `XQ1-` 加 48 位小写十六进制随机字符。返回 `{id,version,registered:true}`。服务端仅登记摘要，制卡端负责实物写入与回读核对。
- `POST /cards/lookup-by-tag` 使用登录会话提交 `{tag}`。持有人或本中心管理员须具备 `cards.read` 权限，仅可读到有效归属版本的 `{id,version,bindingVersion,status}`。标签不能替代登录、设备凭证或本人授权。
- 同一摘要不得再次制卡。换标后原标签失效，挂失、补卡、注销或绑定版本变化均会阻止旧标签查询。挂失恢复后需要新标识。V19 迁移导入当时可核实的历史映射，无法还原早期版本已经覆盖的摘要。这里防止重复登记，无法阻止实物标签被复制。

## 农资门店碰卡入口

新制卡采用单条 NDEF URI 记录，内容为 `https://work.nong.cloud/?view=store-tap#card=` 后接 NFC 原始标识。已发的纯文本卡仍可在店员端主动读卡，不能从手机桌面打开页面。卡背二维码可以印同一个地址前缀，尾部使用另行生成的 `XQQ1-` 标识。两种凭据分别管理。

浏览器进入页面后清除地址栏片段，仅在内存保留两分钟。登录的门店可核对一张待关联小票，单据唯一时直接展开。打开网址、预选、刷新均不写入。店员核对并取得同意后才提交。仅提交单号、版本与提取出的原始标识给 `POST /input-sync/link`。不记录完整链接或原始标识到日志。NFC 与印刷码均可被复制，不能充当身份认证或付款凭证。
