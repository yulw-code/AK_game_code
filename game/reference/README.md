# 游城拓荒 · 原图索引

[originals.json](./originals.json) 按游戏 ID 定位插画和图标。这里只读项目内的实拍、官方长图、规则书和已有的 `game/assets/facility.png`。本目录的 13 张 PNG 均为原规则书页面的局部渲染，保留底色、样品字样和图中的批注。实拍与长图仍在原路径。

## 第一批接入

| 来源 ID | 画面 | 对应 ID |
| --- | --- | --- |
| `photo12` | 正向实拍，取牌面中央插画 | `pit` 开采电铲、`office` 联邦理事处、`motor` 高性能动力系统、`hub` 物流枢纽、`extension` 延伸枢纽、`aux` 附属能源设施 |
| [core-stack](./core-stack.png) | 规则书中并排的三张正向牌 | `works` 城邦工业区、`core` 核心指挥塔、`escort` 护航调度中心 |
| [facility](../assets/facility.png) | 先裁切再逆时针转 90° | `smelter` 异铁冶炼厂、`refinery` 源石精炼厂、`camp` 简陋工程营 |
| `photo11` | 基础城市样式的宣告条件与整牌 | `support`、`relay`、`military`、`drive`、`industry`、`transit` |

以上四张源图即可覆盖清单内的 12 种设施和 6 张基础样式。实拍存在透视，少数牌边缘超出画面，特别是高性能动力系统的上缘和第二排设施的下缘。默认取 `box`，分值、费用、效果建议使用界面文字。整牌参考用 `cardBox`。实拍框在牌内侧，可能略去边框和署名。每个样式的 `box` 只显示彩色方格。

- `camp-guide`、`works-guide` 是更大的正向备选图。两张官方长图解码为 RGBA 时分别约占 32 和 46 MiB，手机端建议按需加载。`escort-rotated` 为横置备选。
- `other-facility` 有载具仓库、城邦行政区、贸易街区、佣兵指挥部，供核对或日后扩充。`unmatched` 列出 10 个尚未匹配的试玩设计。例子是 `trade` 浮动集市，避免套用 `trade-district` 贸易街区的插画。
- [city-pieces](./city-pieces.png) 的 `city-blue/green/yellow/red` 为四个单独的平面城市标记，带浅色纸底。`city-models` 为四款立体模型合照，有遮挡。[marks](./marks.png) 和 [influence](./influence.png) 包含四色影响力，带原地图底色，适合小尺寸。红色城市竖置图见 `city-red-vertical`。
- 个人版图可用 [建设位](./build-grid.png) 里的 `build-slot` 或 `build-grid`，后者是三列两行局部。[左栏](./board-mat.png)、[资源计数器](./city-counter.png) 和 [终局结算](./tally.png) 供布局核对。计数器右侧带图注，四人结算表带圈注，不宜直接用于其他人数。
- [企业标志 1](./brands-1.png) 和 [企业标志 2](./brands-2.png) 共 8 个条目，均标记为 `expansion: "enterprise"`。基础局可跳过。

## 同盒企业扩展

实拍 11 的 `commerce`、`outpost`、`development`、`park`、`command`、`guard` 都有样式图案和整牌坐标。`partners` 对应[企业指南](../assets/partners.png)，其中的 `bureau` 为红色企业办事处。干员图来自[实拍 09](../assets/operators.jpg)。局内与图鉴分别使用 [kit.js](../kit.js) 和 [gallery.js](../gallery.js) 的插画、整牌坐标。

## 坐标与加载

`sources[id].path` 是项目根目录相对路径，`width` 和 `height` 是源文件的像素尺寸。每个 `sprites[id]` 带来源键 `source`、名称、`x,y,w,h` 和等价的 `box` 数组。坐标从未旋转原图的左上角量起，向右、向下为正。`rotate` 是裁切完再按顺时针旋转的角度，负数表示逆时针。`cardBox` 也以相同源图为基准。

设施实例去掉末尾的数字编号即可查表。v0.1.0 已在 [kit.js](../kit.js) 中记录运行时所用的坐标。以下为核对清单的独立示例，适用于已读入 `manifest` 且可访问 `crop` 的位置。两张实拍分别对应 `game/assets/facilities-12.jpg` 和 `game/assets/styles-11.jpg`。

```js
const files = {
  photo12: "facilities-12.jpg",
  photo11: "styles-11.jpg",
  facility: "facility.png",
  "core-stack": "../reference/core-stack.png"
}
function art(id, targetWidth) {
  const s = manifest.sprites[id.replace(/-\d+$/, "")]
  if (!s || !files[s.source]) return ""
  const src = manifest.sources[s.source]
  const turn = Math.abs(s.rotate) === 90
  const scale = targetWidth / (turn ? s.h : s.w)
  const w = s.w * scale, h = s.h * scale
  const inner = crop(files[s.source], src.width, src.height, s.box, "", s.name)
  return `<span style="position:relative;display:inline-block;overflow:hidden;width:${targetWidth}px;height:${turn ? w : h}px"><span class="art-inner" style="position:absolute;left:50%;top:50%;width:${w}px;height:${h}px;transform:translate(-50%,-50%) rotate(${s.rotate}deg)">${inner}</span></span>`
}
```

```css
.art-inner > .sprite { display: block; width: 100%; height: 100%; background-repeat: no-repeat; }
```

`crop` 默认添加 `assets/` 前缀。以 `@` 开头的文件名指向 `reference/`。两个平台均按 [web-files.json](../web-files.json) 复制运行时用到的文件。离线页面直接使用脚本中的坐标，避免依赖本地跨文件请求。

## 牌面复核

| ID | 牌面可见内容 | 整理时发现的差异 |
| --- | --- | --- |
| `works` | 黄色、2 分、4 源岩 + 3 源石 + 2 金券，或 24 金券 | 当时的 `data.js` 为红色、3 分、23 金券。见 [左侧牌](./core-stack.png) 和 `works-guide`。 |
| `camp` | 多彩、−1 分、8 金券，建设图标上方有“唯一” | 当时的 `data.js` 中 `unique` 为 `false`。见 `camp-guide` 和 [左上牌](../assets/facility.png)。 |

v0.1.0 已据此修正城邦工业区的颜色、得分和费用，以及简陋工程营的唯一标记。城邦行政区和佣兵指挥部也已接入。新版牌表及同名数量的暂定项见[规则核对](../core/NOTES.md)。

## 来源与复验

清单中的 `pdf` 指向 [项目内规则书](../../shared/游城拓荒/02_规则书原文/游城拓荒铸基者-规则书20230803%28官网电子版%29.pdf)。各源文件均附字节数与 SHA-256。PNG 的 `export.page` 从 PDF 文件第 1 页起算，跨页排版时与印刷页码不同。`export.box` 是整页长边缩放到 `scaleTo` 后的页面区域。复现所用的 Poppler 参数如下。

```text
pdftoppm -png -f PAGE -l PAGE -singlefile -scale-to SCALE -x X -y Y -W W -H H PDF OUTPUT_PREFIX
```

生成清单时检查了 18 张源图、66 个主区域和 24 个整牌框的尺寸与边界，并与 `game/core/data.js` 的设施和样式 ID、中文名交叉核对。[素材说明](../ART.md)列出了实际采用的图像。[试玩记录](../README.md)说明了界面、回环联机和安卓包的验证范围。
