# 局域网主机接口 v1 · 发行版 v0.1.6

一次运行只托管一桌。Windows 客户端从本地文件加载界面，进入联机大厅才启动 `desktop.cjs --ipc`。本机指令经 WebView2 消息和子进程管道传送。安卓本机走受来源限制的 WebMessagePort。两端在单机和未开放的房间里均不需要回环监听。开发时才手动执行 `node game/host/server.cjs --port 37682` 启动回环 HTTP，浏览器访问终端输出的地址。

## 网页调用

Windows 和 Android 客户端留在安装包自己的页面，通过本机桥 `{op:"lanRequest",url:"http://192.168.1.8:37682/",body:{op:"hello",release:"0.1.6"}}` 访问房主。浏览器访客和开发版网页使用同源 `POST /api`，`Content-Type: application/json`。本机和访客请求体均限 16 KiB。席位令牌只放请求体。正式客户端使用私有通道，房主凭据不会交给访客网页。所有应答为 JSON，务必检查 `ok`。失败示例 `{ok:false,code:"STALE",error:"局面已更新，请刷新后重试"}`。会话失效的 code 是 `AUTH`，房间已关闭是 `CLOSED`。连接前先校验局域网 IPv4 与端口，再请求 `hello` 核对发行版本。

每个访客请求，包括 `hello`、`join`、`poll` 和重连，必须在请求体顶层携带 `release:"0.1.6"`。成功的房间回复含同一字段，房间摘要和发现广播也提供该值。缺少或不完全相等时主机返回 `{ok:false,code:"VERSION",release:"0.1.6",error:"…"}`。旧主机没有 `release`，客户端应阻止入座。不要使用 `version:1` 判断是否能加入，它仅表示接口结构版本。房主本机可省略 `release`。

不得向 URL 写入令牌、私有牌面或存档。网页跳转时可用临时 `#profile=` 片段沿用公开昵称、头像、棋子颜色、称号和发行版号。网页读取后移除片段。二维码和分享地址始终只包含房间入口。

公开摘要 `{id,name,size,free,phase,open,version:1,release,code,gameNo,rev,round,enterprise?,infected?,planRev?}`。phase 为 lobby、playing 或 end。size 为 2 至 4。free 仅在大厅统计真人空位，开局后为 0。id 为房间标识，gameNo 是本桌局次，从 1 开始。code 是六位数字字符串，可以带前导零。客户端在同一次局域网发现中按房间码筛选，重码时需进一步选择主机地址。房间码是公开搜索条件，不能代替席位凭据。rev 是递增局面版本，planRev 是房主上次更改拓荒计划或原桌再来的 rev，缺省为 0。成功响应有 `{ok:true,local,links,room,save,release}`。local 表示本机请求。room 是当前摘要或 null，save 是存档摘要或 null，只有本机可见 save。只有已开放的等候室向房主返回非空 links 地址数组。对局开始后 links 始终为 `[]`，即使 `room.open` 为 true。

认证成功时同一回复另有 `token`、`me`、`game`，且 room 增加 `seats`。me 为 0 开始的席位，0 是房主。game 为自己的 `FrontierCore.view` 结果，尚未开局时是 null。每一席为 `{name,avatar,color,title,bot,difficulty,kind,ready,online,reserved}`。kind 为 host、guest、bot、open。avatar 和 color 为 0 到 5 整数，冲突颜色自动调整。difficulty 的 easy、normal、hard 分别对应入门、标准、困难。房间摘要及发现广播仅携带已启用的布尔标记。基础局两者均省略，企业局附带 `enterprise:true`，《感染者》局同时附带 `enterprise:true` 和 `infected:true`。online 仅用最近一次轮询时间判断，不驱逐断线者。reserved 表示原玩家凭据保留中。

| op | 其他请求键 | 效果 |
|---|---|---|
| hello | 无 | 获取当前公开摘要和本机的存档摘要 |
| discover | 无 | 仅本机。返回 `{ok:true,rooms:[{...摘要,url}]}` |
| create | profile、name、size、open、levels，可带 id、enterprise 和 infected | 仅本机，创建大厅。profile 为 `{name,avatar,color,title?}`，称号至多 16 个字符，name 为房间名，levels 是按席位顺序**不含房主**的 size-1 项数组，每项为 open、easy、normal、hard。默认全 open。布尔值 `enterprise:true` 开启同盒企业扩展 |
| join | profile，可带 roomId、id | 只在开局前加入大厅空位并获取令牌。roomId 防止误入另一局 |
| resume | 可带 roomId、open 布尔值 | 仅本机，找回当前房主身份或载入上次挂起的联机房间。恢复挂起房间时默认关闭网络。只有 save.canReconnect 等于 true 时才可用 open:true 恢复原玩家的连接 |
| poll | token | 刷新当前席位。建议前台每 1–2 秒 |
| plan | token、id、enterprise 布尔值、planRev，可带 infected 布尔值 | 仅本机房主在大厅调整拓荒计划。实际改变玩法时，所有真人访客须重新准备 |
| profile | token、profile，可带 id、roomId | 在大厅更新自己的名片，颜色冲突自动调整，访客修改后本人需要重新准备 |
| ready | token、ready 布尔值、planRev | 大厅访客确认当前计划并准备。取消准备时可省略 planRev |
| seat | token、seat、level | 房主更改其他席位。大厅的 level 为 open、easy、normal、hard，可移出真人。对局中可把掉线者改为电脑，原玩家仍能用席位令牌恢复控制 |
| lan | token、open 布尔值 | 只在等候室中由房主开放或关闭 LAN。关闭后保留席位 |
| start | token、planRev | 房主确认当前计划，无空位且所有真人都已上线并准备时开局 |
| act | token、rev、id、action | 必填 rev 为 room.rev，id 为新请求唯一字符串，action 是 `{id:选项ID}`。同一命令重试复用原请求 id。版本冲突后 poll 并重新选择 |
| leave | token | 访客离开。大厅变为空位，对局中由电脑托管，原凭据保留 |
| reclaim | token，可带 seat | 原玩家取回托管席位，房主可指定 seat 交还控制 |
| rematch | token，可带 id、roomId | 仅房主可在结算后回到原桌大厅。保留现有席位，所有访客重新准备 |
| disband | 活动桌传 token，中断恢复传 roomId | 仅本机房主可解散牌桌或放弃恢复。清除本局进度和备用记录 |
| close | token | 内部中断挂起接口，关闭远程访问。已结束的牌局不会保留 |

## 拓荒计划

基础版默认启用。`create` 和 `plan` 均可用 `enterprise:true` 添加同盒企业扩展，同时传 `infected:true` 加入《感染者》。后者依赖前者，主机拒绝不兼容组合，省略 `infected` 即关闭。创建时和从未调整过玩法的旧房间均省略 `planRev`。进入房间后，从最新 `room` 读取计划版本。访客准备、房主开局和修改计划分别发送 `ready:true`、`start` 和 `plan`，均需携带当前 `planRev`。缺省值只匹配 0。访客取消准备时无需确认版本。

```js
const planRev = room.planRev ?? 0
const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,"0")).join("")
const change = {op:"plan", token, id, enterprise:true, infected:true, planRev}
```

`plan` 只接受示例中的字段，其中 `infected` 可选，`id` 必填。`enterprise` 必须是布尔值，`planRev` 必须是非负安全整数。错误的组合、非布尔型扩展开关及额外的 `contents` 等配置会返回 `BAD_REQUEST`。房主在开局后提交或重放 `plan` 会收到 `PHASE`。

玩法实际变化时，主机将新的 `room.rev` 同时记作 `planRev`，清除所有真人访客的准备状态，并保留原席位、凭据、电脑难度和网络开放状态。`room` 和 `save` 之后都会保留这个版本，切回基础版也不会归零。提交与当前相同的选择会保留所有准备状态和两个版本号。入座、轮询、准备和恢复房间不会改变 `planRev`。

若回复 `STALE`，先 `poll` 并显示新玩法，等待用户重新确认。不要用新版本自动代替用户确认。网络中断时可原样重试已提交的 `plan`，主机返回最新状态。复用同一请求编号更改开关或版本会收到 `DUPLICATE`。访客对旧计划的准备确认即使原样重发也会在大厅收到 `STALE`。

## 散桌与原桌再来

牌局结束时，主机立即清除恢复文件，在当前进程中继续提供结算画面。房主解散房间后收回所有席位与局域网入口。临时恢复只服务于中断，不提供云存档或已完成比赛的读档。

`rematch` 复用房间 id、原凭据、座位、电脑设置和拓荒计划，增加 gameNo 并刷新 planRev。退出结算桌的访客让出座位，未离席者重新确认。若房间原本保持网络开放，重新启用 UDP 广播。访客来不及轮询上一局结算时，原凭据的认证回复含本人 `previousResult:{gameNo,total,rank,won,enterprise,infected}`。按房间 id 和局次去重写入本地统计。这份回执只留在内存中，公开摘要和接替原座位的新玩家均无法取得。不要发送本地档案 ID、生涯成绩或个性签名。

## 开局与恢复

只有联机大厅能创建新房间。主机仅接受 create 所列字段。单机状态不会上传。携带 `snapshot`、`import`、`invite` 或 `invites` 的旧请求，以及同名操作和 `share` 操作，均返回 `FORBIDDEN`。旧版联机存档继续沿用已有真人凭据和牌局进度。读取时丢弃待用邀请，已开局时也丢弃入座票据。

开局后停止 UDP 发现和二维码、地址分享。仅在已有原访客凭据且房间原先开放时保留网络监听。通过 `join` 新入座或重放旧入座编号会得到 `PHASE`，房间未开放时得到 `CLOSED`。房主在局内不能调用 `lan` 切换网络，也不能将电脑改为真人空位。原玩家凭据可在托管后继续使用，原生电脑只可调整难度。

房主挂起后从首页联机大厅恢复。仅已挂起、已开局且含原访客凭据的存档返回 `save.canReconnect:true`，包括有托管保留席位的未结束牌局。此时可选 `{op:"resume",roomId:save.id,open:true}` 恢复联机，原玩家使用原浏览器、原地址和原令牌重连。若仅本机恢复或未开局，省略 open，等候室可再通过 lan 开放。没有重连凭据时请求恢复联机返回 `PHASE`。roomId 不匹配返回 `CLOSED`。当前房间已载入时重复 resume 只会找回房主身份，试图改变 open 值会收到 `PHASE`。

有副作用的请求建议带随机 `id`，可用 `crypto.getRandomValues` 生成 16 字节后编码成 32 位十六进制串。大厅初次加入没有 token，开局前只有此类随机串或 UUID 才支持取回首次加入的应答，需按凭据保护。对局命令另按席位保存最近 96 笔请求号，重复的命令返回最新视图，不重复结算。

身份凭据按来源和房间分开保存在本机。临时断开后用原 token 直接 poll，不能凭昵称重新入座。15 秒没轮询视为离线，托管中且保留原人类席位时 `seat.reserved` 为 true。房主指定仍在线的玩家交给电脑需额外确认 `force:true`。对局中交给电脑的访客以 `{op:'reclaim',token}` 重新接管，poll 不会干预托管。主机可用 `{op:'reclaim',token,seat}` 交还控制。同一回合的盖放和起手暗选（七选五或八选五）允许多名真人以同一 rev 提交。版本必须在当前选择阶段内，选项 ID 必须仍有效，起手暗选还按本人的选择版本核对。企业家从末位开始逆选，初始企业和奇数回合的抉择按顺序选择。任何其他操作遇到 STALE 后先刷新再由玩家决定。公网、证书和反作弊不在首版范围内，适合互信的局域网。

Windows 主机仅对本机请求返回 `platform:"windows"`，支持 `{op:"shutdown",token}` 保存并退出，有活动房间时需房主凭据。传入 `ipc:true` 时，`start()` 返回 `request(body)` 和 `close()`，`url` 为 null。`port` 为候选值，开放前不会试占。管道用 UTF-8 逐行发送 `{id,body}` 和 `{id,result}`，断开后保存并退出。浏览器开发模式可直接调用 `require("./host/server.cjs").start({root,port,dataDir,onShutdown})` 得到 Promise，成功后有 url、port 和异步 close() 方法。root 指向含 web-files.json 的 game 目录。开发测试可选 `loopbackLAN:true`，仅在 127.0.0.2 模拟访客入口，此时不向真实网络广播，监听范围限于回环地址。

## 主机集成

在本地 JS 依次载入 `core/data.js`、`core/companies.js`、`core/operators.js`、`core/enterprise-cards.js`、`core/infected.js`、`core/engine.js` 和 `host/session.js`，以便房主在大厅开启企业扩展。Node 使用 `require('./session.js').create({core:require('../core/engine.js'), ...})`。所有方法同步。

```js
const host = FrontierHost.create({
  seed: () => /* uint32 */ 0,
  token: () => /* 使用系统随机数，最少 16 字节，返回 32 位小写 hex */ "",
  saved: null  // 或上次 exportSave() 的对象
})
const response = host.handle(request, {local: true, links: ["http://192.168.1.8:37682/"]})
host.isOpen()       // 是否应开放 LAN
host.advertise()    // 仅已开放的等候室返回公开摘要，其余情况 null
host.exportSave()   // JSON 可序列化存档对象或 null，仅存应用私有目录
```

监听器根据连接来源设置 local，不能信任请求体传入的值。links 为本机候选地址。开放失败要关闭监听、回滚 open 并向 UI 返回可读错误。请求前后比较 `host.revision()`，若有变化且 `host.exportSave()` 为对象则采用临时文件替换存档。变化后明确返回 null 表示需清除恢复文件及其备份。即使 `room.rev` 相同，主机也可能需要保存 `plan` 重试记录。禁止保存到公开静态目录。应用恢复存档后需手动 resume。

UDP 发现端口 37683。主机只在等候室开放时响应 ASCII `FRONTIER_DISCOVER_1`，向发包端口单播 UTF-8 JSON `{type:"FRONTIER_ROOM_1",port:37682,...host.advertise()}`。接收端使用报文来源 IP 和已校验的端口拼接 url。校验并保留 release、code 和 gameNo，不为缺少发行版本的旧主机填充当前版本。HTTP 默认端口 37682。发现失败仍可手填内网 URL。

## 存档与出错处理

Windows 客户端优先在程序旁 `userdata\host` 写入 `room.json` 与 `room.previous.json`。无法创建本地目录时尝试 `%LOCALAPPDATA%\FrontierTable\desktop\host`。程序化启动可传 `fallbackDataDir` 指定备用目录，`rememberPort:true` 保留首次成功监听的端口。启动器通过返回值 `portable` 与 `preferredPort` 获取实际使用的目录和历史端口。仅本机获得 `warning` 提示。

两个存档文件都包含私有信息。仅当前进程可更新同一存档。若读取时发现无法解析的存档，或规则无法生成某个席位的界面，原文件会留在同目录并加上 `.unreadable-` 后缀，主机尝试读取上一版。必要时本机收到的 `warning` 字段会提示恢复情况。

成功写盘后才会确认操作。遇到 `SAVE` 或 `NO_LAN` 时原有局面仍有效，刚开放的入口会撤回。网络中断未收到应答时，先重试同一操作编号，或重新轮询再决定。不要用新编号重复发送旧操作。

## 自动验证

在项目根目录使用 Node.js 24 运行。

```powershell
node --test --test-reporter=spec "game/tests/lan*.test.cjs"
```

测试只用临时目录和回环网络。主机测试覆盖访问边界、存储回滚、UDP 发现、旧存档兼容、拒绝单机导入和在局邀请。`lan-plan.test.cjs` 覆盖更改扩展、重新准备、版本冲突、并发提交、存盘失败和重启恢复。规则联调测试两至四人桌、同步暗选、中途重启、原玩家重连与 Android 内置脚本桥接。客户端测试覆盖同名访客按座号回放、日志滚动、企业与基础桌混合难度、公开档案的沿用、响应丢失、乱序、重载、托管取回、单机进度独立和八回合结算。它只记录 HTML，不执行浏览器排版，也不代表跨设备无线网络已经实测。
