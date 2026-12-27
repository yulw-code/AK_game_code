"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const C=require("../core/engine.js");
const data=require("../core/data.js");
const fresh=(n=2,seed=450)=>C.create({enterprise:true,infected:true,seed,
  players:Array.from({length:n},(_,i)=>({name:"同名",difficulty:["easy","normal","hard"][i%3]}))});
const copy=x=>JSON.parse(JSON.stringify(x));
const options=(s,seat=s.actor)=>C.view(s,seat).options;
const at=(s,id)=>s.points.concat(s.routes).find(x=>x.id===id);
function play(s,kind,match={},seat=s.actor){
  const choices=options(s,seat);
  const choice=choices.find(o=>o.kind===kind && Object.keys(match).every(k=>match[k]===o[k]));
  assert.ok(choice,kind+" "+JSON.stringify(match)+" 需要可选项，实际为 "+choices.map(o=>o.label).join(" / "));
  return C.act(copy(s),seat,{id:choice.id});
}
function founders(ids){
  let s=fresh(ids.length);
  for(let i=ids.length-1;i>=0;i--)s=play(s,"founder",{founder:ids[i]});
  return s;
}
// A minimal board for isolated effects. All actual operations still go
// through seat-specific options, JSON round-trips and the ordinary engine.
function action(ids=["pioneer","tiago"]){
  const s=founders(ids);
  delete s.companyDraft;
  s.enterprise.companies=["bank","blacksteel","john","rim"];
  Object.assign(s,{phase:"action",actor:0,cycle:1,remaining:1,command:false});
  for(const p of s.players){
    p.levels=Object.fromEntries(s.enterprise.companies.map(id=>[id,0]));
    p.cash=20;
    p.hand=p.hand.slice(0,5);
    p.cover=p.hand.shift();
    p.city=["A-01","B-02","B-01","C-01"][p.seat];
    Object.assign(at(s,p.city),{city:p.seat,resource:"rock",amount:1});
  }
  return s;
}
function decide(s,round,side){
  Object.assign(s,{phase:"decision",round,actor:0,queue:[{type:"infectedDecision",seat:0},{type:"infectedReady",seat:0}]});
  return play(s,"decision",{side});
}
function control(s,key){return C.view(s,0).areas.find(x=>x.id===key);}
function rankings(s){return C.standings(C.view(s,0)).sort((a,b)=>a.seat-b.seat);}

test("感染者须显式启用企业扩展，旧局无需加载感染者模块",()=>{
  const config={players:[{},{}],seed:4};
  assert.deepEqual(C.create({...config,infected:true}),C.create(config));
  assert.deepEqual(C.create({...config,enterprise:true,infected:false}),C.create({...config,enterprise:true}));
  for(const enterprise of [true,false]){
    const old=C.create({...config,enterprise});
    assert.equal("infected" in old,false);
    assert.equal("infected" in C.view(old,0),false);
  }
  const context=vm.createContext({});
  for(const name of ["data","companies","operators","enterprise-cards","engine"])
    vm.runInContext(fs.readFileSync(require.resolve("../core/"+name+".js"),"utf8"),context);
  assert.equal(context.FrontierCore.create({...config,enterprise:true}).phase,"company");
  assert.throws(()=>context.FrontierCore.create({...config,enterprise:true,infected:true}),/感染者/);
  vm.runInContext(fs.readFileSync(require.resolve("../core/infected.js"),"utf8"),context);
  const s=fresh();
  assert.deepEqual(copy(context.FrontierCore.view(copy(s),1)),C.view(s,1));
});

for(const n of [2,3,4])test(n+" 人逆序选企业家、私选企业、八选五，更新供应后顺序抉择",()=>{
  let s=fresh(n);
  assert.equal(s.infected,true);
  assert.equal(s.enterprise.operators.length,16);
  assert.equal(s.supply.length+s.deck.length,50);
  assert.equal(s.enterprise.morphs.length,3);
  const ids=["pioneer","tiago","martin","paul"];
  for(let i=n-1;i>=0;i--){
    const v=C.view(s,i);
    assert.equal(v.founders.length,5);
    assert.equal(v.options.length,5-(n-1-i));
    assert.equal(v.step,"founder");
    assert.equal(s.actor,i);
    assert.equal(v.draft,null);
    assert.equal(v.options.every(o=>!s.players.some(q=>o.founder===q.founder)),true);
    assert.equal(v.options.every(o=>!Object.hasOwn(o,"_ai")),true);
    assert.equal(C.view(s,(i+1)%n).options.length,0);
    const before=v.options[0];
    s=play(s,"founder",{founder:ids[i]});
    assert.equal(s.logSeats.at(-1),i);
    assert.equal(C.view(s,0).players[i].founder,ids[i]);
    assert.throws(()=>C.act(s,i,before));
  }
  assert.equal(s.phase,"company");
  assert.equal(C.view(s,1).draft,null);
  while(s.phase!=="draft")s=C.act(s,s.actor,C.suggest(s,s.actor));
  const d=C.view(s,0);
  assert.equal(d.draft.required,3);
  assert.equal(d.draft.choices.length,8);
  assert.ok(d.draft.choices.includes("amiya"));
  const other=C.view(s,1).options[0];
  for(const card of ["texas","cannot","amiya"])s=play(s,"draft",{card},0);
  assert.deepEqual(C.view(s,1).options[0],other);
  s=play(s,"confirm",{},0);
  assert.equal(C.view(s,1).players[0].handCount,5);
  assert.deepEqual(C.view(s,1).players[0].removedRoles,[]);
  for(let i=1;i<n;i++)while(s.roleDraft?.[i])s=C.act(s,i,C.suggest(s,i));
  for(let i=0;i<(n===2?2:n===3?1:0);i++){
    assert.equal(s.phase,"prune");
    assert.equal(s.actor,i);
    s=play(s,"prune");
  }
  for(let i=0;i<n;i++){
    const v=C.view(s,i);
    assert.equal(v.step,"decision");
    assert.deepEqual(v.options.map(o=>o.side),["A","B"]);
    assert.ok(v.options.every(o=>o.round===1 && o.name && o.detail && o.founder===ids[i]));
    const o=v.options[0];
    s=play(s,"decision",{side:"A"});
    assert.equal(C.view(s,0).players[i].decisions[0].name,o.name);
    assert.ok(s.log.some((text,index)=>text.includes(o.name) && s.logSeats[index]===i));
  }
  assert.equal(s.phase,"cover");
  assert.equal(s.actor,-1);
  const first=C.view(s,0).options[0];
  s=play(s,"cover",{},1);
  assert.deepEqual(C.view(s,0).options[0],first);
  assert.equal(C.view(s,0).players[1].covered,true);
  assert.equal(C.view(s,0).players[1].cover,undefined);
});

test("每回合更新供应次数稳定，奇数回合抉择跟随新先手，电脑不公开暗牌",()=>{
  for(const n of [2,3,4]){
    const initial=fresh(n,n+78);
    for(const p of initial.players)p.bot=true;
    const seats={},prunes={},order={};
    const result=C.advanceBots(copy(initial),(step,v)=>{
      const r=step.round;
      if(step.kind==="prune"){
        assert.equal(order[r],undefined);
        prunes[r]=(prunes[r]||0)+1;
      }
      if(step.kind==="decision"){
        (order[r] ||= []).push(step.seat);
        seats[r]=v.first;
        assert.ok(["A","B"].includes(step.side));
      }
      if(["cover","company","draft"].includes(step.phase)){
        assert.equal(step.card,undefined);
        assert.equal(step.label,undefined);
      }
    });
    assert.equal(result.phase,"end");
    assert.equal(result.round,8);
    assert.deepEqual(Object.keys(order),["1","3","5","7"]);
    for(let r=1;r<=8;r++){
      assert.equal(prunes[r]||0,n===2?2:n===3?1:0);
      if(r%2)assert.deepEqual(order[r],Array.from({length:n},(_,i)=>(i+seats[r])%n));
    }
    assert.deepEqual(C.advanceBots(initial),result);
    assert.deepEqual(C.standings(C.view(result,0)),result.results);
    for(const row of result.results){
      assert.equal(row.total,row.score+row.control+row.resources+row.founderBonus);
      assert.deepEqual(result.players[row.seat].decisions.map(d=>d.round),[1,3,5,7]);
    }
  }
});

test("艾格尼丝同一战术的快速和特殊两条路径共用次数，盖牌阶段从第一回合就得指令",()=>{
  let s=decide(action(["agnes","tiago"]),1,"A");
  s=play(s,"select",{count:2});
  s.queue=[{type:"infectedCover",seat:0}];
  // Cover begins through an actual decision in the first-round flow below.
  s.queue.unshift({type:"infectedDecision",seat:1});s.actor=1;s.phase="decision";
  s=play(s,"decision",{side:"A"});
  s=play(s,"select",{count:1});
  assert.equal(s.players[0].founderState.commands,3);
  Object.assign(s,{phase:"action",actor:0,cycle:1,remaining:1});
  const before=s.players[0].cash;
  assert.deepEqual(options(s).filter(x=>x.kind==="tactic").map(x=>x.scope),["special","quick"]);
  for(const scope of ["quick","special"]){
    let t=play(s,"tactic",{scope});
    t=play(t,"deploy");
    assert.equal(t.players[0].cash,before+(scope==="quick"?5:15));
    assert.equal(t.players[0].founderState.commands,scope==="quick"?1:3);
    assert.equal(t.remaining,scope==="quick"?1:0);
    assert.equal(options(t).some(x=>x.kind==="tactic"),false);
    assert.equal(C.view(t,0).players[0].founderState.actions[0].used,true);
  }
});

test("艾格尼丝收尾执行分遣部署时，同一收尾也要撤回 1 枚",()=>{
  let s=action(["agnes","tiago"]);
  const p=s.players[0];
  p.founderState.commands=1;
  p.decisions=[{round:1,side:"B",name:"分遣部署",scope:"battle"},{round:5,side:"B"}];
  Object.assign(s,{phase:"cleanup",round:5,queue:[{type:"infectedBattle",reason:"特勤小组"}]});
  s=play(s,"tactic",{scope:"cleanup"});
  s=play(s,"deploy",{target:"A1"});
  s=play(s,"deploy",{target:"A2"});
  assert.equal(s.queue[0].type,"withdraw");
  s=play(s,"select",{target:"A1"});
  assert.equal(s.players[0].withdraw,0);
  assert.equal(s.players[0].founderState.commands,0);
  assert.deepEqual(at(s,"A2").marks,[0]);
});

test("艾格尼丝权威支持只接管并列第一且非空的区块，减 2 分并另计每区 1 分",()=>{
  const s=action(["agnes","tiago"]);
  s.players[0].decisions=[{round:7,side:"A"}];
  at(s,"A-02").marks=[1,1];
  const area=control(s,"A");
  assert.equal(area.winner,0);
  assert.equal(area.points,s.awards.A-2);
  assert.equal(control(s,"C").winner,null);
  assert.equal(rankings(s)[0].founderBonus,1);
});

test("蒂亚戈勘误的 1B、3A 必须全付 8 金券，投资后共得 3 声望",()=>{
  const s=action(["tiago","pioneer"]);
  const p=s.players[0];
  p.decisions=[{round:1,side:"B"},{round:3,side:"A"}];
  Object.assign(s,{phase:"cleanup",round:3,queue:[{type:"infectedFund",reason:"基金"}]});
  p.cash=7;
  assert.ok(!options(s).some(o=>o.payment));
  p.cash=8;
  const a=play(s,"select"), b=play(copy(s),"select");
  assert.deepEqual(a,b);
  assert.equal(a.players[0].cash,0);
  assert.equal(a.players[0].founderState.renown,3);
  assert.equal(a.queue[0].type,"infectedDice");
  assert.equal(a.queue[0].dice.length,2);
  assert.ok(a.queue[0].dice.every(n=>n>=1 && n<=6));
  assert.ok(options(a).every(o=>a.queue[0].dice.includes(o.value)));
  assert.equal(C.view(a,1).options.length,0);
});

test("保罗帮派调度保持类型，撤离后立刻在城市补充普通标记，三回合后不能放普通标记",()=>{
  let s=action(["paul","martin"]);
  s.players[0].decisions=[{round:1,side:"A"},{round:3,side:"B"}];
  Object.assign(at(s,"A-02"),{resource:"iron",amount:1});
  const stock=C.view(s,0).players[0].markers;
  s=play(s,"deploy",{target:"A-02"});
  assert.equal(at(s,"A-02").gang,1);
  assert.equal(C.view(s,0).players[0].markers,stock);
  s.remaining=1;
  s=play(play(s,"shift",{target:"A-02"}),"shift",{target:"A2",from:"A-02"});
  assert.equal(at(s,"A2").gang,1);
  assert.equal(at(s,"A-02").gang,0);
  s.queue=[{type:"removeOnly",reason:"撤离"}];
  s=play(s,"select",{target:"A2",owner:0});
  assert.deepEqual(at(s,"A-01").marks,[0]);
  assert.equal(at(s,"A2").gang,0);
  assert.equal(C.view(s,0).players[0].markers,stock-1);
  for(const id of ["A1","A2","B1","B2"])Object.assign(at(s,id),{marks:[0],gang:1,gangOwner:0});
  s.remaining=1;
  assert.equal(options(s).some(o=>o.kind==="deploy"),false);
});

test("保罗的结算奖励既可给本人，也能给控制帮派区块的对手",()=>{
  const s=action(["paul","tiago","martin"]);
  const p=s.players[0];
  p.decisions=[{round:7,side:"B"}];
  Object.assign(at(s,"B1"),{marks:[0],gang:1,gangOwner:0});
  assert.equal(control(s,"B").points,s.awards.B+1);
  assert.equal(rankings(s)[0].founderBonus,1);
  p.decisions=[{round:7,side:"A"}];
  Object.assign(p,{rock:6,iron:4,cash:25,ore:16,pure:3});
  assert.equal(rankings(s)[0].resources,3);
  Object.assign(p,{rock:7,iron:5,cash:30});
  assert.equal(rankings(s)[0].resources,6);
});

test("拓荒企业家的退场标记只能收纳一次，多萝西只能接收剩余标记",()=>{
  let s=action();
  const p=s.players[0];
  const x=at(s,"A2");
  p.persistent.push({id:"dorothy",markers:0,facilities:[]});
  x.marks=[0,0];
  s.queue=[{type:"road"}];
  s=play(s,"select",{target:x.id});
  assert.equal(s.queue[0].type,"infectedStore");
  assert.equal(s.queue[0].count,2);
  s=play(s,"select",{count:1});
  assert.equal(s.players[0].founderState.bank,3);
  assert.equal(s.queue[0].type,"operatorReceive");
  assert.equal(s.queue[0].count,1);
  s=play(s,"select",{count:1});
  assert.equal(s.players[0].persistent[0].markers,1);
  s.phase="cleanup";s.queue=[{type:"infectedSpend",seat:0}];
  s=play(s,"select");
  assert.equal(s.players[0].pure,1);
  assert.equal(s.players[0].founderState.bank,0);
});

test("马丁覆盖旧设施需要撤回影响力，保留唯一性和堆叠计分",()=>{
  let s=action(["martin","tiago"]);
  const p=s.players[0];
  p.decisions=[{round:3,side:"B"}];
  p.cash=100;
  const old={...data.extension(1),unique:true,name:"唯一工坊"};
  const newer={...data.extension(2),points:1,price:5,name:"新设施"};
  p.grid[1]=old;
  s.supply=[newer,{...old,id:"other",price:1}];
  at(s,"A2").marks=[0];
  s=play(s,"build",{card:newer.id});
  s=play(s,"place",{cell:1});
  assert.equal(s.queue[0].type,"infectedStack");
  s=play(s,"select",{target:"A2"});
  assert.equal(s.players[0].grid[1].id,newer.id);
  assert.equal(s.players[0].underBuilt[0].id,old.id);
  assert.deepEqual(at(s,"A2").marks,[]);
  s.remaining=1;
  assert.equal(options(s).some(o=>o.card==="other"),false);
  assert.equal(rankings(s)[0].founderBonus,4);
});

test("感染者全员三选一特派，未确认前席位视图和电脑回放不泄露候选",()=>{
  let s=action(["martin","tiago","paul"]);
  s.queue=[{type:"companyDispatch",private:true}];
  const cards=options(s).filter(o=>o.card);
  assert.equal(cards.length,3);
  s=play(s,"select",{card:cards[1].card});
  const other=C.view(s,1);
  assert.equal(other.options.length,0);
  assert.equal(other.enterprise.operatorCount,16);
  assert.equal(other.players[0].hand,undefined);
  assert.equal(other.players[0].removedRoles.length,0);
  s.players[0].bot=true;
  const steps=[];
  C.advanceBots(s,step=>steps.push(step));
  assert.equal(steps[0].card,undefined);
  assert.equal(steps[0].label,undefined);
});

test("干员与持续牌耗尽手牌时仍可过盖牌阶段，空手不会卡住其他席位",()=>{
  let s=action();
  s.phase="cover";s.actor=-1;
  s.players[0].hand=[];s.players[0].cover=null;
  s.players[1].cover=null;
  s=play(s,"skip",{},0);
  assert.equal(options(s,0).length,0);
  s=play(s,"cover",{},1);
  assert.equal(s.phase,"action");
  assert.equal(s.actor,0);
  assert.ok(options(s).some(x=>x.kind==="deploy"));
});

test("岩蹄安保占槽且不归玩家，移动城市经过时清除，路线上的其他玩家同样被移除",()=>{
  let s=action(["tiago","pioneer"]);
  const x=at(s,"A-02");
  Object.assign(x,{resource:"ore",amount:1,security:1,marks:[1]});
  at(s,"A1").security=1;
  s.players[0].ore=3;
  assert.equal(options(s).some(o=>o.kind==="deploy" && ["A-02","A1"].includes(o.target)),false);
  s=play(s,"move",{target:"A-02"});
  assert.equal(at(s,"A1").security,0);
  assert.equal(at(s,"A-02").security,0);
  assert.deepEqual(at(s,"A-02").marks,[]);
  assert.equal(s.players[0].city,"A-02");
  assert.equal(s.actor,1);
  s=play(s,"select",{count:1});
  assert.equal(s.actor,0);
  assert.equal(s.players[1].founderState.bank,3);
});
