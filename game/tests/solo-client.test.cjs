"use strict";

// Exercise the real scripts and their delegated click listener. The fake DOM
// stores rendered HTML, without emulating CSS, layout, pointer geometry or sound.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const scripts = ["core/data.js","core/companies.js","core/operators.js","core/enterprise-cards.js",
  "core/infected.js","core/engine.js","kit.js","profiles.js","updates.js","table.js","gallery.js","desk.js","enterprise.js","infected.js","plans.js","app.js"].map(filename=>
  new vm.Script(fs.readFileSync(path.join(__dirname,"..",filename),"utf8"),{filename})
);
const copy = x => JSON.parse(JSON.stringify(x));
const decode = value => value.replace(/&(amp|quot|#39|lt|gt);/g,(_,name)=>
  ({amp:"&",quot:'"', "#39":"'","lt":"<","gt":">"})[name]);

function storage() {
  const records=new Map();
  return {
    blocked:false,
    setItem(key,value) {
      if (this.blocked) throw new Error("存储已停用");
      records.set(key,String(value));
    },
    getItem:key=>records.get(key)??null,
    removeItem:key=>records.delete(key),
    read(key) { return JSON.parse(this.getItem("nomad.v1."+key)); },
    write(key,value) { this.setItem("nomad.v1."+key,JSON.stringify(value)); }
  };
}

function client(seed=11,localStorage=storage()) {
  const handlers={},errors=[];
  let now=1700000000000;
  const element=()=>({
    innerHTML:"", dataset:{}, classList:{add(){},remove(){},toggle(){}},
    addEventListener(){}, scrollTo(){}, querySelector(){return null;},
    querySelectorAll(){return [];}, focus(){}
  });
  const root=element(), overlay=element(), toasts=element(), nickname=element();
  const nodes={root,overlay,toasts,nickname,"map-window":element(),atlas:element()};
  const document={
    body:element(),
    getElementById:id=>nodes[id]||null,
    querySelector(){return null;},
    addEventListener(type,fn){ (handlers[type]??=[]).push(fn); }
  };
  const context=vm.createContext({
    document,localStorage,location:{protocol:"file:"},addEventListener(){},
    Date:class extends Date { static now(){return now;} },
    performance:{now:()=>now},setTimeout:()=>1,clearTimeout(){},
    crypto:{getRandomValues(array){array[0]=seed++;return array;}},
    console:{error:e=>errors.push(e),warn(){}}
  });
  context.window=context;
  for (const script of scripts) script.runInContext(context);
  const S=context.FrontierUI.S, C=context.FrontierCore;
  assert.equal(S.screen,"home");
  assert.equal(handlers.click.length,1);
  assert.match(root.innerHTML,/单人开局/);

  // Find controls only in the active layer, as the overlay makes the root inert.
  const html=()=>root.inert?overlay.innerHTML:root.innerHTML;
  const buttons=()=>Array.from(html().matchAll(/<button\b[^>]*?data-do="([^"]+)"\s+data-v="([^"]*)"[^>]*>/g),
    ([tag,action,value])=>({
      dataset:{do:action,v:decode(value)},
      disabled:/\sdisabled(?:\s|=|>)/.test(tag),
      closest(q){return q==="[data-do]"?this:null;}
    }));
  const find=(cmd,value)=>buttons().find(b=>b.dataset.do===cmd &&
    (value===undefined || b.dataset.v===String(value)) && !b.disabled);
  const has=(cmd,value)=>!!find(cmd,value);
  async function emit(type,event) {
    for (const handler of handlers[type]||[]) await handler(event);
    if (errors.length) throw errors.shift();
    const input=overlay.innerHTML.match(/<input\b[^>]*id="nickname"[^>]*value="([^"]*)"/);
    if (input) nickname.value=decode(input[1]);
    assert.equal(S.busy,false);
    assert.equal(!!root.inert,!!S.modal);
  }
  async function press(cmd,value) {
    const target=find(cmd,value);
    assert.ok(target,[cmd,value,"不可用",S.screen,S.modal,S.sheet,S.v?.step,S.v?.prompt,S.v?.round].join(" "));
    now+=250;
    await emit("click",{target});
  }
  async function typeName(value) {
    assert.match(html(),/id="nickname"/);
    nickname.id="nickname";nickname.value=value;
    for (const fn of handlers.input) await fn({target:nickname});
  }
  async function start(n,enterprise=false) {
    await press("solo");
    if(enterprise)await press("edition","enterprise");
    await press("size",n);
    for (let i=1;i<n;i++) await press("level",i+"-"+["easy","normal","hard"][i-1]);
    await press("newSolo");
    assert.equal(S.screen,"game");
    assert.equal(S.sheet,enterprise?"partners":"");
    assert.equal(S.v.step,enterprise?"company":"start");
    assert.equal(S.v.players.length,n);
    assert.equal(S.v.players[0].bot,false);
    for (let i=1;i<n;i++) {
      assert.equal(S.v.players[i].bot,true);
      assert.equal(S.v.players[i].difficulty,["easy","normal","hard"][i-1]);
    }
    assert.equal(buttons().filter(x=>x.dataset.do==="pin").length,S.v.points.length+S.v.routes.length);
  }
  return {S,C,F:context.FrontierUI,localStorage,root,overlay,toasts,html,buttons,has,press,typeName,start,
    back:()=>context.frontierBack(),saved:()=>localStorage.read("solo."+S.saveSlot)?.state};
}

// Walk the normal game panels, including the map, split payments and confirmation.
// No direct call to act(), commit(), or a handler is used to progress the game.
async function play(ui,o,viaHint=false) {
  const {S,press,has}=ui, before=S.local.serial;
  const unmet=()=>S.local.serial===before;
  if (viaHint) {
    await press("hint");
    assert.equal(S.recommend,o.id);
    assert.equal(S.pick,o.id);
    assert.match(ui.html(),/电脑建议/);
    assert.ok(unmet(),"推荐不应直接执行操作");
  } else {
    if (S.v.step==="action" && has("group",o.kind)) await press("group",o.kind);
    if (o.target && !["event","collect"].includes(o.kind)) {
      await press(has("node",o.target)&&before%2?"node":"pin",o.target);
    } else if ((o.card||o.style) && has("inspectCard",o.card||o.style) &&
               !has("pick",o.id)) {
      await press("inspectCard",o.card||o.style);
    }
    if (unmet() && S.pick!==o.id && has("pick",o.id)) await press("pick",o.id);
  }
  if (unmet()) await press("commit",o.id);
  assert.ok(S.local.serial>before,"操作没有生效 "+o.label);
  assert.equal(S.screen,"game");
  assert.equal(S.modal,null);
  assert.equal(S.saved,true);
  if(S.local.phase==="end")assert.equal(ui.saved(),undefined);
  else assert.equal(ui.saved().serial,S.local.serial);
  assert.equal(S.v.round,S.local.round);
  assert.equal(S.v.phase,S.local.phase);
  assert.ok(S.v.options.length || S.v.phase==="end");
  assert.doesNotMatch(ui.html(),/\b(?:undefined|NaN|Infinity)\b/);
}

const next=(ui,kind,props={})=>{
  const option=ui.S.v.options.find(o=>o.kind===kind&&Object.entries(props).every(([k,v])=>o[k]===v));
  assert.ok(option,"未找到 "+kind+" "+JSON.stringify(props));
  return option;
};

function randomPicker(seed) {
  const int=n=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return Math.floor(seed*n/4294967296);
  };
  const pick=list=>list[int(list.length)];
  return v=>{
    const options=v.options;
    if (v.step==="collect" && int(4)>0 && options.some(o=>o.kind==="confirm")) {
      return options.find(o=>o.kind==="confirm");
    }
    // Sample kinds first so a large number of map targets does not crowd out
    // the market, role abilities or style declarations.
    const kind=pick([...new Set(options.map(o=>o.kind))]);
    return pick(options.filter(o=>o.kind===kind));
  };
}

for (const mode of ["手动随机","电脑推荐"]) {
  for (const n of [2,3,4]) test(mode+" · "+n+" 人单机从主菜单走完八回合",async()=>{
    const ui=client(413+n),{S,C,press}=ui;
    const hint=mode==="电脑推荐";
    const random=randomPicker(911+n);
    const rounds=new Set(),steps=new Set();
    await ui.start(n);
    for (let turn=0;S.v.phase!=="end";turn++) {
      assert.ok(turn<250,"未在预期步数内完成");
      const v=S.v;
      rounds.add(v.round);
      if (!hint&&!steps.has(v.step)) {
        await press("moreActions");
        const controls=new Set(ui.buttons().filter(b=>["pick","commit"].includes(b.dataset.do)&&!b.disabled).map(b=>b.dataset.v));
        for (const o of v.options) assert.ok(controls.has(o.id),"全部操作缺少 "+o.label);
        await press("showDecision");
      }
      steps.add(v.step);
      const o=hint?v.options.find(o=>o.id===C.suggest(S.local,0).id):random(v);
      await play(ui,o,hint);
    }
    assert.equal(rounds.size,8);
    assert.equal(steps.has("prune"),n===2);
    for (const step of ["start","event","cover","action","collect"]) assert.ok(steps.has(step),step);
    assert.equal(S.sheet,"results");
    assert.match(ui.html(),/终局计分/);
    assert.equal(S.v.results.length,n);
    assert.deepEqual(copy(C.standings(S.v)),copy(S.v.results));
    assert.equal((ui.html().match(/class="champ"/g)||[]).length,S.v.results.filter(x=>x.won).length);
    for (const r of S.v.results) {
      assert.ok(ui.html().includes("<td>"+r.score+"</td><td>+"+r.control+"</td><td>+"+r.resources+"</td><td><b>"+r.total+"</b></td>"));
    }
    assert.equal(ui.saved(),undefined);
    await press("player",1);
    assert.equal(S.inspect,1);
    assert.match(ui.html(),/区块控制/);
    assert.doesNotMatch(ui.html(),/计分预览/);
    await press("boardFor",1);
    assert.match(ui.html(),/的城市/);
    await press("showDecision");
    assert.equal(S.sheet,"results");
    await press("exitMatch");
    assert.equal(S.screen,"home");
    assert.ok(!ui.has("resumeSolo"));
    assert.equal(ui.has("open","saves"),false);
    assert.equal(ui.saved(),undefined);
  });
}

test("计分预览从公开数据计算，能单独显示资源分、区块分，不改变状态",async()=>{
  const ui=client(),{C,S,press}=ui;
  await ui.start(3);
  await play(ui,next(ui,"start",{target:"A-02"}));
  const original=copy(S.v),before=ui.saved();
  const publicOnly=copy({players:S.v.players,areas:S.v.areas});
  const p=publicOnly.players[0];
  Object.assign(p,{rock:17,ore:16,iron:6,pure:3,score:5});
  const row=C.standings(publicOnly).find(x=>x.seat===0);
  assert.deepEqual(copy(row.areas),["A"]);
  assert.equal(row.resources,7);
  assert.equal(row.control,publicOnly.areas.find(x=>x.id==="A").points);
  assert.equal(row.total,12+row.control);
  await press("sheet","status");
  assert.match(ui.html(),/计分预览/);
  assert.ok(ui.html().includes("你预计 "+C.standings(S.v).find(x=>x.seat===0).total+" 分"));
  assert.deepEqual(copy(S.v),original);
  assert.deepEqual(ui.saved(),before);
});
for (const n of [2,3,4]) test("企业版 · "+n+" 人桌从企业选择、七选五到逐区结算，全程走界面",async()=>{
  const ui=client(23+n),{S,C,press}=ui;
  await ui.start(n,true);
  const seen=new Set();
  let retained=[];
  for(let turn=0;S.v.phase!=="end";turn++){
    assert.ok(turn<350,"企业版对局未结束");
    const old=S.v;
    seen.add(old.step);
    if(old.draft?.kind==="roles"){
      assert.equal(S.sheet,"draft");
      assert.equal((ui.html().match(/class="take-role"/g)||[]).length,7);
      if(old.draft.selected.length===2)retained=old.hand.filter(id=>!old.draft.selected.includes(id));
    }
    if(old.draft?.kind==="company")assert.equal(old.draft.required,n===2?2:1);
    if(old.step==="cover"&&old.round===1){
      assert.deepEqual(old.hand,retained);
      assert.equal((ui.html().match(/data-hand=/g)||[]).length,5);
      await press("compare");
      assert.equal(S.compare,true);
      await press("compare");
    }
    const opt=old.options.find(o=>o.id===C.suggest(S.local,0).id);
    assert.ok(opt);
    try {await play(ui,opt);}
    catch(error){error.message+=` (${old.step} / ${old.prompt} / ${opt.kind} ${opt.label})`;throw error;}
  }
  assert.equal(S.v.results.length,n);
  for(const k of ["company","draft","cover","action","collect"])assert.ok(seen.has(k),k);
  const snapshot=JSON.stringify(ui.saved());
  await press("reviewArea",0);
  for(let index=0;index<S.v.areas.length;index++){
    assert.equal(S.review,index);
    assert.match(ui.html(),/终局回顾/);
    await press("reviewArea",index+1);
  }
  assert.match(ui.html(),/资源换分/);
  const totals=Array.from(ui.html().matchAll(/class="tally-amount"><b>(-?\d+)<\/b>/g),m=>Number(m[1]));
  assert.deepEqual(totals,Array.from(S.v.results,x=>x.total));
  await press("showDecision");
  assert.equal(S.review,null);
  assert.equal(S.sheet,"results");
  assert.equal(JSON.stringify(ui.saved()),snapshot);
});

test("企业局勾选后撤销、查看原牌、半途读档、回到基础版开新局",async()=>{
  const ui=client(23);
  await ui.start(2,true);
  while(ui.S.v.step!=="draft"){
    const o=ui.S.v.options.find(x=>x.id===ui.C.suggest(ui.S.local,0).id);
    await play(ui,o);
  }
  await ui.press("roleDetail","mountain");
  assert.match(ui.html(),/开辟商路/);
  const d=next(ui,"draft",{card:"mountain"});
  await ui.press("entrust",d.id);
  assert.deepEqual(copy(ui.S.v.draft.selected),["mountain"]);
  const resumed=client(23,ui.localStorage);
  await resumed.press("resumeSolo",ui.S.saveSlot);
  assert.equal(resumed.S.sheet,"draft");
  assert.deepEqual(copy(resumed.S.v.draft.selected),["mountain"]);
  await play(resumed,next(resumed,"draft",{card:"mountain"}));
  assert.deepEqual(copy(resumed.S.v.draft.selected),[]);
  await resumed.press("open","pause");
  await resumed.press("exitMatch");
  await resumed.press("yes");
  assert.equal(ui.localStorage.read("solo.0"),null);
  await resumed.start(2);
  assert.equal(resumed.S.v.enterprise,undefined);
  assert.equal(resumed.S.v.roles.length,5);
  assert.equal(ui.localStorage.read("solo.0").state.phase,"start");
});

test("图鉴可查 44 个原牌区域，放大、翻页和分层返回不改变对局",async()=>{
  const ui=client(),{S,press}=ui;
  await ui.start(2);
  await play(ui,next(ui,"start"));
  const old=copy(S.v),saved=ui.saved();
  await press("open","pause");
  await press("help");
  await press("gallery");
  for(const [group,count] of [15,15,12,2].entries()){
    await press("albumTab",group);
    assert.equal(ui.buttons().filter(b=>b.dataset.do==="albumCard").length,count);
    for(let index=0;index<count;index++){
      await press("albumCard",index);
      assert.match(ui.html(),/plate-source/);
      assert.doesNotMatch(ui.html(),/undefined|NaN|Infinity|sites\.png/);
      const source=ui.html().match(/background-image:url\(([^)]+)\)/)[1];
      assert.ok(require("../web-files.json").includes(source));
      await press("albumZoom");
      assert.equal(S.modal,"plate");
      assert.ok(ui.html().includes(source));
      await press("albumDetail");
      assert.match(ui.html(),/class="plate-canvas enlarged"/);
      await press("albumDetail");
      assert.doesNotMatch(ui.html(),/class="plate-canvas enlarged"/);
      await press("albumStep",1);
      assert.ok(ui.html().includes(String((index+1)%count+1).padStart(2,"0")+" / "));
      assert.ok(ui.back());
      assert.equal(S.modal,"gallery");
    }
  }
  for(const modal of ["guide","pause",null]){
    assert.ok(ui.back());
    assert.equal(S.modal,modal);
  }
  assert.deepEqual(copy(S.v),old);
  assert.deepEqual(ui.saved(),saved);
});

test("终局同分时显示金券、至纯源石或共同获胜的实际原因",async()=>{
  for(const [cash,pure,reason] of [[35,5,"赤沙剩余金券更多"],[40,1,"赤沙剩余至纯源石更多"],[40,2,"共同获胜"]]){
    const ui=client();
    await ui.start(2);
    const record=ui.localStorage.read("solo.0"),s=record.state;
    s.phase="end";s.round=8;
    Object.assign(s.players[0],{cash,pure,score:42-pure});
    Object.assign(s.players[1],{cash:40,pure:2,score:40});
    s.results=copy(ui.C.standings(ui.C.view(s,0)));
    ui.localStorage.write("solo.0",record);
    const replay=client(10,ui.localStorage);
    await replay.press("open","saves");
    await replay.press("resumeSolo",0);
    assert.match(replay.html(),/同为 42 分/);
    assert.ok(replay.html().includes(reason));
  }
});

test("首次开局默认双人标准电脑，玩家头像与颜色分别选择并保持到读档",async()=>{
  const ui=client(),{S,press}=ui;
  await press("profile");
  await ui.typeName("旅友");
  await press("avatar",4);
  await press("color",1);
  assert.doesNotMatch(ui.html(),/class="field"/);
  assert.equal((ui.html().match(/class="profile-field"/g)||[]).length,2);
  for(const name of ["锡人","红色"])assert.ok(ui.html().includes('aria-label="'+name+'" aria-pressed="true"'));
  await press("saveProfile");
  await press("solo");
  await press("newSolo");
  assert.equal(S.v.players.length,2);
  assert.equal(S.v.players[1].difficulty,"normal");
  assert.equal(S.v.players[1].bot,true);
  const reloaded=client(1,ui.localStorage);
  await reloaded.press("resumeSolo",0);
  const p=reloaded.S.v.players[0];
  assert.deepEqual([p.name,p.avatar,p.color],["旅友",4,1]);
  assert.ok(reloaded.html().includes('title="锡人"'));
});

test("从地图到角色和调度。预览重选、返回来源、一次撤回和自动存档",async()=>{
  const ui=client(),{S,press}=ui;
  await ui.start(2);
  const initial=copy(S.local);
  const start=next(ui,"start");
  await press("pin",start.target);
  assert.equal(S.pick,start.id);
  await press("cancelPick");
  assert.equal(S.pick,null);
  assert.deepEqual(ui.saved(),initial);
  await play(ui,start);
  assert.equal(S.sheet,"event");
  await press("closeSheet");
  assert.equal(S.sheet,"");
  await press("showDecision");
  assert.equal(S.sheet,"event");
  await play(ui,next(ui,"event"));
  assert.equal(S.sheet,"supply");
  await play(ui,next(ui,"prune"));
  assert.equal(S.sheet,"hand");
  const cover=next(ui,"cover",{card:"liskarm"});
  await press("pick",cover.id);
  assert.equal(ui.back(),true);
  assert.equal(S.pick,null);
  assert.equal(S.sheet,"hand");
  await play(ui,cover);
  await play(ui,next(ui,"reveal",{order:"S"}));
  await play(ui,next(ui,"deploy"));
  await play(ui,next(ui,"deploy"));
  await play(ui,next(ui,"shift"));
  assert.equal(S.v.step,"shift");
  await play(ui,next(ui,"back"));
  assert.equal(S.v.remaining,1);
  await play(ui,next(ui,"shift"));
  const before=copy(S.local);
  await play(ui,next(ui,"shift"));
  assert.ok(ui.has("commit",next(ui,"skip").id));
  await press("open","pause");
  await press("undo");
  assert.deepEqual(copy(S.local),before);
  assert.deepEqual(ui.saved(),before);
  assert.equal(S.previous,null);
  await press("open","pause");
  assert.ok(!ui.has("undo"),"只允许撤回一步");
  await press("dismiss");
  await play(ui,next(ui,"shift"));
  await play(ui,next(ui,"skip"));
  assert.equal(S.screen,"game");
});

test("退出再载入未决事件，回退电脑连动后可复现同一牌序及局面",async()=>{
  const ui=client(883);
  await ui.start(4);
  await play(ui,next(ui,"start",{target:"B-01"}));
  const event=copy(ui.S.local);
  await ui.press("open","pause");
  await ui.press("help");
  await ui.press("guide",2);
  assert.match(ui.html(),/资源换分/);
  await ui.press("dismiss");
  assert.equal(ui.S.modal,"pause");
  await ui.press("exitMatch");
  assert.equal(ui.S.modal,"confirm");
  await ui.press("dismiss");
  assert.equal(ui.S.screen,"game");
  const resumed=client(111,ui.localStorage);
  await resumed.press("resumeSolo",0);
  assert.equal(resumed.S.previous,null);
  assert.deepEqual(copy(resumed.S.local),event);
  assert.equal(resumed.S.sheet,"event");
  const option=next(resumed,"event");
  await play(resumed,option);
  assert.equal(resumed.S.sheet,"hand");
  assert.ok(resumed.S.v.players.slice(1).every(p=>p.covered));
  const covered=copy(resumed.S.local);
  await resumed.press("undo");
  assert.deepEqual(resumed.saved(),event);
  await play(resumed,option);
  assert.deepEqual(resumed.saved(),covered);
});

test("档案输入、已存昵称、城市和行动记录都按文本渲染",async()=>{
  const ui=client(),{S,press}=ui;
  await press("profile");
  await ui.typeName("  <>  ");
  await press("saveProfile");
  assert.equal(S.modal,"profile");
  assert.match(ui.toasts.textContent,/填写昵称/);
  await ui.typeName(' <b>&"\'阿🚂</b> ');
  await press("avatar",5);
  await press("color",4);
  assert.ok(ui.html().includes("&lt;b&gt;&amp;&quot;&#39;阿🚂&lt;/b&gt;"));
  await press("saveProfile");
  assert.deepEqual(ui.localStorage.read("profile"),{name:'b&"\'阿🚂/b',avatar:5,color:4,title:'初来乍到'});
  assert.ok(ui.html().includes("b&amp;&quot;&#39;阿🚂/b"));
  await ui.start(3);
  assert.equal(S.v.players[0].color,4);
  assert.equal(S.v.players[0].avatar,5);
  assert.ok(ui.html().includes("b&amp;&quot;&#39;阿🚂/b"));
  const old=ui.localStorage.read("solo.0");
  const name='"><img src=x>\'&',escaped="&quot;&gt;&lt;img src=x&gt;&#39;&amp;";
  old.state.players[0].name=name;
  old.state.players[1].name=name;
  old.state.log.push(name);
  ui.localStorage.write("solo.0",old);
  const loaded=client(42,ui.localStorage);
  for (const [cmd,value] of [["open","saves"],["resumeSolo",0],["sheet","log"],["player",1],["boardFor",1]]) {
    await loaded.press(cmd,value);
    assert.ok(loaded.html().includes(escaped));
    assert.ok(!loaded.html().includes("<img src=x>"));
  }
});

test("三个单机存档已满时需确认覆盖，取消与删除不会误改其他槽位",async()=>{
  const ui=client(),{S,press,localStorage}=ui;
  for (let slot=0;slot<3;slot++) {
    await ui.start(slot+2);
    assert.equal(S.saveSlot,slot);
    // Simulate the three legacy slots, which predate unique match IDs.
    const legacy=localStorage.read("solo."+slot);
    delete legacy.matchId;
    localStorage.write("solo."+slot,legacy);
    ui.F.handlers.home();
  }
  const read=()=>[0,1,2].map(i=>localStorage.read("solo."+i));
  const old=read();
  await press("solo");
  await press("newSolo");
  assert.equal(S.modal,"confirm");
  await press("dismiss");
  assert.deepEqual(read(),old);
  await press("newSolo");
  await press("yes");
  const now=read();
  assert.equal(S.saveSlot,0);
  assert.notDeepEqual(now[0],old[0]);
  assert.deepEqual(now.slice(1),old.slice(1));
  ui.F.handlers.home();
  await press("open","saves");
  await press("deleteSave",1);
  await press("dismiss");
  assert.equal(S.modal,"saves");
  assert.deepEqual(read().slice(1),old.slice(1));
  await press("deleteSave",1);
  await press("yes");
  assert.equal(localStorage.read("solo.1"),null);
  assert.deepEqual(localStorage.read("solo.2"),old[2]);
});

test("本地存储不可用时仍能开始，离开前允许放弃退出",async()=>{
  const local=storage();
  local.blocked=true;
  const ui=client(171,local);
  await ui.start(2);
  assert.equal(ui.S.saved,false);
  assert.match(ui.toasts.textContent,/存储不可用/);
  await ui.press("open","pause");
  await ui.press("exitMatch");
  assert.equal(ui.S.modal,"confirm");
  await ui.press("dismiss");
  assert.equal(ui.S.modal,"pause");
  assert.equal(ui.S.screen,"game");
  await ui.press("exitMatch");
  await ui.press("yes");
  assert.equal(ui.S.screen,"home");
  assert.equal(local.read("solo.0"),null);
});

// Rare effects are reached via a prepared save at the beginning of a human
// action. Only the persisted resources/cards are arranged, never the rendered
// options, pending effects, controller or handlers.
test("低频效果可从设施、城市和地图面板提交，含双支付、复制、追加建设和两种移动",async()=>{
  const initial=client(103);
  await initial.start(3);
  await play(initial,next(initial,"start",{target:"B-02"}));
  await play(initial,next(initial,"event"));
  await play(initial,next(initial,"cover",{card:"elysium"}));
  const checkpoint=initial.localStorage.read("solo.0");

  async function resume(arrange) {
    const save=copy(checkpoint),s=save.state,p=s.players[0];
    Object.assign(p,{cash:100,rock:5,ore:5,iron:5,pure:2});
    function extract(id) {
      const pile=s.deck.some(f=>f.id===id)?s.deck:s.supply;
      const index=pile.findIndex(f=>f.id===id);
      assert.ok(index>=0);
      return pile.splice(index,1)[0];
    }
    function stock(...ids) {
      const cards=ids.map(extract);
      s.deck.push(...s.supply);
      s.supply=[...cards,...s.deck.splice(0,6-cards.length)];
    }
    arrange({p,s,stock,extract});
    initial.localStorage.write("solo.0",save);
    const ui=client(220,initial.localStorage);
    await ui.press("resumeSolo",0);
    assert.equal(ui.S.v.step,"action");
    return ui;
  }

  let ui=await resume(({stock})=>stock("camp-1","hub-1"));
  await play(ui,next(ui,"build",{card:"camp-1"}));
  await play(ui,next(ui,"place",{cell:0}));
  assert.equal(ui.S.sheet,"supply");
  assert.equal(ui.S.local.queue[0].type,"construct");
  const hub=ui.S.v.options.filter(o=>o.card==="hub-1");
  assert.equal(hub.length,2);
  await play(ui,hub.find(o=>o.payment.cash===24));
  await play(ui,next(ui,"place",{cell:1}));
  assert.equal(ui.S.local.queue[0].type,"extend");
  await play(ui,next(ui,"select"));
  await play(ui,next(ui,"place",{cell:2}));
  const built=ui.S.v.players[0];
  assert.equal(built.cash,76);
  assert.match(built.grid[2].id,/^extension-/);

  ui=await resume(({p,stock,extract})=>{
    p.grid[0]=extract("pit-1");
    stock("aux-1");
  });
  await play(ui,next(ui,"build",{card:"aux-1"}));
  await play(ui,next(ui,"place",{cell:1}));
  assert.equal(ui.S.local.queue[0].type,"copy");
  assert.equal(ui.S.sheet,"city");
  await play(ui,next(ui,"select",{cell:0}));
  assert.equal(ui.S.v.options.length,21);
  await play(ui,next(ui,"select"));
  assert.equal(ui.S.v.players[0].iron,7);

  for (const kind of ["deploy","select"]) {
    ui=await resume(({s,stock})=>{
      stock("mercenary-1");
      s.routes.find(x=>x.id==="C2").marks=[1];
    });
    await play(ui,next(ui,"build",{card:"mercenary-1"}));
    await play(ui,next(ui,"place",{cell:3}));
    assert.equal(ui.S.v.options.filter(o=>o.target==="C2").length,2);
    await play(ui,next(ui,kind,{target:"C2"}));
    const route=ui.S.v.routes.find(r=>r.id==="C2");
    assert.deepEqual(copy(route.marks),kind==="deploy"?[1,0]:[0]);
  }

  ui=await resume(({s})=>{
    const target=s.points.find(x=>x.id==="C-02");
    const event=s.events[target.color].pop();
    Object.assign(target,{resource:event.resource,amount:event.amount,marks:[0]});
  });
  await play(ui,next(ui,"reveal",{order:"T"}));
  assert.equal(ui.S.local.queue[0].type,"navigate");
  await play(ui,next(ui,"select",{target:"C-02"}));
  assert.equal(ui.S.v.players[0].city,"C-02");

  ui=await resume(({p})=>{p.styles=["drive"];});
  await ui.press("open","pause");
  await ui.press("open","settings");
  await ui.press("toggle","confirm");
  await ui.press("dismiss");
  assert.equal(ui.S.prefs.confirm,false);
  await play(ui,next(ui,"special",{style:"drive"}));
  assert.equal(ui.S.local.queue[0].type,"drive");
  await play(ui,next(ui,"select"));
  assert.equal(ui.S.local.queue[0].type,"freeMove");
  await play(ui,next(ui,"select",{target:"C-02"}));
  assert.equal(ui.S.v.step,"event");
  await play(ui,next(ui,"event"));
  assert.equal(ui.S.v.players[0].city,"C-02");
  assert.ok(ui.S.v.routes.find(x=>x.id==="C2").marks.includes(0));
});
test("电脑难度逐席显示。改人数、切玩法与重开后保留偏好，旧对局保留原设定",async()=>{
  const a=client(95);
  await a.press("solo");await a.press("size","4");
  await a.press("level","1-easy");await a.press("level","3-hard");
  for(const [seat,k,desc] of [[1,'easy','熟悉规则'],[2,'normal','均衡发展'],[3,'hard','争夺区块']]){
    assert.match(a.html(),new RegExp('data-do="level" data-v="'+seat+'-'+k+'"[^>]+aria-pressed="true"'));
    assert.ok(a.html().includes(desc));
  }
  assert.match(a.html(),/电脑难度 · 困难/);
  await a.press("size","2");
  assert.match(a.html(),/电脑难度 · 入门/);
  await a.press("edition","enterprise");await a.press("size","4");
  await a.press("newSolo");
  const difficulties=ui=>Array.from(ui.S.v.players.slice(1),p=>p.difficulty);
  assert.deepEqual(difficulties(a),["easy","normal","hard"]);
  const b=client(96,a.localStorage);
  await b.press("solo");
  assert.equal(b.S.plan.enterprise,false);
  assert.equal(b.S.size,4);
  assert.deepEqual(Array.from(b.S.levels),["easy","normal","hard"]);
  await b.press("level","1-hard");await b.press("level","3-easy");
  await b.press("newSolo");
  assert.equal(b.S.modal,"confirm");
  await b.press("dismiss");
  const c=client(97,b.localStorage);
  await c.press("open","saves");await c.press("resumeSolo",0);
  assert.equal(c.S.v.phase,"company");
  assert.deepEqual(difficulties(c),["easy","normal","hard"]);
  await c.press("sheet","status");
  for(const type of ['入门','标准','困难'])assert.ok(c.html().includes(type+'电脑'));
  await b.press("newSolo");await b.press("yes");
  assert.deepEqual(difficulties(b),["hard","normal","easy"]);
});
test("每次单人开局都从铸基者开始，切换扩展保留席位，旧偏好和无企业依赖的感染者开关不会混入",async()=>{
  const prefs=storage();
  prefs.write("enterprise",true);
  const ui=client(54,prefs);
  const cards=()=>ui.html().match(/<button role="checkbox"[^>]*>/g)||[];
  const states=()=>cards().map(tag=>[tag.includes('aria-checked="true"'),/\sdisabled\b/.test(tag)]);
  await ui.press("solo");
  assert.match(ui.html(),/拓荒计划/);
  assert.match(ui.html(),/固定|相同的五张/);
  assert.match(ui.html(),/扩展试玩/);
  assert.deepEqual(states(),[[true,true],[false,false],[false,false]]);
  assert.ok(!ui.has("edition","base")&&ui.has("edition","infected"));
  await ui.press("edition","infected");
  assert.deepEqual(states(),[[true,true],[true,false],[true,false]]);
  assert.match(ui.html(),/入场后八选五/);
  await ui.press("edition","enterprise");
  assert.deepEqual(states(),[[true,true],[false,false],[false,false]]);
  await ui.press("edition","enterprise");
  await ui.press("size","3");await ui.press("level","2-hard");
  assert.deepEqual(states(),[[true,true],[true,false],[false,false]]);
  assert.match(ui.html(),/先选合作企业/);
  await ui.press("edition","enterprise");
  assert.equal(ui.S.plan.enterprise,false);
  assert.equal(ui.S.levels[1],"hard");
  await ui.press("edition","enterprise");
  await ui.press("home");await ui.press("solo");
  assert.equal(ui.S.size,3);
  assert.equal(ui.S.plan.enterprise,false);
  ui.S.plan.infected=true;
  await ui.press("newSolo");
  assert.equal(ui.S.v.step,"start");
  assert.equal(!!ui.S.v.enterprise,false);
  assert.ok(!Object.hasOwn(ui.S.local,"infected"));
});
test("感染者四人桌从电脑逆选、八选五到四次抉择都可操作，中途读档保留企业家",async()=>{
  let ui=client(143);
  await ui.press("solo");await ui.press("edition","infected");await ui.press("size",4);
  await ui.press("newSolo");
  assert.equal(ui.S.v.step,"founder");
  assert.equal(ui.S.sheet,"founders");
  assert.equal(ui.S.v.actor,0);
  const chosen=ui.S.v.players.slice(1).map(p=>p.founder);
  assert.ok(chosen.every(Boolean));assert.equal(new Set(chosen).size,3);
  assert.equal(ui.S.v.options.filter(o=>o.kind==="founder").length,2);
  assert.equal(ui.saved().actor,0);
  await ui.press("incBook");assert.equal(ui.S.modal,"incBook");
  await ui.press("incPage",1);await ui.press("incZoom");
  assert.match(ui.html(),/cards\d+\.jpg/);
  await ui.press("dismiss");assert.equal(ui.S.sheet,"founders");
  let savedPerson,discarded=0,steps=0;
  const rounds=[];
  while(ui.S.v.phase!=="end"){
    assert.ok(++steps<550);
    const {v,local}=ui.S;
    const suggest=ui.C.suggest(local,0);
    let o=v.options.find(t=>t.id===suggest.id);
    if(o.kind==="founder"){
      savedPerson=o.founder;
      assert.ok(ui.has("pick",o.id));
    }
    if(o.kind==="draft"){
      assert.equal(v.hand.length,8);
      assert.ok(ui.has("commit",o.id));discarded++;
    }
    if(o.kind==="decision"){
      assert.equal(v.options.filter(x=>x.kind==="decision").length,2);
      assert.equal(v.players[0].founder,savedPerson);
      if(!rounds.length)assert.equal(v.hand.length,5);
      rounds.push(v.round);
      o=next(ui,"decision",{side:rounds.length%2?"A":"B"});
      assert.ok(ui.has("pick",o.id));
      if(v.round===3){
        const saved=ui.saved();
        ui=client(429,ui.localStorage);
        await ui.press("resumeSolo",0);
        assert.deepEqual(copy(ui.S.local),saved);
        assert.equal(ui.S.sheet,"decision");
        await ui.press("sheet","founders");
        assert.match(ui.html(),/inc-log-line/);
        await ui.press("showDecision");
      }
    }
    if(!ui.has("commit",o.id)&&!ui.has("pick",o.id)&&!o.target&&ui.has("moreActions")){
      await ui.press("moreActions");
    }
    await play(ui,o);
  }
  assert.equal(discarded,3);
  assert.deepEqual(rounds,[1,3,5,7]);
  assert.deepEqual(Array.from(ui.S.v.players[0].decisions,d=>d.side),["A","B","A","B"]);
  assert.equal(ui.S.sheet,"results");
  assert.ok(ui.S.v.results.every(r=>r.total===r.score+r.control+r.resources+r.founderBonus));
  const lastArea=ui.S.v.areas.length;
  await ui.press("reviewArea",0);
  await ui.press("reviewArea",lastArea);
  assert.match(ui.html(),/企业家计分/);
  await ui.press("reviewArea",lastArea+1);
  assert.match(ui.html(),/资源换分/);
  const totals=Array.from(ui.html().matchAll(/class="tally-amount"><b>(-?\d+)<\/b>/g),m=>Number(m[1]));
  assert.deepEqual(totals,Array.from(ui.S.v.results,r=>r.total));
  await ui.press("showDecision");
  assert.equal(ui.S.sheet,"results");
});
