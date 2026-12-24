# 农具标签与定位网关

本客户端运行在有稳定供电的 Linux 网关上，每个实例服务一组地块、定位器和工具标签。设备凭证只允许发点和发送心跳。客户端不持有个人登录口令，也不读取农户、卡片或地块边界。

## 接入前准备

1. 由地块持有人或本中心管理员保存并启用电子围栏，在地块下登记定位器，按实际情况配置流量计。农事卡可不绑定。回访授权需要持有人另行确认。
2. 由本中心管理员签发该地块和定位器专用的设备凭证。仅在安全环境保存一次性返回的令牌，文件中只写令牌文本，权限设为 0600 或 0400。令牌不得放在命令行、代码、日志或普通环境变量内。
3. 向网关提供真实的 GCJ-02 经纬度、带时区的采样时间和工具标签编号。GNSS 接收机常见的 WGS84 数据需先由合适的定位服务转换，禁止仅修改坐标系字段。网关不包含 WGS84 转换服务，也不会由 BLE 广播推算经纬度。
4. 选择带独立电源的网关或由合规适配器接入农具供电。网关持续运行需要电源。标签可采用可更换电池的 BLE 型号。电量由采集端实际提供，未采集按未知处理。未指定或实测具体标签、定位器、流量计、电源和安装防护方案。

## Python 安装与离线验收

在本目录操作，使用 Python 3.11 或以上的 Linux 或 macOS 环境。标准输入、文件、HTTPS 和 SQLite 仅依赖标准库。串口和 BLE 扫描按需分别安装依赖。

```sh
python3 -m venv venv
venv/bin/python -m pip install -r requirements-serial.txt
venv/bin/python -m pip install -r requirements-ble.txt
venv/bin/python -B -m unittest -v test_gateway test_serial
```

以下命令只将合成数据写到本机私有队列，不联网。示例队列须与正式数据分开，不应向生产服务器发送示例。

```sh
umask 077
mkdir -p ./run-example
venv/bin/python gateway.py --api http://127.0.0.1:8081/api/v1 \
  --binding plot-example/device-example --tag-id BLE-TOOL-01 \
  --db ./run-example/queue.sqlite --token-file ./run-example/unused \
  --input example.jsonl --queue-only
```

示例会生成一条心跳和一批轨迹，预计显示 `pending=2`、`unsealedPoints=0`。不传 `--input` 时逐行读取标准输入。串口输入使用 `--serial /dev/ttyUSB0 --baud 115200`，实际设备建议选稳定的串口标识路径。每个输入源只交给一个读取进程，多地块使用各自的凭证和独立队列，由上游将采样路由到相应实例。

## 数据格式

每行一个 UTF-8 JSON 对象，单行最多 2,000,000 字节。未启用 BLE 扫描时每行都必须提供与 `--tag-id` 相同的 `tagId`。输入接口不接受原始 NMEA、未解码二进制串口协议或未经转换的坐标。完整单点示例见 [example.jsonl](example.jsonl)。

| 输入类型 | 必要字段 | 行为 |
|---|---|---|
| `type=point` | `tagId, coordinateSystem, lat, lng, at` | 每点先落 SQLite。建议按采集时间发送。相同时刻的相同采样去重，矛盾采样拒绝 |
| `type=end` | `tagId` | 结束当前未封存批次。到达文件末尾也会封批 |
| `type=report` | `tagId, coordinateSystem, points` | 一行一批。建议提供每次作业唯一且重试不变的 `eventId`，缺省时网关从规范化载荷和绑定范围生成稳定编号 |
| `type=heartbeat` | `tagId, eventId` | 发送独立心跳，不生成作业线索。每个新心跳需新的事件号 |

- 坐标系固定为 `GCJ-02`，时间示例为 `2026-12-24T10:03:00+08:00`。每点可附 `ml`，为非负整数毫升增量。无流量计传 `null` 或省略，不得用 0 代替缺测。标签电量 `tagBatteryPct` 可省略，填写时必须是 0–100 整数。批量上报将电量放在最外层。独立单点以批次最后采样的电量为准。
- 采样间隔大于 10 分钟、单点批次达到 10000 个点后到达下一点、连续静默达到 `--idle` 秒（默认 600）或明确结束时封批。建议采集端在每次作业结束时发送 `end`。设备直报的每批单独判定。仅有一个有效入栏时刻不会生成线索。经过长时间出栏再进入时应分两次提交。完整判定规则见[设备与网关接口](../../contracts/field-visits.md)。
- BLE 扫描通过 `--ble` 启用。仅对串口或实时标准输入使用。Bleak 适配器匹配广播中的标准本地名称与 `--tag-id`，可用 `--ble-service` 进一步要求服务 UUID。默认只接受最近 15 秒内扫描到该标签的采样，可通过 `--ble-window` 调整。刚开机或未匹配时会跳过采样，需等首次扫描成功再开始工作。输入未带标签号时可由扫描结果补足，有明确其他编号的输入始终跳过。需要 BlueZ、BLE 适配器与访问授权。广播名称可被复制，不能当作强身份认证。厂商私有广播、计量与电量字段仍需按选定设备实际协议适配。

## 联网运行与断点恢复

将下列占位地址、目录和标识替换为实际值。凭证和数据库均需限定为服务用户可访问，父目录权限为 0700。

```sh
venv/bin/python gateway.py --api https://api.example.invalid/api/v1 \
  --binding plot-example/device-example --tag-id BLE-TOOL-01 \
  --db /var/lib/xq-gateway-tool01/queue.sqlite --token-file /etc/xq-gateway/tool01.token \
  --serial /dev/ttyUSB0 --baud 115200
```

只允许验证证书的 HTTPS，使用回环 IP 时才允许 HTTP。拒绝跳转，不转发系统代理。凭证来自文件，直连时每次发送前重读。服务端凭证过期、撤销或标签设备停用后需要管理员重新核对并换发。

- `--binding` 是安装人员给同一地块和设备组合指定的稳定本地名。它不会发送到服务器，实际目标由服务器根据令牌锁定。切换 API、地块、定位器或标签须另建私有队列，旧队列先按原绑定核对。禁止把其他设备的凭证直接替换进本实例。
- 断网、凭证失效、暂时不可达或回执不匹配时保存原始待发载荷和固定事件编号，按 2 秒到 15 分钟退避重试。持续串口进程在后台发送。文件输入处理完即退出，不会驻留等待网络恢复。以相同参数将输入选项替换为 `--drain --retry-now` 可在网络恢复后继续发送。使用 `--drain --seal` 可将异常关闭时保留的未结束点封批。重试不得改事件号。
- 使用 `--status` 查看计数。服务端返回 400、409、413、415、422 时，记录进入 `failed` 保留待复核，不能直接删库。确认服务端配置修复后可停止常驻服务，使用 `--drain --retry-failed` 重试。确需更正原始数据时复核来源，使用新事件号并保留原冲突记录。终端日志只含状态，不输出令牌或精确采样。
- 未发点位保存在本机 SQLite，建议使用加密存储并限制维护人员权限。成功回执后清掉对应载荷，只留事件号、摘要和结果用于去重。持续监控磁盘空间，禁止复制未检查的队列到共享盘。一次性命令退出值 0 表示处理完成，1 表示尚有待发，2 表示输入无效、失败项或配置异常。
- `verify_local.py` 只用于已有测试账号的本机 8081 隔离测试库。显式设置 `XQ_VERIFY_LOCAL_GATEWAY=1` 和测试环境提供的 `XQ_TEST_PASSWORD` 后运行，可验证凭证轮换、重启补发、重复事件、一次线索和心跳。脚本会建立合成测试数据，完成后撤销测试凭证，不能用于生产安装。

## Linux systemd 示例

示例适用于支持 `LoadCredential` 的 systemd 主机。由运维人员预先建立无交互登录的 `xq-gateway` 用户和组，确认串口权限组名称，在不使用 `dialout` 的发行版上调整模板。将网关文件与依赖装入 `/opt/xq-gateway`，虚拟环境路径为 `/opt/xq-gateway/venv`。只向运行时安装 `gateway.py` 和实际需要的依赖，测试工具无需随设备安装。

将 [example.env](example.env) 按实际配置保存到 `/etc/xq-gateway/tool01.env`，将专用设备令牌单独安全写入 `/etc/xq-gateway/tool01.token`。两个文件均由 root 持有，权限 0600。不要把令牌写进 env 文件。服务读取 systemd 提供的只读凭证副本，轮换后须重启该实例。

```sh
sudo install -m 0644 xq-gateway@.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now xq-gateway@tool01.service
sudo systemctl status xq-gateway@tool01.service
```

首次启动自动建立实例数据目录。串口拔出、断电重启、定位精度、低电提示、真实 BLE 广播兼容性和网络恢复均需在选定硬件上验收。本地验证使用合成采样及 POSIX 伪串口，不代表已完成实机测试。
