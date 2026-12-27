'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../core/engine.js'),O=require('../core/operators.js');
const copy=x=>JSON.parse(JSON.stringify(x));
const cards=O.infectedRoles.concat(O.infectedOperators,O.morphRoles);
const players=n=>Array.from({length:n},(_,i)=>({name:'座位'+i}));
const site=(s,id)=>s.routes.concat(s.points).find(x=>x.id===id);
const me=s=>s.players[0];
const options=(s,kind,seat=s.actor)=>C.view(s,seat).options.filter(x=>x.kind===kind);
const select=(s,match)=>act(s,'select',match);
const play=(s,order,card=me(s).cover)=>act(s,'reveal',{order,card});
function act(s,kind,match={},seat=s.actor){
  const v=C.view(s,seat),option=v.options.find(x=>x.kind===kind&&
    (typeof match==='function'?match(x):Object.entries(match).every(([k,y])=>x[k]===y)));
  assert.ok(option,[kind,JSON.stringify(match),v.prompt,...v.options.slice(0,12).map(x=>x.label)].join(' / '));
  assert.equal(option._ai,undefined);
  // Reopen a JSON snapshot for every choice, including simultaneous cover.
  return C.act(copy(s),seat,{id:option.id});
}
function fixture(card='amiya',n=3){
  const s=C.create({enterprise:true,infected:true,seed:43,players:players(n)});
  delete s.companyDraft;
  Object.assign(s,{phase:'action',first:0,actor:0,remaining:1,cycle:1});
  const companies=['rhodes','bank','raythean','hyde'];
  Object.assign(s.enterprise,{companies,lab:null,styles:['commerce','park','outpost','development','command','guard']});
  s.enterprise.operators=s.enterprise.operators.filter(id=>id!==card);
  s.enterprise.morphs=s.enterprise.morphs.filter(id=>id!==card);
  for(const p of s.players){
    p.city=['A-01','B-02','C-01','G-01'][p.seat];
    Object.assign(site(s,p.city),{city:p.seat,resource:'rock',amount:1});
    p.levels={rhodes:1,bank:1,raythean:1,hyde:1};
    p.cover=p.seat?'liskarm':card;
    p.hand=['texas','elysium','tin','cannot'];
    p.cash=30;
  }
  return s;
}
function collect(s){
  Object.assign(s,{cycle:2,actor:s.players.length-1,remaining:0});
  return act(s,'end');
}
function cleanup(s){
  s=collect(s);
  for(const q of s.players)s=act(s,'confirm');
  return s;
}
function grantMorph(){
  let s=play(fixture('muelsyse'),'T');
  for(const dest of ['hand','discard','hand'])s=select(s,{dest});
  Object.assign(s,{phase:'cover',actor:-1,cycle:0});
  return s;
}
function copies(s,id){
  return s.players.flatMap(p=>[p.cover,...p.hand,...p.discard,...p.removedRoles,
    ...p.persistent.map(r=>r.id),...p.morphCovers]).filter(x=>x===id).length;
}

test('只在感染者加入阿米娅、16 张干员池和 3 张独立流形牌，旧版起手牌数量不变',()=>{
  for(const [config,count] of [[{},5],[{infected:true},5],[{enterprise:true},7],[{enterprise:true,infected:true},8]]){
    const s=C.create({players:players(3),seed:9,...config});
    assert.ok(s.players.every(p=>p.hand.length===count&&p.hand.includes('amiya')===(count===8)));
    const roles=C.view(s,0).roles;
    assert.equal(roles.filter(r=>r.infected).length,count===8?12:0);
    if(count!==8)continue;
    assert.equal(new Set(s.enterprise.operators).size,16);
    assert.deepEqual(s.enterprise.morphs,['morphA','morphB','morphC']);
    assert.ok(s.enterprise.operators.every(id=>roles.find(r=>r.id===id)?.operator));
    assert.deepEqual(C.create({players:players(3),seed:9,...config}),s);
  }
});

test('阿米娅在 2 至 4 人桌一律三选一或拒绝，候选仅自己可见，发动中的阿米娅不可移出',()=>{
  for(const n of [2,3,4]){
    const start=fixture('amiya',n);
    start.enterprise.companies.shift();
    let s=play(start,'S');
    assert.deepEqual(options(s,'select').map(o=>o.card),s.enterprise.operators.slice(0,3));
    assert.deepEqual(C.view(s,1).options,[]);
    assert.equal(C.view(s,1).enterprise.operators,undefined);
    const chosen=options(s,'select')[0].card;
    s=select(s,{card:chosen});
    assert.ok(!options(s,'select').some(o=>o.card==='amiya'));
    assert.equal(C.view(s,1).log.some(line=>line.includes(C.view(s,0).roles.find(r=>r.id===chosen).name)),false);
    s=select(s,{card:'elysium'});
    assert.deepEqual(C.view(s,1).players[0].removedRoles,['elysium']);
    assert.ok(me(s).hand.includes(chosen));assert.deepEqual(me(s).discard,['amiya']);
    assert.equal(s.enterprise.operators.length,15);
    s=act(play(start,'S'),'confirm');
    assert.equal(me(s).score,1);assert.equal(s.enterprise.operators.length,16);
    assert.deepEqual(me(s).hand,me(start).hand);
  }
});

test('合作协议只在非先手选双发时消耗，结算顺序可选，执行中的牌不会重复弃置',()=>{
  let s=play(fixture(),'T');
  assert.equal(O.hasAgreement(me(s)),true);
  s.first=1;me(s).cover='morphC';
  assert.deepEqual(options(s,'reveal').map(x=>x.order),['S','T','ST','TS']);
  const one=play(s,'S');
  assert.equal(O.hasAgreement(me(one)),true);
  s=play(s,'TS');
  assert.equal(O.hasAgreement(me(s)),false);
  assert.deepEqual(me(s).discard,['amiya']);
  s=select(s,{company:'bank'});
  s=select(select(s,{key:'cash'}),{key:'ore'});
  assert.equal(me(s).cash,34);assert.equal(me(s).ore,1);
  assert.deepEqual(me(s).removedRoles,['morphC']);
});

test('缪尔赛思逐张分配，选第二张不会重放第一张点击。可先翻任意一张，两人视图隔离',()=>{
  const start=grantMorph();
  assert.ok(me(start).hand.includes('morphA')&&me(start).hand.includes('morphC'));
  assert.deepEqual(me(start).discard,['morphB']);assert.deepEqual(start.enterprise.morphs,[]);
  const pending=options(start,'cover',0).find(x=>x.card==='morphC');
  let s=C.act(start,0,pending);
  assert.equal(C.view(s,0).players[0].operatorState.morphChoice,'morphC');
  assert.equal(C.view(s,1).players[0].operatorState.morphChoice,undefined);
  assert.throws(()=>C.act(s,0,pending),/过期/);
  const single=act(s,'cover',{card:'morphC'},0);
  assert.equal(me(single).cover,'morphC');
  assert.deepEqual(me(single).morphCovers,[]);
  s=act(s,'cover',{card:'morphA'},0);
  assert.deepEqual(C.view(s,0).players[0].operatorState.morphCovers,['morphC']);
  assert.equal(C.view(s,1).players[0].operatorState.morphCovers,undefined);
  assert.equal(options(s,'reveal').length,8);
  const primary=act(play(s,'T','morphA'),'deploy',{target:'A1'});
  assert.equal(me(primary).cover,'morphC');assert.deepEqual(me(primary).morphCovers,[]);
  s=select(select(play(s,'S','morphC'),{key:'iron'}),{key:'cash'});
  assert.equal(me(s).cover,'morphA');assert.deepEqual(me(s).morphCovers,[]);
  s=act(play(s,'T','morphA'),'deploy',{target:'A1'});
  assert.deepEqual(me(s).removedRoles,['morphA']);
  assert.deepEqual(me(s).discard,['morphB','morphC']);
  for(const id of ['muelsyse','morphA','morphB','morphC'])assert.equal(copies(s,id),1);
});

test('采集开始仅收回未翻的流形牌，普通盖牌保留至收尾才回收弃牌',()=>{
  const pending=act(grantMorph(),'cover',{card:'morphC'},0);
  let s=act(pending,'cover',{card:'morphA'},0);
  s=collect(s);
  assert.ok(me(s).hand.includes('morphA')&&me(s).hand.includes('morphC'));
  assert.equal(me(s).cover,null);assert.deepEqual(me(s).discard,['morphB']);
  for(const p of s.players)s=act(s,'confirm');
  assert.deepEqual(me(s).discard,['morphB']);
  s=collect(act(pending,'cover',{card:'texas'},0));
  assert.equal(me(s).cover,'texas');assert.deepEqual(me(s).discard,['morphB']);
  for(const p of s.players)s=act(s,'confirm');
  assert.ok(me(s).hand.includes('texas')&&me(s).hand.includes('morphB'));
});

test('赫拉格重盖本轮禁用，第二轮未翻时会连同赫拉格和弃牌一并回手',()=>{
  let s=fixture('hellagur');s.cycle=2;
  s=select(play(s,'T'),{card:'texas'});
  s=select(s,{source:'discard',card:'texas'});
  assert.equal(me(s).cover,'texas');assert.deepEqual(me(s).discard,['hellagur']);
  assert.equal(options(s,'reveal').length,0);
  s=cleanup(s);
  assert.ok(me(s).hand.includes('hellagur')&&me(s).hand.includes('texas'));
  s=select(act(play(fixture('hellagur'),'T'),'skip'),{card:'elysium'});
  assert.equal(options(s,'reveal').length,0);
  s.cycle=2;
  assert.equal(options(s,'reveal').length,4);
});

test('林的十次交易独立结算，牌上最多两枚标记，目标不满足时仍可取回标记',()=>{
  let s=play(fixture('lin'),'S');
  for(let i=0;i<10;i++)s=select(s,{key:'rock',mode:i%2===0?'buy':'sell'});
  assert.equal(s.queue.length,0);assert.equal(me(s).cash,40);assert.equal(me(s).rock,0);
  s=play(fixture('lin'),'T');
  assert.deepEqual(options(s,'select').map(o=>o.count),[2,1,0]);
  s=select(s,{count:1});assert.equal(O.reserved(me(s)),1);
  const noMoney=copy(s);noMoney.players[1].cash=noMoney.players[2].cash=19;
  const none=select(cleanup(noMoney),{owner:null});
  assert.deepEqual(me(none).discard,['lin']);assert.equal(me(none).cash,30);
  s=select(cleanup(s),{owner:1});
  assert.equal(me(s).cash,40);assert.equal(s.players[1].cash,20);
  assert.deepEqual(me(s).discard,['lin']);assert.equal(O.reserved(me(s)),0);
});

test('诗怀雅复制两项不同特效。借用的标记归还给原主，双方在同一家企业升级',()=>{
  let s=play(fixture('swire'),'S');
  assert.ok(options(s,'select').every(x=>x.level<=2));
  s=select(s,{company:'bank',level:1});
  assert.ok(!options(s,'select').some(x=>x.company==='bank'&&x.level===1));
  s=select(s,{company:'raythean',level:1});
  assert.equal(me(s).cash,38);assert.equal(me(s).ore,3);
  s=select(play(fixture('swire'),'T'),{owner:1});
  assert.deepEqual(options(s,'select').map(o=>o.owner),[2]);
  s=select(s,{owner:2});
  assert.deepEqual(s.players.map(O.reserved),[0,1,1]);
  s=select(select(cleanup(s),{owner:1}),{company:'bank'});
  assert.deepEqual(s.players.map(O.reserved),[0,0,1]);
  assert.deepEqual(s.players.map(p=>p.levels.bank),[2,2,1]);assert.equal(me(s).cash,36);
});

test('刻俄柏勘误三个骰点区间可复现，给出刻俄柏后自己不会再弃置一张',()=>{
  for(const [rng,die] of [[7,1],[0,2],[14,3],[1,4],[2,5],[4,6]]){
    let s=fixture('ceobe');s.rng=rng;site(s,'A1').marks=[1];
    s=play(s,'T');
    assert.ok(s.log.some(line=>line.includes('掷出 '+die+' 点')));
    if(die<=2){
      s=select(s,{target:'A1',owner:1});
      s=act(act(s,'deploy',{target:'A1'}),'deploy',{target:'B1'});
      assert.deepEqual(site(s,'A1').marks,[0]);assert.deepEqual(site(s,'B1').marks,[0]);
    }else if(die<=4)assert.equal(me(s).pure,2);
    else{
      s=select(act(s,'deploy',{target:'B1'}),{owner:1});
      assert.ok(s.players[1].hand.includes('ceobe'));
    }
    assert.equal(me(s).discard.includes('ceobe'),die<=4);assert.equal(copies(s,'ceobe'),1);
  }
});

test('淬羽赫默借用在场的一级样式，锁定随城市走，下轮解锁',()=>{
  let s=play(fixture('silenceAlter'),'S');
  assert.ok(options(s,'special').every(o=>s.enterprise.styles.includes(o.style)&&!['command','guard'].includes(o.style)));
  s=select(act(s,'special',{style:'park'}),{company:'bank'});
  assert.equal(me(s).levels.bank,3);assert.equal(s.remaining,1);
  assert.deepEqual(me(s).usedStyles,[]);assert.deepEqual(me(s).styles,[]);
  s=play(fixture('silenceAlter'),'T');
  assert.equal(me(s).score,1);assert.equal(O.locked(s,site(s,'A1')),true);
  assert.ok(options(s,'deploy').every(o=>site(s,o.target).area!=='A'));
  assert.equal(C.view(s,1).players[0].operatorState.lockArea,'A');
  me(s).city='B-01';
  assert.equal(O.locked(s,site(s,'A1')),false);assert.equal(O.locked(s,site(s,'B1')),true);
  s.cycle=2;
  assert.equal(O.locked(s,site(s,'B1')),false);
});

test('杰西卡可用对手的已解锁特效，付分建设只绑定一座设施，收尾按金券价加二支付',()=>{
  let s=fixture('jessicaAlter');s.players[1].levels.bank=3;
  s=select(select(play(s,'S'),{owner:1}),{company:'bank',level:3});
  assert.equal(me(s).cash,50);assert.equal(me(s).levels.bank,1);
  s=fixture('jessicaAlter');me(s).score=4;me(s).cash=100;
  const i=s.deck.findIndex(x=>x.id==='foundry-1');
  if(i>=0)[s.supply[0],s.deck[i]]=[s.deck[i],s.supply[0]];
  const f=s.supply.find(x=>x.id==='foundry-1');
  s=act(play(s,'T'),'build',{card:f.id});
  s=act(s,'place',{cell:0});
  assert.equal(me(s).score,2+f.points);assert.equal(me(s).cash,100);
  assert.equal(me(s).persistent[0].facilityId,f.id);
  const demolished=copy(s);
  Object.assign(me(demolished),{founder:'martin',underBuilt:[],blueprints:[]});
  demolished.queue=[{type:'infectedDemolish',reason:'紧急动员'}];
  const after=select(demolished,{cell:0});
  assert.equal(me(after).grid[0],null);
  assert.deepEqual(me(after).removedRoles,['jessicaAlter']);
  assert.equal(O.cleanup(me(after)).some(x=>x.type==='operatorRepay'),false);
  while(s.queue.length)s=C.act(s,s.actor,C.suggest(s,s.actor));
  const before=me(s).cash;
  s=select(cleanup(s),o=>o.payment?.cash===f.price+2);
  assert.equal(me(s).cash,before-f.price-2);
  assert.deepEqual(me(s).discard,['jessicaAlter']);
});

test('百炼嘉维尔只能前往已探索地点，清除后多放一个。指示物和移动不改变标记归属',()=>{
  let s=fixture('gavialAlter');
  Object.assign(site(s,'A-02'),{resource:'rock',amount:1,marks:[1]});
  const start=play(s,'S');
  assert.deepEqual(options(start,'select').map(o=>o.target),['A-02']);
  const moved=act(select(start,{target:'A-02'}),'deploy',{target:'B1'});
  assert.equal(me(moved).city,'A-02');assert.deepEqual(site(moved,'A-02').marks,[]);
  assert.deepEqual(site(moved,'A-01').marks,[0]);assert.deepEqual(site(moved,'B1').marks,[0]);
  s=select(play(s,'T'),{target:'A-01'});
  s=select(cleanup(s),{target:'A-02'});
  s=select(select(s,{owner:1}),{target:'B1'});
  assert.deepEqual(site(s,'B1').marks,[1]);assert.equal(me(s).persistent[0].point,'A-02');
});

test('岩蹄安保可被 W 替换，银灰无法移除，森蚺可将其调度到合法空位',()=>{
  let s=fixture('w');site(s,'A1').security=1;site(s,'B1').marks=[1];
  s=select(select(play(s,'T'),{owner:-1}),{owner:1});
  assert.deepEqual(site(s,'A1').marks,[0]);assert.equal(site(s,'A1').security,0);
  s=fixture('silverash');site(s,'A1').security=1;site(s,'B1').marks=[1];
  assert.deepEqual(options(play(s,'T'),'select').map(o=>o.owner),[1]);
  s=fixture('eunectes');
  Object.assign(site(s,'A-02'),{resource:'rock',amount:1,security:1});
  s=select(select(play(s,'S'),{target:'A-02'}),{target:'B1'});
  assert.equal(site(s,'A-02').security,0);assert.equal(site(s,'B1').security,1);
  s=fixture('eunectes');
  s.players[1].founder='paul';
  Object.assign(site(s,'A-02'),{resource:'rock',amount:1,marks:[1],gang:1,gangOwner:1});
  s=select(select(play(s,'S'),{target:'A-02'}),{target:'B1'});
  assert.equal(site(s,'A-02').gang,0);assert.equal(site(s,'B1').gang,1);
  assert.deepEqual(site(s,'B1').marks,[1]);assert.equal(site(s,'B1').gangOwner,1);
});

test('十二张角色在三种人数、两种资源条件、四种顺序下均能完成结算且保留唯一实体牌',()=>{
  for(const n of [2,3,4])for(const stocked of [true,false])for(const {id} of cards)for(const order of ['S','T','ST','TS']){
    let s=fixture(id,n);
    for(const p of s.players){
      p.cash=stocked?50:0;
      p.rock=p.ore=p.iron=stocked?4:0;
      if(stocked)p.levels={rhodes:2,bank:3,raythean:5,hyde:3};
    }
    if(stocked)for(const [i,r] of s.routes.entries())if(i%2===1)r.marks=[i%n];
    s=play(s,order);
    const label=[n,stocked,id,order].join('/');
    let actions=0;
    while(s.queue.length){
      assert.ok(++actions<45,label+' / '+s.queue[0].type);
      s=C.act(s,s.actor,C.suggest(s,s.actor));
    }
    assert.equal(copies(s,id),1,label);
    assert.equal(s.actor,0,label);assert.equal(s.remaining,1,label);
  }
});
