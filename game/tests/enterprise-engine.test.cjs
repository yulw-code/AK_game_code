"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const core = require("../core/engine.js");
const data = require("../core/data.js");
const operators = require("../core/operators.js");
const companies = require("../core/companies.js");

const copy = s=>JSON.parse(JSON.stringify(s));
const at = (s,id)=>s.points.concat(s.routes).find(x=>x.id===id);
const options = (s,seat=s.actor)=>core.view(s,seat).options;
function option(s,kind,match={},seat=s.actor) {
  const all=options(s,seat);
  const o=all.find(o=>o.kind===kind && Object.entries(match).every(([k,v])=>o[k]===v));
  assert.ok(o,core.view(s,seat).prompt+" 需要 "+kind+JSON.stringify(match)+"，可选 "+all.map(x=>x.label).join(" / "));
  return o;
}
function play(s,kind,match={},seat=s.actor) {
  const o=option(s,kind,match,seat);
  return core.act(copy(s),seat,{id:o.id});
}
function game(n,seed=169,bot=false) {
  return core.create({players:Array.from({length:n},(_,i)=>({name:"席位"+i,bot})),seed,enterprise:true});
}
// Fix the dealt boards, but take every decision via the public API.
function chooseCompanies(n,ids=["rhodes","bank","raythean","rim"]) {
  let s=game(n);
  const unused=companies.companies.map(c=>c.id).filter(id=>!ids.includes(id));
  const count=n===2?2:1;
  s.companyDraft.offers=s.players.map((_,i)=>ids.slice(i*count,(i+1)*count).concat(unused.splice(0,count)));
  s.companyDraft.extra=n===3?ids[3]:null;
  for (let seat=0;seat<n;seat++) {
    for (const company of ids.slice(seat*count,(seat+1)*count)) s=play(s,"company",{company});
    s=play(s,"confirm");
  }
  return s;
}
function draft(n) {
  let s=chooseCompanies(n);
  for (const target of ["B-02","A-01","A-02","G-01"].slice(0,n)) {
    s=play(play(s,"start",{target}),"event");
  }
  if (n===2) s=play(s,"skip");
  assert.equal(s.phase,"draft");
  return s;
}
function keepFive(s,seat,pair=["texas","cannot"]) {
  for (const card of pair) s=play(s,"draft",{card},seat);
  return play(s,"confirm",{},seat);
}
function action(n=3,card="mountain") {
  let s=draft(n);
  for (let seat=0;seat<n;seat++) s=keepFive(s,seat);
  while (s.phase==="prune") s=play(s,"prune");
  for (let seat=0;seat<n;seat++) s=play(s,"cover",{card},seat);
  for (const p of s.players) Object.assign(p,{cash:12,score:0,rock:0,ore:0,iron:0,pure:0});
  return s;
}
function endActions(s) {
  Object.assign(s,{actor:(s.first+s.players.length-1)%s.players.length,cycle:2,remaining:0});
  return play(s,"end");
}

test("不开企业扩展时仍是原来的五张角色，独立脚本和旧档无须载入企业模块",()=>{
  const context=vm.createContext({});
  for (const name of ["data","engine"]) {
    vm.runInContext(fs.readFileSync(require.resolve("../core/"+name+".js"),"utf8"),context);
  }
  const config={players:[{bot:true},{bot:true}],seed:721};
  const base=context.FrontierCore.create(config);
  assert.equal(base.phase,"start");
  assert.ok(!base.enterprise);
  assert.deepEqual(copy(base),core.create({...config,enterprise:false}));
  assert.deepEqual(copy(context.FrontierCore.advanceBots(base)),core.advanceBots(copy(base)));
  assert.throws(()=>context.FrontierCore.create({...config,enterprise:true}),/扩展模块/);
});

for (const n of [2,3,4]) {
  test(n+" 人企业局按人数发板、不重复，公开的 4 家与私人候选分离",()=>{
    let s=game(n);
    const offers=s.companyDraft.offers, extra=s.companyDraft.extra;
    assert.equal(new Set(offers.flat()).size,n===3?6:8);
    if (n===3) assert.ok(!offers.flat().includes(extra));
    const cards=s.supply.concat(s.deck);
    assert.equal(cards.length,44);
    assert.equal(cards.filter(c=>c.effect==="bureau").length,3);
    assert.equal(new Set(cards.map(c=>c.id)).size,44);
    const events=Object.values(s.events).flat();
    assert.equal(events.length,n===4?22:18);
    assert.deepEqual(events.filter(e=>e.rewards.length===3).map(e=>e.sourceId).sort(),["cave-e","platform-e"]);
    const picked=[];
    for (let seat=0;seat<n;seat++) {
      assert.equal(s.actor,seat);
      const v=core.view(s,seat), other=(seat+1)%n;
      assert.equal(v.draft.kind,"company");
      assert.equal(v.draft.required,n===2?2:1);
      assert.equal(v.draft.choices.length,v.draft.required*2);
      assert.deepEqual(v.draft.boards.map(b=>b.id),offers[seat]);
      assert.equal(v.hand.length,7);
      assert.equal(v.roles.length,15);
      assert.equal(v.styles.filter(x=>x.level===1).length,4);
      assert.equal(v.styles.filter(x=>x.level===2).length,2);
      assert.equal(new Set(v.styles.map(x=>x.id)).size,6);
      assert.deepEqual(v.enterprise.companies,[]);
      const watching=core.view(s,other);
      assert.equal(watching.draft,null);
      assert.deepEqual(watching.options,[]);
      s=play(s,"company",{company:offers[seat][0]});
      assert.deepEqual(core.view(s,other),watching);
      assert.equal(options(s).some(o=>o.kind==="confirm"),n!==2);
      s=play(s,"company",{company:offers[seat][0]});
      assert.deepEqual(core.view(s,seat).draft.selected,[]);
      const ids=offers[seat].slice(0,v.draft.required);
      for (const company of ids) s=play(s,"company",{company});
      picked.push(ids);
      s=play(s,"confirm");
    }
    if (s.queue[0]?.type==="companyLab") s=play(s,"select");
    assert.equal(s.phase,"start");
    assert.ok(!("companyDraft" in s));
    const ids=picked.flat().concat(extra?[extra]:[]);
    assert.deepEqual(s.enterprise.companies,ids);
    assert.deepEqual(core.view(s,0).enterprise.companies.map(x=>x.id),ids);
    assert.equal(s.enterprise.operators.length,ids.includes("rhodes")?8:0);
    for (const p of core.view(s,0).players) {
      assert.equal(p.markers,25);
      assert.deepEqual(p.levels,Object.fromEntries(ids.map(id=>[id,Number(picked[p.seat].includes(id))])));
      assert.equal(p.cash,0);
    }
  });

  test(n+" 人七选五时独立撤选，确认前后对手均无法识别移出的角色",()=>{
    let s=draft(n);
    const v=core.view(s,0), watch=core.view(s,1);
    assert.equal(s.actor,-1);
    assert.deepEqual(v.draft.choices,v.hand);
    assert.equal(v.draft.required,2);
    const command=option(s,"draft",{card:"texas"},0);
    s=core.act(s,0,command);
    assert.throws(()=>core.act(s,0,command),/过期/);
    assert.throws(()=>core.act(s,1,command),/过期/);
    assert.deepEqual(core.view(s,1),watch);
    assert.ok(!options(s,0).some(o=>o.kind==="confirm"));
    s=play(s,"draft",{card:"texas",selected:true},0);
    const a=keepFive(s,0),b=keepFive(s,0,["mountain","mlynar"]);
    assert.notDeepEqual(core.view(a,0).hand,core.view(b,0).hand);
    assert.deepEqual(core.view(a,1),core.view(b,1));
    assert.equal(core.view(a,1).players[0].drafted,true);
    assert.deepEqual(core.view(a,0).players[0].removedRoles,[]);
    assert.equal(core.view(a,0).draft,null);
    assert.equal(core.view(a,0).options.length,0);
    s=core.act(a,1,{id:watch.options.find(o=>o.card==="texas").id});
    s=play(s,"draft",{card:"cannot"},1);
    s=play(s,"confirm",{},1);
    for (let seat=2;seat<n;seat++) s=keepFive(s,seat);
    assert.ok(!("roleDraft" in s));
    assert.equal(s.phase,n===2?"prune":"cover");
    assert.ok(!JSON.stringify(s.log).match(/德克萨斯|坎诺特/));
    while (s.phase==="prune") s=play(s,"prune");
    for (let seat=0;seat<n;seat++) assert.deepEqual(options(s,seat).map(o=>o.card),
      ["liskarm","elysium","tin","mountain","mlynar"]);
  });

  test(n+" 人红区开放时先手起依次升级，只在开放回合执行一次",()=>{
    let s=action(n);
    s.round=s.redFrom-1;
    s=endActions(s);
    while (s.phase==="collect") s=play(s,"confirm");
    assert.equal(s.round,s.redFrom);
    assert.equal(s.first,1);
    for (let i=0;i<n;i++) {
      assert.equal(s.phase,"upgrade");
      const seat=(i+1)%n;
      assert.equal(s.actor,seat);
      const level=s.players[seat].levels.bank;
      s=play(s,"select",{company:"bank",mode:"level"});
      assert.equal(s.players[seat].levels.bank,level+1);
    }
    assert.equal(s.phase,n===2?"prune":"cover");
    if (n===2) assert.equal(s.actor,1);
    while (s.phase==="prune") s=play(s,"prune");
    for (let seat=0;seat<n;seat++) s=play(s,"cover",{},seat);
    s=endActions(s);
    while (s.phase==="collect") s=play(s,"confirm");
    assert.equal(s.phase,n===2?"prune":"cover");
  });
}

test("三人未发的第四家为莱茵时随机选科室，玩家主动选择时由本人决定",()=>{
  let s=chooseCompanies(3,["rhodes","bank","raythean","rhine"]);
  assert.equal(s.phase,"start");
  assert.ok(["defense","engineering","structure"].includes(s.enterprise.lab));
  assert.ok(s.players.every(p=>p.levels.rhine===0));
  s=chooseCompanies(4,["rhodes","bank","rhine","rim"]);
  assert.equal(s.actor,2);
  assert.equal(s.queue[0].type,"companyLab");
  assert.deepEqual(options(s,1),[]);
  s=play(s,"select",{lab:"engineering"});
  assert.equal(s.actor,0);
  assert.equal(s.phase,"start");
  assert.equal(core.view(s,1).enterprise.lab,"engineering");
  assert.equal(s.players[2].levels.rhine,1);
  assert.equal(s.players[2].rock,0);
});

test("公路移除沿路所有标记，每个受影响的玩家只得 1 分，探索和采集对所有人免费",()=>{
  let s=action();
  at(s,"C2").marks=[2,2];
  s=play(play(s,"reveal",{order:"S"}),"select",{route:"C2"});
  assert.deepEqual(s.players.map(p=>p.score),[1,0,1]);
  assert.ok(at(s,"C2").road);
  assert.equal(s.enterprise.roads,7);
  assert.deepEqual(at(s,"C2").marks,[]);
  assert.equal(options(s).some(o=>o.kind==="deploy" && o.target==="C2"),false);
  assert.equal(option(s,"explore",{target:"C-02"}).cost,0);
  s=play(play(s,"explore",{target:"C-02"}),"event");
  assert.deepEqual(at(s,"C-02").marks,[0]);
  s=endActions(s);
  assert.equal(s.collection.cost,0);
  assert.deepEqual(s.collection.routes,["C2"]);
  const extra=action();
  extra.enterprise.roads=0;
  at(extra,"C2").marks=[0,1];
  const after=play(play(extra,"reveal",{order:"S"}),"select",{route:"C2"});
  assert.deepEqual(after.players.map(p=>p.score),[2,1,0]);
  assert.equal(after.enterprise.roads,0);
  assert.equal(at(after,"C2").road,true);
});

test("山支付后只触发同一企业，五级时仍可选一级特效，未支付则都不触发",()=>{
  let s=action();
  s.players[0].cash=2;
  s.players[0].levels.bank=5;
  s=play(s,"reveal",{order:"T"});
  const skipped=play(s,"skip");
  assert.equal(skipped.players[0].cash,2);
  assert.deepEqual(skipped.players[0].discard,["mountain"]);
  s=play(s,"select",{company:"bank",mode:"levelTrigger"});
  assert.equal(s.players[0].cash,0);
  assert.ok(options(s).every(o=>o.company==="bank"));
  s=play(s,"select",{level:1});
  assert.equal(s.players[0].levels.bank,5);
  assert.equal(s.players[0].cash,8);
  assert.equal(s.remaining,1);
});

test("玛恩纳按发动者顺序逐人结算特派，隐藏候选与选中牌，返回发动者后可改选另一家",()=>{
  let s=action(3,"mlynar");
  s.actor=2;
  for (const p of s.players) p.levels.rhodes=2;
  s.players[2].levels.bank=1;
  s=play(play(s,"reveal",{order:"S"}),"select",{company:"rhodes",mode:"everyone"});
  assert.equal(s.actor,2);
  assert.equal(s.queue[0].type,"companyDispatch");
  assert.deepEqual(s.players.map(p=>p.levels.rhodes),[2,2,3]);
  const waiting=core.view(s,1);
  const candidate=options(s).find(o=>o.card);
  assert.ok(candidate);
  assert.ok(!("_ai" in candidate));
  const selected=play(s,"select",{card:candidate.card});
  assert.deepEqual(core.view(selected,1),waiting);
  assert.equal(selected.queue[0].type,"companyExchange");
  s=play(s,"confirm");
  assert.equal(s.actor,0);
  s=play(s,"confirm");
  assert.equal(s.actor,1);
  s.players[1].bot=true;
  const steps=[];
  s=core.advanceBots(s,(step,v)=>{
    steps.push(step);
    assert.equal(v.seat,0);
    assert.equal(v.players[1].hand,undefined);
    assert.equal(v.enterprise.operators,undefined);
  });
  assert.equal(steps.length,2);
  assert.ok(steps.every(step=>!("card" in step) && !("label" in step)));
  assert.equal(s.players[1].removedRoles.length,1);
  assert.equal(s.actor,2);
  assert.deepEqual(s.players.map(p=>p.levels.rhodes),[3,3,3]);
  s=play(play(s,"select",{company:"bank",mode:"trigger"}),"select",{level:1});
  assert.equal(s.players[2].cash,20);
  assert.deepEqual(s.players[2].discard,["mlynar"]);
});

test("多萝西收纳中断后回到山，公路、计谋、弃牌各执行一次",()=>{
  let s=action(3);
  s.players[1].persistent=[{id:"dorothy",markers:1,facilities:[]}];
  at(s,"C2").marks=[1,1];
  s=play(play(s,"reveal",{order:"ST"}),"select",{route:"C2"});
  assert.equal(s.actor,1);
  assert.equal(s.queue[0].type,"operatorReceive");
  assert.equal(s.queue[0].count,2);
  assert.deepEqual(options(s,0),[]);
  s=play(s,"select",{count:2});
  assert.equal(s.actor,0);
  assert.equal(s.players[1].persistent[0].markers,3);
  assert.equal(core.view(s,1).players[1].markers,22);
  assert.equal(s.enterprise.roads,7);
  assert.deepEqual(s.players[0].discard,[]);
  s=play(s,"skip");
  assert.deepEqual(s.players[0].discard,["mountain"]);
  assert.equal(s.remaining,1);
});

test("异客每笔代付至多两枚标记，城市移动与建设统一结算，用完才回弃牌区",()=>{
  let s=action(3);
  const p=s.players[0];
  p.persistent=[{id:"passenger",markers:3,facilities:[]}];
  assert.ok(!options(s).some(o=>o.kind==="move"));
  p.ore=1;
  const pay=option(s,"move",{target:"C-01"});
  assert.deepEqual(pay.payment,{ore:1,credit:2});
  const moved=core.act(s,0,pay);
  assert.equal(moved.players[0].ore,0);
  assert.equal(moved.players[0].persistent[0].markers,1);
  s.supply[0]=data.facilities().find(f=>f.id==="pit-1");
  p.iron=1;
  p.persistent[0].markers=1;
  const build=options(s).find(o=>o.kind==="build" && o.card==="pit-1" && o.payment.credit);
  assert.ok(build);
  s=core.act(s,0,build);
  assert.deepEqual(s.players[0].persistent,[]);
  assert.deepEqual(s.players[0].discard,["passenger"]);
  assert.equal(s.players[0].ore,0);
  assert.equal(s.players[0].iron,0);
  assert.equal(core.view(s,0).building.id,"pit-1");
});

test("额外采集可以增删点位，不消耗常规行动且不提前结束所有人的采集",()=>{
  let s=action();
  s.players[0].levels.rim=4;
  at(s,"B-02").resource="ore";
  at(s,"B-02").amount=1;
  s.queue=[{type:"companyTrigger",company:"rim"}];
  s=play(s,"select",{level:4});
  assert.equal(s.players[0].score,-1);
  assert.equal(core.view(s,0).step,"collect");
  assert.equal(core.view(s,1).collection,null);
  s=play(s,"collect",{target:"B-02"});
  assert.deepEqual(core.view(s,0).collection.targets,[]);
  s=play(play(s,"collect",{target:"B-02"}),"confirm");
  assert.equal(s.actor,0);
  assert.equal(s.phase,"action");
  assert.equal(s.remaining,1);
  assert.equal(s.players[0].ore,1);
  s=play(endActions(s),"confirm");
  assert.equal(s.actor,1);
  assert.equal(s.phase,"collect");
  assert.equal(s.players[0].ore,2);
});

test("按牌堆选设施时只公开可建项目，牌序改变不影响菜单和电脑推荐",()=>{
  const s=action();
  s.players[0].cash=90;
  s.queue=[{type:"construct",deck:true,private:true,reason:"城建开拓区"}];
  const snapshot=copy(s);
  const reversed=copy(s);
  reversed.deck.reverse();
  assert.deepEqual(core.view(s,0),core.view(reversed,0));
  assert.deepEqual(core.suggest(s,0),core.suggest(reversed,0));
  assert.deepEqual(core.view(s,1),core.view(reversed,1));
  assert.deepEqual(core.view(s,1).options,[]);
  assert.deepEqual(s,snapshot);
  const candidates=options(s).filter(o=>o.source==="deck");
  assert.ok(candidates.length>5);
  const chosen=candidates[4];
  for (const source of [s,reversed]) {
    const bought=core.act(source,0,{id:chosen.id});
    assert.equal(core.view(bought,0).building.id,chosen.card);
    assert.equal(bought.deck.some(f=>f.id===chosen.card),false);
    assert.equal(bought.deck.length,s.deck.length-1);
    assert.deepEqual(bought.supply,s.supply);
  }
});

test("扩展首次读档、WebView 和 Node 核心一致，三种人数都能完整结算",()=>{
  const context=vm.createContext({});
  for (const name of ["data","companies","operators","enterprise-cards","engine"]) {
    vm.runInContext(fs.readFileSync(require.resolve("../core/"+name+".js"),"utf8"),context);
  }
  for (const n of [2,3,4]) {
    const initial=game(n,797*n,true);
    const checkpoint=play(initial,"company",{selected:false});
    const result=core.advanceBots(copy(checkpoint));
    assert.deepEqual(copy(context.FrontierCore.advanceBots(copy(checkpoint))),result);
    assert.equal(result.phase,"end");
    assert.equal(result.round,8);
    assert.equal(result.queue.length,0);
    assert.ok(result.players.every(p=>p.cash>=0 && Object.values(p.levels).every(l=>l>=0 && l<=5)));
    assert.ok(result.routes.every(r=>!r.road || !r.marks.length));
    assert.ok(core.view(result,0).players.every(p=>p.markers>=0));
    assert.equal(operators.roles.length,8);
    assert.deepEqual(core.standings(core.view(result,0)),result.results);
  }
});
