"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const C=require("../core/engine.js");
const Boards=require("../core/companies.js");
const Operators=require("../core/operators.js");
const byName=new Map(Boards.companies.map(b=>[b.id,b]));
const copy=v=>JSON.parse(JSON.stringify(v));
const view=(s,seat=s.actor)=>C.view(s,seat);
const opts=s=>view(s).options;
const at=(s,id)=>[...s.points,...s.routes].find(x=>x.id===id);

function take(s,kind,data={}) {
  const v=view(s);
  const o=v.options.find(x=>x.kind===kind && Object.entries(data).every(([k,a])=>x[k]===a));
  assert.ok(o,`${v.prompt} expected ${kind} ${JSON.stringify(data)}, got ${v.options.map(x=>x.label).join(" / ")}`);
  assert.ok(!("_ai" in o));
  return C.act(s,s.actor,{id:o.id});
}

function players(n) {
  return Array.from({length:n},(_,seat)=>({name:"测试"+seat,bot:false}));
}
// Exercise the production engine. Pin just the table, turn and owned resources
// for each card; all effects, target checks, receipts and payments use core.act.
function table(company,n=3,lab="engineering") {
  const s=C.create({players:players(n),seed:77,enterprise:true});
  delete s.companyDraft;
  s.phase="action";
  s.actor=0;
  s.round=3;
  s.cycle=1;
  s.remaining=1;
  const ids=[...new Set([company,"rhine","bank","rhodes","raythean"])].slice(0,4);
  s.enterprise.companies=ids;
  s.enterprise.lab=lab;
  s.enterprise.operators=Operators.roles.map(r=>r.id);
  for (const p of s.players) {
    p.hand=p.hand.slice(0,5);
    p.levels=Object.fromEntries(ids.map(id=>[id,0]));
    p.city=["A-01","A-02","B-02","B-03"][p.seat];
    Object.assign(at(s,p.city),{resource:"ore",amount:1,city:p.seat});
  }
  return s;
}
function choose(s,company,mode="level") {
  s.queue=[{type:"chooseCompany",mode,reason:"合作企业"}];
  return take(s,"select",{company});
}
function trigger(s,id,level) {
  const p=s.players[s.actor];
  p.levels[id]=Math.max(p.levels[id],level);
  return take(choose(s,id,"trigger"),"select",{level});
}

test("enterprise box has eight boards, five numbered slots and three separate Rhine laboratories",()=>{
  assert.equal(Boards.companies.length,8);
  assert.equal(byName.size,8);
  const locks={blacksteel:[1,2,4],hyde:[1,2,4],raythean:[1,3,5],rim:[1,2,4],
    rhine:[1],rhodes:[1,2,4],bank:[1,3,4],john:[2,3,4]};
  for (const [id,board] of byName) {
    assert.deepEqual(board.levels.map(r=>r.level),[1,2,3,4,5]);
    assert.deepEqual(board.levels.filter(r=>r.trigger).map(r=>r.level),locks[id]);
  }
  assert.equal(Boards.labs.length,3);
  for (const lab of Boards.labs) {
    const track=Boards.levelsFor("rhine",lab.id);
    assert.deepEqual(track.slice(1),lab.levels);
    assert.deepEqual(track.map(r=>r.level),[1,2,3,4,5]);
    assert.equal(track.filter(r=>r.trigger).length,1);
  }
});

test("setup applies one shared active laboratory, no instant trigger, four markers reserved",()=>{
  for (const n of [2,3,4]) {
    let s=C.create({players:players(n),seed:24,enterprise:true});
    s.companyDraft.offers=[["rhine","rhodes","hyde","john"],["raythean","bank","rim","blacksteel"],
      ["rhodes","rim"],["bank","blacksteel"]].slice(0,n);
    if (n===3) s.companyDraft.extra="bank";
    for (let seat=0;seat<n;seat++) {
      const picks=s.companyDraft.offers[seat].slice(0,n===2 ? 2 : 1);
      for (const company of picks) s=take(s,"company",{company});
      s=take(s,"confirm");
    }
    assert.equal(s.actor,0);
    assert.equal(opts(s).filter(x=>x.lab).length,3);
    s=take(s,"select",{lab:"defense"});
    const v=view(s);
    assert.equal(s.phase,"start");
    assert.equal(v.enterprise.lab,"defense");
    assert.equal(v.enterprise.operatorCount,8);
    assert.equal(v.enterprise.companies.length,4);
    assert.deepEqual(v.enterprise.companies.find(x=>x.id==="rhine").levels,Boards.levelsFor("rhine","defense"));
    for (const p of v.players) {
      assert.equal(p.markers,25);
      assert.equal(Object.values(p.levels).filter(i=>i===1).length,n===2?2:1);
      assert.deepEqual([p.ore,p.cash,p.score],[0,0,0]);
    }
  }
});

test("a random third-player Rhine board picks a seeded lab without charging a player",()=>{
  function play() {
    let s=C.create({players:players(3),seed:110,enterprise:true});
    s.companyDraft.offers=[["raythean","blacksteel"],["hyde","rim"],["bank","john"]];
    s.companyDraft.extra="rhine";
    for (let i=0;i<3;i++) s=take(take(s,"company"),"confirm");
    assert.equal(s.phase,"start");
    assert.ok(Boards.labs.some(l=>l.id===s.enterprise.lab));
    for (const p of s.players) assert.equal(p.levels.rhine,0);
    return s;
  }
  assert.deepEqual(play(),play());
});

test("unlocking slots pays nothing, unlocked lower effects still work at maximum level",()=>{
  let s=table("bank");
  s=choose(s,"bank");
  assert.equal(s.players[0].cash,0);
  s=trigger(s,"bank",1);
  assert.equal(s.players[0].cash,8);
  s=choose(s,"bank","doubleLevel");
  assert.deepEqual([s.players[0].levels.bank,s.players[0].cash],[3,8]);
  s=choose(s,"bank","doubleLevel");
  assert.deepEqual([s.players[0].levels.bank,s.players[0].score],[5,3]);
  s=take(choose(s,"bank","levelTrigger"),"select",{level:1});
  assert.deepEqual([s.players[0].levels.bank,s.players[0].cash,s.players[0].score],[5,16,3]);
});

test("Blacksteel first and fourth levels can interleave placing and removing, respecting roads",()=>{
  let s=table("blacksteel");
  at(s,"A1").road=true;
  at(s,"B1").marks=[1];
  s=trigger(s,"blacksteel",4);
  assert.ok(!opts(s).some(o=>o.target==="A1"));
  s=take(s,"select",{target:"B1",owner:1});
  assert.deepEqual(at(s,"B1").marks,[]);
  s=take(s,"deploy",{target:"B1"});
  assert.deepEqual(at(s,"B1").marks,[0]);
  assert.equal(s.remaining,1);
  s=trigger(s,"blacksteel",1);
  s=take(s,"select",{target:"B1",owner:0});
  assert.deepEqual(at(s,"B1").marks,[]);
  assert.equal(s.queue.length,0);
});

test("Blacksteel second level shifts an existing marker twice, no deployment cost",()=>{
  let s=table("blacksteel");
  at(s,"A1").marks=[0];
  s=trigger(s,"blacksteel",2);
  for (const target of ["A1","A2","A2","B1"]) s=take(s,"shift",{target});
  assert.deepEqual(at(s,"B1").marks,[0]);
  assert.deepEqual(at(s,"A1").marks,[]);
  assert.deepEqual(at(s,"A2").marks,[]);
  assert.equal(s.remaining,1);
  assert.equal(s.queue.length,0);
});

test("Hyde supply reset preserves the deck multiset, charges six rock, then offers free construction",()=>{
  let s=table("hyde");
  const all=s=>[...s.deck,...s.supply].map(f=>f.id).sort();
  const before=all(s);
  s=trigger(s,"hyde",1);
  assert.equal(s.players[0].rock,4);
  s=trigger(s,"hyde",2);
  assert.deepEqual([s.players[0].rock,s.players[0].cash],[2,15]);
  s=trigger(s,"hyde",1);
  s=trigger(s,"hyde",4);
  assert.equal(s.players[0].rock,0);
  assert.equal(s.supply.length,6);
  assert.deepEqual(all(s),before);
  assert.ok(opts(s).some(o=>o.kind==="build"));
  assert.ok(opts(s).every(o=>o.kind==="skip" || !Object.keys(o.payment).length));
  s=take(s,"build");
  assert.equal(s.supply.length,6);
  assert.equal(s.players[0].cash,15);
  assert.equal(s.remaining,1);
});

test("Hyde allows Passenger substitution and short supplies without manufacturing cards",()=>{
  let s=table("hyde");
  s.deck=[];s.supply=s.supply.slice(0,3);
  s.players[0].rock=4;
  s.players[0].persistent=[{id:"passenger",markers:2,facilities:[]}];
  s.players[0].levels.hyde=4;
  s=choose(s,"hyde","trigger");
  assert.deepEqual(opts(s).find(x=>x.level===4).payment,{rock:4,credit:2});
  s=take(s,"select",{level:4});
  assert.equal(s.players[0].rock,0);
  assert.deepEqual(s.players[0].persistent,[]);
  assert.ok(s.players[0].discard.includes("passenger"));
  assert.equal(s.supply.length,3);
  assert.equal(s.deck.length,0);
});

test("Raythean activation is not a free building and deck preview never reaches opponents",()=>{
  let s=table("raythean");
  s=trigger(s,"raythean",1);
  assert.equal(s.players[0].ore,3);
  s.players[0].cash=80;
  s=trigger(s,"raythean",3);
  assert.equal(s.players[0].ore,1);
  assert.ok(opts(s).some(o=>o.kind==="build"));
  assert.ok(opts(s).filter(o=>o.kind==="build").every(o=>Object.values(o.payment).some(Boolean)));
  s=take(s,"skip");
  const deck=s.deck.map(x=>x.id);
  s=trigger(s,"raythean",5);
  assert.ok(opts(s).some(o=>o.kind==="build" && o.source==="deck"));
  assert.equal(view(s,1).options.length,0);
  assert.ok(!JSON.stringify(view(s,1)).includes('"source":"deck"'));
  s=take(s,"skip");
  assert.notDeepEqual(s.deck.map(x=>x.id),deck);
  assert.deepEqual(s.deck.map(x=>x.id).sort(),deck.sort());
  assert.equal(s.remaining,1);
});

test("Raythean level five also shuffles after automatic pass with no space",()=>{
  let s=table("raythean");
  const p=s.players[0];
  p.grid.fill(p.grid[7]);
  const deck=s.deck.map(x=>x.id);
  s=trigger(s,"raythean",5);
  assert.notDeepEqual(s.deck.map(x=>x.id),deck);
  assert.equal(s.queue.length,0);
});

test("Rim replaces resource-point markers only, and can only remove underneath a rival city",()=>{
  let s=table("rim");
  s=trigger(s,"rim",1);
  assert.deepEqual(["rock","ore","iron"].map(k=>s.players[0][k]),[1,1,1]);
  s.players[0].cash=8;
  at(s,"A1").marks=[1];
  at(s,"A-02").marks=[1];
  Object.assign(at(s,"A-03"),{resource:"iron",amount:1,marks:[2]});
  s=trigger(s,"rim",2);
  assert.ok(!opts(s).some(x=>x.target==="A1"));
  s=take(s,"select",{target:"A-02",owner:1});
  assert.deepEqual(at(s,"A-02").marks,[]);
  s=take(trigger(s,"rim",2),"select",{target:"A-03",owner:2});
  assert.deepEqual(at(s,"A-03").marks,[0]);
  assert.deepEqual(at(s,"A1").marks,[1]);
  assert.equal(s.players[0].cash,0);
});

test("Rim's optional one point loss grants an extra collection and returns to the same main action",()=>{
  let s=table("rim");
  s=trigger(s,"rim",4);
  assert.equal(s.players[0].score,-1);
  assert.equal(view(s).step,"collect");
  assert.deepEqual(view(s).collection.targets,["A-01"]);
  assert.equal(view(s,1).collection,null);
  s=take(s,"confirm");
  assert.equal(s.players[0].ore,1);
  assert.equal(s.actor,0);
  assert.equal(s.phase,"action");
  assert.equal(s.remaining,1);
});

test("Rhine activates one laboratory for everyone but only the switching player receives its bonus",()=>{
  let s=table("rhine");
  s.players[1].levels.rhine=2;
  s=choose(s,"rhine","doubleLevel");
  assert.equal(s.players[0].rock,3);
  s=trigger(s,"rhine",1);
  assert.deepEqual(opts(s).map(o=>o.lab),["defense","structure"]);
  s=take(s,"select",{lab:"structure"});
  assert.equal(view(s,2).enterprise.lab,"structure");
  assert.equal(s.players[0].ore,3);
  assert.equal(s.players[1].ore,0);
  assert.equal(s.players[0].levels.rhine,2);
  s=choose(s,"rhine");
  assert.equal(s.players[0].score,1);
  s=take(trigger(s,"rhine",1),"select",{lab:"engineering"});
  assert.equal(s.players[0].iron,2);
});

test("Rhine Structure level five goes down to four and resolves its conditional reward only once",()=>{
  let s=table("rhine",3,"structure");
  s.players[0].levels.rhine=3;
  s.players[0].ore=6;
  s=choose(s,"rhine","doubleLevel");
  s=take(s,"select",{level:4});
  assert.equal(s.players[0].levels.rhine,4);
  assert.equal(s.players[0].pure,1);
  s=take(copy(s),"select",{level:4});
  assert.equal(s.players[0].ore,0);
  assert.equal(s.players[0].pure,2);
  assert.deepEqual(s.queue,[]);
});

test("Rhine Engineering distinguishes paid construction and cap-limited free construction",()=>{
  let s=table("rhine");
  s.players[0].levels.rhine=3;
  s.players[0].rock=3;
  s.players[0].cash=60;
  s.players[0].pure=1;
  for (const [i,f] of s.supply.entries()) f.price=[null,24,23,19,30,null][i];
  s=take(choose(s,"rhine"),"select",{level:4});
  assert.equal(s.players[0].rock,0);
  assert.ok(opts(s).some(o=>o.kind==="build" && o.payment.cash>0));
  s=take(s,"skip");
  s=take(choose(s,"rhine"),"select",{level:5});
  assert.equal(s.players[0].pure,0);
  const builds=opts(s).filter(o=>o.kind==="build");
  assert.deepEqual(builds.map(o=>o.card),s.supply.slice(2,4).map(f=>f.id));
  assert.ok(builds.every(o=>Object.keys(o.payment).length===0));
});

test("Rhine Defense levels two through five grant cash, choose influence, then allow an optional exchange",()=>{
  let s=table("rhine",3,"defense");
  s=choose(s,"rhine","doubleLevel");
  assert.equal(s.players[0].cash,7);
  s=take(choose(s,"rhine"),"select",{level:3});
  s=take(s,"select");
  s=take(s,"deploy",{target:"A1"});
  assert.equal(s.players[0].cash,4);
  s.players[0].cash=37;
  s=take(choose(s,"rhine"),"select",{level:4});
  s=take(take(s,"deploy",{target:"A2"}),"deploy",{target:"B1"});
  assert.equal(s.players[0].cash,25);
  s=choose(s,"rhine");
  const decline=take(s,"skip");
  assert.deepEqual([decline.players[0].cash,decline.players[0].pure],[25,0]);
  s=take(s,"select",{level:5});
  assert.deepEqual([s.players[0].cash,s.players[0].pure],[0,3]);
});

test("multiple Rhine upgrades resolve clockwise, including optional decisions, and return to initiator",()=>{
  let s=table("rhine",4,"structure");
  s.actor=2;
  for (const p of s.players) {p.ore=3;p.levels.rhine=3;}
  s=choose(s,"rhine","everyone");
  for (const expected of [2,3,0,1]) {
    assert.equal(s.actor,expected);
    s=expected===0 ? take(s,"skip") : take(s,"select",{level:4});
  }
  assert.deepEqual(s.players.map(p=>p.pure),[0,1,1,1]);
  assert.equal(s.actor,2);
});

test("Rhodes chooses another company and pays for every marker on lanes after deployment",()=>{
  let s=table("rhodes");
  s=trigger(s,"rhodes",1);
  assert.ok(!opts(s).some(o=>o.company==="rhodes"));
  s=take(s,"select",{company:"bank"});
  assert.equal(s.players[0].levels.bank,1);
  at(s,"A1").marks=[0];
  at(s,"R1").marks=[0,0];
  at(s,"B1").road=true;
  at(s,"A-01").marks=[0];
  s=trigger(s,"rhodes",2);
  assert.ok(opts(s).every(o=>at(s,o.target).points && !at(s,o.target).road));
  s=take(s,"deploy",{target:"A2"});
  assert.equal(s.players[0].cash,4);
});

test("Rhodes level four recovers and reveals one discard and discards only the other hand cards",()=>{
  let s=table("rhodes");
  s.players[0].levels.rhodes=4;
  let step=choose(copy(s),"rhodes","trigger");
  assert.ok(!opts(step).some(o=>o.level===4));
  const p=s.players[0];
  p.discard=p.hand.splice(0,2);
  p.cover=p.hand.pop();
  const [claimed,other]=p.discard;
  s=take(trigger(s,"rhodes",4),"select",{card:claimed});
  assert.deepEqual(s.players[0].hand,[claimed]);
  assert.deepEqual(s.players[0].discard,[other,...p.hand]);
  assert.equal(s.players[0].cover,p.cover);
  assert.equal(s.players[0].cash,10);
  assert.match(view(s,1).log.at(-2),/公开收回/);
});

for (const n of [2,3,4]) test(`${n}-seat Rhodes dispatch hides the draw and publishes only the retired card`,()=>{
  let s=table("rhodes",n);
  const p=s.players[0];p.levels.rhodes=2;
  p.discard.push(p.hand.shift());
  p.withdraw=1;
  const initial=s.enterprise.operators.slice();
  s=choose(s,"rhodes");
  const offers=opts(s).filter(x=>x.card).map(o=>o.card);
  assert.deepEqual(offers,initial.slice(0,n===2 ? 3 : 2));
  assert.equal(view(s,1).options.length,0);
  const swapped=copy(s);
  swapped.enterprise.operators.reverse();
  assert.deepEqual(view(s,1),view(swapped,1));
  const original=copy(s);
  const chosen=take(s,"select",{card:offers[0]});
  const second=take(s,"select",{card:offers[1]});
  assert.deepEqual(view(chosen,1),view(second,1));
  assert.equal(chosen.queue[0].private,true);
  assert.deepEqual(opts(take(chosen,"back")).map(o=>o.card),opts(s).map(o=>o.card));
  const prev=p.discard[0];
  const replaced=take(copy(chosen),"select",{card:prev});
  assert.deepEqual(replaced.players[0].removedRoles,[prev]);
  assert.deepEqual(view(replaced,1).players[0].removedRoles,[prev]);
  assert.deepEqual(replaced.players[0].discard,[]);
  assert.equal(replaced.players[0].withdraw,1);
  assert.ok(replaced.players[0].hand.includes(offers[0]));
  assert.ok(!replaced.enterprise.operators.includes(offers[0]));
  assert.equal(replaced.enterprise.operators.length,initial.length-1);
  assert.deepEqual(view(replaced,1),view(take(second,"select",{card:prev}),1));
  assert.deepEqual(s,original);
});

test("Rhodes fifth level may return all candidates for a point without changing one's hand",()=>{
  let s=table("rhodes");
  s.players[0].levels.rhodes=4;
  const hand=s.players[0].hand.slice(),before=s.enterprise.operators.slice();
  s=take(choose(s,"rhodes"),"confirm");
  assert.deepEqual(s.players[0].hand,hand);
  assert.equal(s.players[0].score,1);
  assert.notDeepEqual(s.enterprise.operators,before);
  assert.deepEqual(s.enterprise.operators.sort(),before.sort());
});

test("Rhodes simultaneous dispatches draw from the updated pile in seat order with a one-card remainder",()=>{
  let s=table("rhodes",4);
  for (const p of s.players) p.levels.rhodes=4;
  s.enterprise.operators=s.enterprise.operators.slice(0,4);
  s=choose(s,"rhodes","everyone");
  const used=new Set();
  for (let i=0;i<4;i++) {
    const cards=opts(s).filter(o=>o.card).map(o=>o.card);
    assert.equal(cards.length,Math.min(2,4-i));
    assert.equal(s.actor,i);
    assert.ok(!cards.some(id=>used.has(id)));
    used.add(cards[0]);
    s=take(take(s,"select",{card:cards[0]}),"select",{card:"texas"});
  }
  assert.equal(s.actor,0);
  assert.equal(s.enterprise.operators.length,0);
  assert.equal(used.size,4);
});

test("Bank three and four fund opponents and allow negative scores, with clockwise receipts",()=>{
  let s=table("bank",4);
  s.actor=2;
  s=trigger(s,"bank",3);
  assert.deepEqual(s.players.map(p=>p.cash),[4,4,20,4]);
  assert.deepEqual(s.log.slice(-4).map(x=>Number(x.match(/测试(\d)/)[1])),[2,3,0,1]);
  s=trigger(s,"bank",4);
  assert.ok(!opts(s).some(o=>o.owner===2));
  s=take(s,"select",{owner:1});
  assert.deepEqual(s.players.map(p=>p.score),[0,-1,1,0]);
});

test("all unlocked John effects recheck newly affordable choices and cannot repeat",()=>{
  let s=table("john");
  s.players[0].cash=5;
  s.players[0].levels.john=5;
  s=choose(s,"john","all");
  assert.deepEqual(opts(s).filter(o=>o.level).map(o=>o.level),[2,3]);
  s=take(s,"select",{level:2});
  assert.deepEqual([s.players[0].score,s.players[0].cash],[-1,25]);
  assert.deepEqual(opts(s).filter(o=>o.level).map(o=>o.level),[3,4]);
  s=take(s,"select",{level:4});
  assert.deepEqual([s.players[0].score,s.players[0].cash],[2,0]);
  s=take(s,"select",{level:3});
  assert.equal(s.players[0].score,3);
  assert.deepEqual(s.queue,[]);
});

test("an unused board is never offered, and AI recommendations do not inspect a hidden operator order",()=>{
  let s=table("blacksteel");
  assert.equal(Boards.canTrigger(s,s.players[0],"john"),false);
  s.players[0].levels.rhodes=2;
  s=choose(s,"rhodes");
  const first=copy(s);
  for (let i=0;i<8;i++) assert.ok(C.suggest(s,0));
  assert.deepEqual(s,first);
  const alternative=copy(s);
  alternative.enterprise.operators.splice(2,6,...alternative.enterprise.operators.slice(2).reverse());
  assert.deepEqual(C.suggest(s,0),C.suggest(alternative,0));
  assert.deepEqual(view(s),view(alternative));
});

test("dispatching bot hides candidate names from both steps of the public replay",()=>{
  let s=table("rhodes");
  s.actor=1;
  s.players[1].bot=true;
  s.players[1].levels.rhodes=2;
  s=choose(s,"rhodes");
  s.queue.push({type:"resume",seat:0});
  const frames=[];
  const after=C.advanceBots(s,(step,v)=>frames.push({step,v}));
  assert.equal(after.actor,0);
  assert.equal(after.players[1].removedRoles.length,1);
  assert.equal(after.enterprise.operators.length,7);
  assert.equal(frames.length,2);
  for (const {step,v} of frames) {
    for (const field of ["card","label","prompt","reward","order"]) assert.ok(!(field in step));
    assert.ok(!("operators" in v.enterprise));
    assert.ok(!("hand" in v.players[1]));
    assert.ok(!("queue" in v));
    assert.ok(!v.log.some(line=>Operators.roles.some(r=>line.includes("「"+r.name+"」"))));
  }
});

test("dispatch confirmation accepts a card from hand and preserves a suspended selection across JSON",()=>{
  let s=table("rhodes",2);
  s.players[0].levels.rhodes=2;
  s=choose(s,"rhodes");
  const incoming=s.enterprise.operators[0], outgoing=s.players[0].hand[1];
  const oldOption=opts(s)[0].id;
  s=take(s,"select",{card:incoming});
  assert.throws(()=>C.act(s,0,{id:oldOption}),/过期/);
  assert.throws(()=>C.act(s,1,{id:opts(s)[0].id}),/操作/);
  const done=take(copy(s),"select",{card:outgoing});
  assert.equal(done.players[0].hand.length,5);
  assert.ok(done.players[0].hand.includes(incoming));
  assert.ok(!done.players[0].hand.includes(outgoing));
  assert.deepEqual(done.players[0].removedRoles,[outgoing]);
  const refuse=take(copy(s),"select",{card:incoming});
  assert.deepEqual(refuse.players[0].hand,s.players[0].hand);
  assert.deepEqual(refuse.players[0].removedRoles,[incoming]);
});

test("Rhodes still collects lane income when every legal slot is full",()=>{
  let s=table("rhodes");
  for (const x of s.routes) x.marks=Array(x.slots).fill(1);
  s.routes[0].marks[0]=0;
  s.routes[1].marks[0]=0;
  s=trigger(s,"rhodes",2);
  assert.equal(s.players[0].cash,2);
  assert.deepEqual(s.queue,[]);
});

test("a shared laboratory switch on reaching Structure five lowers only the initiating player",()=>{
  let s=table("rhine",3,"engineering");
  s.players[0].levels.rhine=5;
  s.players[1].levels.rhine=5;
  s.players[0].ore=3;
  s=take(trigger(s,"rhine",1),"select",{lab:"structure"});
  assert.deepEqual(s.players.map(p=>p.levels.rhine),[4,5,0]);
  s=take(s,"select",{level:4});
  assert.equal(s.players[0].pure,1);
  assert.equal(s.players[0].ore,0);
  assert.equal(view(s,1).enterprise.lab,"structure");
});

test("Blacksteel removals interrupt for Dorothy, then return to the second operation",()=>{
  let s=table("blacksteel");
  at(s,"B1").marks=[1];
  s.players[1].persistent=[{id:"dorothy",markers:0,facilities:[]}];
  s=take(trigger(s,"blacksteel",4),"select",{target:"B1",owner:1});
  assert.equal(s.actor,1);
  s=take(s,"select");
  assert.equal(s.actor,0);
  assert.equal(s.players[1].persistent[0].markers,1);
  s=take(s,"deploy",{target:"B1"});
  assert.deepEqual(at(s,"B1").marks,[0]);
  assert.deepEqual(s.queue,[]);
});

test("Rim self-replacement preserves the occupied slot and gives Dorothy her removal choice",()=>{
  let s=table("rim");
  s.players[0].cash=4;
  Object.assign(at(s,"A-03"),{resource:"iron",amount:1,marks:[0,1]});
  s.players[0].persistent=[{id:"dorothy",markers:0,facilities:[]}];
  s=take(trigger(s,"rim",2),"select",{target:"A-03",owner:0});
  assert.deepEqual(at(s,"A-03").marks,[0,1]);
  s=take(s,"select");
  assert.equal(s.players[0].persistent[0].markers,1);
  assert.equal(view(s).players[0].markers,23);
  assert.deepEqual(s.queue,[]);
});

test("all-effects order can fund a paid trigger, including a free-building purchase",()=>{
  let s=table("hyde");
  s.players[0].levels.hyde=4;
  s.players[0].rock=4;
  s=choose(s,"hyde","all");
  assert.ok(!opts(s).some(o=>o.level===4));
  s=take(s,"select",{level:1});
  assert.equal(s.players[0].rock,8);
  s=take(s,"select",{level:4});
  assert.equal(s.players[0].rock,2);
  s=take(s,"skip");
  s=take(s,"select",{level:2});
  assert.deepEqual([s.players[0].rock,s.players[0].cash],[0,15]);
  assert.deepEqual(s.queue,[]);
});

test("the engine can finish every five-level board's full trigger sequence after save / resume",()=>{
  for (const {id} of Boards.companies) {
    let s=table(id,3);
    const p=s.players[0];
    Object.assign(p,{cash:70,rock:8,ore:8,iron:8,pure:2});
    p.levels[id]=5;
    p.discard.push(p.hand.shift());
    at(s,"A1").marks=[0];
    at(s,"A-02").marks=[1];
    s=choose(s,id,"all");
    let count=0;
    while (s.queue.length && ++count<50) {
      const restored=copy(s);
      assert.deepEqual(view(s),view(restored));
      const choice=C.suggest(restored,restored.actor);
      assert.ok(choice,id+" · "+view(restored).prompt);
      s=C.act(restored,restored.actor,choice);
    }
    assert.equal(s.queue.length,0,id);
    assert.equal(s.remaining,1,id);
    assert.equal(s.actor,0,id);
    assert.ok(view(s).players.every(q=>[q.cash,q.ore,q.rock,q.iron,q.pure,q.markers].every(x=>x>=0)),id);
  }
});
