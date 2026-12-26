# 首版规则接口

HTML 先载入 `core/data.js`，再载入 `core/engine.js`。Node 直接 `require('./core/engine.js')`。API 为 `FrontierCore`，无异步、无 DOM、无网络。以下数组顺序稳定，所有席位、格子索引从 0 开始。除了特殊说明，未出现的可选字段一律视为不存在。

- `create({players,seed})` 创建状态。2 至 4 位 `{name,avatar,color,bot,difficulty}`，头像和颜色为整数，难度为 easy / normal / hard。0 号先手。seed 为 uint32。
- `view(state, seat)` 获取该席位可见的信息，服务器只发这个结果。
- `standings(visible)` 使用 `view` 的公开玩家资料与区块归属，按终局公式预估当前总分。返回的新数组按排名排列，不会修改对局或计算未执行的行动。结束前 `won` 只代表暂时领先。
- `act(state, seat, {id})` 按座位当前选项的 id 执行。返回新状态，失败抛出中文 Error，不污染旧状态。
- `advanceBots(state, observe)` 让电脑行动至等待真人或终局，返回状态。可选回调 `observe(step, view)` 仅用于本地回放，按步给出公开动作和席位 0 的视图。电脑暗选时不提供牌面。可在调用前临时改 `state.players[i].bot` 和 `difficulty`。全电脑可走完整局。
- `suggest(state, seat)` 仅供本机或服务端，返回当前推荐操作 `{id}` 或 null。
- `state` 可 JSON 往返，包含随机数状态、隐藏选择及牌序，严禁分发。常用字段有 `state.phase`、`state.round`、`state.players`。结束时 `phase === 'end'`。

## 每个玩家的视图

```js
{
  seat: 0, round: 1, rounds: 8, first: 0, actor: 0, cycle: 0, remaining: 0, redFrom: 6,
  phase: 'start', phaseLabel: '选择起点', step: 'start',
  prompt: '请选择绿色起点', hint: '...', // 随步骤变化
  // phase: start / bonus / prune / cover / action / collect / cleanup / end
  // actor 为当前决策者，-1 表示同时盖放或已结束。以 options 非空判断能动。
  // cycle 为当前行动轮 1 或 2，其他阶段为 0。remaining 为当前剩余主要行动次数。
  options: [{id:'...',kind:'start',label:'A-01',detail:'...',target:'A-01'}],
  players: [{
    seat:0, name:'', avatar:0, color:0, bot:false, difficulty:'normal',
    cash:10, rock:0, ore:0, iron:0, pure:0, score:0,
    city:'A-01', // 未放置时 null
    markers:29, // 剩余可部署标记
    handCount:5, covered:false, discard:[], // 公开弃牌为角色 id 数组
    grid:[null,null,null,null,null,null,null,facility,null,null,null,null],
    styles:[], usedStyles:[], // 已解锁与本回合已用样式 id 数组
    charges:{} // 已解锁的二级样式 id 到剩余次数的映射，例如 {industry:1}
  }],
  hand:['liskarm','elysium','texas','cannot','tin'], cover:null, // 仅自己的角色 id
  roles:[{id:'liskarm',name:'雷蛇',strategyName:'安保协议',strategy:'...',tacticName:'控制阵地',tactic:'...'}],
  points:[{id:'A-01',xy:[84,21],area:'A',color:'green',slots:2,marks:[0,1],
    city:null,resource:null,amount:0,open:true}],
  // color 为 green / yellow / red。xy 是百分比。marks 为席位编号数组，可重复。
  // resource 为 rock 源岩 / ore 源石 / iron 异铁 / pure 至纯源石，未探索时 null。
  routes:[{id:'A1',xy:[84,33],area:'A',points:['A-01','A-02'],slots:1,marks:[]}],
  areas:[{id:'A',points:3,totals:[0,0],winner:null}], // 独占第一时 winner 为席位
  supply:[facility], deckCount:35, building:null, // 待落子建筑为 facility
  // facility = {id,name,color,points,cost:{rock:2,ore:0,iron:0,pure:0,cash:0},
  //             price:10,detail,unique:false,used:false}
  // color 为 red / yellow / blue / wild。price 是改用纯金券的总价，null 表示没有替代价。
  // id 为牌实例的唯一字符串，used 表示已经组成过样式。
  styles:[{id:'relay',name:'物资中继站',points:2,level:1,pattern:['XY'],detail:'...',special:false}],
  // pattern 每行一个字符串， . 空、R 红、B 蓝、Y 黄、X 蓝或红、Z 蓝或黄。
  event:null, // 公开事件 {name,detail,target,color,resource,amount,trial,sourceId}
  // trial 为 true 时是试配事件，sourceId 为 null。否则 sourceId 对应 reference/event-index.json 的 events[].id。
  // 旧存档继续使用原牌序、奖励及点位产出，展示时按牌面数据判断是否与已核对事件一致。
  collection:null, // 采集者私有 {targets:[],routes:[],cost:0,gain:{rock,ore,iron,pure},payments:[{seat,cash,route,owners}],multi:[]}
  // 每条应付航道支付 2 金券。owners 空数组交银行。仅一名持有者时 seat 为收款人。
  // 多位持有者时 confirm 后另行选择收款人。未确定收款人或交银行时 seat 都为 -1。
  log:['...'], // 由旧至新，已带回合号/玩家名，最多 120 条
  results:null // 结束时为已排序 [{seat,rank,score,control,resources,total,cash,pure,won,areas:['A','B']}]
}
```

## 操作

每次只发 `{id: option.id}`。id 为当前状态内的不透明标识，状态变更后使用新 id。同时盖放期间，某位玩家先提交不会导致其他席位的 id 过期。所有选项均有 `kind,label,detail`。target 为点或航道 id。地图上的同一个目标可能同时匹配多个操作，如费用、路径和不同作用，先按 kind 再按 target 筛选。能多次执行的选择会有后续选项。切勿假定前端已成功，应等待新 view。

| kind | 用途 | 附加字段 |
|---|---|---|
| start | 选初始城市位置 | target |
| event | 选事件奖励 | target, reward 为资源增量 |
| prune | 双人移除供应 | card 为设施 id |
| cover | 盖牌 | card 为角色 id |
| deploy | 放置影响力，包括双人奖励 | target |
| shift | 调度，先选来源再选目标 | target |
| explore | 探索，预览路径和费用 | target, via 为航道 id 数组, cost 为金券数 |
| move | 移动城市 | target, route 为航道 id, via 为航道 id 数组 |
| build | 购买，每种支付方式单列 | card 为设施 id，payment 为实际支付资源对象 |
| place | 购买后放入空格 | cell 为 0 至 11 |
| style | 宣告城市样式 | style 为样式 id，cells 为参与的格子数组 |
| special | 执行样式的特殊行动 | style |
| reveal | 发动盖牌，先手可选择先后顺序 | card，order 字符串 S / T / ST / TS |
| select | 选择额外目标或数量，含角色结算 | 可选 target, card, cell, via, route, owner, key, count, cash, reward, payment, cost |
| collect | 切换待采集资源点 | target，selected 布尔 |
| confirm | 确认采集或其他选择 | |
| end | 结束本轮行动 | |
| back | 取消未提交的选择 | |
| skip | 放弃可选效果或提前停止多步操作 | |

大部分时间 `step === phase`，特殊步骤有 `event`、`place`、`shift`、`effect`。特殊步骤必须允许显示所有选项，包括通用 select、confirm、back、skip。简陋工程营追加建设时，effect 步骤包含 build、skip。购买拿牌补牌后已产生新信息，不能撤回。未结算的细节可以在客户端选中预览后再提交。

开发时可运行 `node --test game/tests/core.test.cjs`。数据来源和试制规则见 [NOTES.md](NOTES.md)。
