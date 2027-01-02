# 游城拓荒 Android 试玩版

v0.1.6 需要 Android 8.0 或更高版本及较新的系统 WebView。安装 `release/Frontier-Android-v0.1.6.apk` 后横屏运行。升级请使用相同签名的安装包直接覆盖，保留原有应用数据。卸载或清除数据会移除本地档案。

本版沿用包名 `cn.frontier.localtable`，版本代码从 6 升至 7。最低 API 26，目标 API 35。单人游戏与局域网对战均可离线运行。

## 试玩

- **拓荒者档案**　同一设备可创建多个档案。昵称、头像、颜色、称号及座位号用于辨认玩家。统计与本地身份不会随名片发给房主。
- **单人游戏**　选择《铸基者》基础玩法、同盒企业扩展或《感染者》试玩，每席电脑可设为入门、标准或困难。启动、单机和未开放的房间均不监听端口，包括本机回环地址。
- **多人游戏**　所有人使用相同的完整发行版本号，Windows 与 Android 均可当房主。同一局域网内，房主创建房间、留出真人空位、按需添加电脑，在大厅开放局域网。朋友可刷新附近房间、输入六位房间码或手填房主展示的内网地址。二维码可用手机相机扫描，在浏览器中以另一份本地身份加入。要使用应用内已有档案与重连记录，请在应用内加入。
- **准备与重连**　开始前房主可修改「拓荒计划」，其他玩家需重新准备。开局后停止公开搜索，仅原玩家能重连。掉线席位可由电脑暂时托管。请让房主应用保持前台，应用在前台时屏幕保持常亮。安卓返回键优先关闭浮层或返回游戏菜单，在主菜单连按两次可转入后台。
- **临时牌桌**　异常中断后，原房主可以恢复或解散房间。原访客请在同一设备、同一档案下连接原地址。房主确认散桌后清除临时进度。结算成绩保存在本机，已结束牌局不再作为待恢复进度。留在结算界面时房主可以原桌再来一局，其他人需重新准备。
- **更新**　可在「游戏设置」中关闭自动检查或手动检查更新。检查只读取 GitHub 公开发行信息，不发送档案或牌局。点击更新后通过系统浏览器前往[项目发行页](https://github.com/yulw-code/Arknights-BoardGame/releases/latest)，应用不会自动下载安装。离线时不影响开局。

请使用互信的家庭网络。局域网使用明文 HTTP，默认 TCP 37682，UDP 37683 用于附近房间与房间码搜索。实际端口以房间页面为准。房间码只用于寻找本机网络内的房间。网络禁止广播时请手填地址。如仍无法连接，请检查路由器客户端隔离、VPN 或防火墙。

## 在 Windows 构建

从项目根目录运行。需要 Python 3.10+、JDK 17+，执行测试还要有新版 Node.js（推荐 20+）。脚本自动查找 JDK，可用 `--jdk "路径"` 指定包含 `bin` 的 JDK 根目录。

```powershell
python game/android/build.py --test --candidate --upgrade-from release/Frontier-Android-v0.1.5.apk
python game/android/build.py --offline --check game/android/build/Frontier-Android-v0.1.6.apk
```

没有旧包时省略 `--upgrade-from` 和其后的路径。首次构建从 AOSP、Google Maven 和 Maven Central 下载固定版本的构建输入。URL 与 SHA-256 在 `build.py`，缓存目录为 `%TEMP%\ak-android-build-8a27\tools`。不需要安装 Gradle 或 Android Studio。下载验证通过后，加 `--offline` 即可离线构建。测试所用的 Maven JSON 库只用于桌面 JVM 验证，不放入 APK。

- 默认开发包为 `game/android/build/Frontier-debug.apk`。加 `--candidate` 后，同目录还会生成内容完全相同的 `Frontier-Android-v0.1.6.apk` 和对应的 `.apk.sha256`。版本号取自清单。构建脚本只写入构建目录，发布时将带版本号的两个文件一起复制到项目根目录下的 `release/`。
- `--test` 在构建或校验前执行本机回环测试。覆盖版本不符、名片隐私、房间码、准备、断线重连、临时进度、原桌再来与散桌。真实 Java 访客可以连接仅监听回环地址的桌面 Node 房主。安卓端房主测试使用 JVM、局域网 HTTP 访客和实际规则脚本，跑完基础、企业和《感染者》三桌八回合对局。测试以 Node.js 隔离上下文代替 Android WebView。
- `--check` 可选跟一个 APK 路径。它不会重新签名，会检查 v2 / v3 签名、应用标识、最低和目标版本、资源对齐、DEX 头、资产文件列表、内容及原生源码指纹。若旁边有 `.apk.sha256`，也会验证文件摘要。该命令会输出签名证书指纹，供对照。
- `--upgrade-from release/Frontier-Android-v0.1.5.apk` 可用于已有旧包时的构建或校验。它检查两个 APK 的 v2 / v3 签名、证书、包名以及版本代码递增，旧包路径可自行指定。
- 默认测试签名存储在 `%LOCALAPPDATA%\FrontierLocal\Android` 下。请妥善保管 `test.p12` 和 `test.pass`，避免随安装包发布或提交到仓库。再次构建时沿用同一套签名，才能直接覆盖安装并保留应用数据。可用 `--keys` 指定仓库以外的目录。

## 运行方式和验证范围

`FrontierActivity` 使用两个独立 WebView。界面从 APK 加载 `game/web-files.json` 中的签名资源，加入远端时也沿用这套界面。规则 WebView 关闭网络，执行与 PC 共用的规则和会话逻辑。

本机界面沿用 v0.1.0 的虚拟来源 `http://127.0.0.1:原端口/`，继续读取同一来源下的档案。WebView 拦截并直接提供内置资源，不探测或绑定回环端口。本机首页在 `lan.js` 运行前加载 APK 私有的 `local-api.js`，使用只交给顶层本机页面的 `WebMessagePort`。页面跳转时撤销通道。两个 WebView 均未使用 `JavascriptInterface`。

安装版访客始终停留在本机来源。`lanRequest` 只向经验证的私有或链路本地 IPv4 地址和指定端口提交 `POST /api`，不跟随重定向、不传递房主权限。访客不会加载对方的脚本。更新检查使用固定的 HTTPS 端点。访客请求与更新在单独的线程池执行，房主和单机流程不等待互联网连接。

`Room` 串行处理请求。本机私有消息和远端 HTTP 请求体上限均为 16 KiB。私有规则 WebView 分块读写本机存档。传输中断、开放局域网或写盘失败时会恢复本次操作前的状态。主动开放大厅时才绑定内网地址并启动 UDP 发现，开局后会关闭 UDP 发现并清除邀请链接。只有已存在原玩家席位时，主机才保留 TCP 连接供这些玩家继续游戏。散桌、关闭联机、挂起房间或开局时没有真人访客都会释放监听。LAN 端口冲突时使用独立记录的备用端口，不会切换单机档案。

单机档案和进度由本机 WebView 保存，局域网房主存档写入应用私有的 `no_backup/room-v1.json`，使用 `AtomicFile` 替换。解析失败的存档会在私有目录保留副本。访客凭据按本地档案、房主地址和房间隔离。

彩色启动图标在构建时直接复用 `game/assets/bird.png`。构建脚本会逐字节比对安装包内的图标和原图。Android 13 及以上另有适用于系统主题的单色图标。

二维码使用 Kazuhiko Arase 的 QR Code Generator for JavaScript。APK 在 `assets/private/LICENSE-qrcode.txt` 随附[完整 MIT 许可](../vendor/qrcode-LICENSE.txt)。构建和校验时会逐字节核对该文件，它不占用联机页面的公开资源路径。

本版自动验证限于本机回环、存档恢复及安装包检查。没有连接真实局域网、模拟器或手机，手机安装与实际跨设备体验尚未实测。

构建和协议可参阅 [AAPT2](https://developer.android.com/tools/aapt2)、[D8](https://developer.android.com/tools/d8)、[Android 局域网权限变化](https://developer.android.com/privacy-and-security/local-network-permission) 以及 [房间接口](../host/API.md)。
