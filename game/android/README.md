# 游城拓荒 Android 测试版

v0.1.1 开发包位于 `game/android/build/Frontier-debug.apk`。若已发布，使用 `release/Frontier-Android-v0.1.1.apk` 和同目录的 `Frontier-Android-v0.1.1.apk.sha256` 核对下载文件。包名为 `cn.frontier.localtable`，最低 Android 8.0（API 26），目标 API 35。需要可用且较新的 Android 系统 WebView。手机横屏运行，单机和同一局域网游戏都不需要互联网。

从 v0.1.0 更新时，直接用同一签名的新版覆盖安装即可保留本地数据。请勿先卸载或清除应用数据。v0.1.1 沿用原包名和存档位置，版本代码从 1 升到 2。旧联机存档中的未使用邀请会被清除，原玩家已经取得的席位仍然保留。

## 试玩

- 首次打开时可编辑玩家昵称、头像和颜色。「单人开局」可以和电脑对战，单机进度保留最近三局。启动、单机和未开放的房间均不监听端口，包括本机回环地址。进入联机页面不会自动搜索，点击刷新才会短暂发送和接收 UDP 搜索报文。
- 在电脑或 Android 上选择「局域网联机」，创建房间，留出真人空位并开放局域网。另一台设备连接相同 Wi-Fi，在局域网页面搜索房间或输入房主展示的内网地址。电脑也可以直接用浏览器打开 Android 房主的地址。
- 只有准备大厅会出现在搜索结果里。单机局独立保存，联机局开始后不能再加入新玩家或把电脑席位交给其他人。掉线席位可以由电脑临时托管，原玩家回来后可取回自己的席位。
- 访客就座并准备后，由房主开局。对局中请保持房主应用在前台，避免系统休眠或回收进程。应用在前台保持屏幕常亮。安卓返回键先关闭浮层或返回游戏菜单，在主菜单连按两次可切到后台。
- 房主挂起后可从局域网页面恢复。默认只在本机继续。已开局且有原访客的存档，可在恢复时选择允许原玩家重连。开始恢复后若想更换方式，需先挂起，再从大厅选择。访客用原设备、原应用或浏览器和原房主地址重连。
- 建议使用互信的家庭网络。房间使用局域网明文 HTTP，默认 TCP 37682，发现服务使用 UDP 37683。以房间页面显示的实际端口为准。访客网络的客户端隔离、VPN 或系统防火墙可能影响互访。如果只禁用了广播，手填地址仍可能可用。
- Android 和桌面端应使用同一版本。应用内网页由安装包提供。卸载前请注意，玩家档案和存档只在设备本地保存。

## 在 Windows 构建

从项目根目录运行。需要 Python 3.10+、JDK 17+，执行测试还要有新版 Node.js（推荐 20+）。脚本自动查找 JDK，可用 `--jdk "路径"` 指定包含 `bin` 的 JDK 根目录。

```powershell
python game/android/build.py --test --candidate
python game/android/build.py --offline --check game/android/build/Frontier-Android-v0.1.1.apk
```

首次构建从 AOSP、Google Maven 和 Maven Central 下载固定版本的构建输入。URL 与 SHA-256 在 `build.py`，缓存目录为 `%TEMP%\ak-android-build-8a27\tools`。不需要安装 Gradle 或 Android Studio。下载验证通过后，加 `--offline` 即可离线构建。测试所用的 Maven JSON 库只用于桌面 JVM 验证，不放入 APK。

- 默认开发包为 `game/android/build/Frontier-debug.apk`。加 `--candidate` 后，同目录还会生成内容完全相同的 `Frontier-Android-v0.1.1.apk` 和对应的 `.apk.sha256`。版本号取自清单。构建脚本只写入构建目录，发布时将带版本号的两个文件一起复制到项目根目录下的 `release/`。
- `--test` 在构建或校验前测试本机虚拟地址、私有消息通道、访客回环 HTTP、返回键及实际规则引擎。测试会检查单机流程的监听次数为零，并用真实 `lan.js` 检查启动和打开大厅时不会发送网络请求。访客和 PC 端的 UDP 发现服务仅使用回环地址交换报文。主机重启后两名模拟玩家使用原凭据重连，按各自可见的操作完成八回合并核对结算。测试通过 Node.js 隔离上下文代替 Android WebView。
- `--check` 可选跟一个 APK 路径。它不会重新签名，会检查 v2 / v3 签名、应用标识、最低和目标版本、资源对齐、DEX 头、资产文件列表、内容及原生源码指纹。若旁边有 `.apk.sha256`，也会验证文件摘要。该命令会输出签名证书指纹，供对照。
- `--upgrade-from game/android/build/Frontier-Android-v0.1.0.apk` 可用于已有旧包时的构建或校验。它检查两个 APK 的 v2 / v3 签名、证书、包名以及版本代码递增，旧包路径可自行指定。
- 默认测试签名存储在 `%LOCALAPPDATA%\FrontierLocal\Android` 下。请妥善保管 `test.p12` 和 `test.pass`，避免随安装包发布或提交到仓库。再次构建时沿用同一套签名，才能直接覆盖安装并保留应用数据。可用 `--keys` 指定仓库以外的目录。

## 运行方式和验证范围

`FrontierActivity` 使用两个独立 WebView。界面从 APK 加载 `game/web-files.json` 中的签名资源，加入远端时也沿用这套界面。规则 WebView 关闭网络，执行与 PC 共用的规则和会话逻辑。

本机界面的虚拟地址沿用 v0.1.0 已保存的 `http://127.0.0.1:原端口/`，以便继续读取同一来源的档案和单机进度。WebView 拦截该地址的所有请求，直接提供内置资源，不探测或绑定回环端口。本机首页在 `lan.js` 运行前加载 APK 私有的 `local-api.js`，通过仅交给本机顶层页面的 `WebMessagePort` 发送房主请求。页面跳转时撤销通道，连接失败也不回退到 HTTP。远端页面只可对房主同源的 `/api` 发起 POST，所有 HTTP 请求均按访客处理。两个 WebView 均未使用 `JavascriptInterface`。

`Room` 串行处理请求。本机私有消息和远端 HTTP 请求体上限均为 16 KiB。私有规则 WebView 分块读写本机存档。传输中断、开放局域网或写盘失败时会恢复本次操作前的状态。主动开放大厅时才绑定内网地址并启动 UDP 发现，开局后会关闭 UDP 发现并清除邀请链接。只有已存在原玩家席位时，主机才保留 TCP 连接供这些玩家继续游戏。关闭联机、挂起房间或开局时没有真人访客都会释放监听。LAN 端口冲突时使用独立记录的备用端口，不会切换单机档案。

单机档案和进度由本机 WebView 保存，局域网房主存档写入应用私有的 `no_backup/room-v1.json`，使用 `AtomicFile` 替换。解析失败的存档会在私有目录保留副本。访客身份按主机来源和房间隔离。

彩色启动图标在构建时直接复用 `game/assets/bird.png`。构建脚本会逐字节比对安装包内的图标和原图。Android 13 及以上另有适用于系统主题的单色图标。

二维码使用 Kazuhiko Arase 的 QR Code Generator for JavaScript。APK 在 `assets/private/LICENSE-qrcode.txt` 随附[完整 MIT 许可](../vendor/qrcode-LICENSE.txt)。构建和校验时会逐字节核对该文件，它不占用联机页面的公开资源路径。

本版自动验证限于本机回环、存档恢复及安装包检查。没有连接真实局域网、模拟器或手机，手机安装与实际跨设备体验尚未实测。

构建和协议可参阅 [AAPT2](https://developer.android.com/tools/aapt2)、[D8](https://developer.android.com/tools/d8)、[Android 局域网权限变化](https://developer.android.com/privacy-and-security/local-network-permission) 以及 [房间接口](../host/API.md)。
