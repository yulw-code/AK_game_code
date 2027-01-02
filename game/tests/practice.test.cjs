'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const scripts=[...source('index.html').matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)]
  .map(match=>match[1]).filter(filename=>filename!=='lan.js'&&!filename.startsWith('vendor/'))
  .map(filename=>new vm.Script(source(filename),{filename}));
const key='nomad.v1.practice.completed.v1';
const ids=['departure','shift','explore','reveal','build','style','move','collect','recover'];
const enterpriseIds=['partners','keepFive','network'];
const raw=JSON.stringify;
const snapshot=records=>[...records].filter(([k])=>k!==key);

function fixtures(){
  const data=new Map([
    ['nomad.v1.localProfiles',raw({active:'f'.repeat(32),list:[{id:'f'.repeat(32),profile:{name:'灰隼',color:5,avatar:5}}]})],
    ['nomad.v1.profile',raw({name:'灰隼',color:5,avatar:5})],
    ['nomad.v1.prefs',raw({sfx:false,motion:false,playback:'off',confirm:true})],
    ['nomad.v1.lan',raw({active:true,token:'local-only'})]
  ]);
  for(let i=0;i<3;i++)data.set('nomad.v1.solo.'+i,raw({slot:i,time:i,state:{
    version:1,players:[{name:'旧存档'+i},{}],round:i+1,phase:'action'
  }}));
  return data;
}

// Record the highlighted controls actually rendered by table.js. All practice
// moves in the walkthrough go through the app's normal delegated click handler.
function client(records=fixtures(),blocked=false){
  const events={},errors=[],writes=[],trace=[];
  let clock=0;
  const node=()=>({
    html:'',buttons:[],dataset:{},classList:{add(){},remove(){},toggle(){}},
    set innerHTML(html){
      this.html=html;
      this.buttons=[...html.matchAll(/<button\b[^>]*?data-do="([^"]+)"\s+data-v="([^"]*)"[^>]*>/g)]
        .filter(([tag])=>!/(?:\s)disabled(?:\s|=|>)/.test(tag))
        .map(([,cmd,value])=>{
          return {dataset:{do:cmd,v:value},closest(q){return q==='[data-do]'?this:null},
            classList:new Set(),scrollIntoView(){}};
        });
    },
    get innerHTML(){return this.html},
    querySelectorAll(q){return q==='button[data-do]:not([disabled])'?this.buttons:[]},
    querySelector(){return null},addEventListener(){},scrollTo(){},focus(){}
  });
  const nodes={root:node(),overlay:node(),toasts:node(),'map-window':node(),atlas:node()};
  const document={
    body:node(),getElementById:id=>nodes[id]||null,querySelector(){return null},
    addEventListener(k,fn){(events[k]??=[]).push(fn)}
  };
  const context=vm.createContext({document,location:{protocol:'file:'},addEventListener(){},
    setTimeout:()=>1,clearTimeout(){},performance:{now:()=>clock},console:{warn(){},error:e=>errors.push(e)},
    crypto:{getRandomValues:a=>a.fill(42)},
    localStorage:{
      getItem:k=>records.get(k)??null,
      setItem(k,v){writes.push(k);if(blocked)throw new Error('disabled');records.set(k,v)},
      removeItem(k){writes.push(k);records.delete(k)}
    }
  });
  context.window=context;
  for(const script of scripts)script.runInContext(context);
  const F=context.FrontierUI,{S,handlers:H}=F,C=context.FrontierCore;
  const controls=()=>S.modal?nodes.overlay.buttons:nodes.root.buttons;
  const find=(cmd,v)=>controls().find(b=>b.dataset.do===cmd&&(v===undefined||b.dataset.v===v));
  const click=async(cmd,v)=>{
    const target=find(cmd,v);
    assert.ok(target,[cmd,v,S.screen,S.modal,S.practice?.id,S.practice?.index,S.v?.prompt].join(' '));
    trace.push([cmd,v]);
    clock+=250;
    for(const f of events.click)await f({target});
    if(errors.length)throw errors.shift();
    assert.equal(S.busy,false);
    assert.equal(!!nodes.root.inert,!!S.modal);
  };
  async function runStep(){
    const t=F.practice.target();
    const label=S.practice.id+' '+S.practice.index+' '+S.v.prompt+' '+t?.label;
    assert.ok(t&&S.v.options.includes(t),label);
    const before=S.local;
    const expected=C.advanceBots(C.act(before,0,{id:t.id}));
    for(let i=0;S.local===before;i++){
      assert.ok(i<5,'光圈没有引导到目标 '+label);
      const highlights=controls().filter(b=>b.classList.has('pc-highlight'));
      assert.equal(highlights.length,1,label);
      const {do:cmd,v}=highlights[0].dataset;
      assert.notEqual(cmd,'practiceLocate','正常路径不应依赖定位按钮 '+label);
      await click(cmd,v);
    }
    assert.equal(raw(S.local),raw(expected),label);
    assert.equal(raw(S.v),raw(C.view(S.local,0)),label);
    return t;
  }
  return {F,H,C,S,records,writes,trace,click,find,runStep,...nodes};
}

test('从首页依次点击光圈完成九关，所有落子与正式引擎一致，三槽存档、联机和档案不变',async()=>{
  const ui=client(),{S,F,click,runStep,records,root,overlay}=ui;
  const old=snapshot(records),profile=raw(S.profile);
  await click('practice');
  const choices=root.buttons.filter(b=>b.dataset.do==='practiceStart');
  assert.deepEqual(choices.map(b=>b.dataset.v),ids);
  await click('practiceStart','departure');
  for(const [i,id] of ids.entries()){
    assert.equal(S.practice.id,id);
    assert.equal(S.mode,'practice');
    assert.equal(S.v.players.length,2);
    assert.notEqual(S.v.players[0].name,S.v.players[1].name);
    assert.ok(!ui.find('manage')&&!ui.find('undo')&&!ui.find('teach'));
    const actions=[];
    if(id==='recover'){
      assert.equal(S.v.hand.length,4);
      assert.deepEqual([...S.v.players[0].discard],['liskarm']);
    }
    while(!S.practice.done){
      assert.ok(actions.length<10,id);
      assert.ok(ui.find('practiceRetry')&&ui.find('practiceLocate')&&ui.find('practice'));
      const t=await runStep();
      actions.push(t.kind);
      if(id==='collect'&&t.kind==='collect')assert.equal(S.v.collection.cost,t.selected?0:2);
      if(id==='recover'&&t.kind==='prune')assert.equal(S.v.hand.length,5);
    }
    const p=S.v.players[0],point=x=>S.v.points.find(y=>y.id===x),route=x=>S.v.routes.find(y=>y.id===x);
    if(id==='departure'){assert.equal(p.city,'A-01');assert.equal(S.v.cover,'liskarm')}
    if(id==='shift'){assert.ok(route('R1').marks.includes(0));assert.ok(!route('R2').marks.includes(0))}
    if(id==='explore'){assert.ok(point('D-01').marks.includes(0));assert.equal(p.city,'A-01')}
    if(id==='reveal'){assert.ok(p.discard.includes('liskarm'));assert.equal(S.v.remaining,1);assert.ok(route('A1').marks.includes(0))}
    if(id==='build'){assert.equal(p.ore,6);assert.equal(p.grid[6].name,'源石精炼厂')}
    if(id==='style'){assert.ok(p.usedStyles.includes('military'));assert.equal(p.score,2)}
    if(id==='move'){assert.equal(p.city,'B-01');assert.ok(point('A-01').marks.includes(0))}
    if(id==='collect'){assert.equal(S.v.round,2);assert.equal(p.iron,1);assert.equal(p.rock,6)}
    if(id==='recover'){assert.equal(S.v.round,3);assert.equal(S.v.cover,'liskarm')}
    assert.equal(S.modal,'practiceDone');
    assert.match(overlay.innerHTML,/完成/);
    assert.equal(F.practice.target(),null);
    assert.deepEqual(JSON.parse(records.get(key)),ids.slice(0,i+1));
    assert.deepEqual(snapshot(records),old);
    assert.equal(raw(S.profile),profile);
    if(i<ids.length-1)await click('practiceStart',ids[i+1]);
  }
  await click('practice');
  assert.equal(S.screen,'practice');
  assert.equal(S.local,null);
  assert.equal((root.innerHTML.match(/pc-passed/g)||[]).length,ids.length);
  assert.deepEqual(ui.writes,ids.map(()=>key));
  const again=client(records);
  await again.click('practice');
  assert.equal((again.root.innerHTML.match(/pc-passed/g)||[]).length,ids.length);
});

test('走错时只提示目标，重练还原固定场景，暂停与返回键离开不写入进度',async()=>{
  const ui=client(),{S,H,F,click,runStep,writes}=ui;
  await click('practice');
  await click('practiceStart','departure');
  const initial=raw(S.local);
  await click('pin','C-01');
  await click('commit',S.pick);
  assert.match(ui.toasts.textContent,/A-01/);
  assert.equal(raw(S.local),initial);
  assert.equal(S.practice.index,0);
  await runStep();
  assert.equal(S.sheet,'event');
  await click('closeSheet');
  await click('practiceLocate');
  assert.equal(S.sheet,'event');
  await click('practiceRetry');
  assert.equal(raw(S.local),initial);
  assert.equal(S.modal,null);
  await click('open','pause');
  assert.ok(!ui.find('manage')&&!ui.find('undo')&&!ui.find('teach'));
  await click('exitMatch');
  assert.equal(S.screen,'practice');
  assert.equal(S.local,null);
  assert.equal(S.practice,null);
  await click('practiceStart','departure');
  H.back();assert.equal(S.screen,'practice');
  H.back();assert.equal(S.screen,'home');
  H.practiceStart('build');assert.equal(S.screen,'home');
  assert.equal(F.practice.panel(),'');
  assert.deepEqual(writes,[]);
  H.solo();H.newSolo();assert.equal(S.modal,'confirm','旧存档仍然占据三个槽位');
});

test('电脑行动演示完成后才显示过关小结，关闭小结不能继续落子或覆盖档案',async()=>{
  const {S,F,click,runStep,find,writes}=client();
  S.prefs.playback='manual';
  await click('practice');
  await click('practiceStart','collect');
  await runStep();await runStep();await runStep();
  assert.ok(S.replay);
  assert.equal(S.modal,null);
  assert.equal(S.practice.done,true);
  await click('replaySkip');
  assert.equal(S.modal,'practiceDone');
  await click('dismiss');
  const final=raw(S.local);
  await F.commit(S.v.options[0].id);
  assert.equal(raw(S.local),final);
  assert.ok(find('open','practiceDone'));
  await click('open','practiceDone');
  await click('practiceRetry');
  assert.equal(S.practice.index,0);
  assert.equal(S.lastReplay,null);
  assert.deepEqual(writes,[key]);
});

test('禁用本地存储时仍能重练，正式单人局与联机模式均不能被练习入口替换',async()=>{
  const {S,H,runStep,click,overlay,records}=client(fixtures(),true);
  await click('practice');await click('practiceStart','build');
  await runStep();await runStep();
  assert.match(overlay.innerHTML,/仅本次有效/);
  assert.equal(records.has(key),false);
  await click('practiceRetry');assert.equal(S.practice.index,0);
  H.home();
  const live={inProgress:true};
  for(const mode of ['solo','lan']){
    Object.assign(S,{screen:'game',local:live,mode});
    H.practice();H.practiceStart('move');
    assert.equal(S.screen,'game');assert.equal(S.local,live);
  }
});

test('从空白练习记录直接进入企业三关，企业面板勾选、角色确认、公路和企业升级逐步运行',async()=>{
  const {S,records,click,runStep,trace,writes,root,overlay}=client();
  const original=snapshot(records),edition=raw(S.plan),profile=raw(S.profile);
  await click('practice');await click('practiceGroup','enterprise');
  assert.deepEqual(root.buttons.filter(b=>b.dataset.do==='practiceStart').map(b=>b.dataset.v),enterpriseIds);
  await click('practiceStart','partners');
  for(const [i,id] of enterpriseIds.entries()){
    assert.equal(S.practice.id,id);
    assert.equal(S.mode,'practice');assert.ok(S.v.enterprise);
    if(i<2)assert.equal(S.sheet,i?'draft':'partners');
    const moves=[];
    while(!S.practice.done){
      const first=trace.length;
      const t=await runStep(),path=trace.slice(first).map(x=>x[0]);
      moves.push(t.kind);
      assert.ok(moves.length<8);
      if(i<2)assert.deepEqual(path,['commit']);
      if(t.company&&i===2)assert.deepEqual(path,['pick','commit']);
      if(t.kind==='select'&&t.target==='R1'){
        assert.ok(S.v.routes.find(r=>r.id==='R1').road);
        assert.equal(S.v.players[0].score,1);
        assert.equal(S.sheet,'partners');
      }
      if(t.mode==='levelTrigger'){
        assert.equal(S.v.players[0].levels.raythean,2);
        assert.equal(S.v.players[0].score,2);
        assert.equal(S.v.players[0].ore,0);
      }
    }
    assert.equal(S.modal,'practiceDone');
    const p=S.v.players[0];
    if(id==='partners'){
      assert.deepEqual(moves,['company','company','confirm']);
      assert.equal(S.v.enterprise.companies.length,4);
      assert.equal(p.levels.raythean,1);assert.equal(p.levels.rhodes,1);
      assert.match(overlay.innerHTML,/雷神工业.*罗德岛制药/);
    }else if(id==='keepFive'){
      assert.deepEqual(moves,['draft','draft','confirm']);
      assert.deepEqual([...S.v.hand],['liskarm','cannot','tin','mountain','mlynar']);
      assert.deepEqual([...p.removedRoles,...p.discard],[]);
    }else{
      assert.deepEqual(moves,['cover','reveal','select','select','select']);
      assert.equal(p.cash,8);assert.equal(p.ore,3);assert.equal(S.v.remaining,1);
      assert.ok(!S.v.options.some(o=>o.kind==='deploy'&&o.target==='R1'));
      assert.deepEqual([...p.discard],['mountain']);
    }
    assert.deepEqual(JSON.parse(records.get(key)),enterpriseIds.slice(0,i+1));
    assert.deepEqual(snapshot(records),original);
    assert.equal(raw(S.plan),edition);assert.equal(raw(S.profile),profile);
    if(i<2)await click('practiceStart',enterpriseIds[i+1]);
  }
  await click('practice');
  assert.equal((root.innerHTML.match(/pc-passed/g)||[]).length,3);
  await click('practiceGroup','base');
  assert.ok(!root.innerHTML.includes('pc-passed'));
  assert.deepEqual(writes,enterpriseIds.map(()=>key));
});

test('旧九关记录可沿用，选企业和七选五允许改选，保留名单与实际手牌一致',async()=>{
  const records=fixtures();
  records.set(key,raw(ids));
  const {S,C,click,runStep,root,overlay,writes}=client(records);
  await click('practice');
  assert.equal((root.innerHTML.match(/pc-passed/g)||[]).length,9);
  await click('practiceGroup','enterprise');
  assert.ok(!root.innerHTML.includes('pc-passed'));
  const choose=async value=>{
    const o=S.v.options.find(x=>x.card===value||x.company===value);
    assert.ok(o,value);await click('commit',o.id);
    assert.equal(S.practice.index,S.v.draft.selected.length);
  };
  await click('practiceStart','partners');
  await choose('bank');await choose('blacksteel');await choose('bank');await choose('raythean');
  assert.equal(writes.length,0);
  await runStep();
  assert.match(overlay.innerHTML,/黑钢国际.*雷神工业/);
  assert.equal(S.v.players[0].levels.bank,undefined);
  await click('practiceStart','keepFive');
  await click('roleDetail','mountain');
  await click('entrust',S.v.options.find(o=>o.card==='mountain').id);
  await choose('mlynar');await choose('mountain');await choose('tin');
  assert.deepEqual([...S.v.draft.selected],['mlynar','tin']);
  assert.equal(C.view(S.local,1).draft,null);
  await runStep();
  assert.deepEqual([...S.v.hand],['liskarm','elysium','texas','cannot','mountain']);
  assert.match(overlay.innerHTML,/雷蛇、极境、德克萨斯、坎诺特、山/);
  assert.deepEqual(JSON.parse(records.get(key)),ids.concat(enterpriseIds.slice(0,2)));
  await click('practiceRetry');
  assert.equal(S.practice.id,'keepFive');assert.equal(S.v.hand.length,7);
  assert.equal(S.v.draft.selected.length,0);
  await click('practice');await click('practiceGroup','base');
  assert.equal((root.innerHTML.match(/pc-passed/g)||[]).length,9);
  await click('practiceStart','departure');assert.equal(S.v.enterprise,undefined);
});

test('企业关可独立启动，关闭地图确认后能修路，误选企业时不扣款，定位可重新打开相应面板',async()=>{
  const {S,click,runStep,records,writes,trace}=client();
  S.prefs.confirm=false;
  await click('practice');await click('practiceGroup','enterprise');
  for(const [id,sheet] of [['partners','partners'],['keepFive','draft'],['network','hand']]){
    await click('practiceStart',id);
    await click('closeSheet');
    assert.equal(S.sheet,'');
    await click('practiceLocate');
    assert.equal(S.sheet,sheet);
    if(id!=='network')await click('practice');
  }
  await runStep();await runStep();
  const first=trace.length;
  await runStep();
  assert.deepEqual(trace.slice(first),[['pin','R1']]);
  assert.equal(S.sheet,'partners');
  const before=raw(S.local),wrong=S.v.options.find(o=>o.company==='rhodes');
  await click('pick',wrong.id);await click('commit',wrong.id);
  assert.equal(raw(S.local),before);assert.equal(S.sheet,'partners');
  assert.equal(S.pick,null);assert.equal(S.practice.index,3);
  await runStep();await runStep();
  assert.equal(S.modal,'practiceDone');
  assert.deepEqual(JSON.parse(records.get(key)),['network']);
  assert.deepEqual(writes,[key]);
});

test('两张任选的光圈提示不会限制选择顺序，四选二和七选五的 54 种有序组合均可确认',async()=>{
  const {S,click,runStep}=client();
  await click('practice');await click('practiceGroup','enterprise');
  let total=0;
  for(const id of ['partners','keepFive']){
    await click('practiceStart',id);
    const choices=[...S.v.draft.choices];
    for(const a of choices)for(const b of choices)if(a!==b){
      await click('practiceRetry');
      for(const item of [a,b]){
        const o=S.v.options.find(o=>(o.company||o.card)===item);
        assert.ok(o,item);
        await click('commit',o.id);
      }
      await runStep();
      assert.equal(S.modal,'practiceDone');
      if(id==='partners'){
        assert.equal(S.v.players[0].levels[a],1);
        assert.equal(S.v.players[0].levels[b],1);
        assert.equal(S.v.enterprise.companies.length,4);
      }else assert.deepEqual([...S.v.hand],choices.filter(c=>c!==a&&c!==b));
      total++;
    }
    await click('practice');
  }
  assert.equal(total,54);
});
