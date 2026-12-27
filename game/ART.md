# 图标、牌面与背景

在游戏首页点「玩法指南」→「原牌图鉴」。可查看 **15 张角色与干员、15 种设施、12 张城市样式和 2 张事件**。点牌面放大，选择「2×」后可拖动查看。图鉴右侧按游戏用语列出费用与效果，补充实拍中难辨的文字。

## 游戏内直接使用的原图

| 用途 | 来自哪里 | 接入方式 |
| --- | --- | --- |
| 首页 | 项目内的[主视觉](./assets/key.png)与[标题](./assets/logo.png) | 保留原图，另画可交互的菜单。 |
| 拓荒计划 · 感染者 | [官网主视觉 KV](../shared/游城拓荒/04_官方图片素材/宣传图/官网KV与官方宣传图/官网主视觉KV_感染者.png)、[官方标志](../shared/游城拓荒/04_官方图片素材/宣传图/官网KV与官方宣传图/官方LOGO_感染者.png) | [infected-key.png](./assets/infected-key.png) 和 [infected-logo.png](./assets/infected-logo.png) 用于选择页和开局。 |
| 扩展原牌 | [实拍索引](./reference/INFECTED-SOURCES.md)、[图片清单](./reference/infected-plates.json)、[规则书插图索引](./reference/infected.json) | 18 张实拍取自项目内压缩包，保持原图。16 幅人物、角色和企业插图取自随附的扩展规则书。设施插图由界面按像素位置显示，同名不同色的办事处共用正面可见的图。 |
| 角色牌和头像 | [实拍 08](../shared/游城拓荒/06_实拍参考/cv37222941_08.jpg) | 含 5 名基础角色、山和玛恩纳。角色插画、头像与图鉴各自选取对应范围。头像另有[起始玩家标记](./assets/bird.png)，也是两个平台的彩色应用图标。 |
| 企业扩展 · 干员 | [实拍 09](../shared/游城拓荒/06_实拍参考/cv37222941_09.jpg) | [operators.jpg](./assets/operators.jpg) 提供罗德岛八名干员的插画和图鉴牌面。 |
| 企业扩展 · 企业办事处 | [拓荒指南 · 企业刷分](../shared/游城拓荒/04_官方图片素材/规则书内页/官方公告长图/拓荒指南_企业刷分.png) | [partners.png](./assets/partners.png) 提供企业办事处的牌面。图鉴以红色办事处为例，黄色和蓝色同效果。 |
| 企业扩展 · 合作标识 | [企业标识一](./reference/brands-1.png)、[企业标识二](./reference/brands-2.png) | [企业面板](./enterprise.js) 从两张图中取用八家合作企业的标识。 |
| 设施 | [实拍 12](../shared/游城拓荒/06_实拍参考/cv37222941_12.jpg)、[规则书](../shared/游城拓荒/02_规则书原文/游城拓荒铸基者-规则书20230803%28官网电子版%29.pdf)与[拓荒指南](./assets/guide-1.jpg) | 除企业办事处外，图鉴另收录 12 种供应牌，以及核心指挥塔和延伸枢纽。局内在原插画旁单独排版费用、分数和文字。 |
| 城市样式、罗盘、加号 | [实拍 11](../shared/游城拓荒/06_实拍参考/cv37222941_11.jpg) | 样式图案与整牌使用两组坐标。基础版六张、企业扩展六张均可查阅。 |
| 事件 | [事件索引](./reference/EVENTS.md) | 有 7 张能核对牌名、产出和选择。其中「大型源岩场」「敌对生态圈」有完整正面可进图鉴。 |
| 资源与行动 | [资源](./assets/res.png)、[至纯源石](./assets/pure.png)、[金券](./assets/cash.png)、[分数](./assets/vp.png)、[地图产出](./assets/tokens.png)、[行动](./assets/action.png)、[探索](./assets/flag.png)、[城市样式](./assets/style.png) | 同一批原图用于费用、资源栏、行动选择和地图。 |
| 棋盘配件 | [城市标记](./reference/city-pieces.png)、[影响力](./reference/marks.png)、[建设位](./reference/build-grid.png)、[阶段标记](./reference/phase-icons.png) | 按原图范围取用。界面叠加座号与当前选择，便于识别。 |

原图索引包含可备选的区域，部分资料只供核对。[originals.json](./reference/originals.json) 记录来源、原始像素与裁切坐标，[索引说明](./reference/README.md)给出规则书局部的复现方法。运行时用 [kit.js](./kit.js) 中的固定坐标直接显示，无需联网。图鉴的整牌坐标见 [gallery.js](./gallery.js)。部分照片有透视、边缘缺失或原书批注，保留可见部分。转为横版或竖版时只旋转显示。

在项目根目录执行 `node --test game/tests/art-client.test.cjs`，可核对发布清单。测试会逐字节检查两张预告图、干员实拍和企业办事处指南是否与本地原件一致。

## 补充绘制的内容

- 设置、房间和结算界面使用 [cover.png](./assets/cover.png)。[terrain.png](./assets/terrain.png) 是地图底图。资源点、航道及棋子单独渲染。
- [sites.png](./assets/sites.png) 用于缺少牌面原图的试配设施。自拟设施和事件在局内标为「试配」。返回、设置、提示、复制地址等通用操作用独立矢量图标。
- 曾试画的头像与车辆图集没有打入发行包。游戏使用实拍头像及规则书里的配件。牌数、地图与效果的暂定项见[规则记录](./core/NOTES.md)。

## 下一批最有用的实物资料

| 资料 | 用途 |
| --- | --- |
| 撤走模型和公路指示物的三人面俯拍 | 双人也用这面。优先核实 5 个被挡住的点位与 R7、D1、C2 的走向、格数。 |
| 按颜色排列、右上角标记清楚的基础事件正面 | 核实缺少的 4 绿、6 黄、5 红，区分四人专用和企业扩展。另有 5 张已知效果的牌尚缺清晰整牌图。 |
| 41 张供应设施按同名分堆的正面和每堆数量 | 核对同名张数并按实际牌表替换 17 张试配牌。核心指挥塔 4 张、延伸枢纽 3 张另算。 |
| 「极境」和「高效移动管理体系」的完整正面 | 改善图鉴中受照片裁边影响的两处牌面。 |

## 补充图的生成记录

以下为本次 ImageGen 的生成提示词与原始输出文件名。前三项在游戏资源目录。最后两项仅保留制作记录。本机生成记录目录为 `generated_images/01a2b176-2cf9-7063-b2f3-8428b75cc8c7/`，游戏运行无需访问这个目录。前期界面草图另见[九张概念稿](../ui/frontier/PROMPTS.md)。

### [cover.png](./assets/cover.png)

原始输出 `exec-4053fcd6-2cd2-413a-b95e-bb8e3d413e52.png`

```text
Use case: environmental key art for our Chinese digital board game. Edit the supplied image into a clean FULL-BLEED 16:9 LANDSCAPE BACKGROUND ONLY, matching its cinematic hand-painted illustration. Preserve the brilliant orange sunbeams against steel blue clouds, the giant rust-orange tracked mobile industrial city with cranes and smoke crossing a dusty desert toward the viewer, the windblown trenchcoat scout viewing the desert from the distant foreground right and the silhouetted gantry with bundled cables hanging over the left edge. Replace the second figure with a tiny original human surveyor with a bob haircut in an ochre jacket with binoculars to their eyes, back turned. Preserve the light/dark composition: whole left third stays quite dark with steel scaffolding, girders and dusty space for a separate interface. Remove ALL UI, lettering, icons, boxes, rules, titles, buttons, the number insignia on the landship and watermark completely. Paint coherent continuous scenery behind them. No logos, text or symbols anywhere. Keep the landscape feeling monumental, beautifully detailed painterly golden-hour lighting, inviting sense of adventure. Premium illustration, borderless image to go behind live controls in a game.
```

### [terrain.png](./assets/terrain.png)

原始输出 `exec-a092564e-0135-49dc-8fe2-34b08b9fef1a.png`

```text
Use case: ground artwork, a clean top-down playable terrain texture for our own desert industrial strategy board game. Use the supplied design only to understand the terrain and palette. Generate a NEW 16:9 landscape illustration, full-bleed, perfectly orthographic straight down cartographic aerial view. The image contains ONLY unobstructed warm tawny sun-baked sandstone plateau. Absolutely no text, numbers, labels, HUD, buttons, bars, panels, nodes, icons, resource tiles, cards, pickup items, token vehicles, boundary lines, roads or paths. No people and no interface. Delicate premium hand-painted tabletop relief, lithographic hatching, dry erosion channels, ochre and umber strata. The playable center 75% is an open quiet buff sandy plain with delicate mottled terrain, softly weathered texture. The detail and contrast concentrate at the margins: rust red canyon escarpments along the far left, dark fractured mesas at top corners and bottom, tiny atmospheric abandoned industrial mine and an isolated steel mining derrick toward the far right edge for scale, a few clusters of small translucent rust crystals. Offset sunlight picks out ridges; breeze carries a little dust. No horizon or perspective. It should feel like an expensive illustrated printed game board, crisp and tactile, subtle paper grain. No lettering or game elements, empty ground only.
```

### [sites.png](./assets/sites.png)

原始输出 `exec-1bf6aa53-9678-4c66-b960-11a78b276e43.png`

```text
Art atlas for an industrial frontier board game. Landscape image, 3:2 ratio, exactly 3 columns times 3 rows of PAINTED SCENES with equal width and equal height. Each cell is its own small cinematic full-bleed landscape painting with a single clear bold industrial building or landscape. Edge against edge, no gutters, no borders, no words. Align the two horizontal divisions precisely at 1/3 and 2/3 of total height and two vertical ones at 1/3, 2/3 of total width. Hand-painted painterly realism with precise inked borders, grand scale, golden-hour soft light through airborne dust, lush detailed skies, vintage western desert industrial science-fiction. Different buildings with rich tonal color variations but consistent world and linework.
Row ONE: unmissable kiln and glowing red steel factory with tall smokestacks; dusty shaft mine with red-painted derrick; busy oil refinery in orange backlight with large steel pipes.
Row TWO: blue industrial logistics port with warehouses and cranes; dark blue massive communications towers on mesa, flags blowing, moody overcast sky; cold-blue dam with smoking power plant near mountains.
Row THREE: desert railway train in yellow livery approaching a welcoming train station, sunrise; lively frontier market town with awnings and lanterns in golden evening dust atmosphere; the imposing lonely citadel command building with signal antenna, draped ochre flags in twilight.
Nine separate richly colored artworks for use as a regular CSS game asset sprite. Fill all squares perfectly with sky and scene detail. Each cell should look like a beautiful trading card environment illustration with a distinct focal point even at a small size. No logos, NO type, NO frames, no visible grid, no caption or card layout.
```

### faces.png（未采用）

原始输出 `exec-85807f0f-ce07-42f8-ab6b-a78abc71fe5d.png`

```text
Create an art asset atlas for my local tabletop project, adapting only the characters present in my two supplied images. Reference 1 is my original tabletop photo; reference 2 is my concept art for the visual style. Output a flat sheet of 6 painted bust portraits in EXACTLY 3 columns and 2 rows all touching, overall landscape 3:2. Each cell is a PERFECT SQUARE of equal size, no gaps or borders whatsoever. Stand-alone portraits cut sharply at the thirds of the canvas width and half canvas height. Faces all centered in their own panel horizontally and at 40 percent height, with the whole head and hair and ears inside each square. A consistent exquisitely illustrated industrial frontier anime aesthetic with finely inked dark contours, realist faces, subtle poster-print paper patina, angular rim lighting against imposing but simple earthy abstract painterly skies. Each one has a different pose. From left to right in the TOP row: (1) the silver-gray haired adult woman with small black horns in the dark armored jacket and corner of a shield from image 1 top row third card, slate blue background. (2) the fair-haired young adult man with a red-black streak in windblown hair, white radio operator coat and hand near an earpiece from image 1 top right card, warm taupe sky. (3) the dark long-haired adult woman courier with wolf ears, black capelet, one black glove near neck, white sleeve and muted red sash from the photo bottom left, reddish ochre sky. BOTTOM row from left: (4) black metal-enclosed peddler with cylindrical welded faceplate helmet and flowing polished black cloak, the figure at bottom right of photo, powder-blue steel sky. (5) the chrome-faced android detective, tan fedora, raincoat and red tie, from center of photo bottom row, ochre sky. (6) an original desert convoy pilot, an adult woman with short wavy copper hair, green collar and vintage brass goggles perched up on her head, dark desert green sky. All faces are distinct. High fidelity, deeply atmospheric, layered character portrait painting, pulled back enough to see shoulder and chest. No writing, letters, insignia, badges with text, names, logos, watermarks, card UI, captions, frames or decorations. 3x2 perfectly regular full-bleed contact sheet for use as a CSS sprite.
```

### trucks.png（未采用）

原始输出 `exec-ed7d55e9-1e07-4e39-9922-1ad1f60727bc.png`

```text
Transparent-background video game sprite sheet for a board game. A precision 2 COLUMN by 3 ROW regular grid of SIX small exquisitely rendered SCI FI TRACKED MOBILE CITY miniatures, all the same size, chunky solid painted resin board game miniatures, isometric three-quarter view, facing lower left, sun from upper left, slight ambient occlusion between machine parts, bold dark outlines, big colorful painted surfaces, bright beveled edges. Each miniature is a chunky rectangular tracked industrial landship like a small mobile city with stepped bridge, viewing slits, two stubby smokestacks, antenna and big black caterpillar tracks, on no base. Each piece fits a landscape rectangle in the square overall image, equal margins left and right and above and below, centered inside its own sixth of the image. Keep a minimum of 8 percent clear transparent padding on all sides of each vehicle. No shadows cast on the ground, no text or numbers, no frame, no overlap. Each has one very vivid unique main team color. Upper left COBALT BLUE, upper right VERMILLION RED. Middle left SUNFLOWER YELLOW, middle right JADE GREEN. Lower left LAVENDER PURPLE, lower right bright CYAN TURQUOISE. The only pixels should be the six miniatures, all empty space fully transparent. Overall square aspect image, exactly TWO columns, THREE rows.
```
