# Windows x64 客户端 v0.1.6

本地压缩包为 `release/Frontier-Windows-x64-v0.1.6.zip`，校验文件与它在同一目录。完整解压后双击 `游城拓荒.exe`，请保留程序旁边的三个 DLL 和 `runtime`。运行环境为 Windows x64、.NET Framework 4.8 和 [Microsoft Edge WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)。无需安装 Node.js 或打开终端。

## 本地游戏和退出

- 从「单人游戏」选择对手难度和拓荒计划。与朋友同桌则进入「多人游戏」→「创建房间」。两种开局都可勾选同盒企业扩展和《感染者》试玩，后者自动启用企业扩展。
- [OfflineWindow.cs](./OfflineWindow.cs) 将 WebView2 内部地址 `https://frontier.invalid/index.html` 映射到发行目录的 `runtime/game`。加载界面、与电脑对战和记录进度均不启动 HTTP 服务。重复启动会唤起已有窗口。
- 在「拓荒者档案」可编辑称号、查看成绩和切换档案，每台设备最多 8 份。单机中断可从「继续对局」恢复，旧版槽位可从「中断与旧版对局」打开。教学与练习不计入生涯。
- 「退出游戏」→「保存并退出」保留未完成牌桌的中断进度。要结束本局可选「散桌并返回」或「解散房间」。结算或主动散桌后本局进度会清除。关闭窗口时释放 WebView2 和联机子进程。
- 「游戏设置」可手动「检查更新」或关闭「自动检查更新」。自动检查每次启动在主菜单至多查询一次 GitHub 正式发行信息。离线可正常游玩，下载与安装由玩家决定。

## 局域网与中断恢复

房主和访客都需使用同一发行版本，例如 Windows v0.1.6 和 Android v0.1.6。房主在创建时或等候室中开放局域网，朋友可在「多人游戏」刷新附近房间、输入六位房间码或使用房主显示的局域网地址。扫码会打开浏览器，浏览器档案与安装包分开。只在可信局域网中使用。

- [DesktopPipe.cs](./DesktopPipe.cs) 和 [desktop.cjs](./desktop.cjs) 按需启动随包 Node.js，房主指令使用私有标准输入输出管道。仅开放或恢复联机时启动访客监听。刷新附近房间会短暂使用 UDP 搜索。开始对局后停止公开发现，保留原玩家重连入口。
- Windows 访客在本机应用内通过 `lanRequest` 访问房主的局域网 API，界面和玩家资料仍来自本机。完整版本不一致或旧主机没有版本号时不能加入。无需连接公网联机服务。
- 掉线请使用原设备、档案和地址重连。房主中断后，用原档案选择「恢复房间」，需要原访客重连时选择「恢复联机」。结算后可「原桌再来一局」，访客重新准备。详细字段见[联机协议](../host/API.md)。

## 备份和升级

首次运行优先在程序旁边创建 `userdata`，无法创建时尝试 `%LOCALAPPDATA%\FrontierTable\desktop`。退出游戏后完整备份该目录。本机档案、成绩、设置和单人进度保存在 `WebView`，联机房主的中断恢复文件保存在 `host`。同一版式的升级请把原目录复制到新程序旁边。不要把已有存档、WebView 资料或凭据发给他人。

v0.1.0 使用独立的旧浏览器资料目录。如需迁移，先退出旧游戏并保留旧目录。可用 [migrate-legacy.py](./migrate-legacy.py) 在本项目内离线读取旧包专用的 Chrome 或 Edge 存档。该脚本只支持原本机来源 `127.0.0.1:37682`。请按实际使用过的客户端选 `Chrome` 或 `Edge`，先检查人数和回合。

```powershell
python -m venv tmp/frontier-legacy-env
$python = '.\tmp\frontier-legacy-env\Scripts\python.exe'
& $python -m pip install plyvel-ci==1.5.1
& $python -I -B -X utf8 game/windows/migrate-legacy.py --browser Chrome --dry-run
$dest = 'release/Frontier-Windows-x64-v0.1.6/userdata'
[void][IO.Directory]::CreateDirectory($dest)
& $python -I -B -X utf8 game/windows/migrate-legacy.py --browser Chrome --output "$dest/legacy-import.json"
```

脚本在临时副本中只读取昵称档案、偏好、桌型、难度和三个单机槽位，不读取普通浏览器或联机凭据。输出必须是新文件。下次启动时仅导入空缺的键，成功后将文件重命名为 `legacy-import.json.done`。迁移文件只留在本机。旧资料保留在原目录。

## 构建与验证

在项目根目录使用 PowerShell 7、.NET Framework 的 x64 C# 编译器和 Python 3。首次构建从 Node.js 官网和 NuGet 下载固定版本，校验 SHA-256 后缓存到 `%LOCALAPPDATA%\FrontierTable\build-cache`。缓存准备好后可加 `-Offline`。

```powershell
node --test --test-reporter=spec game/tests/desktop-ipc.test.cjs "game/tests/lan*.test.cjs"
pwsh -File game/windows/build.ps1 -VerifyOnly -WindowChecks
pwsh -File game/windows/build.ps1 -Offline -WindowChecks
python -X utf8 game/tests/verify_release.py --windows-only
```

正式构建输出到 `release/Frontier-Windows-x64-v0.1.6`、同名 ZIP 及 `.zip.sha256`。为保护已有存档，不覆盖已有发行目录。另一次构建可指定 `-Preview -Revision qa2` 输出到 `tmp/desktop-previews`。

- Node 测试使用临时目录和本机回环地址，覆盖端口释放、版本不匹配、重复请求重试、中断恢复、散桌清理和原桌再来。真实跨设备 Wi-Fi 与安卓实机仍待验证。
- 默认自检在构建目录和二次解压目录分别验证文件、私有管道、本机回环访客、完整结算和退出。兼容性测试中的回环 HTTP 服务只用于测试及浏览器开发。
- `-WindowChecks` 额外编译只用于测试的 [WindowCheck.cs](./WindowCheck.cs)，在临时解压目录里使用独立的测试资料。通过真实 WebView2 和前端处理函数验证保存退出、重开续局、从联机大厅返回、旧资料导入、逐席切换难度、企业开局、七选五断点恢复、独立练习、《感染者》逆序选企业家、八选五、首轮抉择和窗口进程释放。测试程序及资料均不进 ZIP。
- `verify_release.py` 检查 ZIP 的精确文件清单、随包资源与源码及解压目录的一致性和 SHA-256。
