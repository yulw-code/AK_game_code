// Board readings, supplied player aids and an original trial deck. See NOTES.md.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FrontierData = factory();
})(globalThis, function () {
  "use strict";
  const names = {cash:"金券", rock:"源岩", ore:"源石", iron:"异铁", pure:"至纯源石", score:"分"};
  const roles = [
    ["liskarm", "雷蛇","安保协议", "放置 2 个影响力，收尾时移除自己的 1 个影响力。",
      "控制阵地", "支付 3 金券，替换 1 个影响力。对方城市脚下只能移除。"],
    ["elysium", "极境", "后勤调度", "从数量最少的普通资源中选一种，获得 4 个。",
      "导航通讯", "支付 3 源石，移至有自己影响力的相邻资源点。"],
    ["texas", "德克萨斯","特别递送","获得 12 金券，选一张供应区设施放到牌堆底并补牌。",
      "叙拉古人","支付 3 金券，移除 1 个影响力，再移动两次自己的影响力。"],
    ["cannot", "坎诺特", "贸易渠道","任意出售源岩、源石、异铁、至纯源石，每个分别得 3、3、4、15 金券。",
      "征收物资","选一种普通资源，所有人以每个 2 金券卖光该资源。你得 1 分。"],
    ["tin", "锡人","建立威信","获得 1 分，可依次支付 12、15 金券，各获得 1 至纯源石。",
      "深谋远虑","收回弃牌区的所有角色牌。每收回一张可获得 5 金券或移动 1 个影响力。"]
  ].map(([id,name,strategyName,strategy,tacticName,tactic]) => ({id,name,strategyName,strategy,tacticName,tactic}));
  // The two additional starting cards stay outside the five-card base set.
  const enterpriseRoles = [
    {id:"mountain",name:"山",strategyName:"开辟商路",
      strategy:"将一条航道改为公路，移除其上所有影响力。失去影响力的玩家各得 1 分，你另得 1 分。",
      tacticName:"商业网络",tactic:"支付 2 金券，提升一家企业的合作等级，再触发该企业的一项已解锁特效。"},
    {id:"mlynar",name:"玛恩纳",strategyName:"公事公办",
      strategy:"所有玩家提升同一家企业的合作等级。你再选择一家企业，触发一项已解锁特效。",
      tacticName:"游说赞助",tactic:"提升一家企业的合作等级，获得源岩、源石、异铁各 1 个。"}
  ];
  const tables = {
    2: {cash:[10,18], redFrom:6},
    3: {cash:[10,12,18], redFrom:5},
    4: {cash:[10,12,14,18], redFrom:4}
  };
  const four = {
    points: {
      "G-03": [14, 7],
      "G-02": [44, 8],
      "G-01": [72, 6],
      "G-04": [27, 23],
      "A-01": [84, 21],
      "A-02": [83, 45],
      "A-03": [66, 49],
      "B-01": [92, 67],
      "B-02": [77, 78],
      "B-03": [62, 70],
      "C-01": [79, 94],
      "C-02": [39, 89],
      "C-03": [10, 84],
      "D-01": [64, 30],
      "D-02": [46, 30],
      "D-03": [50, 51],
      "E-01": [52, 79],
      "E-02": [31, 72],
      "E-03": [17, 62],
      "F-01": [30, 39],
      "F-02": [35, 55],
      "F-03": [14, 42]
    },
    routes: [
      ["A1", [84, 33], "A-01 A-02"],
      ["A2", [70, 60], "A-02 A-03 B-03"],
      ["B1", [78, 62], "A-02 B-02"],
      ["B2", [91, 86], "B-01 B-02 C-01"],
      ["C1", [24, 87], "C-02 C-03"],
      ["C2", [63, 86], "B-02 B-03 C-01 C-02"],
      ["D1", [56, 40], "A-03 D-01 D-02 D-03"],
      ["D2", [41, 45], "D-02 D-03 F-02"],
      ["E1", [21, 74], "C-03 E-02 E-03"],
      ["E2", [42, 68], "E-01 E-02 F-02"],
      ["F1", [38, 33], "D-02 F-01"],
      ["F2", [31, 47], "F-01 F-02"],
      ["F3", [20, 32], "G-04 F-01 F-03"],
      ["G1", [29, 5], "G-02 G-03"],
      ["G2", [16, 19], "G-03 G-04"],
      ["R1", [65, 18], "G-01 G-02 D-01 A-01"],
      ["R2", [95, 32], "G-01 A-01 B-01"],
      ["R3", [89, 56], "A-02 B-01"],
      ["R4", [54, 62], "D-03 B-03 E-01"],
      ["R5", [26, 60], "E-03 F-02"],
      ["R6", [15, 52], "E-03 F-03"],
      ["R7", [4, 43], "C-03 G-03"]
    ],
    areas: {A:3,B:3,C:3,D:3,E:4,F:4,G:3,R:3}
  };
  // Separate three-player layout. Blocked parts of the photograph are provisional.
  const three = {
    points: {
      "A-01":[83,9], "A-02":[82,36], "A-03":[68,32],
      "B-01":[92,62], "B-02":[76,72], "B-03":[63,59],
      "C-01":[83,91], "C-02":[48,89], "C-03":[14,88],
      "D-01":[60,7], "D-02":[42,8], "D-03":[49,39],
      "E-01":[49,62], "E-02":[27,67], "E-03":[10,58],
      "F-01":[23,9], "F-02":[28,39], "F-03":[8,29]
    },
    routes: [
      ["A1",[83,21],"A-01 A-02"], ["A2",[72,48],"A-02 A-03 B-03"],
      ["B1",[79,55],"A-02 B-02"], ["B2",[91,80],"B-01 B-02 C-01"],
      ["C1",[31,90],"C-02 C-03"], ["C2",[64,80],"B-02 B-03 C-01 C-02"],
      ["D1",[54,21],"A-03 D-01 D-02 D-03"], ["D2",[39,30],"D-02 D-03 F-02"],
      ["E1",[18,73],"C-03 E-02 E-03"], ["E2",[33,55],"E-01 E-02 F-02"],
      ["F1",[32,7],"F-01 D-02"], ["F2",[25,24],"F-01 F-02"], ["F3",[14,17],"F-01 F-03"],
      ["R1",[72,7],"A-01 D-01"], ["R2",[95,28],"A-01 B-01"], ["R3",[89,47],"A-02 B-01"],
      ["R4",[54,51],"D-03 B-03 E-01"], ["R5",[34,78],"C-03 E-01"],
      ["R6",[49,75],"C-02 E-01"], ["R7",[12,45],"E-03 F-02 F-03"]
    ],
    areas: {A:3,B:3,C:3,D:3,E:4,F:4,R:3}
  };
  const green = new Set(["A-01","A-02","B-01","B-02","C-01","G-01"]);
  const red = new Set(["E-02","E-03","F-01","F-02","F-03","G-04"]);
  function board(n) {
    const b = n === 4 ? four : three;
    const points = Object.entries(b.points).map(([id,xy]) => ({
      id, xy:xy.slice(), area:id[0], color:green.has(id) ? "green" : red.has(id) ? "red" : "yellow",
      marks:[], slots:2, city:null, resource:null, amount:0
    }));
    const routes = b.routes.map(([id,xy,text]) => {
      const points = text.split(" ");
      return {id, xy:xy.slice(), area:id[0], marks:[], slots:points.length > 2 ? 2 : 1, points};
    });
    return {points, routes, awards:{...b.areas}};
  }

  const styles = [
    ["relay","物资中继站",2,["XY"],"宣告时获得源岩、源石、异铁各 1 个。",0],
    ["military","军工化区域",2,["ZR"],"你每宣告过一次这个样式，就能放置 1 个影响力，最多 3 个。",1],
    ["support","动员配套体系",3,["YYR"],"替换 1 个影响力。",1],
    ["drive","复合动力系统",3,["Y.","RY"],"支付 1 源石及合计 3 个源岩或异铁。移动城市，在经过的航道增加 1 个影响力。",1],
    ["industry","源石工业中枢",6,["B..","RB.","YYR"],"支付 6 金券，获得 2 次额外主要行动。本轮不能使用角色牌。",1],
    ["transit","高效移动管理体系",7,["Y..","RY.","BBR"],"支付 3 源石，连续移动城市两次。本轮不能使用角色牌。",1]
  ].map(([id,name,points,pattern,detail,special],i) => ({id,name,points,level:i>=4?2:1,pattern,detail,special:!!special}));

  function facility(id,name,color,points,cost,price,detail,unique=false,effect="",gain=null) {
    return {id,name,color,points,cost:{cash:0,rock:0,ore:0,iron:0,pure:0,...cost},
      price,detail,unique,used:false,effect,gain};
  }
  const tower = () => facility("core","核心指挥塔","wild",0,{},null,"多彩设施，组成样式时可以作为任意一种颜色。",true);
  const extension = n => facility("extension-"+n,"延伸枢纽","blue",-1,{},null,"通过物流枢纽建设，可参与城市样式。");
  // Supplied photo 12, the manual P02/P07/P09, player guides and FAQ Vol.2.
  // Counts are trial values. The same design can have multiple copies.
  const designs = [
    [2, "pit", "开采电铲","yellow",0,{ore:2,iron:1},10,"任意获得合计 5 个普通资源。",false,"mine"],
    [2, "office", "联邦理事处","wild",0,{rock:4,ore:2},17,"下回合获得先手。同回合只有最后建成的生效。",true,"lead"],
    [2, "motor", "高性能动力系统","yellow",0,{ore:4,iron:2},20,"免费移动城市，并在经过的航道放置 1 个影响力。",false,"motor"],
    [2, "hub", "物流枢纽","blue",2,{pure:1,cash:2},24,"可以额外建设一个延伸枢纽。",true,"extend"],
    [2, "aux", "附属能源设施","wild",1,{rock:2,ore:2,iron:3},23,"结算 1 个十字相邻非多彩设施的入场效果。",true,"copy"],
    [2, "smelter", "异铁冶炼厂","red",1,{rock:2,ore:2,iron:1},15,"获得 4 异铁。",false,"gain",{iron:4}],
    [2, "refinery", "源石精炼厂","blue",0,{rock:1,ore:1,iron:1},10,"获得 6 源石。",false,"gain",{ore:6}],
    [2, "escort", "护航调度中心","red",0,{rock:2,ore:2,iron:2},18,"连续放置 2 个影响力。",false,"escort"],
    [1, "camp", "简陋工程营","wild",-1,{rock:2,ore:1},8,"可立即追加一次建设，照常支付设施费用。",true,"construct"],
    [3, "works", "城邦工业区","yellow",2,{rock:4,ore:3,cash:2},24,"每有一种非多彩设施颜色，少付 1 源岩。",false,"discount"],
    [2, "administration", "城邦行政区","wild",3,{rock:3,ore:3,iron:3},30,"多彩设施，组成样式时可作为任意一种颜色。",true],
    [2, "mercenary", "佣兵指挥部","red",1,{rock:2,iron:2,cash:4},18,"替换任意玩家的 1 个影响力，或放置 1 个自己的影响力。",false,"mercenary"],
    // Original designs fill out the trial economy.
    [2, "shed", "前哨工坊","red",1,{rock:2},7,"获得 1 异铁。",false,"gain",{iron:1}],
    [2, "signal", "信号台","blue",1,{iron:1,cash:2},6,"放置 1 个影响力。",false,"radio"],
    [2, "yard", "砂岩料场","yellow",1,{ore:1,iron:1},8,"获得 3 源岩。",false,"gain",{rock:3}],
    [1, "trade", "浮动集市","blue",1,{rock:2,iron:1},10,"获得 6 金券。",false,"gain",{cash:6}],
    [2, "kiln", "远征窑炉","red",2,{rock:1,ore:2},12,"获得 1 源岩和 1 源石。",false,"gain",{rock:1,ore:1}],
    [2, "turbine", "风轮阵列","yellow",2,{iron:2,rock:1},13,"获得 3 源石。",false,"gain",{ore:3}],
    [2, "foundry", "轨道铸造所","red",4,{rock:3,ore:3,iron:2},25,"高分制造设施。"],
    [2, "station", "荒原换乘站","blue",3,{ore:2,iron:2,cash:2},18,"可以移动一次自己的影响力。",false,"shift"],
    [1, "vault", "晶体实验室","yellow",2,{rock:2,iron:2,ore:2},20,"获得 1 至纯源石。",false,"gain",{pure:1}],
    [1, "workshop", "维修走廊","red",1,{iron:1,ore:1},8,"获得 3 金券。",false,"gain",{cash:3}]
  ];
  function facilities() {
    const deck = [];
    for (const [copies,code,...args] of designs) {
      for (let i=1; i<=copies; i++) deck.push(facility(code+"-"+i,...args));
    }
    return deck;
  }

  // Seven encounters match the base-game faces in reference/event-index.json.
  // A missing source id denotes an original trial card. No enterprise options.
  const encounters = {
    green:[
      ["富饶岩层","rock",{rock:4},{ore:3},{sourceId:"rich-rock"}],
      ["开路先锋","ore",{iron:3},{rock:2,cash:4}],
      ["清理虫巢","iron",{cash:7},{ore:3},{sourceId:"nest"}],
      ["砂砾与钢轨","rock",{ore:4},{iron:2,cash:3}],
      ["邮车进站","ore",{cash:7,rock:1},{iron:1,rock:3}],
      ["换班时刻","iron",{ore:2,rock:1,iron:1},{cash:8},{fourOnly:true}]
    ],
    yellow:[
      ["大型源岩场","rock",{rock:5},{cash:4,score:1},{sourceId:"rock-field"}],
      ["风险任务","ore",{iron:3},{ore:4},{sourceId:"risk"}],
      ["巡回医疗站","ore",{rock:4},{score:2}],
      ["报社委托","ore",{score:1,iron:1},{cash:10}],
      ["洞穴和遗迹","rock",{rock:5},{cash:10},{sourceId:"cave"}],
      ["驿站重开","ore",{cash:6,rock:1},{score:1,iron:1}],
      ["失散的车队","iron",{ore:3},{score:1,cash:3}],
      ["拆解旧轨","rock",{iron:3},{score:2}],
      ["敌对生态圈","iron",{iron:3},{rock:2,score:1},{sourceId:"ecosystem",fourOnly:true}],
      ["旧港码头","ore",{score:2},{iron:2,cash:3},{fourOnly:true}]
    ],
    red:[
      ["沉积盆地","rock",{score:2,cash:4},{ore:4,iron:2}],
      ["航标失联","pure",{score:2},{cash:12}],
      ["黑色断层","pure",{ore:4},{score:1,iron:2}],
      ["采集平台残骸","iron",{rock:4,ore:3},{iron:4,cash:5},{sourceId:"platform"}],
      ["流沙之眼","rock",{score:3},{cash:9,iron:2}],
      ["极光走廊","pure",{score:2,rock:1},{iron:2,ore:3},{fourOnly:true}]
    ]
  };
  function events(n) {
    const decks = {};
    for (const [color,rows] of Object.entries(encounters)) {
      decks[color]=[];
      for (const [name,resource,a,b,{sourceId=null,fourOnly=false}={}] of rows) {
        if (fourOnly && n!==4) continue;
        const amount=color==="red" && resource==="rock" ? 2 : 1;
        decks[color].push({name,color,resource,amount,rewards:[{...a},{...b}],sourceId,trial:!sourceId});
      }
    }
    return decks;
  }
  // Earlier saves carry their own deck and may lack provenance. Classify the
  // visible card by its actual contents without rewriting a saved reward.
  const printedEvents=Object.values(events(4)).flat().filter(card=>card.sourceId);
  function eventMeta(card) {
    const sameReward=(a,b)=>b && Object.keys(a).length===Object.keys(b).length &&
      Object.keys(a).every(key=>a[key]===b[key]);
    const match=printedEvents.find(x=>x.name===card.name && x.color===card.color &&
      x.resource===card.resource && x.amount===card.amount && x.rewards.length===card.rewards.length &&
      x.rewards.every((reward,i)=>sameReward(reward,card.rewards[i])));
    return {sourceId:match?match.sourceId:null,trial:!match};
  }
  return {names,tables,roles,enterpriseRoles,styles,board,facilities,events,eventMeta,tower,extension};
});
