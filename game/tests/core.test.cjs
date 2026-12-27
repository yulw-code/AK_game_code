"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const core = require("../core/engine.js");
const data = require("../core/data.js");

const copy = value => JSON.parse(JSON.stringify(value));
const roles = data.roles.map(x => x.id);
const difficulty = ["easy","normal","hard","normal"];
function game(n=3,seed=42,bot=false) {
  return core.create({
    seed,
    players:Array.from({length:n},(_,i)=>({name:"测试 "+i,avatar:i,color:i,difficulty:difficulty[i],bot}))
  });
}
const at = (s,id)=>s.points.concat(s.routes).find(x=>x.id===id);
const opts = (s,seat=s.actor)=>core.view(s,seat).options;
const by = (kind,where={})=>o=>o.kind===kind && Object.keys(where).every(k=>o[k]===where[k]);
function pick(s,kind,where={},seat=s.actor) {
  const v=core.view(s,seat);
  const o=v.options.find(by(kind,where));
  assert.ok(o,"需要 "+kind+" "+JSON.stringify(where)+"，当前 "+v.prompt+"，可选 "+v.options.map(x=>x.label).join(" / "));
  return o;
}
function take(s,kind,where={},seat=s.actor) {
  return core.act(s,seat,{id:pick(s,kind,where,seat).id});
}
function placeCities(n=3) {
  let s=game(n);
  for (const target of ["B-02","A-01","A-02","G-01"].slice(0,n)) {
    s=take(s,"start",{target});
    s=take(s,"event");
  }
  return s;
}
// Start via public actions. Normalize resources so individual tests are independent
// from the opening rewards and the order of the event decks.
function fixture(card="texas",n=3) {
  let s=placeCities(n);
  if (n===2) s=take(take(take(s,"skip"),"prune"),"prune");
  for (const p of s.players) s=take(s,"cover",{card},p.seat);
  for (const p of s.players) Object.assign(p,{rock:0,ore:0,iron:0,pure:0,cash:30,score:0});
  return s;
}
function discovered(s,id,resource="rock",amount=1,marks=[]) {
  Object.assign(at(s,id),{resource,amount,marks});
}
function startHarvest(s) {
  Object.assign(s,{remaining:0,cycle:2,actor:(s.first+s.players.length-1)%s.players.length});
  return take(s,"end");
}
function harvestAll(s) {
  while (s.phase==="collect") s=take(s,"confirm");
  return s;
}
function noHarvest(s) {
  while (s.phase==="collect") {
    for (const target of s.collection.targets) s=take(s,"collect",{target});
    s=take(s,"confirm");
  }
  return s;
}

test("带有表情符号的局域网昵称按字符计数，截断后不产生残缺字符",()=>{
  const name="🚂".repeat(19)+"甲";
  const s=core.create({seed:1,players:[{name},{name:"乙"+"🌍".repeat(32)}]});
  const v=core.view(s,0);
  assert.equal(v.players[0].name,name);
  assert.equal(v.players[1].name,"乙"+"🌍".repeat(23));
});

test("地图与牌堆的数量、编号及完整可达性",()=>{
  for (const n of [2,3,4]) {
    const s=game(n);
    assert.equal(s.points.length,n===4?22:18);
    assert.equal(Object.keys(s.awards).length,n===4?8:7);
    assert.equal(s.routes.length,n===4?22:20);
    assert.equal(new Set(s.points.concat(s.routes).map(x=>x.id)).size,s.points.length+s.routes.length);
    const reach=new Set([s.points[0].id]);
    for (let i=0;i<s.points.length;i++) {
      for (const r of s.routes) if (r.points.some(id=>reach.has(id))) for (const id of r.points) reach.add(id);
    }
    assert.deepEqual([...reach].sort(),s.points.map(x=>x.id).sort());
    const cards=s.deck.concat(s.supply);
    assert.equal(new Set(cards.map(c=>c.id)).size,41);
    assert.equal(s.supply.length,6);
    assert.equal(s.extensions.length,3);
    for (const p of s.players) {
      assert.deepEqual(p.hand,roles);
      assert.equal(p.grid.length,12);
      assert.equal(p.grid[7].id,"core");
      assert.equal(p.grid.filter(Boolean).length,1);
    }
    for (const [color,events] of Object.entries(s.events)) {
      assert.equal(events.length,s.points.filter(x=>x.color===color).length);
      for (const card of events) {
        assert.equal(card.rewards.length,2);
        assert.equal(card.color,color);
      }
    }
  }
  const large=game(4),small=game(3);
  assert.deepEqual(large.awards,{A:3,B:3,C:3,D:3,E:4,F:4,G:3,R:3});
  assert.deepEqual(at(large,"C2").points,["B-02","B-03","C-01","C-02"]);
  assert.equal(at(large,"C2").slots,2);
  assert.equal(at(large,"R6").slots,1);
  for (const c of ["C-02","C-03"]) {
    const connects=r=>r.points.includes("E-01")&&r.points.includes(c);
    assert.ok(small.routes.some(connects));
    assert.ok(!large.routes.some(connects));
  }
  assert.deepEqual(game(2).routes,small.routes);
});

test("顺序起点，三四人 B-01 奖励与双人后手补偿、逐次补供应",()=>{
  for (const n of [3,4]) {
    let s=take(game(n),"start",{target:"B-01"});
    const p=s.players[0];
    assert.deepEqual([p.rock,p.ore,p.iron],[2,2,2]);
    assert.equal(core.view(s,0).step,"event");
    assert.equal(core.view(s,1).event.target,"B-01");
    assert.equal(opts(s,1).length,0);
    s=take(s,"event");
    assert.equal(s.actor,1);
    assert.ok(!opts(s).some(by("start",{target:"B-01"})));
  }
  assert.ok(!opts(game(2)).some(by("start",{target:"B-01"})));
  let s=placeCities(2);
  assert.equal(s.phase,"bonus");
  const money=s.players.map(p=>p.cash);
  const after=take(s,"skip");
  assert.equal(core.view(after,1).players[1].markers,29);
  s=take(s,"deploy",{target:"F1"});
  assert.equal(s.phase,"prune");
  assert.equal(core.view(s,1).players[1].markers,28);
  assert.deepEqual(s.players.map((p,i)=>p.cash-money[i]),[10,18]);
  assert.deepEqual(s.players.map(p=>p.score),[0,3]);
  for (const actor of [0,1]) {
    assert.equal(s.actor,actor);
    const [gone,refill]=[s.supply[0].id,s.deck[0].id];
    s=take(s,"prune",{card:gone});
    assert.equal(s.supply.length,6);
    assert.equal(s.supply[0].id,refill);
    assert.ok(!s.deck.some(f=>f.id===gone));
  }
  assert.equal(s.phase,"cover");
  assert.equal(s.actor,-1);
  assert.equal(s.deck.length,33);
});

test("暗选时其他席位视图完全相同，选项跨席位稳定，过期和冒用指令不改状态",()=>{
  const s=placeCities();
  const tx=pick(s,"cover",{card:"texas"},1);
  const o=pick(s,"cover",{card:"tin"},0);
  const a=core.act(s,0,o);
  const b=take(s,"cover",{card:"elysium"},0);
  assert.deepEqual(core.view(a,1),core.view(b,1));
  assert.deepEqual(core.suggest(a,1),core.suggest(b,1));
  assert.equal(core.view(a,0).cover,"tin");
  assert.equal(core.view(a,0).hand.length,4);
  assert.equal(opts(a,0).length,0);
  assert.equal(core.suggest(a,0),null);
  const visible=core.view(a,1);
  for (const field of ["rng","deck","queue","events","extensions"]) assert.ok(!(field in visible));
  for (const p of visible.players) {
    assert.ok(!("hand" in p));
    assert.ok(!("cover" in p));
  }
  assert.ok(visible.options.every(x=>typeof x.id==="string" && !("run" in x)));
  visible.supply[0].points=999;
  visible.hand.length=0;
  assert.notDeepEqual(core.view(a,1),visible);
  assert.deepEqual(core.view(a,1),core.view(b,1));
  assert.throws(()=>core.act(s,1,o),/过期/);
  assert.throws(()=>core.act(a,0,o),/时机/);
  assert.throws(()=>core.act(a,1,{id:1}),/编号/);
  assert.throws(()=>core.act(a,1,{id:"__proto__"}),/过期/);
  assert.throws(()=>core.view(a,-1),/席位/);
  assert.throws(()=>core.create({players:[{}]}),/席位/);
  const frozen=copy(a);
  const c=core.act(a,1,tx);
  assert.deepEqual(a,frozen);
  const d=take(c,"cover",{},2);
  assert.equal(d.phase,"action");
  assert.equal(d.actor,0);
  const move=pick(d,"deploy");
  const e=core.act(d,0,move);
  assert.throws(()=>core.act(e,0,move),/过期/);
  assert.equal(d.remaining,1);
  assert.equal(e.remaining,0);
});

test("两轮按座次行动，先手能连续结算两种效果，保留盖牌回收所有弃牌",()=>{
  let s=fixture("tin");
  s.players[1].discard.push(s.players[1].hand.pop());
  const visits=[];
  while (s.phase==="action") {
    visits.push([s.cycle,s.actor]);
    assert.equal(s.remaining,1);
    assert.equal(opts(s).filter(by("reveal")).length,s.actor===0?4:2);
    assert.ok(!opts(s).some(by("end")));
    s=take(s,"deploy");
    assert.equal(s.remaining,0);
    assert.equal(opts(s).filter(by("reveal")).length,s.actor===0?4:2);
    s=take(s,"end");
  }
  assert.deepEqual(visits,[[1,0],[1,1],[1,2],[2,0],[2,1],[2,2]]);
  assert.equal(s.phase,"collect");
  s=harvestAll(s);
  assert.equal(s.round,2);
  assert.equal(s.first,1);
  for (const p of s.players) {
    assert.equal(p.hand.length,5);
    assert.deepEqual(p.discard,[]);
    assert.equal(p.cover,null);
  }
});

test("红区只限制点，按 4/5/6 回合开放。部署检查城市、探索与容量",()=>{
  for (const [n,threshold] of [[2,6],[3,5],[4,4]]) {
    const s=fixture("texas",n);
    assert.equal(s.redFrom,threshold);
    const before=opts(s);
    assert.ok(before.some(by("deploy",{target:"F3"})));
    assert.ok(before.some(by("deploy",{target:"B-02"})));
    assert.ok(!before.some(by("deploy",{target:"A-01"})));
    assert.ok(!before.some(by("deploy",{target:"C-02"})));
    assert.ok(!before.some(by("explore",{target:"F-02"})));
    s.round=threshold;
    assert.ok(opts(s).some(by("explore",{target:"F-02"})));
    at(s,"F3").marks=Array(at(s,"F3").slots).fill(1);
    assert.ok(!opts(s).some(by("deploy",{target:"F3"})));
  }
});

test("调度先选来源，可撤回或完成一次后停止，也允许第二次调度",()=>{
  let s=fixture();
  at(s,"A1").marks=[0];
  s=take(s,"shift",{target:"A1"});
  assert.equal(s.remaining,0);
  assert.ok(!opts(s).some(by("reveal")));
  assert.ok(!opts(s).some(by("shift",{target:"A1"})));
  const cancelled=take(s,"back");
  assert.equal(cancelled.remaining,1);
  assert.deepEqual(at(cancelled,"A1").marks,[0]);
  s=take(s,"shift",{target:"B1"});
  assert.deepEqual(at(s,"A1").marks,[]);
  assert.deepEqual(at(s,"B1").marks,[0]);
  assert.equal(take(s,"skip").remaining,0);
  s=take(s,"shift",{target:"B1"});
  s=take(s,"back");
  s=take(take(s,"shift",{target:"B1"}),"shift",{target:"C1"});
  assert.deepEqual(at(s,"C1").marks,[0]);
  assert.equal(s.queue.length,0);
  assert.equal(s.remaining,0);
});

test("探索按航道总费选路，收费给对方，奖励后放置自己的影响力",()=>{
  let s=fixture();
  at(s,"C2").marks=[1,2];
  const preview=pick(s,"explore",{target:"C-02"});
  assert.deepEqual(preview.via,["C2"]);
  assert.equal(preview.cost,2);
  s=core.act(s,0,preview);
  assert.equal(s.players[0].cash,28);
  assert.equal(at(s,"C-02").resource,null);
  assert.deepEqual(opts(s).map(o=>o.owner),[1,2]);
  s=take(s,"select",{owner:2});
  assert.equal(s.players[2].cash,32);
  assert.equal(s.players[1].cash,30);
  assert.ok(at(s,"C-02").resource);
  assert.deepEqual(at(s,"C-02").marks,[]);
  assert.equal(opts(s).length,2);
  assert.ok(!opts(s).some(by("reveal")));
  s=take(s,"event");
  assert.deepEqual(at(s,"C-02").marks,[0]);
  assert.equal(s.remaining,0);
  s=fixture();
  at(s,"C2").marks=[1,0];
  s.players[0].cash=0;
  assert.equal(pick(s,"explore",{target:"C-02"}).cost,0);
  assert.ok(!opts(s).some(by("explore",{target:"C-03"})));
  s=take(s,"explore",{target:"C-02"});
  assert.equal(core.view(s,0).step,"event");
  assert.equal(s.players[1].cash,30);
});

test("城市移动能选择平行航道，沿途清场，保留自己的影响力并在出发点补放",()=>{
  let s=fixture();
  s.players[0].ore=3;
  discovered(s,"C-01","pure",1,[0,2]);
  at(s,"C2").marks=[1,2];
  at(s,"B2").marks=[0,1];
  assert.deepEqual(opts(s).filter(by("move",{target:"C-01"})).map(x=>x.route),["B2","C2"]);
  s=take(s,"move",{target:"C-01",route:"B2"});
  assert.equal(s.players[0].city,"C-01");
  assert.equal(s.players[0].ore,0);
  assert.equal(s.players[0].cash,30);
  assert.deepEqual(at(s,"C2").marks,[1,2]);
  assert.deepEqual(at(s,"B2").marks,[0]);
  assert.deepEqual(at(s,"C-01").marks,[0]);
  assert.equal(at(s,"C-01").city,0);
  assert.equal(at(s,"B-02").city,null);
  assert.deepEqual(at(s,"B-02").marks,[0]);
  s=fixture();
  s.players[0].ore=3;
  s=take(s,"move",{target:"B-03"});
  assert.equal(core.view(s,0).step,"event");
  assert.equal(at(s,"B-03").city,0);
  assert.deepEqual(at(s,"B-02").marks,[]);
  s=take(s,"event");
  assert.deepEqual(at(s,"B-02").marks,[0]);
  assert.deepEqual(at(s,"B-03").marks,[]);
});

test("采集按共享航道一次计费。城市与影响力同点只获一次，付款不能透支",()=>{
  let s=fixture();
  discovered(s,"B-02","iron",1,[0]);
  discovered(s,"C-01","ore",1,[0,0]);
  discovered(s,"C-02","rock",2,[0]);
  discovered(s,"B-03","pure",1,[0]);
  at(s,"C2").marks=[1,2];
  s.players[0].cash=2;
  s=startHarvest(s);
  const bill=core.view(s,0).collection;
  assert.equal(core.view(s,1).collection,null);
  assert.equal(bill.cost,2);
  assert.deepEqual(bill.routes,["C2"]);
  assert.deepEqual(bill.payments,[{seat:-1,cash:2,route:"C2",owners:[1,2]}]);
  assert.deepEqual(bill.gain,{rock:2,ore:1,iron:1,pure:1});
  assert.equal(bill.targets.length,4);
  s=take(s,"confirm");
  assert.equal(s.players[0].cash,0);
  assert.equal(s.players[0].pure,0);
  assert.equal(core.view(s,0).collection,null);
  s=take(s,"select",{owner:1});
  assert.equal(s.actor,1);
  assert.equal(s.players[1].cash,32);
  const self=s.players[0];
  assert.deepEqual([self.rock,self.ore,self.iron,self.pure],[2,1,1,1]);

  s=fixture();
  discovered(s,"C-02","pure",1,[0]);
  s.players[0].cash=0;
  s=startHarvest(s);
  assert.deepEqual(s.collection.targets,["B-02"]);
  s=take(s,"collect",{target:"C-02"});
  assert.equal(s.collection.cost,2);
  assert.ok(!opts(s).some(by("confirm")));
  s=take(s,"collect",{target:"C-02"});
  s=take(s,"collect",{target:"B-02"});
  assert.equal(s.collection.targets.length,0);
  s=take(s,"confirm");
  assert.deepEqual([s.players[0].rock,s.players[0].ore,s.players[0].iron,s.players[0].pure],[0,0,0,0]);
});

test("免费航道允许绕行，途经点对手影响力不收费，采集走最省钱的共享路径",()=>{
  let s=fixture();
  at(s,"C2").marks=[1];
  at(s,"B2").marks=[0];
  at(s,"B1").marks=[0];
  at(s,"A2").marks=[0];
  discovered(s,"C-01","pure",1,[0]);
  discovered(s,"B-03","iron",1,[0]);
  discovered(s,"C-02","ore",1,[0]);
  at(s,"A-02").marks=[2];
  assert.equal(pick(s,"explore",{target:"A-03"}).cost,0);
  s=startHarvest(s);
  assert.equal(s.collection.cost,2);
  assert.equal(s.collection.payments[0].seat,1);
  s=take(s,"collect",{target:"C-02"});
  assert.equal(s.collection.cost,0);
  assert.deepEqual(s.collection.routes.sort(),["A2","B1","B2"]);
});

test("雷蛇连续放置与收尾债务，替换在对方城市脚下只移除",()=>{
  let s=fixture("liskarm");
  at(s,"A-02").marks=[2];
  s=take(s,"reveal",{order:"ST"});
  assert.equal(s.players[0].withdraw,1);
  s=take(take(s,"deploy",{target:"A1"}),"deploy",{target:"B1"});
  s=take(s,"select",{target:"A-02",owner:2});
  assert.deepEqual(at(s,"A-02").marks,[]);
  assert.equal(s.players[0].cash,27);
  assert.deepEqual(s.players[0].discard,["liskarm"]);
  assert.equal(s.remaining,1);
  assert.ok(!opts(s).some(by("reveal")));
  s=harvestAll(startHarvest(s));
  assert.equal(s.phase,"cleanup");
  assert.equal(s.actor,0);
  assert.deepEqual(opts(s).map(x=>x.target),["A1","B1"]);
  s=take(s,"select",{target:"B1"});
  assert.equal(s.round,2);
  assert.equal(s.players[0].withdraw,0);
  assert.deepEqual(at(s,"B1").marks,[]);
  assert.deepEqual(at(s,"A1").marks,[0]);
  s=fixture("liskarm");
  at(s,"B2").marks=[2,1];
  s=take(take(s,"reveal",{order:"T"}),"select",{target:"B2",owner:2});
  assert.deepEqual(at(s,"B2").marks,[1,0]);
});

test("极境在最少资源间选取，允许移至不同资源、有自己的影响力且相邻的点",()=>{
  let s=fixture("elysium");
  discovered(s,"B-02","rock");
  discovered(s,"C-01","iron",1,[0]);
  discovered(s,"C-03","ore",1,[0]);
  discovered(s,"B-03","rock");
  s.players[0].rock=2;
  s=take(s,"reveal",{order:"ST"});
  assert.deepEqual(opts(s).map(o=>o.reward),[{ore:4},{iron:4}]);
  s=take(s,"select");
  const moves=opts(s).filter(by("select"));
  assert.equal(moves.length,2);
  assert.ok(moves.every(o=>o.target==="C-01"));
  s=take(s,"select",{target:"C-01"});
  assert.equal(s.players[0].ore,1);
  assert.equal(s.players[0].city,"C-01");
  assert.deepEqual(at(s,"B-02").marks,[0]);
  assert.equal(s.remaining,1);
});

test("德克萨斯先补供应再计谋，计谋的两次调度按顺序生效",()=>{
  let s=fixture("texas");
  const old=s.supply[1].id,refill=s.deck[0].id;
  at(s,"B2").marks=[1];
  at(s,"A1").marks=[0];
  s=take(s,"reveal",{order:"ST"});
  assert.equal(s.players[0].cash,42);
  s=take(s,"select",{card:old});
  assert.equal(s.supply[1].id,refill);
  assert.equal(s.deck.at(-1).id,old);
  s=take(s,"select",{target:"B2"});
  assert.equal(s.players[0].cash,39);
  assert.deepEqual(at(s,"B2").marks,[]);
  s=take(take(s,"shift",{target:"A1"}),"shift",{target:"B1"});
  s=take(take(s,"shift",{target:"B1"}),"shift",{target:"C1"});
  assert.deepEqual(at(s,"C1").marks,[0]);
  assert.deepEqual(s.players[0].discard,["texas"]);
});

test("坎诺特多种货物出售与全桌征收按真实库存结算",()=>{
  let s=fixture("cannot");
  Object.assign(s.players[0],{iron:5,ore:2,pure:1});
  s.players[2].ore=4;
  s=take(s,"reveal",{order:"ST"});
  s=take(s,"select",{key:"iron",count:3});
  s=take(s,"select",{key:"pure",count:1});
  s=take(s,"confirm");
  s=take(s,"select",{key:"ore"});
  assert.deepEqual(s.players.map(p=>p.ore),[0,0,0]);
  assert.deepEqual(s.players.map(p=>p.cash),[61,30,38]);
  assert.equal(s.players[0].score,1);
  assert.equal(s.players[0].iron,2);
  assert.equal(s.players[0].pure,0);
});

test("锡人先回收后买资源，不计入锡人自身，盖牌前空手自动回手",()=>{
  let s=fixture("tin");
  const p=s.players[0];
  p.discard=p.hand.splice(0,2);
  p.cash=17;
  s=take(s,"reveal",{order:"TS"});
  assert.deepEqual(s.players[0].discard,[]);
  assert.equal(s.players[0].hand.length,4);
  assert.deepEqual(opts(s).map(x=>x.reward),[{cash:10},{cash:5}]);
  s=take(s,"select");
  assert.equal(s.players[0].score,1);
  s=take(s,"select",{cost:27});
  assert.equal(s.players[0].pure,2);
  assert.equal(s.players[0].cash,0);
  assert.deepEqual(s.players[0].discard,["tin"]);
  s.players[0].discard.push(...s.players[0].hand.splice(0));
  s=harvestAll(startHarvest(s));
  assert.equal(s.phase,"cover");
  assert.equal(s.players[0].hand.length,5);
  assert.equal(s.players[0].discard.length,0);
});

test("无可用目标的可选效果会自动跳过，不收款也不留下死锁",()=>{
  for (const [card,order] of [["liskarm","T"],["elysium","T"],["cannot","S"],["tin","S"]]) {
    const s=fixture(card);
    s.players[0].cash=0;
    const t=take(s,"reveal",{order});
    assert.deepEqual(t.players[0].discard,[card]);
    assert.equal(t.queue.length,0);
    assert.equal(t.players[0].cash,0);
    assert.equal(t.remaining,1);
    assert.ok(opts(t).some(by("deploy")));
  }
});

function putInSupply(s,id) {
  if (s.supply.some(f=>f.id===id)) return;
  const i=s.deck.findIndex(f=>f.id===id);
  assert.notEqual(i,-1);
  [s.supply[0],s.deck[i]]=[s.deck[i],s.supply[0]];
}
function facility(id) {
  return data.facilities().find(f=>f.id===id);
}
function pattern(s,rows) {
  const colors={B:"blue",Y:"yellow",R:"red",W:"wild"};
  const cells=rows.join("").split("").map((c,i)=>c==="."?null:{...data.tower(),id:"cell-"+i,color:colors[c]});
  while (cells.length<12) cells.push(null);
  s.players[0].grid=cells;
}
test("建设按两套价格选付，补牌后摆放，再选开采电铲的 21 种资源组合",()=>{
  let s=fixture();
  const id="pit-1";
  putInSupply(s,id);
  const refill=s.deck[0].id;
  Object.assign(s.players[0],{ore:2,iron:1});
  const offers=opts(s).filter(by("build",{card:id}));
  assert.equal(offers.length,2);
  assert.deepEqual(offers.map(x=>x.payment.cash),[0,10]);
  const cash=core.act(s,0,offers[1]);
  assert.equal(cash.players[0].cash,20);
  assert.equal(cash.players[0].ore,2);
  s=core.act(s,0,offers[0]);
  assert.deepEqual([s.players[0].cash,s.players[0].ore,s.players[0].iron],[30,0,0]);
  assert.ok(s.supply.some(f=>f.id===refill));
  assert.equal(core.view(s,0).building.id,id);
  assert.equal(opts(s).length,11);
  assert.ok(opts(s).every(x=>x.kind==="place" && x.cell!==7));
  const resumed=take(copy(s),"place",{cell:6});
  s=take(s,"place",{cell:6});
  assert.deepEqual(resumed,s);
  assert.equal(opts(s).length,21);
  assert.ok(opts(s).every(x=>Object.values(x.reward).reduce((a,b)=>a+b,0)===5));
  s=take(s,"select");
  assert.equal(s.players[0].iron,5);
  assert.equal(s.players[0].grid[6].id,id);
  assert.equal(s.remaining,0);
  assert.ok(opts(s).some(by("style",{style:"relay"})));
});

test("工业区折扣按已有普通颜色去重，物流枢纽可额外建造，唯一设施不能重复",()=>{
  let s=fixture();
  putInSupply(s,"works-1");
  const p=s.players[0];
  p.grid[0]=facility("shed-1");
  p.grid[1]=facility("shed-2");
  p.grid[2]=facility("yard-1");
  Object.assign(p,{rock:2,ore:3,cash:2});
  assert.equal(pick(s,"build",{card:"works-1"}).payment.rock,2);
  s=take(take(s,"build",{card:"works-1"}),"place",{cell:3});
  assert.equal(s.players[0].score,2);
  assert.equal(s.players[0].grid[3].color,"yellow");
  assert.deepEqual([s.players[0].rock,s.players[0].ore,s.players[0].cash],[0,0,0]);

  s=fixture();
  putInSupply(s,"hub-1");
  s=take(take(s,"build",{card:"hub-1"}),"place",{cell:0});
  assert.equal(s.players[0].score,2);
  assert.equal(take(s,"skip").extensions.length,3);
  s=take(take(s,"select"),"place",{cell:1});
  assert.equal(s.players[0].grid[1].color,"blue");
  assert.equal(s.extensions.length,2);
  assert.equal(s.players[0].score,1);
  putInSupply(s,"hub-2");
  s.remaining=1;
  s.players[0].cash=40;
  assert.ok(!opts(s).some(by("build",{card:"hub-2"})));
});

test("按牌面核对工业区成本、工程营唯一与城邦行政区的费用和多彩属性",()=>{
  const works=facility("works-1"),camp=facility("camp-1");
  assert.deepEqual(works.cost,{rock:4,ore:3,iron:0,cash:2,pure:0});
  assert.equal(works.price,24);
  assert.ok(camp.unique);
  assert.equal(camp.price,8);
  assert.equal(camp.color,"wild");
  assert.equal(camp.points,-1);
  let s=fixture();
  putInSupply(s,"administration-1");
  Object.assign(s.players[0],{rock:3,ore:3,iron:3});
  s.players[0].grid[0]=facility("yard-1");
  const payments=opts(s).filter(by("build",{card:"administration-1"})).map(o=>o.payment);
  assert.deepEqual(payments,[{rock:3,ore:3,iron:3,cash:0,pure:0},{cash:30}]);
  s=take(take(s,"build",{card:"administration-1"}),"place",{cell:1});
  assert.equal(s.players[0].score,3);
  assert.equal(s.players[0].grid[1].color,"wild");
  assert.ok(opts(s).some(by("style",{style:"relay"})));
  putInSupply(s,"administration-2");
  s.remaining=1;
  assert.ok(!opts(s).some(by("build",{card:"administration-2"})));
});

test("佣兵指挥部可以替换或部署，同一地点两种选择分别结算且只执行一次",()=>{
  let s=fixture();
  putInSupply(s,"mercenary-1");
  Object.assign(s.players[0],{rock:2,iron:2});
  at(s,"C2").marks=[1];
  at(s,"A-01").marks=[1];
  const payments=opts(s).filter(by("build",{card:"mercenary-1"})).map(o=>o.payment);
  assert.deepEqual(payments,[{rock:2,ore:0,iron:2,cash:4,pure:0},{cash:18}]);
  s=take(take(s,"build",{card:"mercenary-1"}),"place",{cell:4});
  assert.equal(s.players[0].score,1);
  assert.equal(s.players[0].cash,26);
  assert.equal(s.players[0].grid[4].color,"red");
  assert.ok(!opts(s).some(by("deploy",{target:"A-01"})));
  const remove=take(s,"select",{target:"A-01",owner:1});
  assert.deepEqual(at(remove,"A-01").marks,[]);
  const deploy=take(s,"deploy",{target:"C2"});
  const replace=take(copy(s),"select",{target:"C2",owner:1});
  assert.deepEqual(at(deploy,"C2").marks,[1,0]);
  assert.deepEqual(at(replace,"C2").marks,[0]);
  for (const done of [deploy,replace,remove]) {
    assert.equal(done.remaining,0);
    assert.equal(done.players[0].cash,26);
    assert.equal(done.queue.length,0);
  }
});

test("七张基础事件与本地索引一致，遗漏牌有试配标记，资源点数量符合配件表",()=>{
  const index=require("../reference/event-index.json");
  const full=data.events(4);
  assert.equal(index.events.length,7);
  const production={rock:0,ore:0,iron:0,pure:0,double:0};
  for (const card of Object.values(full).flat()) {
    if (card.amount===2) {
      assert.equal(card.resource,"rock");
      production.double++;
    } else {
      assert.equal(card.amount,1);
      production[card.resource]++;
    }
  }
  assert.deepEqual(production,{rock:5,ore:7,iron:5,pure:3,double:2});
  for (const [color,deck] of Object.entries(full)) {
    assert.equal(deck.length,index.deck.baseCount[color]);
    assert.equal(deck.filter(c=>c.trial).length,index.deck.remainingCount[color]);
    assert.equal(deck.filter(c=>!c.trial).length,index.deck.verifiedCount[color]);
    for (const card of deck) {
      assert.equal(card.trial,card.sourceId===null);
      assert.deepEqual(data.eventMeta(card),{trial:card.trial,sourceId:card.sourceId});
    }
  }
  for (const n of [2,3,4]) {
    const d=data.events(n);
    const cards=Object.values(d).flat();
    assert.equal(cards.filter(c=>!c.trial).length,n===4?7:6);
    for (const {id,name,color,resource,amount,rewards,costs,fourOnly} of index.events) {
      assert.deepEqual(costs,[{},{}]);
      const event=cards.find(c=>c.name===name);
      if (n<4 && fourOnly) assert.equal(event,undefined);
      else assert.deepEqual(event,{color,name,resource,amount,rewards,trial:false,sourceId:id});
    }
  }
});

test("P16 左侧基础事件只提供两个奖励，探索费和即时奖励分别结算",()=>{
  for (const [target,color,id,name,resource,rewards] of [
    ["C-02","yellow","cave","洞穴和遗迹","rock",[{rock:5},{cash:10}]],
    ["F-02","red","platform","采集平台残骸","iron",[{rock:4,ore:3},{iron:4,cash:5}]]
  ]) {
    const s=fixture();
    s.round=s.redFrom;
    const deck=s.events[color];
    deck.push(...deck.splice(deck.findIndex(e=>e.sourceId===id),1));
    const explore=pick(s,"explore",{target});
    const pending=core.act(s,0,explore);
    const v=core.view(pending,0);
    assert.equal(v.event.name,name);
    assert.equal(v.event.sourceId,id);
    assert.equal(v.event.trial,false);
    assert.equal(v.event.resource,resource);
    assert.equal(v.event.amount,1);
    assert.equal(at(pending,target).resource,resource);
    assert.deepEqual(v.options.map(o=>o.reward),rewards);
    assert.equal(pending.players[0].cash,30-explore.cost);
    for (const o of v.options) {
      const after=core.act(copy(pending),0,o);
      for (const key of ["cash","ore","iron","rock","score","pure"]) {
        assert.equal(after.players[0][key]-pending.players[0][key],o.reward[key]||0);
      }
      assert.deepEqual(at(after,target).marks,[0]);
    }
  }
});

test("旧档按牌面补识别信息，不改写未抽牌、待选事件和既有产出",()=>{
  const s=fixture();
  s.round=s.redFrom;
  const legacy={name:"熔流隧道",color:"red",resource:"ore",amount:1,rewards:[{pure:2},{score:1,cash:8}]};
  s.events.red[s.events.red.length-1]=legacy;
  const pending=take(copy(s),"explore",{target:"F-02"});
  const before=copy(pending);
  const v=core.view(pending,0);
  assert.equal(v.event.trial,true);
  assert.equal(v.event.sourceId,null);
  assert.equal(v.event.name,legacy.name);
  assert.equal(v.event.resource,"ore");
  assert.deepEqual(v.options.map(o=>o.reward),legacy.rewards);
  assert.deepEqual(pending,before);
  const after=core.act(pending,0,v.options[0]);
  assert.equal(after.players[0].pure,2);
  assert.equal(at(after,"F-02").resource,"ore");
  assert.deepEqual(after.events,pending.events);
  const old=take(game(3),"start");
  old.queue[0].card={name:"清理虫巢",color:"green",resource:"iron",amount:1,rewards:[{cash:7},{ore:3}]};
  assert.equal(core.view(old,0).event.sourceId,"nest");
  old.queue[0].card.rewards[0].cash=9;
  assert.equal(core.view(old,0).event.trial,true);
});

test("按旧版存档继续时保留既有牌面，已保存设施按原始价格和分数结算",()=>{
  let s=fixture();
  const old={...facility("works-1"),color:"red",points:3,price:23};
  s.supply[0]=old;
  s=take(take(copy(s),"build",{card:old.id}),"place",{cell:0});
  assert.equal(s.players[0].cash,7);
  assert.equal(s.players[0].score,3);
  assert.equal(s.players[0].grid[0].color,"red");
});

test("附属能源只复制十字相邻的非多彩入场效果，联邦理事处改下回合先手",()=>{
  let s=fixture();
  putInSupply(s,"aux-1");
  s.players[0].grid[0]=facility("pit-1");
  s.players[0].grid[1]=facility("shed-1");
  s=take(take(s,"build",{card:"aux-1"}),"place",{cell:4});
  assert.deepEqual(opts(s).map(x=>x.cell),[1]);
  s=take(s,"select");
  assert.equal(s.players[0].iron,1);
  assert.equal(s.players[0].score,1);
  s=fixture();
  putInSupply(s,"office-1");
  s=take(take(s,"build",{card:"office-1"}),"place",{cell:10});
  assert.equal(s.nextFirst,0);
  s=harvestAll(startHarvest(s));
  assert.equal(s.first,0);
  assert.equal(s.nextFirst,null);
});

test("一次性中继站与多彩核心，宣告后标记格子，其他样式不能复用设施",()=>{
  let s=fixture();
  const p=s.players[0];
  p.grid[6]=facility("yard-1");
  p.grid[8]=facility("shed-1");
  assert.ok(opts(s).some(by("style",{style:"military"})));
  s=take(s,"style",{style:"relay"});
  const q=s.players[0];
  assert.ok(q.grid[6].used && q.grid[7].used && !q.grid[8].used);
  assert.deepEqual([q.rock,q.ore,q.iron,q.score],[1,1,1,2]);
  assert.equal(core.view(s,0).players[0].markers,28);
  assert.equal(s.remaining,1);
  assert.ok(!opts(s).some(by("special",{style:"relay"})));
  assert.ok(!opts(s).some(by("style",{style:"military"})));
});

test("二级样式支持旋转不支持镜像，使用消耗次数并与同轮翻牌互斥",()=>{
  let s=fixture("tin");
  pattern(s,["..B",".BR","RYY"]);
  assert.ok(!opts(s).some(by("style",{style:"industry"})));
  pattern(s,["YRB","YB.","R.."]);
  s=take(s,"style",{style:"industry"});
  assert.equal(s.players[0].score,6);
  assert.equal(s.players[0].charges.industry,2);
  const afterReveal=take(take(s,"reveal",{order:"S"}),"skip");
  assert.ok(!opts(afterReveal).some(by("special",{style:"industry"})));
  s=take(s,"special",{style:"industry"});
  assert.equal(s.players[0].charges.industry,1);
  assert.equal(s.players[0].cash,24);
  assert.equal(s.remaining,2);
  assert.ok(!opts(s).some(by("reveal")));
  assert.ok(!opts(s).some(by("special",{style:"industry"})));
  s=take(take(s,"deploy"),"deploy");
  // The client can end a turn that still holds a card.
  if (s.actor===0) s=take(s,"end");
  for (let i=1;i<=2;i++) s=take(take(s,"deploy"),"end");
  assert.equal(s.actor,0);
  assert.equal(s.cycle,2);
  assert.ok(opts(s).some(by("reveal")));
  assert.ok(!opts(s).some(by("special",{style:"industry"})));
  s=harvestAll(startHarvest(s));
  assert.deepEqual(s.players[0].usedStyles,[]);
  assert.equal(s.players[0].charges.industry,1);
});

test("军工化区域最多部署三次，复合动力系统支付混合原料并在航道放标记",()=>{
  let s=fixture("tin",4);
  s.players[0].styles.push("military");
  s.players[0].styleCounts.military=3;
  s=take(s,"special",{style:"military"});
  for (const target of ["A1","B1","C1"]) s=take(s,"deploy",{target});
  assert.equal(s.remaining,0);
  assert.deepEqual(s.players[0].usedStyles,["military"]);
  assert.equal(core.view(s,0).players[0].markers,23);
  s=fixture("tin");
  Object.assign(s.players[0],{styles:["drive"],rock:1,ore:1,iron:2});
  discovered(s,"C-01","rock");
  s=take(s,"special",{style:"drive"});
  assert.deepEqual(opts(s).map(o=>o.payment),[{ore:1,rock:1,iron:2}]);
  s=take(take(s,"select"),"select",{target:"C-01",route:"B2"});
  assert.deepEqual(at(s,"B2").marks,[0]);
  assert.deepEqual(at(s,"B-02").marks,[0]);
  assert.equal(s.players[0].city,"C-01");
  assert.deepEqual([s.players[0].rock,s.players[0].ore,s.players[0].iron],[0,0,0]);
});

test("高效移动连续两次，第一段探索结算完再走第二段，动员替换影响力",()=>{
  let s=fixture();
  Object.assign(s.players[0],{styles:["transit"],charges:{transit:2},ore:3});
  s=take(s,"special",{style:"transit"});
  assert.equal(s.players[0].ore,0);
  s=take(s,"select",{target:"C-02"});
  assert.equal(core.view(s,0).step,"event");
  s=take(s,"event");
  s=take(s,"select",{target:"C-03"});
  s=take(s,"event");
  assert.equal(s.players[0].city,"C-03");
  assert.deepEqual(at(s,"C-02").marks,[0]);
  assert.deepEqual(at(s,"B-02").marks,[0]);
  assert.equal(s.players[0].charges.transit,1);
  assert.ok(!opts(s).some(by("reveal")));
  s=fixture();
  s.players[0].styles.push("support");
  assert.ok(!opts(s).some(by("special",{style:"support"})));
  at(s,"C2").marks=[1];
  s=take(take(s,"special",{style:"support"}),"select",{target:"C2"});
  assert.deepEqual(at(s,"C2").marks,[0]);
  assert.equal(s.players[0].cash,30);
});

test("终局计分包含城市、平区、取整折算及金券、至纯源石、并列胜负",()=>{
  let s=fixture("tin",4);
  s.round=8;
  Object.assign(s.players[0],{score:8,rock:17,ore:16,iron:5,pure:2});
  at(s,"D1").marks=[0,0];
  at(s,"D2").marks=[1,1];
  at(s,"E1").marks=[0];
  const preview=core.view(s,0).areas;
  assert.deepEqual(preview.find(a=>a.id==="B").totals,[2,0,0,0]);
  assert.equal(preview.find(a=>a.id==="A").winner,null);
  assert.equal(preview.find(a=>a.id==="D").winner,null);
  s=noHarvest(startHarvest(s));
  assert.equal(s.phase,"end");
  assert.equal(s.actor,-1);
  assert.equal(s.results[0].seat,0);
  assert.deepEqual(s.results[0].areas,["B","E"]);
  assert.equal(s.results[0].resources,5);
  assert.equal(s.results[0].total,8+3+4+5);
  assert.equal(opts(s,0).length,0);
  assert.deepEqual(core.advanceBots(s),s);

  const base=fixture("tin",4);
  base.round=8;
  // A is tied, B and G award 3 to seats 0 and 3.
  for (const p of base.players) p.score=(p.seat===0||p.seat===3)?0:3;
  base.players[0].cash=35;
  const end=()=>noHarvest(startHarvest(base)).results;
  assert.deepEqual(end().map(x=>x.rank),[1,2,2,2]);
  base.players[0].cash=30;
  Object.assign(base.players[1],{score:2,pure:1});
  assert.equal(end()[0].seat,1);
  Object.assign(base.players[2],{score:2,pure:1});
  assert.deepEqual(end().filter(x=>x.won).map(x=>x.seat),[1,2]);
  assert.deepEqual(end().map(x=>x.rank),[1,1,3,3]);
});

test("规则书 P02 四种设施。原料结算、两次放置与付费追加建设",()=>{
  for (const [id,points,cost,key,amount] of [
    ["smelter-1",1,15,"iron",4],
    ["refinery-1",0,10,"ore",6]
  ]) {
    let s=fixture();
    putInSupply(s,id);
    s=take(take(s,"build",{card:id}),"place",{cell:1});
    assert.equal(s.players[0].cash,30-cost);
    assert.equal(s.players[0].score,points);
    assert.equal(s.players[0][key],amount);
  }
  let s=fixture();
  putInSupply(s,"camp-1");
  s=take(s,"build",{card:"camp-1"});
  putInSupply(s,"escort-1");
  s=take(s,"place",{cell:6});
  assert.equal(s.players[0].score,-1);
  assert.equal(s.remaining,0);
  assert.ok(opts(s).every(x=>x.kind==="build"||x.kind==="skip"));
  assert.equal(take(s,"skip").players[0].cash,22);
  s=take(take(s,"build",{card:"escort-1"}),"place",{cell:8});
  s=take(take(s,"deploy",{target:"A1"}),"deploy",{target:"B1"});
  assert.equal(s.remaining,0);
  assert.equal(s.players[0].cash,4);
  assert.deepEqual(at(s,"A1").marks,[0]);
  assert.deepEqual(at(s,"B1").marks,[0]);
});

test("席位临时接管。只推进电脑行动，并在需要真人时暂停",()=>{
  const s=game(4,88,true);
  s.players[2].bot=false;
  const checkpoint=copy(s);
  let current=core.advanceBots(s);
  assert.deepEqual(s,checkpoint);
  assert.equal(current.actor,2);
  assert.equal(current.phase,"start");
  assert.deepEqual(core.advanceBots(current),current);
  current=take(take(current,"start"),"event");
  current=core.advanceBots(current);
  assert.equal(current.phase,"cover");
  assert.ok(opts(current,2).length>0);
  assert.deepEqual(current.players.map(p=>!!p.cover),[true,true,false,true]);
  current.players[2].bot=true;
  current.players[2].difficulty="hard";
  assert.equal(core.advanceBots(current).phase,"end");
});

test("随机种子、JSON 恢复与 WebView 经典脚本的结果和 Node 一致",()=>{
  const context=vm.createContext({});
  for (const name of ["data","engine"]) {
    const src=fs.readFileSync(require.resolve("../core/"+name+".js"),"utf8");
    vm.runInContext(src,context,{filename:name+".js"});
  }
  const mobile=context.FrontierCore;
  const original=game(3,0,true);
  const browser=mobile.create({seed:0,players:original.players});
  assert.deepEqual(copy(browser),original);
  const checkpoint=take(original,"start");
  assert.deepEqual(copy(mobile.view(checkpoint,0)),core.view(checkpoint,0));
  assert.deepEqual(copy(mobile.advanceBots(copy(checkpoint))),core.advanceBots(checkpoint));
  assert.deepEqual(core.advanceBots(original),core.advanceBots(copy(original)));
  assert.notDeepEqual(original.supply,game(3,1,true).supply);
});

function verify(s) {
  assert.ok(s.round>=1 && s.round<=8);
  assert.ok(s.remaining>=0);
  for (const p of s.players) {
    for (const k of ["cash","rock","ore","iron","pure"]) assert.ok(Number.isInteger(p[k]) && p[k]>=0);
    const cards=[...p.hand,...p.discard];
    if (p.cover) cards.push(p.cover);
    if (s.actor===p.seat) for (const e of s.queue) if (e.type==="discard") cards.push(e.card);
    assert.deepEqual(cards.sort(),roles.slice().sort());
    if (p.city) assert.equal(at(s,p.city).city,p.seat);
    assert.equal(s.points.filter(x=>x.city===p.seat).length,p.city?1:0);
    assert.equal(p.grid.length,12);
    const own=s.routes.concat(s.points).reduce((sum,x)=>sum+x.marks.filter(o=>o===p.seat).length,0);
    const declared=p.styles.reduce((n,id)=>n+(p.styleCounts?.[id] ?? 1),0);
    assert.ok(own+declared<=29);
    assert.equal(new Set(p.styles).size,p.styles.length);
  }
  for (const x of s.points.concat(s.routes)) {
    assert.ok(x.marks.length<=x.slots);
    if (x.city!=null) assert.ok(x.marks.every(i=>i===x.city));
    if (!x.points && !x.resource) assert.equal(x.marks.length,0);
  }
  assert.equal(s.log.length<=120,true);
  for (const color of ["green","yellow","red"]) {
    assert.equal(s.events[color].length,s.points.filter(p=>p.color===color && !p.resource).length);
  }
  if (s.phase==="end") {
    assert.equal(s.round,8);
    assert.ok(s.results.some(x=>x.won));
    for (const r of s.results) assert.equal(r.total,r.score+r.resources+r.control);
  }
}

test("2、3、4 人逐步行动跨越八回合。每一步都能存档恢复且无资源或角色丢失",()=>{
  for (const n of [2,3,4]) {
    const initial=game(n,381+n,true);
    let s=initial;
    const rounds=new Set();
    while (s.phase!=="end") {
      assert.ok(s.serial<750);
      verify(s);
      rounds.add(s.round);
      const seat=s.phase==="cover"?s.players.findIndex(p=>!p.cover):s.actor;
      const command=core.suggest(s,seat);
      assert.ok(command);
      const old=s.serial;
      s=core.act(copy(s),seat,command);
      assert.equal(s.serial,old+1);
    }
    verify(s);
    assert.equal(rounds.size,8);
    assert.deepEqual(s,core.advanceBots(initial));
  }
});

test("不同难度、人数和牌序的完全自动对局可结算",()=>{
  for (const n of [2,3,4]) for (let i=0;i<12;i++) {
    const gameState=game(n,(397*i+937)>>>0,true);
    gameState.players.forEach((p,j)=>p.difficulty=difficulty[(i+j)%3]);
    const end=core.advanceBots(gameState);
    assert.equal(end.phase,"end");
    verify(end);
  }
});
