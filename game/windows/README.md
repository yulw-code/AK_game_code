# Windows x64 客户端 v0.1.5

本地压缩包为 `release/Frontier-Windows-x64-v0.1.5.zip`，校验文件与它在同一目录。完整解压后双击 `游城拓荒.exe`，请保留程序旁边的三个 DLL 和 `runtime`。运行环境为 Windows x64、.NET Framework 4.8 和 [Microsoft Edge WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)。无需安装 Node.js 或打开终端。

## 本地游戏和退出

- 「单人开局」和「创建房间」可在「拓荒计划」勾选企业扩展或《感染者》试玩。后者自动启用企业规则。大厅内房主确认修改后，访客需要重新准备。开局后计划随存档保存。
- [OfflineWindow.cs](./OfflineWindow.cs) 使用 WebView2 内部映射把 `https://frontier.invalid/index.html` 指向发行目录的 `runtime/game`。加载界面、与电脑对战和保存均不启动服务器。重复启动会唤起已有窗口。
- 在首页或对局菜单选择「退出游戏」→「保存并退出」。单机通过受本机页面来源限制的 WebView2 消息直接关窗。关闭窗口时释放 WebView2 和联机子进程。程序没有后台托盘常驻服务。
- 联机大厅按需启动随附的 Node.js 进程。房主指令走标准输入输出，见 [DesktopPipe.cs](./DesktopPipe.cs) 和 [desktop.cjs](./desktop.cjs)。新建房间默认不对外开放。只有主动开放或恢复联机时才启动访客监听。大厅点「刷新」时短暂使用 UDP 搜索。
- 联机房主退出前先请求保存。关闭或挂起房间会释放网络监听，已开局的对局只接受原有玩家凭据。详见[联机协议](../host/API.md)。

## 备份和升级

首次运行优先在程序旁边创建 `userdata`，无法创建时尝试 `%LOCALAPPDATA%\FrontierTable\desktop`。退出游戏后完整备份该目录。单机和设置保存在 `WebView`，联机保存在 `host`。同一版式的升级请把原目录复制到新程序旁边。不要把已有存档、WebView 资料或凭据发给他人。

v0.1.0 使用独立的旧浏览器资料目录。如需迁移，先退出旧游戏并保留旧目录。可用 [migrate-legacy.py](./migrate-legacy.py) 在本项目内离线读取旧包专用的 Chrome 或 Edge 存档。该脚本只支持原本机来源 `127.0.0.1:37682`。请按实际使用过的客户端选 `Chrome` 或 `Edge`，先检查人数和回合。

```powershell
python -m venv tmp/frontier-legacy-env
$python = '.\tmp\frontier-legacy-env\Scripts\python.exe'
& $python -m pip install plyvel-ci==1.5.1
& $python -I -B -X utf8 game/windows/migrate-legacy.py --browser Chrome --dry-run
$dest = 'release/Frontier-Windows-x64-v0.1.5/userdata'
[void][IO.Directory]::CreateDirectory($dest)
& $python -I -B -X utf8 game/windows/migrate-legacy.py --browser Chrome --output "$dest/legacy-import.json"
```

脚本在临时副本中只读取昵称档案、偏好、桌型、难度和三个单机槽位，不读取普通浏览器或联机凭据。输出必须是新文件。下次启动时仅导入空缺的键，成功后将文件重命名为 `legacy-import.json.done`。迁移文件只留在本机。旧资料保留在原目录。

## 构建与验证

在项目根目录使用 PowerShell 7、.NET Framework 的 x64 C# 编译器和 Python 3。首次构建从 Node.js 官网和 NuGet 下载固定版本，校验 SHA-256 后缓存到 `%LOCALAPPDATA%\FrontierTable\build-cache`。缓存准备好后可加 `-Offline`。

```powershell
pwsh -File game/windows/build.ps1 -VerifyOnly -WindowChecks
pwsh -File game/windows/build.ps1 -Offline -WindowChecks
python -X utf8 game/tests/verify_release.py --windows-only
```

正式构建输出到 `release/Frontier-Windows-x64-v0.1.5`、同名 ZIP 及 `.zip.sha256`。为保护已有存档，不覆盖已有发行目录。另一次构建可指定 `-Preview -Revision qa2` 输出到 `tmp/desktop-previews`。

- 默认自检在构建目录和二次解压目录分别验证文件、私有管道、本机回环访客、完整结算和退出。兼容性测试中的回环 HTTP 服务只用于测试及浏览器开发。
- `-WindowChecks` 额外编译只用于测试的 [WindowCheck.cs](./WindowCheck.cs)，在临时解压目录里使用独立的测试资料。通过真实 WebView2 和前端处理函数验证保存退出、重开续局、从联机大厅返回、旧资料导入、逐席切换难度、企业开局、七选五断点恢复、独立练习、《感染者》逆序选企业家、八选五、首轮抉择和窗口进程释放。测试程序及资料均不进 ZIP。
- `verify_release.py` 检查 ZIP 的精确文件清单、随包资源与源码及解压目录的一致性和 SHA-256。
