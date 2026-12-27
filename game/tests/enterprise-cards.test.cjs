'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../core/engine.js'),D=require('../core/data.js');
const O=require('../core/operators.js'),E=require('../core/enterprise-cards.js');
const copy=x=>JSON.parse(JSON.stringify(x));
const site=(s,id)=>[...s.routes,...s.points].find(x=>x.id===id);
const options=(s,kind)=>C.view(s,s.actor).options.filter(o=>o.kind===kind);
const me=s=>s.players[0];
const count=(s,owner)=>[...s.routes,...s.points].reduce((n,x)=>n+x.marks.filter(i=>i===owner).length,0);
const ids=['passenger','kaltsit','dorothy','silverash','eunectes','w','mudrock','closure'];
const select=(s,where)=>take(s,'select',where);
function take(s,kind,where={}){
  const v=C.view(s,s.actor);
  const o=v.options.find(x=>x.kind===kind&&(typeof where==='function'?where(x):
    Object.entries(where).every(([key,value])=>x[key]===value)));
  assert.ok(o,[kind,JSON.stringify(where),v.prompt,...v.options.map(x=>x.label)].join(' / '));
  assert.equal(o._ai,undefined);
  // A save may be reopened between any two prompts, including the two effects.
  const next=C.act(copy(s),s.actor,{id:o.id});
  assert.equal(JSON.stringify(next).includes('undefined'),false);
  return next;
}

// Normalize public positions and company levels in an enterprise state. Give
// the active player the card under test without depending on the dispatch RNG.
function fixture(card='tin',n=3){
  const s=C.create({enterprise:true,seed:43,players:Array.from({length:n},(_,i)=>({name:'玩家'+i}))});
  delete s.companyDraft;
  Object.assign(s,{phase:'action',actor:0,first:0,cycle:1,remaining:1});
  const companies=['rhodes','bank','raythean','hyde'];
  Object.assign(s.enterprise,{companies,lab:null,operators:ids.filter(id=>id!==card),styles:E.styles.map(c=>c.id)});
  for(const p of s.players){
    p.city=['A-01','B-02','C-01','G-01'][p.seat];
    Object.assign(site(s,p.city),{city:p.seat,amount:1,resource:'rock'});
    p.levels={rhodes:3,bank:1,raythean:1,hyde:1};
    p.hand=['elysium','cannot','texas','mountain'];
    p.cover=p.seat?'liskarm':card;
    p.cash=30;
  }
  return s;
}
function activateStyle(id){
  const s=fixture(),p=me(s);
  p.styles=[id];p.styleCounts[id]=1;
  if(E.styles.find(x=>x.id===id).level===2)p.charges[id]=2;
  return s;
}
function cleanup(s){
  Object.assign(s,{cycle:2,actor:s.players.length-1,remaining:0});
  s=take(s,'end');
  for(let i=0;i<s.players.length;i++)s=take(s,'confirm');
  return s;
}
function supply(s,...cards){
  const deck=s.supply.concat(s.deck);
  const ordered=cards.map(id=>deck.splice(deck.findIndex(f=>f.id===id),1)[0]);
  assert.deepEqual(ordered.map(f=>f.id),cards);
  s.supply=ordered.slice(0,6);
  s.deck=ordered.slice(6).concat(deck);
}

test('八名干员只在企业牌堆中，黄牌留场、红牌归盒与普通弃牌互不混用',()=>{
  assert.deepEqual(O.roles.map(r=>r.id),ids);
  assert.deepEqual(O.roles.filter(r=>r.tacticType==='once').map(r=>r.id),['kaltsit','silverash','w']);
  assert.deepEqual(O.roles.filter(r=>r.tacticType==='persistent').map(r=>r.id),['passenger','dorothy','mudrock','closure']);
  for(const id of ids){
    for(const order of ['S','T','ST','TS']){
      const effects=O.roleEffects(id,order);
      assert.deepEqual(copy(effects),effects);
      const normal=order==='S'||id==='eunectes';
      assert.equal(effects.at(-1).type,normal?'discard':'operatorFinish');
    }
  }
  assert.equal(O.roleEffects('texas','S'),null);
  assert.equal(O.reserved({}),0);assert.equal(O.credit({}),0);
  assert.deepEqual(O.stored({}),[]);assert.deepEqual(O.cleanup({}),[]);
  assert.deepEqual(O.view(null,{},0),{persistent:[]});
  const base=C.create({seed:3,players:[{},{}]});
  assert.equal(base.players[0].hand.length,5);
  assert.equal(base.deck.length+base.supply.length,41);
  assert.equal(base.enterprise,undefined);
});

test('每个版图只替换两张同名事件，图标、产出与原奖励顺序保留',()=>{
  for(const n of [2,3,4]){
    const base=D.events(n),decks=E.events(copy(base));
    E.events(decks);
    assert.deepEqual(decks.green,base.green);
    for(const [color,id,index,effect] of [['yellow','cave',2,'expansionCave'],['red','platform',0,'expansionPlatform']]){
      assert.equal(decks[color].length,base[color].length);
      const old=base[color].find(c=>c.sourceId===id),next=decks[color].find(c=>c.sourceId===id+'-e');
      assert.equal(next.rewards.length,3);assert.equal(next.rewards[index].effect,effect);
      assert.deepEqual({...next,sourceId:id,rewards:next.rewards.filter(o=>!o.effect)},old);
    }
  }
  assert.deepEqual(E.facilities().map(f=>f.color),['red','yellow','blue']);
  assert.equal(new Set(E.facilities().map(f=>f.id)).size,3);
  assert.deepEqual(E.styles.map(c=>c.level),[1,1,1,1,2,2]);
  const s=fixture();
  assert.equal(s.deck.length+s.supply.length,44);
});

test('异客按对手余量取普通资源，仓库占用标记，每笔最多替代 2 份，耗尽才弃牌',()=>{
  let s=fixture('passenger');
  s.players[1].rock=7;s.players[2].iron=3;
  s=take(s,'reveal',{order:'ST'});
  assert.equal(Math.max(...options(s,'select').map(o=>o.count)),4);
  assert.ok(!options(s,'select').some(o=>o.owner===2&&o.key==='iron'&&o.count>3));
  s=select(s,{owner:1,key:'rock',count:4});
  assert.equal(me(s).rock,4);assert.equal(s.players[1].rock,3);
  assert.equal(me(s).score,1);assert.equal(s.players[1].score,1);
  const before=C.view(s,0).players[0].markers;
  s=select(s,{count:2});
  assert.equal(C.view(s,0).players[0].markers,before-2);
  assert.equal(O.credit(me(s)),2);
  assert.throws(()=>O.spend(me(s),3));
  assert.ok(!options(s,'move').length,'两枚代用标记不能单独支付 3 源石');
  me(s).ore=1;
  s=take(s,'move',o=>o.target==='D-01'&&o.payment.credit===2);
  assert.equal(me(s).ore,0);assert.equal(O.credit(me(s)),0);
  assert.deepEqual(me(s).discard,['passenger']);assert.deepEqual(me(s).persistent,[]);
});

test('银灰可指定自己卖光一种资源。计谋移除每人一个影响力，再放两枚，最后公开移出',()=>{
  let s=fixture('silverash');
  me(s).ore=3;me(s).iron=1;
  for(const [i,id] of ['A1','B1','C1'].entries())site(s,id).marks=[i];
  s=take(s,'reveal',{order:'ST'});
  s=select(s,{key:'ore',owner:0});
  assert.equal(me(s).cash,42);assert.equal(me(s).ore,0);assert.equal(me(s).iron,1);assert.equal(me(s).score,1);
  for(const owner of [1,2,0])s=select(s,{owner});
  for(const owner of [0,1,2])assert.equal(count(s,owner),0);
  for(const target of ['D1','D2'])s=take(s,'deploy',{target});
  assert.equal(count(s,0),2);
  assert.deepEqual(me(s).discard,[]);assert.deepEqual(C.view(s,1).players[0].removedRoles,['silverash']);
});

test('W 双发只付一次金券，不能重复选同一对手，归盒后仍要在收尾移除自己的两枚标记',()=>{
  let s=fixture('w');
  site(s,'A1').marks=[1];site(s,'D1').marks=[1];site(s,'C-01').marks=[2];
  s=take(s,'reveal',{order:'ST'});
  for(const target of ['R1','R2','R3'])s=take(s,'deploy',{target});
  s=select(s,{target:'A1'});
  assert.equal(me(s).cash,26);
  assert.ok(options(s,'select').every(o=>o.owner===2));
  s=select(s,{target:'C-01'});
  assert.equal(me(s).cash,26);
  assert.deepEqual(site(s,'C-01').marks,[],'对手城市下只移除');
  assert.deepEqual(me(s).removedRoles,['w']);
  assert.equal(me(s).withdraw,2);
  s=cleanup(s);
  assert.equal(s.phase,'cleanup');
  s=select(s,{target:'A1'});s=select(s,{target:'R1'});
  assert.equal(s.round,2);assert.equal(count(s,0),2);
  assert.ok(!me(s).hand.includes('w'));
  s=fixture('w',2);
  site(s,'A1').marks=[1];
  s=select(take(s,'reveal',{order:'T'}),{target:'A1'});
  assert.equal(me(s).cash,26);assert.deepEqual(me(s).removedRoles,['w']);
});

test('多萝西能收纳刚被替换的己方标记，选择后回到原操作者，收尾部署只执行一次',()=>{
  let s=fixture('dorothy');
  site(s,'A1').marks=[0];site(s,'R1').marks=[0];
  s=take(s,'reveal',{order:'ST'});
  s=select(s,{target:'A1'});s=select(s,{target:'R1'});
  for(const target of ['R1','R2','R3'])s=take(s,'deploy',{target});
  s=select(s,{count:3});
  assert.equal(O.reserved(me(s)),3);
  s.actor=1;
  s=select(take(s,'reveal',{order:'T'}),{target:'R1',owner:0});
  assert.equal(s.actor,0);assert.equal(s.queue[0].type,'operatorReceive');
  s=select(s,{count:1});
  assert.equal(s.actor,1);
  assert.equal(O.canReceive(me(s)),false);
  assert.equal(O.reserved(me(s)),4);
  s=cleanup(s);
  s=select(s,{count:2});s=take(s,'deploy',{target:'R4'});
  assert.equal(s.round,2);assert.equal(O.reserved(me(s)),2);
  assert.ok(!me(s).discard.includes('dorothy'));
});

test('森蚺移动敌方标记保持原归属，依原主人的放置限制依次选择。供应用牌后即时补牌',()=>{
  let s=fixture('eunectes');
  site(s,'R1').marks=[1];
  Object.assign(site(s,'D-01'),{marks:[2],resource:'rock',amount:1});
  s.players[1].persistent=[{id:'dorothy',markers:1,facilities:[]}];
  supply(s,'pit-1','pit-2','smelter-1','camp-1','hub-1','bureau-red','office-1');
  s=take(s,'reveal',{order:'ST'});
  s=select(s,{target:'D-01'});
  assert.equal(me(s).ore,0);assert.equal(me(s).city,'D-01');
  assert.ok(!options(s,'select').some(x=>x.target==='C-01'));
  s=select(s,{target:'B-02',owner:1});
  assert.equal(s.actor,0);assert.equal(O.reserved(s.players[1]),1);
  s=select(s,{target:'C-01',owner:2});
  assert.deepEqual(site(s,'B-02').marks,[1]);assert.deepEqual(site(s,'C-01').marks,[2]);
  assert.deepEqual(site(s,'A-01').marks,[0]);
  s=select(s,{card:'pit-1'});
  assert.ok(!options(s,'select').some(o=>o.card==='pit-2'));
  s=select(s,{card:'office-1'});
  assert.equal(me(s).iron,3);assert.deepEqual(me(s).discard,['eunectes']);
  assert.equal(s.supply.length,6);
});

test('泥岩先付源岩再照价建设。持续效果每次收尾可另付两枚源岩部署',()=>{
  let s=fixture('mudrock');
  me(s).rock=3;
  supply(s,'refinery-1','pit-2','smelter-1','camp-1','hub-1','bureau-red');
  s=take(s,'reveal',{order:'TS'});
  s=select(s,o=>o.payment?.rock===1);
  assert.equal(me(s).rock,2);
  assert.ok(options(s,'build').every(o=>Object.values(o.payment).some(Boolean)));
  s=take(s,'build',{card:'refinery-1'});s=take(s,'place',{cell:0});
  assert.equal(me(s).cash,20);assert.equal(me(s).ore,6);assert.equal(s.remaining,1);
  s=cleanup(s);
  s=select(s,o=>o.payment?.rock===2);s=take(s,'deploy',{target:'B1'});
  assert.equal(s.round,2);assert.equal(O.cleanup(me(s)).length,1);assert.deepEqual(me(s).discard,[]);
});

test('可露希尔预留两种设施，仅本人有权购买，最后一张放置完才弃牌',()=>{
  let s=fixture('closure');
  supply(s,'refinery-1','refinery-2','smelter-1','camp-1','hub-1','bureau-red','shed-1');
  s=take(s,'reveal',{order:'T'});
  s=select(s,{card:'refinery-1'});
  assert.ok(!options(s,'select').some(o=>o.card==='refinery-2'));
  s=select(s,{card:'shed-1'});
  assert.equal(O.stored(me(s)).length,2);
  const supplyBefore=copy(s.supply);
  s.actor=1;
  assert.ok(!options(s,'build').some(o=>o.source==='stored'));
  s.actor=0;
  s=take(s,'build',{source:'stored',card:'refinery-1'});s=take(s,'place',{cell:0});
  assert.equal(O.stored(me(s)).length,1);assert.deepEqual(me(s).discard,[]);
  Object.assign(s,{actor:0,remaining:1});
  s=take(s,'build',{source:'stored',card:'shed-1'});
  assert.deepEqual(me(s).discard,[]);
  s=take(s,'place',{cell:1});
  assert.deepEqual(me(s).discard,['closure']);assert.equal(me(s).cash,13);
  assert.deepEqual(s.supply,supplyBefore);
});

test('凯尔希先升级两次，后按自选顺序触发同一企业各项已解锁特效',()=>{
  let s=take(fixture('kaltsit'),'reveal',{order:'ST'});
  s=select(s,{company:'bank',mode:'doubleLevel'});
  assert.equal(me(s).levels.bank,3);
  assert.equal(me(s).score,1);
  s=select(s,{company:'bank',mode:'all'});
  assert.deepEqual(options(s,'select').map(o=>o.level),[1,3]);
  s=select(s,{level:3});
  assert.equal(me(s).cash,50);
  assert.equal(s.players[1].cash,34);
  assert.deepEqual(options(s,'select').map(o=>o.level),[1]);
  s=select(s,{level:1});
  assert.equal(me(s).cash,58);
  assert.deepEqual(me(s).removedRoles,['kaltsit']);
  const only=select(take(fixture('kaltsit'),'reveal',{order:'S'}),{company:'bank'});
  assert.deepEqual(me(only).removedRoles,[]);
  assert.deepEqual(me(only).discard,['kaltsit']);
});

test('采购协议及企业办事处只触发特效。企业办事处按卡面资源费用或金券价建设',()=>{
  let s=fixture('closure');
  supply(s,'bureau-red','bureau-yellow','bureau-blue','pit-2','smelter-1','camp-1');
  s=take(s,'reveal',{order:'S'});
  assert.deepEqual([me(s).rock,me(s).ore,me(s).iron],[1,1,1]);
  s=select(select(s,{company:'bank',mode:'trigger'}),{level:1});
  assert.equal(me(s).cash,38);
  me(s).rock=3;me(s).iron=3;
  const offers=options(s,'build').filter(o=>o.card==='bureau-red');
  assert.deepEqual(offers.map(o=>o.payment),[{rock:3,ore:1,iron:3,cash:0,pure:0},{cash:23}]);
  s=take(s,'build',o=>o.card==='bureau-red'&&o.payment.rock===3);
  assert.equal(me(s).score,0);
  s=take(s,'place',{cell:3});
  assert.equal(me(s).score,1);
  assert.equal(me(s).grid[3].color,'red');
  s=select(select(s,{company:'bank',mode:'trigger'}),{level:1});
  assert.equal(me(s).levels.bank,1);
  assert.equal(me(s).cash,46);
});

test('企业事件实际支付后才提升等级，红色事件继续触发同一家企业',()=>{
  for(const [color,target,id] of [['yellow','D-01','cave-e'],['red','F-01','platform-e']]){
    const old=fixture();
    old.round=old.redFrom;
    const deck=old.events[color];
    const index=deck.findIndex(e=>e.sourceId===id);
    deck.push(...deck.splice(index,1));
    if(color==='yellow'){
      const poor=take(old,'explore',{target});
      assert.ok(!options(poor,'event').some(o=>o.reward.effect));
      me(old).iron=1;
    }
    let s=take(old,'explore',{target});
    assert.equal(C.view(s,0).event.sourceId,id);
    const before=me(s).cash;
    s=take(s,'event',o=>o.reward.effect);
    assert.equal(me(s).iron,0);
    assert.equal(me(s).score,color==='red'?-1:0);
    s=select(s,{company:'bank'});
    assert.equal(me(s).levels.bank,2);
    if(color==='red'){
      assert.ok(options(s,'select').every(o=>o.company==='bank'));
      s=select(s,{level:1});
    }
    assert.equal(me(s).cash,before+(color==='red'?8:0));
    assert.ok(site(s,target).marks.includes(0));
  }
});

test('六种企业样式都能通过真实布局宣告，级别、分值、标记及次数与卡面一致',()=>{
  const designs=[
    ['commerce',['BBR'],3],['outpost',['.Y','B.'],2],['development',['.Y.','BBR'],5],
    ['park',['B.','RB'],3],['command',['Y..','RY.','BBR'],7],['guard',['B..','RB.','YYR'],6]
  ];
  for(const [id,rows,score] of designs){
    const s=fixture(),p=me(s);
    const deck=D.facilities();
    for(const [y,row] of rows.entries())for(const [x,ch] of [...row].entries()){
      if(ch==='.')continue;
      const color={R:'red',B:'blue',Y:'yellow'}[ch];
      p.grid[3*y+x]=deck.splice(deck.findIndex(f=>f.color===color),1)[0];
    }
    const before=C.view(s,0).players[0].markers;
    const after=take(s,'style',{style:id});
    assert.equal(me(after).score,score);
    assert.equal(me(after).styleCounts[id],1);
    assert.equal(C.view(after,0).players[0].markers,before-1);
    assert.equal(me(after).charges[id],score>=6?2:undefined);
    assert.ok(options(after,'special').some(o=>o.style===id));
  }
});

test('核心商业区选一项收益再做非特殊行动。拓荒者据点按本人宣告次数移动',()=>{
  let s=take(activateStyle('commerce'),'special',{style:'commerce'});
  assert.equal(options(s,'select').length,4);
  s=select(s,o=>o.reward.cash===4);assert.equal(me(s).cash,34);
  assert.equal(options(s,'special').length,0);
  s=take(s,'deploy',{target:'A1'});
  assert.equal(s.remaining,0);assert.deepEqual(me(s).usedStyles,['commerce']);
  s=activateStyle('outpost');me(s).styleCounts.outpost=2;
  s=take(s,'special',{style:'outpost'});
  assert.deepEqual(site(s,'A-01').marks,[0,0]);
  for(const target of ['A1','B1']){
    s=take(s,'shift',{target:'A-01'});
    s=take(s,'shift',{target});
  }
  assert.equal(site(s,'A-01').marks.length,0);
  assert.equal(count(s,0),2);assert.equal(s.remaining,0);
});

test('城建开拓区从牌堆照价建设且重洗，其他玩家看不到牌堆。大型企业园连续升级',()=>{
  let s=activateStyle('development');
  supply(s,'bureau-red','bureau-yellow','bureau-blue','pit-2','smelter-1','camp-1','refinery-1');
  s=take(s,'special',{style:'development'});
  assert.equal(me(s).score,-1);
  assert.ok(options(s,'build').every(o=>o.source==='deck'));
  assert.equal(C.view(s,1).options.length,0);
  assert.ok(!JSON.stringify(C.view(s,1)).includes('refinery-1'));
  const rng=s.rng;
  const skipped=take(s,'skip');
  assert.notEqual(skipped.rng,rng);
  s=take(s,'build',{card:'refinery-1'});assert.notEqual(s.rng,rng);
  s=take(s,'place',{cell:1});
  assert.equal(me(s).ore,6);assert.equal(me(s).cash,20);
  s=activateStyle('park');me(s).levels.raythean=0;
  s=select(take(s,'special',{style:'park'}),{company:'raythean'});
  assert.equal(me(s).levels.raythean,2);assert.equal(me(s).score,1);
});

test('拓荒指挥中枢允许非先手双发，警备队辖区与角色互斥且两次依次生效',()=>{
  let s=activateStyle('command');
  s.first=1;
  assert.ok(!options(s,'reveal').some(o=>o.order==='ST'));
  s=take(s,'special',{style:'command'});
  assert.ok(!options(s,'special').length);
  s=take(s,'deploy',{target:'A1'});
  assert.ok(options(s,'reveal').some(o=>o.order==='ST'));
  assert.equal(me(s).charges.command,1);
  s=take(s,'end');assert.ok(!s.command);
  s=activateStyle('guard');s.cardPlayed=true;
  assert.ok(!options(s,'special').length);
  s.cardPlayed=false;
  s=take(s,'special',{style:'guard'});
  assert.ok(s.forbidCard);assert.equal(me(s).charges.guard,1);
  s=select(s,o=>o.reward?.ore===1);
  s=take(s,'deploy',{target:'C2'});
  assert.equal(me(s).ore,1);
  s=select(s,o=>o.reward?.iron===2);
  s=select(s,{target:'C2'});
  assert.equal(me(s).iron,2);assert.deepEqual(site(s,'C2').marks,[]);
  assert.ok(!options(s,'reveal').length);
});

test('拓荒指挥中枢可以先双发再行动，警备队辖区可花仓库标记并连续选择同一项',()=>{
  let s=activateStyle('command');s.first=1;
  s=take(s,'special',{style:'command'});
  s=take(s,'reveal',{order:'ST'});
  s=take(s,'skip');
  assert.deepEqual(me(s).discard,['tin']);
  assert.equal(s.queue[0].type,'extraMain');
  assert.equal(options(s,'reveal').length,0);
  s=take(s,'deploy',{target:'B1'});
  assert.deepEqual(site(s,'B1').marks,[0]);assert.equal(s.actor,1);

  s=activateStyle('guard');
  me(s).persistent=[{id:'passenger',markers:2,facilities:[]}];
  me(s).iron=2;me(s).rock=2;
  site(s,'A1').marks=[1];site(s,'B1').marks=[2];
  s=take(s,'special',{style:'guard'});
  s=select(s,o=>o.payment?.credit===2&&o.payment?.iron===1);
  s=select(s,{target:'A1',owner:1});
  assert.deepEqual(me(s).discard,['passenger']);
  assert.equal(me(s).rock,2);assert.equal(me(s).iron,1);
  s=select(s,o=>o.payment?.rock===2);
  s=select(s,{target:'B1',owner:2});
  assert.deepEqual(site(s,'A1').marks,[0]);assert.deepEqual(site(s,'B1').marks,[0]);
  assert.equal(me(s).rock+me(s).iron,0);
});

test('森蚺在已探索位置全部满员时不会将对手影响力留在自己的城市下',()=>{
  let s=fixture('eunectes');
  for(const [i,x] of s.routes.entries())x.marks=Array(x.slots).fill(i%3);
  for(const x of s.points)if(x.city!==null)x.marks=Array(x.slots).fill(x.city);
  site(s,'R1').marks=Array(site(s,'R1').slots).fill(0);
  Object.assign(site(s,'D-01'),{resource:'rock',amount:1,marks:[1]});
  s=select(take(s,'reveal',{order:'S'}),{target:'D-01'});
  assert.equal(me(s).city,'D-01');
  assert.deepEqual(site(s,'D-01').marks,[]);
  assert.equal(s.queue.length,0);assert.ok(s.log.at(-1).includes('没有合法空位'));
});

test('2 至 4 人、零库存与充足库存、四种发动顺序下，八名干员均可结算且各自只保留一张实体牌',()=>{
  for(const n of [2,3,4])for(const stocked of [false,true])for(const id of ids)for(const order of ['S','T','ST','TS']){
    let s=fixture(id,n);
    for(const p of s.players){
      p.cash=stocked?50:0;
      p.rock=p.ore=p.iron=stocked?4:0;
      if(stocked)p.levels={rhodes:2,bank:3,raythean:5,hyde:3};
    }
    if(stocked)for(const [i,r] of s.routes.entries())if(i%2===1)r.marks=[i%n];
    s=take(s,'reveal',{order});
    const label=[n,stocked,id,order].join('/');
    let actions=0;
    while(s.queue.length){
      assert.ok(++actions<45,label);
      s=C.act(s,s.actor,C.suggest(s,s.actor));
    }
    const p=me(s);
    const locations=[...p.persistent.map(r=>r.id),...p.removedRoles,...p.discard,...p.hand];
    assert.equal(locations.filter(x=>x===id).length,1,label);
    assert.equal(s.actor,0,label);assert.equal(s.remaining,1,label);
  }
});
