# 游城拓荒 · 铸基者

**试玩版 v0.1.5**　[下载 Windows x64 压缩包](https://github.com/yulw-code/AK_game_code/releases/download/v0.1.5/Frontier-Windows-x64-v0.1.5.zip) · [下载安卓 APK](https://github.com/yulw-code/AK_game_code/releases/download/v0.1.5/Frontier-Android-v0.1.5.apk) · [发行说明与 SHA-256 校验文件](https://github.com/yulw-code/AK_game_code/releases/tag/v0.1.5)

- **Windows**　完整解压 ZIP，双击 **游城拓荒.exe**。需要 .NET Framework 4.8 和 Microsoft Edge WebView2 运行时。升级前请退出游戏并备份原目录中的 `userdata`。
- **Android**　在 Android 8.0 及以上设备安装测试签名 APK，横屏运行。更新同签名旧版时直接覆盖安装，保留应用数据。

## 版本下载

日常试玩推荐 [v0.1.5](https://github.com/yulw-code/AK_game_code/releases/tag/v0.1.5)。选择下表中的版本号可查看发行说明及 SHA-256 校验文件。联机请双方使用同一版本。

| 版本 | Windows x64 | Android | 主要内容 |
| --- | --- | --- | --- |
| [v0.1.0](https://github.com/yulw-code/AK_game_code/releases/tag/v0.1.0) | [ZIP](https://github.com/yulw-code/AK_game_code/releases/download/v0.1.0/Frontier-Windows-x64-v0.1.0.zip) | [APK](https://github.com/yulw-code/AK_game_code/releases/download/v0.1.0/Frontier-Android-v0.1.0.apk) | 基础版，Windows 使用浏览器窗口启动。 |
| [v0.1.1](https://github.com/yulw-code/AK_game_code/releases/tag/v0.1.1) | [ZIP](https://github.com/yulw-code/AK_game_code/releases/download/v0.1.1/Frontier-Windows-x64-v0.1.1.zip) | 未留存 | 加入本地角色创建、规则引导和对手行动演示。 |
| [v0.1.2](https://github.com/yulw-code/AK_game_code/releases/tag/v0.1.2) | [ZIP](https://github.com/yulw-code/AK_game_code/releases/download/v0.1.2/Frontier-Windows-x64-v0.1.2.zip) | 未留存 | Windows 单机改为本地独立窗口。 |
| [v0.1.3](https://github.com/yulw-code/AK_game_code/releases/tag/v0.1.3) | [ZIP](https://github.com/yulw-code/AK_game_code/releases/download/v0.1.3/Frontier-Windows-x64-v0.1.3.zip) | [APK](https://github.com/yulw-code/AK_game_code/releases/download/v0.1.3/Frontier-Android-v0.1.3.apk) | 支持同盒企业扩展、七选五、分级电脑与实操练习。 |
| [v0.1.4](https://github.com/yulw-code/AK_game_code/releases/tag/v0.1.4) | [ZIP](https://github.com/yulw-code/AK_game_code/releases/download/v0.1.4/Frontier-Windows-x64-v0.1.4.zip) | [APK](https://github.com/yulw-code/AK_game_code/releases/download/v0.1.4/Frontier-Android-v0.1.4.apk) | 开局可勾选扩展，联机大厅调整后需要重新准备。 |
| [v0.1.5](https://github.com/yulw-code/AK_game_code/releases/tag/v0.1.5) | [ZIP](https://github.com/yulw-code/AK_game_code/releases/download/v0.1.5/Frontier-Windows-x64-v0.1.5.zip) | [APK](https://github.com/yulw-code/AK_game_code/releases/download/v0.1.5/Frontier-Android-v0.1.5.apk) | 新增企业家、八选五和奇数回合抉择。 |

v0.1.0、v0.1.1、v0.1.3 和 v0.1.4 从原始发行包补档，标签中保留对应脚本和素材。需要构建原生客户端时，请使用 [v0.1.5 完整工程](https://github.com/yulw-code/AK_game_code/tree/v0.1.5)。v0.1.1 和 v0.1.2 仅留存了 Windows 版。

## 第一局怎么玩

首次创建本地角色后，可选「开始教学局」与一名入门电脑对战。也可以从首页点「单人开局」，在「拓荒计划」中选玩法，并为每名电脑分别选择入门、标准或困难。

| 拓荒计划 | 开局选牌 |
| --- | --- |
| 《铸基者》基础版 | 每人固定五张起手牌 |
| 同盒企业扩展 | 先选合作企业，入场后七选五 |
| 《感染者》试玩 | 自动启用企业扩展，逆序选企业家，入场后八选五。第 1、3、5、7 回合各做一次抉择 |

## 试玩要点

- **单机离线。** 启动、选角色、与电脑对战和退出都不需要本机 HTTP 服务。对局自动存档，可在首页继续。
- **查看对手操作。** 电脑行动时会分步显示落点和效果。「回看」可以重放最近一段，支持暂停、切换倍速和逐步查看。
- **每回合选牌。** 基础版每人拿到相同的五张起始角色牌，从当前手牌暗选一张。翻过的牌会暂时离开手牌，头像不限制选牌。
- **联机从大厅开始。** 在首页选择「局域网联机」，建房并主动开放后，朋友才能加入。开局后仅允许原玩家重连。单机存档独立保存。

两端联机请使用同一版本。已通过本机回环测试，安卓实机和跨设备 Wi-Fi 仍待验证。

[玩家指南和已知差异](./game/README.md) · [Windows 构建与测试](./game/windows/README.md) · [安卓构建与测试](./game/android/README.md) · [规则引擎](./game/core/API.md) · [素材说明](./game/ART.md) · [早期卡牌原型](./prototype/index.html)

本项目为非官方本地试玩，使用项目内提供的资料。部分设施、事件和地图连接仍待核对，游戏内以「试配」标注相关牌。《感染者》扩展的暂定处理见[试玩规则](./game/core/INFECTED.md)。
