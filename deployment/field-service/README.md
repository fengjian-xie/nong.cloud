# 乡桥县域农事与产地交付 · 部署与回滚

本版有安装脚本、正式工作台、Java 服务端和 20 版数据库迁移。已在本机以 production 配置跑通新库和备份恢复。Docker Compose、外网域名、微信真机和物理设备还需要在目标环境验收。请勿将演示服务器用作正式站点。

## 1　独立服务器

准备 Linux、Docker Engine 与 Compose v2、Python 3、curl、sha256sum。将可用工作台域名指向服务器，确认 80、443 端口由本项目代理使用，服务器可拉取 postgres:16-alpine、eclipse-temurin:21-jre-jammy 和 caddy:2-alpine 镜像。仅代理向外提供服务。下例的 work.nong.cloud 为项目预设地址，使用前确认域名归属、解析和证书申请条件。

解压交付包，进入 server 目录。保留 UTF-8 文件名。下列名称为示例，按实际业务中心和首次管理员替换。

~~~sh
cd server
chmod +x initdb.sh run.sh
sha256sum -c SHA256SUMS
python3 init.py --domain work.nong.cloud --center '乡桥福安服务中心' --code 350981 --admin center.operator --name '中心管理员'
~~~

首次安装生成 .env 和 private/accounts.json。请通过受控终端保管，避免共享截图、终端日志、版本库和聊天窗口。安装器拒绝覆盖原配置。保留原 .env 的 UID、GID 和数据库凭据。若以 root 运行，private 及账号文件须由配置指定的 UID/GID 持有，默认为 10001。目录权限 0700，账号和环境文件 0600。

- 新增账号时在 accounts 数组追加对象。字段为 username、name、role、password，可选 openid。每人使用独立的随机口令，至少 16 字符且不超过 72 个 UTF-8 字节。试点常用角色有 center_admin、farmer、cooperative、team、buyer。按实际身份审核后添加。新账号会创建独立主体，同名现有账号不会被此文件重置密码。
- 服务器 .env 中的 XQ_MAP_BROWSER_KEY 仅填已限制访问来源的腾讯地图浏览器密钥，切勿填服务端密钥。地图服务由浏览器访问，正式域名需要单独验证。工作台与网关统一 GCJ-02。底图未加载时不要把示意坐标当真实地界。
- 微信登录需要服务端 WECHAT_APPID、WECHAT_SECRET 和该 AppID 下已核实的 OpenID 绑定。不得把 Secret 放入前端、二维码或小程序。未绑定不会自动开户。
- 配置完成再启动。首位管理员用 private/accounts.json 中自动生成的凭据登录。在线核验后将该明文清单移出挂载目录并加密离线保管，保留 private 空目录。后续添加人员时临时放回经授权的清单，重启 api 后复核再移出。

~~~sh
./run.sh start
docker compose ps
docker compose logs --tail 80 api
~~~

成功时会返回工作台 HTTPS 入口。访问 /api/v1/health，核验数据库标识、状态、页面和角色。首次部署后在独立测试中心验收，正式中心不要导入演示账号和测试交易。初始采购客户如需下单，先由管理员开通采购会员方案并审批用户申请。供销信息的发布与成交库存分开。

## 2　官网、小程序和公众号

- 默认 server 只挂载正式联网工作台与接口。县域官网静态包独立部署至官网域名根目录。官网中示例地块、数量和业务说明供评审，公开前须核对内容、权利和链接。品牌官网预设 nong.cloud，工作台 work.nong.cloud，消费者演示 nc.nong.cloud。更换部署域名时先在源码 admin-web/src/home 与 tools/field-preview/menu.cjs 更新入口，再生成对应产物。消费者演示未接实景直播或认养支付。
- 乡桥微信小程序-联网版.zip 预设 https://work.nong.cloud。修改根域名须重建，进入源码 miniapp 执行下方命令，输出须是未占用的文件名。核对 project.config.json 的 AppID 和请求合法域名。导入解压后 xiangqiao-miniapp 文件夹，真机验收登录、拒绝授权、地图划界、代办撤销、信息下架和异常签收后再提交平台。详细步骤见同包小程序发布说明。
- 公众号目录提供菜单文案、交互预览和 JSON 草稿。小程序审核上线、公众号关联、线上兼容页面逐项实测之后才能替换现有菜单。此包没有向微信发送发布指令。

~~~sh
XQ_API_ORIGIN=https://work.nong.cloud node tools/package-production.cjs /tmp/xiangqiao-wechat-release.zip
~~~

## 3　独立验收

交付包的 验收/acceptance.cjs 是写入式测试。仅在隔离的新安装中使用，要求地块、卡片、作业线索为空，预置四个不同测试账号，角色依次为 center_admin、farmer、buyer、team。需要 Node.js 22 或更新版本。从隔离服务的 server 目录运行，脚本读取本地 private/accounts.json。不要复制真实账号或使用正式域名。

~~~sh
XQ_ISOLATED_TEST=YES XQ_QA_ORIGIN=https://测试环境域名 node ../验收/acceptance.cjs
~~~

测试覆盖空库、禁用本地自助注册、地块、卡片标签、设备重报、自动委托、明确不详、供应求购、撤回联系方式、交付、待收款和中心统计。复测请另建空环境。不要在已有业务库中重做初始化。网关安装和断网验收见 网关/README.md。

## 4　备份、验证和切换

在升级前进入维护窗口，暂停写入。另存当前程序、SHA256SUMS、.env、账号绑定资料、证书和网关配置的受保护副本。把数据库备份及校验文件加密保存到异机。下面的 FILE 为命令实际输出的相对路径。

~~~sh
FILE="$(./run.sh backup)"
./run.sh verify-backup "$FILE"
~~~

verify-backup 从文件单事务恢复出 verify_数字 形式的新库，保留主库，打印成功迁移数。该命令只核查恢复和迁移数。逐表比较、关键数据和应用验收仍须执行。升级时复制同一 .env 和 private 目录到新版本 server，保留文件权限。本部署的 Compose 项目名固定为 xiangqiao，同主机使用相同项目名会重用卷。隔离测试请另选主机或指定独立 COMPOSE_PROJECT_NAME。

若新版本失败，先暂停写入并另备份失败现场，核对原程序兼容的旧备份和新写入差异。进入与恢复点匹配的旧版本 server 目录，使用对应的配置。将下面的 verify_123456 换成已核验的恢复库名。

~~~sh
./run.sh switch-db verify_123456
./run.sh start
~~~

switch-db 检查数据库可读性，停代理和应用并备份 .env，后续 start 将使用切换后的库。原库不被删除。验证登录、地块、权限、线索与未结金额，核对恢复点之后尚需补回的业务。若要切回最初主库，核实程序版本及写入差异后执行 ./run.sh switch-db xiangqiao 再执行 ./run.sh start。不要使用 down -v。停机使用 ./run.sh stop。

异机恢复需先准备同版本程序、角色、权限与凭据，并恢复配置、证书和附件。数据库备份本身不含这些内容。正式启用前请在另一台干净机器完成一次恢复、验收和切回，记录耗时及允许丢失的数据范围。

## 5　从源码重建

准备 JDK 21、Maven、Node.js 22+、Python 3 与 zip。进入源码根目录，依次执行以下命令。正式包和预览包使用不同的新目录，不覆盖运行配置。

~~~sh
(cd admin-web && npm ci && npm test && npm run lint)
(cd miniapp && node --test tests/*.test.cjs)
bash deployment/field-service/package.sh "$PWD/build/server"
bash tools/field-preview/build.sh "$PWD/build/preview"
node tools/field-preview/menu.cjs "$PWD/build/公众号"
node tools/field-preview/impact.cjs "$PWD/build/成本试算.html"
(cd admin-web && VITE_TENCENT_MAP_KEY='' VITE_DATA_MODE=backend node_modules/.bin/vite build --mode home-site --outDir "$PWD/../build/home-site")
~~~

源码中其他历史接入文档按各自日期阅读。以本目录脚本、实际运行配置与 contracts 中的新增接口说明为准。
