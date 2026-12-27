"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../core/engine.js");
const data = require("../core/data.js");

const copy = s=>JSON.parse(JSON.stringify(s));
const at = (s,id)=>s.points.concat(s.routes).find(x=>x.id===id);
const choices = (s,seat=s.actor)=>core.view(s,seat).options;
const has = (s,kind,match=()=>true)=>choices(s).some(o=>o.kind===kind && match(o));
function play(s,kind,match=()=>true,seat=s.actor) {
  const o=choices(s,seat).find(o=>o.kind===kind && match(o));
  assert.ok(o,kind+" · "+core.view(s,seat).prompt);
  return core.act(s,seat,{id:o.id});
}
function opened(n) {
  let s=core.create({players:Array.from({length:n},()=>({})),seed:13});
  for (const id of ["B-02","A-01","C-01","G-01"].slice(0,n)) {
    s=play(play(s,"start",o=>o.target===id),"event");
  }
  if (n===2) s=play(play(play(s,"skip"),"prune"),"prune");
  for (let seat=0;seat<n;seat++) s=play(s,"cover",o=>o.card==="liskarm",seat);
  for (const p of s.players) Object.assign(p,{cash:0,score:0,rock:0,ore:0,iron:0,pure:0});
  return s;
}
function collectPhase(s) {
  Object.assign(s,{cycle:2,actor:(s.first+s.players.length-1)%s.players.length,remaining:0});
  return play(s,"end");
}
function discovered(s,id,owner) {
  Object.assign(at(s,id),{marks:[owner],resource:"iron",amount:1});
}
function grid(p,rows) {
  const designs={B:"refinery-1",Y:"pit-1",R:"smelter-1"};
  const deck=data.facilities();
  p.grid=[...rows.join("")].map((ch,i)=>ch==="."?null:{
    ...deck.find(f=>f.id===designs[ch]),id:"test-"+i
  });
  p.grid[7]=data.tower();
}

for (const n of [2,3,4]) {
  test(n+" 人采集按阶段开始时的金券限额，直接收款和指定收款均不增加本阶段预算",()=>{
    let s=opened(n);
    s.players[0].cash=2;
    discovered(s,"C-02",0);
    discovered(s,"A-02",1);
    at(s,"C2").marks=n===2?[1]:[1,2];
    s=collectPhase(s);
    assert.equal(core.view(s,0).collection.budget,2);
    s=play(s,"confirm");
    if (n>2) {
      assert.equal(core.view(s,0).collection,null);
      s=play(copy(s),"select",o=>o.owner===1);
    }
    assert.equal(s.actor,1);
    const v=core.view(copy(s),1);
    assert.equal(v.players[1].cash,2);
    assert.equal(v.collection.budget,0);
    assert.deepEqual(v.collection.targets,["A-01"]);
    const watching=core.view(s,0);
    assert.equal(watching.collection,null);
    assert.ok(!Object.hasOwn(watching,"collectionBudgets"));
    s=play(copy(s),"collect",o=>o.target==="A-02");
    assert.deepEqual(core.view(s,0),watching);
    assert.equal(core.view(s,1).collection.cost,2);
    assert.equal(has(s,"confirm"),false);
    assert.match(core.view(s,1).hint,/暂不可用/);
    s=play(s,"collect",o=>o.target==="A-02");
    while (s.phase==="collect") s=play(s,"confirm");
    assert.ok(!Object.hasOwn(s,"collectionBudgets"));
    assert.equal(s.players[1].cash,2);
    while (s.phase==="prune") s=play(s,"prune");
    for (let seat=0;seat<n;seat++) s=play(s,"cover",()=>true,seat);
    s=collectPhase(s);
    assert.equal(s.actor,1);
    assert.equal(core.view(s,1).collection.budget,2);
    assert.ok(s.collection.targets.includes("A-02"));
    s=play(s,"confirm");
    assert.equal(s.players[1].cash,0);
  });

  test(n+" 人 F 区计 4 分，修正未完旧档，保留已结束旧档的成绩",()=>{
    let s=opened(n);
    s.round=8;
    assert.equal(s.awards.F,4);
    at(s,"F1").marks=[0];
    s.awards.F=6;
    const saved=copy(s);
    const v=core.view(s,0);
    assert.equal(v.areas.find(a=>a.id==="F").points,4);
    assert.deepEqual(s,saved);
    const preview=core.standings(v).find(r=>r.seat===0);
    assert.equal(preview.control,7);
    s=collectPhase(s);
    while (s.phase==="collect") s=play(s,"confirm");
    assert.equal(s.phase,"end");
    assert.equal(s.awards.F,4);
    const result=s.results.find(r=>r.seat===0);
    assert.equal(result.control,preview.control);
    const oldEnd=copy(s);
    oldEnd.awards.F=6;
    const oldResult=oldEnd.results.find(r=>r.seat===0);
    oldResult.control+=2;
    oldResult.total+=2;
    assert.equal(core.view(oldEnd,0).areas.find(a=>a.id==="F").points,6);
    assert.deepEqual(core.view(oldEnd,0).results,oldEnd.results);
    assert.deepEqual(core.advanceBots(oldEnd),oldEnd);
  });
}

test("采集中的旧档没有预算快照，从现有余额开始，后续收到的金券不能抵扣",()=>{
  let s=opened(2);
  s.players[0].cash=2;
  discovered(s,"C-02",0);
  discovered(s,"A-02",1);
  at(s,"C2").marks=[1];
  s=collectPhase(s);
  delete s.collectionBudgets;
  const old=copy(s);
  assert.equal(core.view(s,0).collection.budget,2);
  s=play(s,"confirm");
  assert.deepEqual(old.collection.targets,["B-02","C-02"]);
  assert.equal(s.players[1].cash,2);
  assert.equal(core.view(s,1).collection.budget,0);
});

test("不同设施可重复宣告物资中继站，每次各花一个标记、记分并领一次资源",()=>{
  let s=opened(3);
  grid(s.players[0],["BY.","BY.",".B.","..."]);
  s=play(s,"style",o=>o.style==="relay" && o.cells.includes(0));
  assert.ok(choices(s).filter(o=>o.kind==="style").every(o=>o.cells.every(i=>i!==0 && i!==1)));
  delete s.players[0].styleCounts;
  assert.deepEqual(core.view(s,2).players[0].styleCounts,{relay:1});
  s=play(copy(s),"style",o=>o.style==="relay");
  const p=core.view(s,2).players[0];
  assert.deepEqual([p.score,p.rock,p.ore,p.iron,p.markers],[4,2,2,2,27]);
  assert.deepEqual(p.styles,["relay"]);
  assert.deepEqual(p.styleCounts,{relay:2});
  assert.equal(p.grid.filter(f=>f?.used).length,4);
  assert.equal(has(s,"special",o=>o.style==="relay"),false);
});

test("军工化区域只看自己的宣告次数，别人宣告不叠加，且最高放置三次",()=>{
  for (const repetitions of [1,2,3,4]) {
    let s=opened(4);
    grid(s.players[0],["BR.","BR.",".BR","BR."]);
    for (const p of s.players.slice(1)) p.styles=["military"];
    for (const cell of [0,3,7,9].slice(0,repetitions)) {
      s=play(s,"style",o=>o.style==="military" && o.cells.join()===cell+","+(cell+1));
    }
    assert.deepEqual(s.players[0].styles,["military"]);
    assert.equal(s.players[0].styleCounts.military,repetitions);
    assert.equal(choices(s).filter(o=>o.kind==="special" && o.style==="military").length,1);
    s=play(s,"special",o=>o.style==="military");
    let deployed=0;
    while (s.queue[0]?.type==="deploy") {
      s=play(s,"deploy");
      deployed++;
    }
    assert.equal(deployed,Math.min(repetitions,3));
    assert.equal(core.view(s,0).players[0].markers,29-repetitions-deployed);
    assert.deepEqual(s.players[0].usedStyles,["military"]);
  }
});

test("重复宣告二级样式不得重置有限次数，也不能在同回合重复发动",()=>{
  let s=opened(3);
  grid(s.players[0],["RYY","BBR","RBB","YYR"]);
  s.players[0].cash=12;
  const first=o=>o.style==="industry" && o.cells.includes(0);
  s=play(s,"style",first);
  assert.equal(s.players[0].charges.industry,2);
  s=play(s,"special",o=>o.style==="industry");
  assert.equal(s.players[0].charges.industry,1);
  const exhausted=copy(s);
  exhausted.players[0].charges.industry=0;
  exhausted.players[0].usedStyles=[];
  delete exhausted.players[0].styleCounts;
  for (const ready of [s,exhausted]) {
    const declared=play(ready,"style",o=>o.style==="industry");
    const p=declared.players[0];
    assert.equal(p.score,12);
    assert.deepEqual(p.styleCounts,{industry:2});
    assert.equal(p.charges.industry,ready.players[0].charges.industry);
    assert.equal(has(declared,"special",o=>o.style==="industry"),false);
  }
});

test("标记用尽不能继续宣告，雷蛇可按规则替换自己的标记，不丢失原位或免费支付",()=>{
  let s=opened(4);
  const p=s.players[0];
  grid(p,["BR.","BR.","...","..."]);
  p.cash=3;
  s=play(s,"style",o=>o.style==="military" && o.cells.includes(0));
  let remaining=28;
  for (const r of s.routes) {
    r.marks=Array(Math.min(remaining,r.slots)).fill(0);
    remaining-=r.marks.length;
  }
  assert.equal(remaining,0);
  assert.equal(core.view(s,0).players[0].markers,0);
  assert.equal(has(s,"style"),false);
  assert.equal(has(s,"deploy"),false);
  s=play(s,"reveal",o=>o.order==="T");
  const before=copy(s.routes);
  s=play(s,"select",o=>o.owner===0 && o.target==="A1");
  assert.equal(s.players[0].cash,0);
  assert.deepEqual(s.routes,before);
  assert.equal(core.view(s,0).players[0].markers,0);
});

test("同一航道上动员可替换任一方，付费前可看到归属与完整合法选项",()=>{
  let s=opened(3);
  s.players[0].styles=["support"];
  at(s,"C2").marks=[0,2];
  s=play(s,"special",o=>o.style==="support");
  assert.deepEqual(choices(s).map(o=>o.owner),[0,2]);
  assert.deepEqual(at(play(s,"select",o=>o.owner===0),"C2").marks,[0,2]);
  assert.deepEqual(at(play(s,"select",o=>o.owner===2),"C2").marks,[0,0]);
});
