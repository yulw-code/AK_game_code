'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const C=require('../core/engine.js');
const Boards=require('../core/companies.js');
const Cards=require('../core/enterprise-cards.js');
const D=require('../core/data.js');
const me=s=>s.players[0];
const view=(s,seat=s.actor)=>C.view(s,seat);
const options=(s,kind)=>view(s).options.filter(x=>!kind||x.kind===kind);
const sites=s=>s.points.concat(s.routes);
const site=(s,id)=>sites(s).find(x=>x.id===id);
const copy=x=>JSON.parse(JSON.stringify(x));
const players=n=>Array.from({length:n},(_,seat)=>({name:'玩家'+seat}));
const newGame=(n=3)=>C.create({seed:167,players:players(n),enterprise:true,infected:true});

function take(s,kind,match={}){
  const v=view(s);
  const opt=v.options.find(o=>o.kind===kind&&(typeof match==='function'?match(o):
    Object.entries(match).every(([key,val])=>o[key]===val)));
  assert.ok(opt,[v.prompt,kind,JSON.stringify(match),...v.options.map(o=>o.label)].join(' / '));
  assert.ok(!('_ai' in opt));
  // Every decision is made through the engine after serializing the exact
  // pending queue. This also covers recovery between private choices.
  return C.act(copy(s),s.actor,{id:opt.id});
}
const select=(s,match)=>take(s,'select',match);
function table(n=3,founder='agnes',extra='bank'){
  let s=newGame(n);
  const founders=[founder,...['tiago','pioneer','agnes','martin'].filter(id=>id!==founder)];
  for(let i=n-1;i>=0;i--)s=take(s,'founder',{founder:founders[i]});
  delete s.companyDraft;
  Object.assign(s,{phase:'action',actor:0,cycle:1,round:3,remaining:1});
  const ids=['stonehoove','maylander','rhodes',extra];
  s.enterprise.companies=ids;
  s.enterprise.styles=Cards.stylesFor(true).map(st=>st.id).concat('relay');
  Boards.setup(s);
  const starts=s.points.filter(x=>x.color==='green');
  for(const p of s.players){
    const point=starts[p.seat];
    p.city=point.id;
    Object.assign(point,{city:p.seat,resource:'ore',amount:1});
    Object.assign(p,{cash:30,hand:['elysium','cannot','texas','mountain'],cover:'liskarm'});
    p.levels=Object.fromEntries(ids.map(id=>[id,1]));
  }
  return s;
}
function choose(s,company,mode='level'){
  s.queue=[{type:'chooseCompany',mode,reason:'企业测试'}];
  return select(s,{company});
}
function trigger(s,company,level){
  const p=s.players[s.actor];
  p.levels[company]=Math.max(level,p.levels[company]);
  return select(choose(s,company,'trigger'),{level});
}
function medal(s,id){
  s.players[s.actor].levels.maylander=3;
  return select(choose(s,'maylander'),{medal:id});
}
function place(s,id,cell=0){
  const facility=Cards.facilities(true).concat(Cards.martinFacilities()).find(x=>x.id===id);
  assert.ok(facility);
  s.queue=[{type:'place',facility}];
  return take(s,'place',{cell});
}
function fill(s,cells){
  for(const [key,color] of Object.entries(cells))me(s).grid[key]={id:'f'+key,color,used:false,name:'设施',points:0};
}
function held(s,id,count=1){
  const p=me(s);
  p.styleCounts[id]=count;
  p.styles.push(id);
  p.charges[id]=2;
}

test('仅感染者启用新企业板、6 张公共设施和 3 个样式，旧局仍使用原罗德岛',()=>{
  for(const flag of [false,null,undefined,1,'true']){
    assert.equal(Boards.available(flag).length,8);
    assert.equal(Boards.companyOf('maylander',flag),undefined);
    assert.equal(Cards.facilities(flag).length,3);
    assert.equal(Cards.stylesFor(flag).length,6);
    assert.deepEqual(Boards.levelsFor('rhodes',null,flag).filter(x=>x.trigger).map(x=>x.level),[1,2,4]);
  }
  const s=newGame(),deck=s.deck.concat(s.supply);
  assert.equal(deck.length,D.facilities().length+9);
  assert.equal(deck.filter(x=>x.effect==='settlement').length,3);
  assert.equal(deck.filter(x=>x.effect==='rhodesOffice').length,3);
  assert.ok(deck.every(x=>x.effect!=='urban'&&x.effect!=='coreTower'));
  assert.equal(Cards.stylesFor(true).length,9);
  assert.deepEqual(Cards.stylesFor(true).slice(-3).map(x=>[x.pattern,x.points,x.level,x.special]),[
    [['B.','YR'],3,1,false],[['.X.','YYR'],4,1,false],[['Y..','RY.','BBR'],6,2,true]
  ]);
  const boards=Boards.available(true);
  assert.equal(boards.length,10);
  assert.equal(new Set(boards.map(x=>x.id)).size,10);
  assert.deepEqual(Boards.levelsFor('rhodes',null,true).filter(x=>x.trigger).map(x=>x.level),[1,2,3]);
  assert.deepEqual(Boards.levelsFor('maylander',null,true).filter(x=>x.trigger).map(x=>x.level),[1,2,3]);
  assert.equal(s.enterprise.operators.length,16);
  const legacy=C.create({players:players(3),seed:167,enterprise:true});
  assert.equal(legacy.infected,undefined);
  assert.equal(legacy.supply.length+legacy.deck.length,D.facilities().length+3);
  assert.equal(legacy.players[0].hand.length,7);
  assert.equal(Cards.martinFacilities().length,9);
  assert.notEqual(Cards.martinFacilities()[0],Cards.martinFacilities()[0]);
});

test('感染者公开桌面只初始化在场企业的标记、合约和授勋，其他玩家看不到未选企业',()=>{
  let s=newGame(2);
  s=take(take(s,'founder'),'founder');
  s.companyDraft.offers=[['stonehoove','rhodes','john','rim'],['maylander','hyde','bank','blacksteel']];
  for(const pair of [['stonehoove','rhodes'],['maylander','hyde']]){
    for(const company of pair)s=take(s,'company',{company});
    s=take(s,'confirm');
  }
  const v=view(s);
  assert.equal(s.phase,'start');
  assert.equal(v.enterprise.operatorCount,16);
  assert.deepEqual(v.enterprise.security,{remaining:8,contracts:2,holders:[]});
  assert.deepEqual(v.enterprise.medals,{available:['A','B','C','D'],holders:[]});
  assert.deepEqual(v.enterprise.companies.map(c=>c.id),['stonehoove','rhodes','maylander','hyde']);
  assert.equal(v.enterprise.companies[1].levels[2].trigger,true);
  assert.ok(!('operators' in v.enterprise));
  s.enterprise.companies=['bank','hyde','rim','john'];
  assert.deepEqual(Boards.view(s),{});
});

test('新罗德岛 3 级改为触发式取回角色，4 级秘密全牌堆挑选，5 级计分',()=>{
  let s=table(4);
  const p=me(s);p.levels.rhodes=2;p.discard.push('morphB');
  s=choose(s,'rhodes');
  assert.equal(s.queue.length,0);
  const hand=me(s).hand.slice();
  s=select(trigger(s,'rhodes',3),{card:'morphB'});
  assert.deepEqual(me(s).hand,['morphB']);
  assert.deepEqual(me(s).discard,hand);
  assert.equal(me(s).cash,40);
  const initial=s.enterprise.operators.slice();
  s=choose(s,'rhodes');
  assert.equal(s.queue[0].private,true);
  assert.deepEqual(options(s,'select').map(x=>x.card),initial.slice().sort());
  const card=initial.at(-1);
  const common=view(s,1);
  s=select(s,{card});
  assert.deepEqual(view(s,1),common);
  assert.ok(!options(s).some(o=>o.card===me(s).cover));
  s=take(s,'back');
  assert.deepEqual(options(s,'select').map(x=>x.card),initial.slice().sort());
  s=select(select(s,{card}),{card:'morphB'});
  assert.deepEqual(me(s).hand,[card]);
  assert.deepEqual(me(s).removedRoles,['morphB']);
  assert.equal(s.enterprise.operators.length,15);
  assert.ok(!s.enterprise.operators.includes(card));
  assert.deepEqual(view(s,1).players[0].removedRoles,['morphB']);
  s=choose(s,'rhodes');
  assert.equal(me(s).score,2);
  assert.equal(s.queue.length,0);
});

test('感染者普通特派不要求罗德岛入局，二到四人均看三张，可以换出流形弃牌',()=>{
  for(const n of [2,3,4]){
    let s=table(n);
    s.enterprise.companies[2]='hyde';
    me(s).discard=['morphC'];me(s).morphCovers=['morphA'];
    s=place(s,'rhodesOffice-yellow');
    s=select(s,{mode:'dispatch'});
    const cards=s.enterprise.operators.slice(0,3);
    assert.deepEqual(options(s,'select').map(x=>x.card),cards);
    assert.equal(view(s,1).options.length,0);
    s=select(s,{card:cards[1]});
    assert.ok(!options(s).some(o=>o.card==='morphA'));
    s=select(s,{card:'morphC'});
    assert.deepEqual(me(s).discard,[]);
    assert.deepEqual(me(s).removedRoles,['morphC']);
    assert.ok(me(s).hand.includes(cards[1]));
  }
});

test('指定企业特效可借用未解锁的单一等级，不改变自己合作等级',()=>{
  let s=table();
  me(s).levels.maylander=0;
  s.queue=[{type:'companyTrigger',company:'maylander',level:1,force:true}];
  assert.deepEqual(options(s).map(x=>x.level),[1]);
  s=select(s);
  assert.equal(options(s).length,6);
  s=select(s,o=>o.reward.rock===1&&o.reward.ore===1);
  const p=me(s);
  assert.deepEqual([p.cash,p.rock,p.ore,p.iron,p.levels.maylander],[34,1,1,0,0]);
});

test('岩蹄 1 级先移除再二选一，调动可返回重选，不占用玩家标记',()=>{
  let s=table();
  const [a,b,c]=s.routes.map(x=>x.id);
  site(s,a).marks.push(1);
  const stock=view(s).players[0].markers;
  s=select(trigger(s,'stonehoove',1),{owner:1,target:a});
  assert.deepEqual(options(s).map(o=>o.mode),['place']);
  s=select(s,{mode:'place'});
  assert.ok(!options(s).some(o=>s.points.map(x=>x.id).includes(o.target)));
  s=select(s,{target:a});
  assert.equal(site(s,a).security,1);
  assert.equal(view(s).players[0].markers,stock);
  assert.equal(view(s).enterprise.security.remaining,7);
  site(s,c).marks.push(1);
  s=select(trigger(s,'stonehoove',1),{owner:1,target:c});
  s=select(s,{mode:'move'});
  s=take(select(s,{target:a}),'back');
  assert.equal(site(s,a).security,1);
  s=select(s,{target:a});
  assert.ok(!options(s).some(o=>o.target===a));
  s=select(s,{target:b});
  s=select(select(s,{target:b}),{target:c});
  assert.deepEqual([a,b,c].map(id=>site(s,id).security),[0,0,1]);
  assert.equal(view(s).enterprise.security.remaining,7);
  assert.equal(s.queue.length,0);
});

test('岩蹄 2 级放两个标记，移除自己的影响力后升级，可拒绝升级',()=>{
  let s=table();
  const [a,b,c]=s.routes.filter(r=>r.slots>=2).map(x=>x.id);
  site(s,a).marks.push(0);
  site(s,b).marks.push(1);
  s=trigger(s,'stonehoove',2);
  s=select(select(s,{target:a}),{target:c});
  assert.equal(view(s).enterprise.security.remaining,6);
  assert.deepEqual(options(s,'select').map(o=>o.target),[a]);
  const skip=take(s,'skip');
  assert.deepEqual(site(skip,a).marks,[0]);
  assert.equal(me(skip).levels.stonehoove,2);
  s=select(s,{target:a});
  assert.equal(me(s).levels.stonehoove,3);
  assert.equal(me(s).score,1);
  assert.equal(site(s,a).security,1);
  assert.deepEqual(site(s,a).marks,[]);
});

test('岩蹄 4 级替换并移动，新旧企业特效均可处理无主标记',()=>{
  let s=table(3,'agnes','blacksteel');
  const [a,b,c]=s.routes.map(x=>x.id);
  site(s,a).security=1;site(s,b).security=1;
  s=select(trigger(s,'stonehoove',4),{owner:-1,target:a});
  assert.deepEqual(site(s,a).marks,[0]);
  assert.equal(site(s,a).security,0);
  s=select(select(s,{target:b}),{target:c});
  assert.equal(site(s,c).security,1);
  s=select(trigger(s,'blacksteel',1),{target:c,owner:-1});
  assert.equal(view(s).enterprise.security.remaining,8);
  s=table(3,'agnes','rim');
  const x=s.points.find(x=>!x.resource&&x.color!=='red');
  Object.assign(x,{resource:'rock',security:1,amount:1});
  s=select(trigger(s,'rim',2),{target:x.id,owner:-1});
  assert.deepEqual(site(s,x.id).marks,[0]);
  assert.equal(site(s,x.id).security,0);
  assert.equal(me(s).cash,26);
});

test('岩蹄 5 级全桌八个标记与两份合约分别封顶，已满仍可取得至纯源石',()=>{
  let s=table();
  for(let i=0;i<7;i++)s.routes[i].security=1;
  const r=s.routes[7];
  me(s).levels.stonehoove=4;
  s=select(choose(s,'stonehoove'),{target:r.id});
  assert.deepEqual(view(s).enterprise.security,{remaining:0,contracts:1,holders:[0]});
  assert.equal(me(s).pure,1);
  for(const seat of [1,2]){
    s.actor=seat;
    s.players[seat].levels.stonehoove=4;
    s=choose(s,'stonehoove');
    assert.equal(s.queue.length,0);
    assert.equal(s.players[seat].pure,1);
    assert.equal(s.players[seat].contract,seat===1);
  }
  assert.deepEqual(view(s).enterprise.security,{remaining:0,contracts:0,holders:[0,1]});
  assert.equal(sites(s).reduce((n,x)=>n+x.security,0),8);
});

test('合约按区域内每两个岩蹄标记补一个控制力，双方同时得到加成',()=>{
  const s=table();
  me(s).contract=true;s.players[1].contract=true;
  const r=s.routes.find(x=>x.slots>=2);
  const totals=()=>view(s).areas.find(a=>a.id===r.area).totals;
  const before=totals();
  r.security=1;
  assert.deepEqual(totals(),before);
  r.security=2;
  assert.deepEqual(totals(),before.map((x,i)=>x+(i<2?1:0)));
});

test('梅兰德 2 级额外探索经过事件再撤回自己的影响力，不消耗主要行动',()=>{
  let s=table();
  const old=s.routes[0].id;
  site(s,old).marks.push(0);
  s=trigger(s,'maylander',2);
  assert.ok(options(s).every(o=>o.kind==='explore'));
  const {target,cost}=options(s)[0];
  s=take(s,'explore',{target});
  assert.equal(me(s).cash,30-cost);
  assert.equal(s.remaining,1);
  assert.equal(s.queue[0].type,'event');
  for(let i=0;i<10&&s.queue[0]?.type!=='companyRemoveOwn';i++){
    const next=C.suggest(s,s.actor);assert.ok(next);
    s=C.act(s,s.actor,next);
  }
  assert.equal(s.queue[0].type,'companyRemoveOwn');
  assert.ok(site(s,target).marks.includes(0));
  s=select(s,{target:old});
  assert.deepEqual(site(s,old).marks,[]);
  assert.equal(s.remaining,1);
  assert.equal(s.queue.length,0);
});

test('梅兰德 3 级可用异客代付，4 级授勋是一次性升级奖励，5 级额外 2 分',()=>{
  let s=table();
  me(s).iron=2;me(s).persistent.push({id:'passenger',markers:2});
  s=trigger(s,'maylander',3);
  assert.equal(me(s).score,2);
  assert.equal(me(s).iron,0);
  assert.deepEqual(me(s).discard,['passenger']);
  s=medal(s,'D');
  assert.equal(me(s).score,3);
  assert.deepEqual(view(s).enterprise.medals,{available:['A','B','C'],holders:[{seat:0,medal:'D',used:true}]});
  assert.ok(options(choose(copy(s),'maylander','trigger')).every(o=>o.level!==4));
  s=choose(s,'maylander');
  assert.equal(me(s).score,5);
  s.actor=1;s.players[1].levels.maylander=3;
  s=choose(s,'maylander');
  assert.deepEqual(options(s).map(o=>o.medal),['A','B','C']);
});

test('授勋 A 只允许一次快速行动，触发特效无需主要行动或翻开角色牌',()=>{
  let s=medal(table(),'A');
  const action=options(s,'tactic').find(x=>x.tactic==='medal');
  assert.equal(action.scope,'quick');
  assert.equal(action.name,'梅兰德授勋 A');
  s=take(s,'tactic',{tactic:'medal'});
  s=select(select(s,{company:'bank'}),{level:1});
  assert.deepEqual([me(s).cash,s.remaining,me(s).medalUsed,me(s).cover],[38,1,true,'liskarm']);
  assert.ok(!options(s).some(o=>o.tactic==='medal'));
  assert.deepEqual(view(s,1).enterprise.medals.holders,[{seat:0,medal:'A',used:true}]);
});

test('授勋 B 在收尾选择资源并移动一次，之后仍保留',()=>{
  let s=medal(table(),'B');
  const [a,b]=s.routes.map(x=>x.id);
  site(s,a).marks.push(0);
  Object.assign(s,{actor:s.players.length-1,cycle:2,remaining:0});
  s=take(s,'end');
  for(let i=0;i<s.players.length;i++)s=take(s,'confirm');
  assert.equal(s.phase,'cleanup');
  assert.equal(s.actor,0);
  assert.equal(options(s).length,3);
  const {cash,iron}=me(s);
  s=select(s,o=>o.reward.iron===1);
  assert.equal(me(s).cash,cash+3);
  assert.equal(me(s).iron,iron+1);
  s=take(take(s,'shift',{target:a}),'shift',{target:b});
  assert.deepEqual(site(s,a).marks,[]);
  assert.deepEqual(site(s,b).marks,[0]);
  for(let i=0;i<20&&s.phase==='cleanup';i++)s=C.act(s,s.actor,C.suggest(s,s.actor));
  assert.equal(s.round,4);
  assert.equal(Boards.cleanup(s,me(s))[0].type,'companyMedalB');
});

test('授勋 C 清空两条不同航道并免费通行，普通玩家和岩蹄均被移除且无人额外得分',()=>{
  let s=table();
  const [a,b]=s.routes.filter(r=>r.slots>=2).map(x=>x.id);
  site(s,a).marks.push(0,1);
  site(s,b).marks.push(2);site(s,b).security=1;
  s=medal(s,'C');
  assert.equal(me(s).cash,50);
  s=select(s,{target:a});
  assert.ok(!options(s).some(x=>x.target===a));
  s=select(s,{target:b});
  for(const id of [a,b]){
    const r=site(s,id);
    assert.ok(r.road);
    assert.equal(r.security,0);
    assert.deepEqual(r.marks,[]);
  }
  assert.deepEqual(s.players.map(p=>p.score),[0,0,0]);
  assert.equal(s.enterprise.roads,6);
  assert.equal(me(s).medalUsed,true);
});

test('罗德岛办事处可提升两家不同企业，先完成第一家即时奖励再选择第二家',()=>{
  let s=table();
  me(s).levels.maylander=3;
  s=select(place(s,'rhodesOffice-red'),{mode:'partners'});
  s=select(s,{company:'maylander'});
  assert.equal(s.queue[0].type,'companyMedal');
  s=select(s,{medal:'D'});
  assert.equal(me(s).score,1);
  assert.ok(!options(s).some(o=>o.company==='maylander'));
  s=select(s,{company:'stonehoove'});
  assert.equal(s.queue.length,0);
  assert.deepEqual(me(s).levels,{stonehoove:2,maylander:4,rhodes:1,bank:1});
});

test('临时聚居点与罗德岛办事处依名称唯一，价目和资源费用来自牌面',()=>{
  const facilities=Cards.facilities(true);
  const settlements=facilities.filter(c=>c.effect==='settlement');
  const offices=facilities.filter(c=>c.effect==='rhodesOffice');
  assert.deepEqual(settlements.map(c=>[c.price,c.unique,c.color]),Array(3).fill([11,true,'wild']));
  assert.deepEqual(offices.map(c=>[c.price,c.unique,c.color]),['red','yellow','blue'].map(x=>[14,true,x]));
  assert.deepEqual(offices.filter(c=>c.trial).map(c=>c.color),['red','blue']);
  assert.ok(offices.filter(c=>c.trial).every(c=>c.detail.includes('试玩费用')));
  assert.deepEqual(settlements[0].cost,{rock:0,ore:1,iron:2,pure:0,cash:0});
  assert.deepEqual(offices[0].cost,{rock:1,ore:1,iron:2,pure:0,cash:0});
  const s=table(3,'martin');
  s.supply=[settlements[1],offices[1],facilities[0]];
  me(s).grid[0]=settlements[0];
  me(s).underBuilt=[offices[0]];
  assert.deepEqual(options(s,'build').map(o=>o.card),[facilities[0].id]);
});

test('仅使用聚居点宣告的样式可将其放回盒中，保留得分并同步移出附属干员',()=>{
  let s=place(table(),'settlement-1');
  fill(s,{1:'yellow',3:'blue',4:'yellow'});
  me(s).persistent=[{id:'jessicaAlter',facilityId:'settlement-1',price:11},{id:'mudrock'}];
  const other=take(s,'style',o=>o.style==='relay'&&!o.cells.includes(0));
  assert.equal(other.queue.length,0);
  assert.equal(me(other).grid[0].used,false);
  s=take(s,'style',o=>o.style==='relay'&&o.cells.includes(0));
  assert.equal(s.queue[0].type,'expansionSettlement');
  const skipped=take(s,'skip');
  assert.ok(me(skipped).grid[0].used);
  assert.equal(me(skipped).cash,30);
  assert.equal(me(skipped).persistent.length,2);
  s=select(s,{cell:0});
  assert.equal(me(s).grid[0],null);
  assert.equal(me(s).cash,42);
  assert.equal(me(s).score,2);
  assert.deepEqual(me(s).persistent,[{id:'mudrock'}]);
  assert.deepEqual(me(s).removedRoles,['jessicaAlter']);
  assert.equal(me(s).styleCounts.relay,1);
});

test('城区管理中心只取回Ⅱ级样式标记，最后一枚用完才移除对应行动',()=>{
  for(const count of [1,2]){
    let s=table();
    fill(s,{0:'blue',3:'yellow',4:'red'});
    held(s,'corporateOffice',count);
    const before=view(s).players[0].markers;
    s=take(s,'style',{style:'districtOffice'});
    assert.deepEqual(options(s,'select').map(x=>x.style),['corporateOffice']);
    s=select(s,{style:'corporateOffice'});
    assert.equal(me(s).pure,1);
    assert.equal(me(s).score,3);
    assert.equal(view(s).players[0].markers,before);
    assert.equal(me(s).charges.corporateOffice,count===1?undefined:2);
    assert.equal(me(s).styles.includes('corporateOffice'),count===2);
    assert.equal(me(s).styleCounts.corporateOffice||0,count-1);
  }
});

test('新兴建筑群支持蓝或红色，追加建设必须照付、非多彩且空地，不能用马丁覆盖',()=>{
  for(const color of ['blue','red']){
    let s=table(3,'martin');
    fill(s,{1:color,3:'yellow',4:'yellow',5:'red'});
    me(s).grid[0]={name:'可被覆盖',color:'blue',points:-1,used:true};
    s.routes[0].marks.push(0);
    s.supply=[Cards.facilities(true)[3],Cards.facilities(true)[0]];
    s=take(s,'style',o=>o.style==='newBuildings'&&o.cells.join(',')==='1,3,4,5');
    assert.equal(s.queue[0].type,'construct');
    assert.ok(s.queue[0].emptyOnly&&s.queue[0].nonWild);
    assert.deepEqual(options(s,'build').map(o=>o.card),['bureau-red']);
    s=take(s,'build');
    assert.equal(me(s).cash,7);
    assert.equal(s.remaining,1);
    assert.ok(options(s,'place').every(o=>me(s).grid[o.cell]===null));
    s=take(s,'place');
    assert.equal(me(s).score,5);
  }
});

test('综合企业办公区连续提升同一家两级并触发一次，已翻牌时不能启动',()=>{
  let s=table();
  held(s,'corporateOffice');
  s.cardPlayed=true;
  assert.ok(!options(s,'special').some(o=>o.style==='corporateOffice'));
  s.cardPlayed=false;
  s=take(s,'special',{style:'corporateOffice'});
  assert.equal(s.remaining,0);
  assert.equal(s.forbidCard,true);
  assert.equal(me(s).charges.corporateOffice,1);
  s=select(s,{company:'bank'});
  assert.equal(me(s).levels.bank,3);
  assert.deepEqual(options(s).map(x=>x.level),[1,3]);
  s=select(s,{level:3});
  assert.deepEqual(s.players.map(p=>p.cash),[50,34,34]);
  assert.equal(options(s,'reveal').length,0);
});

test('马丁的 9 张城市化区域独立于公共供应，建设时指定对手分别按核心指挥塔数量结算',()=>{
  const templates=Cards.martinFacilities();
  assert.equal(new Set(templates.map(f=>f.id)).size,9);
  assert.equal(templates.filter(f=>f.unique).length,0);
  assert.deepEqual([...new Set(templates.map(f=>[f.color,f.points,f.price,f.cost.rock,f.cost.ore,f.cost.iron].join('/')))],
    ['red/0/13/2/1/1','blue/1/20/2/2/2','yellow/1/24/1/2/4']);
  for(const color of ['blue','yellow']){
    let s=table(3,'martin');
    me(s).grid[11]=Cards.coreTower();
    s=place(s,'urban-'+color+'-1');
    assert.deepEqual(options(s).map(o=>o.owner),[1,2]);
    s=select(s,{owner:2});
    assert.equal(s.actor,0);
    assert.equal(s.queue.length,0);
    assert.deepEqual(s.players.map(p=>p.cash),color==='blue'?[54,30,42]:[30,30,30]);
    assert.deepEqual(s.players.map(p=>p.pure),color==='yellow'?[2,0,1]:[0,0,0]);
  }
  const visitor=place(table(),'urban-blue-2');
  assert.deepEqual(visitor.players.map(p=>p.cash),[42,30,30]);
  assert.equal(visitor.queue.length,0);
});

test('马丁红色区域跨座位部署，行动完成后回到建设者，复制入场不再额外指定对手',()=>{
  let s=table(3,'martin');
  me(s).grid[11]=Cards.coreTower();
  s=select(place(s,'urban-red-1'),{owner:2});
  for(const [i,seat] of [0,0,2].entries()){
    assert.equal(s.actor,seat);
    s=take(s,'deploy',{target:s.routes[i].id});
    assert.deepEqual(s.routes[i].marks,[seat]);
  }
  assert.equal(s.actor,0);
  assert.equal(s.queue.length,0);
  s.queue=[{type:'copy',cell:1}];
  s=select(s,{cell:0});
  assert.equal(s.queue[0].type,'deploy');
  s=take(take(s,'deploy'),'deploy');
  assert.equal(s.queue.length,0);
  assert.equal(s.actor,0);
});

test('海德兄弟刷新供应时，多层被覆盖设施都作为独立牌洗回，不丢牌或携带底牌',()=>{
  let s=table(3,'martin','hyde');
  const [a,b]=Cards.martinFacilities();
  const bottom=s.supply[0];
  b.beneath=[bottom];a.beneath=[b];s.supply[0]=a;
  const expected=[a.id,b.id,bottom.id,...s.supply.slice(1).concat(s.deck).map(x=>x.id)].sort();
  me(s).rock=6;
  s=trigger(s,'hyde',4);
  const cards=s.deck.concat(s.supply);
  assert.equal(s.supply.length,6);
  assert.deepEqual(cards.map(x=>x.id).sort(),expected);
  assert.ok(cards.every(f=>!f.beneath));
  assert.equal(s.queue[0].free,true);
});

test('临时聚居点移出时只恢复同一格最近被覆盖的旧设施，不重复入场',()=>{
  let s=place(table(3,'martin'),'settlement-2');
  fill(s,{1:'yellow'});
  me(s).underBuilt=[
    {id:'bottom',name:'旧设施',color:'red',used:false,underCell:0},
    {id:'camp-1',name:'简陋工程营',color:'wild',used:true,underCell:0,effect:'construct'},
    {id:'elsewhere',name:'另一格',color:'red',used:false,underCell:9}
  ];
  s=take(s,'style',o=>o.style==='relay'&&o.cells.includes(0));
  s=select(s,{cell:0});
  assert.deepEqual(me(s).underBuilt.map(f=>f.id),['bottom','elsewhere']);
  assert.deepEqual(me(s).grid[0],{id:'camp-1',name:'简陋工程营',color:'wild',used:true,effect:'construct'});
  assert.equal(me(s).cash,42);
  assert.equal(s.queue.length,0);
});

test('合约仅在正常采集时增加岩蹄资源点，自己也有标记时同一个点只采一次',()=>{
  let s=table(3,'agnes','rim');
  me(s).contract=true;
  const [first,second]=s.points.filter(x=>!x.resource&&x.color!=='red'&&x.slots>=2);
  for(const x of [first,second])Object.assign(x,{security:1,resource:'iron',amount:2});
  second.marks.push(0);
  const extra=trigger(copy(s),'rim',4);
  assert.equal(extra.queue[0].type,'extraCollect');
  assert.deepEqual(extra.queue[0].collection.targets.slice().sort(),[me(s).city,second.id].sort());
  assert.equal(extra.queue[0].collection.gain.iron,2);
  Object.assign(s,{actor:s.players.length-1,cycle:2,remaining:0});
  s=take(s,'end');
  assert.equal(s.phase,'collect');
  assert.deepEqual(s.collection.targets.slice().sort(),[me(s).city,first.id,second.id].sort());
  assert.equal(s.collection.gain.iron,4);
  assert.equal(s.collection.targets.filter(id=>id===second.id).length,1);
});

test('授勋 C 清场会中断给多萝西收回标记，再把第二条航道的选择交还授勋者',()=>{
  let s=table();
  const r=s.routes[0];
  r.marks.push(1);
  s.players[1].persistent.push({id:'dorothy',markers:0,facilities:[]});
  s=select(medal(s,'C'),{target:r.id});
  assert.equal(s.actor,1);
  assert.equal(s.queue[0].type,'operatorReceive');
  s=take(s,'select');
  assert.equal(s.players[1].persistent[0].markers,1);
  assert.equal(s.actor,0);
  assert.equal(s.queue[0].type,'companyMedalRoad');
  assert.equal(s.queue[0].index,2);
  assert.ok(options(s).every(o=>o.target!==r.id));
  s=select(s);
  assert.equal(s.enterprise.roads,6);
});

test('普通特派只剩两张或牌堆已空仍允许洗回得分，不会卡在私密步骤',()=>{
  for(const n of [0,2]){
    let s=table(4);
    s.enterprise.operators=s.enterprise.operators.slice(0,n);
    s=select(place(s,'rhodesOffice-blue'),{mode:'dispatch'});
    assert.equal(options(s,'select').length,n);
    s=take(s,'confirm');
    assert.equal(me(s).score,1);
    assert.equal(s.queue.length,0);
    assert.equal(s.enterprise.operators.length,n);
  }
});
