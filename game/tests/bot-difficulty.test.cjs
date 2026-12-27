"use strict";

const assert=require("node:assert/strict");
const C=require("../core/engine.js");
const D=require("../core/data.js");
const tiers=["easy","normal","hard"];
const names=["入门","标准","困难"];
const clone=s=>JSON.parse(JSON.stringify(s));
const at=(s,id)=>s.points.concat(s.routes).find(x=>x.id===id);
const table=(levels,seed=8,enterprise=false)=>C.create({
  players:levels.map(difficulty=>({bot:true,difficulty})),seed,enterprise
});
const options=(s,seat=s.actor)=>C.view(s,seat).options;
function suggest(s,seat=s.actor) {
  const answer=C.suggest(s,seat);
  const o=options(s,seat).find(o=>o.id===answer?.id);
  assert.ok(o,"推荐动作必须是该席位收到的合法选项");
  return o;
}

// For each shuffle play every ordering with all three tiers represented
// (every ordered pair in a duel). At four seats the repeated tier rotates.
function permutations(n,balanced=true) {
  const rows=[];
  function visit(row) {
    if (row.length===n) {
      if (!balanced || new Set(row).size===Math.min(n,3)) rows.push(row);
      return;
    }
    for (const d of tiers) visit([...row,d]);
  }
  visit([]);
  return rows;
}
function checkEnd(s,n) {
  assert.equal(s.phase,"end");
  assert.equal(s.round,8);
  assert.equal(s.results.length,n);
  assert.ok(s.results.some(r=>r.won));
  assert.deepEqual(C.standings(C.view(s,0)),s.results);
  assert.ok(s.players.every(p=>["rock","ore","iron","pure","cash"].every(k=>p[k]>=0)));
}
function allLineups() {
  let games=0;
  for (const enterprise of [false,true]) for (const n of [2,3,4]) {
    const orders=permutations(n,false);
    assert.equal(orders.length,3**n);
    for (const order of orders) {
      const s=C.advanceBots(table(order,9211+n,enterprise));
      checkEnd(s,n);
      assert.deepEqual(s.players.map(p=>p.difficulty),order);
      games++;
    }
    console.log((enterprise?"企业":"基础")+" "+n+" 人桌通过 "+orders.length+" 种难度排列。");
  }
  console.log("共 "+games+" 种难度排列，全部完成第 8 回合结算。");
}
function benchmark(batches,offset) {
  assert.ok(Number.isSafeInteger(batches) && batches>0);
  assert.ok(Number.isSafeInteger(offset) && offset>=0);
  let total=0,actions=0;
  const start=Date.now();
  for (const enterprise of [false,true]) for (const n of [2,3,4]) {
    const orders=permutations(n);
    const seats=tiers.map(()=>({games:0,wins:0,score:0}));
    const shuffles=batches*36/orders.length;
    let games=0,ties=0;
    for (let index=1;index<=shuffles;index++) {
      const seed=(397*(index+offset))>>>0;
      for (const order of orders) {
        const s=C.advanceBots(table(order,seed,enterprise));
        checkEnd(s,n);
        const winners=s.results.filter(row=>row.won).length;
        if (winners>1) ties++;
        for (const r of s.results) {
          const seat=seats[tiers.indexOf(order[r.seat])];
          seat.games++;
          seat.wins+=r.won?1/winners:0;
          seat.score+=r.total;
        }
        total++;games++;actions+=s.serial;
      }
    }
    assert.ok(seats.every(x=>x.games===games*n/3));
    const summary=seats.map((x,i)=>names[i]+" "+(x.score/x.games).toFixed(2)+" 分 / "+
      (100*x.wins/x.games).toFixed(2)+"%");
    console.log([enterprise?"企业":"基础",n+" 人",games+" 局","每档 "+seats[0].games+" 席",
      ties+" 局并列",...summary].join(" | "));
  }
  console.log("总计 "+total+" 局，"+actions+" 步，"+((Date.now()-start)/1000).toFixed(1)+" 秒。");
}

// Fail on any attempted read, even if the resulting recommendation would tie.
function noPeeking(original,seat) {
  const s=clone(original);
  function hide(o,k) {
    Object.defineProperty(o,k,{get(){throw Error("推荐器读取了私密字段 "+k)}});
  }
  function hidePile(cards) {
    return new Proxy(cards,{get(target,key){
      if (key==="length") return target.length;
      throw Error("推荐器读取了未公开的牌序");
    }});
  }
  hide(s,"rng");
  hide(s,"events");
  s.deck=hidePile(s.deck);
  if (s.enterprise) s.enterprise.operators=hidePile(s.enterprise.operators);
  for (const q of s.players) if (q.seat!==seat) {
    hide(q,"hand");hide(q,"cover");
    if (s.roleDraft) hide(s.roleDraft,q.seat);
    if (s.companyDraft) {
      hide(s.companyDraft.offers,q.seat);
      hide(s.companyDraft.selected,q.seat);
    }
  }
  if (s.companyDraft) hide(s.companyDraft,"extra");
  const before=clone(original);
  const expected=C.suggest(original,seat);
  assert.ok(expected);
  assert.deepEqual(C.suggest(s,seat),expected);
  assert.deepEqual(original,before);
}

function opening(difficulty,seed,guard=false) {
  let s=table([difficulty,"normal"],seed,true);
  const companies=[],removed=[];
  while (s.phase!=="draft" || s.roleDraft[0]) {
    const seat=s.phase==="draft"?0:s.actor;
    const menu=options(s,seat);
    const useAI=seat===0 && ["company","draft"].includes(s.phase);
    if (guard && useAI) noPeeking(s,seat);
    const o=useAI?suggest(s,seat):menu.find(o=>o.kind==="confirm") || menu.find(o=>!o.selected);
    if (seat===0 && o.kind==="company") companies.push(o.company);
    if (seat===0 && o.kind==="draft") removed.push(o.card);
    s=C.act(s,seat,o);
  }
  assert.equal(new Set(companies).size,2);
  assert.equal(new Set(removed).size,2);
  assert.equal(s.players[0].hand.length,5);
  return {companies:companies.sort().join("+"),removed:removed.sort().join("+")};
}
function tactical(difficulty="hard",n=2) {
  const s=table(Array(n).fill(difficulty));
  Object.assign(s,{actor:0,phase:"action",cycle:2,remaining:1,round:8});
  for (const p of s.players) {
    p.city=["A-01","B-02","C-01"][p.seat];
    Object.assign(at(s,p.city),{city:p.seat,resource:"ore",amount:1});
  }
  return s;
}
function checks() {
  const test=require("node:test");
  test("同种子轮换所有席位，三档出场数和先手次数相等",()=>{
    for (const n of [2,3,4]) {
      const orders=permutations(n);
      assert.equal(orders.length,n===4?36:6);
      for (let seat=0;seat<n;seat++) for (const d of tiers) {
        assert.equal(orders.filter(order=>order[seat]===d).length,orders.length/3);
      }
    }
  });
  for (const enterprise of [false,true]) for (const n of [2,3,4]) {
    test((enterprise?"企业":"基础")+" "+n+" 人三档没有额外资源、牌或行动，全部同档也能结算",()=>{
      const seed=7127+n;
      const states=tiers.map(level=>table(Array(n).fill(level),seed,enterprise));
      const neutral=state=>{
        const copy=clone(state);
        for (const p of copy.players) delete p.difficulty;
        return copy;
      };
      const command=options(states[0],0)[0];
      const common=neutral(C.act(states[0],0,command));
      for (const s of states) {
        assert.deepEqual(neutral(s),neutral(states[0]));
        assert.deepEqual(neutral(C.act(s,0,command)),common);
        noPeeking(s,0);
        const first=suggest(s,0);
        const saved=C.act(s,0,first);
        const end=C.advanceBots(clone(saved));
        checkEnd(end,n);
        assert.deepEqual(C.advanceBots(s),end);
      }
    });
  }
  test("三档独立挑选企业和角色，暗选不会读取别人的选择、未来牌堆或随机数",()=>{
    let boards=0,hands=0;
    for (let seed=1;seed<=12;seed++) {
      const choices=tiers.map(d=>opening(d,seed,seed===8));
      if (new Set(choices.map(o=>o.companies)).size===3) boards++;
      if (new Set(choices.map(o=>o.removed)).size===3) hands++;
    }
    assert.ok(boards>=2);
    assert.ok(hands>=2);
  });
  test("所有难度根据真实公开棋盘推荐，改变对手手牌、暗盖与未来牌序不影响结果",()=>{
    for (const d of tiers) {
      const s=tactical(d,3);
      s.players[0].cover="tin";
      s.players[0].cash=25;
      noPeeking(s,0);
      const other=clone(s);
      other.players[1].cover=other.players[1].hand.pop();
      other.players[2].hand.reverse();
      other.rng^=0x0ffff;
      other.deck.reverse();
      for (const pile of Object.values(other.events)) pile.reverse();
      assert.deepEqual(C.suggest(other,0),C.suggest(s,0));
    }
  });
  test("困难在同分区块优先夺取领先者的区域，且不浪费替换在己方稳控区",()=>{
    const s=tactical("hard",3);
    s.queue=[{type:"replace",reason:"动员配套体系"}];
    at(s,"A1").marks=[1];
    at(s,"F1").marks=[1];
    at(s,"E1").marks=[2];
    for (const leader of [1,2]) {
      s.players[leader].score=12;
      const o=suggest(s);
      assert.equal(o.target,leader===1?"F1":"E1");
      const after=C.act(s,0,o);
      assert.equal(C.view(after,0).areas.find(a=>a.id===o.target[0]).winner,0);
      s.players[leader].score=0;
    }
  });
  test("困难移城同时评估出发点、途经航道、终点的区控变动",()=>{
    const s=tactical();
    s.queue=[{type:"freeMove",reason:"免费移动城市"}];
    for (const id of ["A-02","B-01","D-01"]) Object.assign(at(s,id),{resource:"iron",amount:1});
    at(s,"D-01").marks=[1];
    at(s,"R1").marks=[1];
    const move=suggest(s);
    assert.deepEqual([move.target,move.route],["D-01","R1"]);
    const after=C.act(s,0,move);
    const area=id=>C.view(after,0).areas.find(a=>a.id===id);
    assert.deepEqual(area("A").totals,[1,0]);
    assert.equal(area("R").winner,null);
    assert.equal(area("D").winner,0);
  });
  test("困难购买前识别能立即拼成的样式，按使用过的设施格重新判断",()=>{
    const s=tactical();
    const p=s.players[0],cards=D.facilities();
    const card=id=>cards.find(f=>f.id===id);
    p.grid[7].used=true;
    p.grid[0]=card("pit-1");p.grid[1]=card("pit-2");
    s.supply=[card("works-1"),card("shed-1")];
    s.queue=[{type:"construct",free:true,reason:"追加建设"}];
    assert.equal(suggest(s).card,"shed-1");
    const purchased=C.act(s,0,suggest(s));
    assert.equal(suggest(purchased).cell,2);
    const built=C.act(purchased,0,suggest(purchased));
    assert.equal(suggest(built).style,"support");
    // A single remaining yellow could still form "军工化区域" with red.
    p.grid[0].used=true;
    p.grid[1].used=true;
    assert.equal(suggest(s).card,"works-1");
  });
  test("终局支付优先保留完整的 9 源岩计分组，够多时仍可用原料付款",()=>{
    const s=tactical();
    s.supply=[D.facilities().find(f=>f.id==="shed-1")];
    s.queue=[{type:"construct",reason:"追加建设"}];
    Object.assign(s.players[0],{cash:20,rock:9});
    assert.equal(suggest(s).payment.cash,7);
    s.players[0].rock=11;
    assert.equal(suggest(s).payment.rock,2);
  });
  test("困难在最后采集保留能凑分的点位，只放弃能省路费又不丢分的点位",()=>{
    for (const rock of [7,8]) {
      let s=tactical();
      s.actor=1;s.remaining=0;
      Object.assign(s.players[0],{cash:4,rock});
      Object.assign(at(s,"A-02"),{resource:"rock",amount:1,marks:[0]});
      s=C.act(s,1,options(s).find(o=>o.kind==="end"));
      assert.equal(C.view(s,0).collection.cost,2);
      if (rock===7) {
        assert.equal(suggest(s).target,"A-02");
        s=C.act(s,0,suggest(s));
        assert.equal(C.view(s,0).collection.cost,0);
      }
      assert.equal(suggest(s).kind,"confirm");
      s=C.advanceBots(s);
      assert.deepEqual([s.players[0].rock,s.players[0].cash],rock===7?[7,4]:[9,2]);
    }
  });
}

if (process.argv[2]==="--matrix") allLineups();
else if (process.argv[2]==="--benchmark") benchmark(Number(process.argv[3]??8),Number(process.argv[4]??0));
else checks();
