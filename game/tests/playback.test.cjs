'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const test=require('node:test'),assert=require('node:assert/strict');
const base=path.join(__dirname,'..');
const html=fs.readFileSync(path.join(base,'index.html'),'utf8');
const files=JSON.parse(fs.readFileSync(path.join(base,'web-files.json'),'utf8'));
const scripts=Array.from(html.matchAll(/<script defer src="([^"]+)"/g),m=>m[1])
  .filter(file=>!['lan.js','vendor/qrcode.js'].includes(file))
  .map(file=>new vm.Script(fs.readFileSync(path.join(base,file),'utf8'),{filename:file}));
const raw=state=>JSON.stringify(state);

function local(seed=37,records=new Map()){
  const el=()=>({innerHTML:'',dataset:{},classList:{add(){},remove(){},toggle(){}},
    addEventListener(){},querySelector(){return null},querySelectorAll(){return []},scrollTo(){},focus(){}});
  const root=el(),overlay=el(),toasts=el(),timers=new Map(),events={};
  let timer=0;
  const doc={
    title:'游城拓荒',body:el(),getElementById:id=>({root,overlay,toasts}[id]||null),
    querySelector(){return null},addEventListener(k,fn){(events[k]??=[]).push(fn)}
  };
  const window=vm.createContext({document:doc,console,addEventListener(){},location:{protocol:'file:'},
    setTimeout(fn,ms){timers.set(++timer,{fn,ms});return timer},clearTimeout(id){timers.delete(id)},
    crypto:{getRandomValues(a){a[0]=seed++;return a}},
    localStorage:{getItem(k){return records.get(k)??null},setItem(k,v){records.set(k,v)},removeItem(k){records.delete(k)}}
  });
  window.window=window;
  for(const s of scripts)s.runInContext(window);
  const F=window.FrontierUI,{S,handlers:H}=F,C=window.FrontierCore;
  const register=()=>{
    assert.equal(S.screen,'register');
    F.completeRegistration({name:'沙海',avatar:1,color:2});
    assert.equal(S.screen,'briefing');
  };
  function start(n=3,mode='manual',enterprise=false){
    if(S.firstVisit){register();F.finishBriefing('home')}
    H.playback(mode);
    H.solo();H.size(n);if(enterprise)H.edition('enterprise');H.newSolo();
  }
  async function step(kind){
    const opt=kind?S.v.options.find(o=>o.kind===kind):C.suggest(S.local,0);
    assert.ok(opt,kind+' at '+S.v.prompt);
    await F.commit(opt.id);
  }
  return {C,F,S,H,records,timers,step,start,register,root,overlay,events};
}

test('启动页与两端包清单一致，首次登记保留旧进度，不会把头像当作开局角色',()=>{
  for(const file of ['welcome.js','playback.js','welcome.css','playback.css']){
    assert.ok(files.includes(file));assert.ok(html.includes('"'+file+'"'));
  }
  const ui=local();
  assert.equal(ui.H.back(),false);
  ui.F.completeRegistration({name:'   ',avatar:4,color:4});
  assert.equal(ui.S.screen,'register');
  ui.H.size(4);ui.register();ui.F.finishBriefing('guided');
  assert.equal(ui.S.teaching,true);assert.equal(ui.S.v.players.length,2);
  assert.equal(ui.S.v.players[1].difficulty,'easy');assert.equal(ui.S.size,4);
  assert.match(ui.root.innerHTML,/教学 · 入场/);
  assert.equal(ui.S.v.hand.length,5);
  const again=local(2,ui.records);
  assert.equal(again.S.screen,'home');assert.match(again.root.innerHTML,/继续对局/);
  again.H.resumeSolo('0');assert.equal(again.S.teaching,true);
  again.H.teach();assert.equal(again.S.teaching,false);
  const older=new Map(ui.records);older.delete('nomad.v1.profile');older.delete('nomad.v1.localProfiles');
  const prev=local(2,older);
  assert.match(prev.root.innerHTML,/已找到存档「2 人桌 · 第 1 回合」/);
  prev.register();prev.F.finishBriefing('home');
  assert.equal(older.get('nomad.v1.solo.0'),ui.records.get('nomad.v1.solo.0'));
});

test('一局的首批回放只展示已发生的步骤，暂停、变速、跳过、回看及撤回不会重复结算',async()=>{
  const {S,F,H,start,step,timers,records,root}=local();
  start(2,'normal');
  await step('start');
  const before=raw(S.local);await step('event');
  const saved=records.get('nomad.v1.solo.0'),view=S.v;
  assert.equal(raw(JSON.parse(saved).state),raw(S.local));
  assert.equal(view.phase,'prune');
  assert.equal(S.sheet,'supply');
  assert.equal(S.replay.index,0);
  assert.equal(S.replay.frames.length,2);
  assert.equal(F.playback.current().kind,'start');
  assert.ok(!root.innerHTML.includes('发放起始金券'));
  const stale=Array.from(timers.values()).at(-1).fn;
  H.replayPause();assert.equal(S.replay.paused,true);stale();assert.equal(S.replay.index,0);
  H.replayNext();assert.equal(S.replay.index,1);
  assert.match(root.innerHTML,/发放起始金券/);
  const still=raw(S.local);
  await F.commit(S.v.options[0].id);assert.equal(raw(S.local),still);
  H.replayPrev();assert.equal(S.replay.index,0);
  H.replaySpeed();assert.equal(S.replay.fast,true);
  H.replayPause();assert.equal(S.replay.paused,false);
  assert.ok(Array.from(timers.values()).at(-1).ms<1500);
  H.replaySkip();assert.equal(S.replay,null);
  const live=()=>{assert.equal(S.v,view);assert.equal(raw(S.local),still);assert.equal(records.get('nomad.v1.solo.0'),saved)};
  live();H.replayLast();stale();assert.equal(S.replay.index,0);
  H.back();live();assert.equal(S.replay,null);
  H.undo();assert.equal(raw(S.local),before);assert.equal(S.lastReplay,null);
  await step('event');H.replaySkip();assert.equal(raw(S.local),still);
  H.replayLast();H.home();assert.equal(S.replay,null);assert.equal(S.lastReplay,null);
});

test('关闭自动演示仍可回看。封盖只有牌背，未选定或察看弃牌时不会自动提交',async()=>{
  const {S,H,step,start,root}=local();
  start(3,'off');await step('start');await step('event');
  assert.equal(S.replay,null);assert.equal(S.v.phase,'cover');assert.equal(S.sheet,'hand');
  assert.match(root.innerHTML,/第 1 回合 · 选牌/);
  assert.equal((root.innerHTML.match(/class="role-card"/g)||[]).length,5);
  const id=S.v.options[2].id;
  H.pick(id);assert.equal(S.pick,id);assert.equal(S.v.cover,null);
  assert.match(root.innerHTML,/确认盖放/);
  H.replayLast();const frames=S.replay.frames;
  while(S.replay.index<frames.length-1)H.replayNext();
  const f=frames.at(-1);assert.equal(f.kind,'cover');
  assert.equal(f.seats.length,2);assert.ok(!f.card&&!f.role);
  assert.doesNotMatch(root.innerHTML,/role-art|策略 · |计谋 · /);
  assert.equal((root.innerHTML.match(/alt="已盖放"/g)||[]).length,2);
  H.replaySkip();assert.equal(S.pick,id);assert.equal(S.v.cover,null);
  H.cancelPick();assert.equal(S.pick,null);
  await step('cover');
  assert.equal(S.v.hand.length,4);H.sheet('hand');
  assert.match(root.innerHTML,/已盖放/);assert.match(root.innerHTML,/翻开 雷蛇/);
  await step('reveal');await step('deploy');await step('deploy');H.sheet('hand');
  assert.match(root.innerHTML,/弃牌区 1/);assert.match(root.innerHTML,/弃牌 雷蛇/);
  H.inspectCard('liskarm');assert.match(root.innerHTML,/当前不能使用此角色/);
});

test('二、三、四人完整八回合逐帧回放，观察动画不改变随机序列、有效选择和终局结果',async()=>{
  const kinds=new Set();
  for(const n of [2,3,4]){
    const {C,F,S,H,step,start,records,root}=local(n*17);
    start(n);
    let rounds=0,turns=0,count=0;
    while(S.v.phase!=='end'){
      assert.ok(++turns<360);
      if(S.v.phase==='cover')rounds++;
      const id=C.suggest(S.local,0).id;
      const input=C.act(S.local,0,{id});
      const reference=raw(C.advanceBots(input));
      await step();
      assert.equal(raw(S.local),reference);
      if(S.v.phase==='end')assert.equal(records.has('nomad.v1.solo.0'),false);
      else assert.equal(raw(JSON.parse(records.get('nomad.v1.solo.0')).state),reference);
      if(S.replay){
        const view=S.v;
        while(S.replay){
          assert.ok(++count<500);
          assert.equal(S.v,view);
          const f=F.playback.current();
          kinds.add(f.kind);
          assert.ok(f.seat!==0&&f.title);
          assert.ok(!('seed' in f.after)&&!('deck' in f.after));
          assert.doesNotMatch(root.innerHTML,/undefined|NaN|\[object Object\]/);
          assert.match(root.innerHTML,/对手行动/);
          if(f.kind==='cover'){
            assert.equal(f.card,undefined);assert.doesNotMatch(root.innerHTML,/class="role-art"/);
          }
          if(f.kind==='reveal')assert.match(root.innerHTML,/rp-flip/);
          if(f.kind==='move'||f.kind==='explore')assert.match(root.innerHTML,/rp-trail/);
          if(f.kind==='deploy')assert.match(root.innerHTML,/rp-target/);
          if(f.kind==='build')assert.match(root.innerHTML,/rp-facility/);
          H.replayNext();
        }
      }
    }
    assert.equal(rounds,8);assert.ok(count>30);assert.equal(S.sheet,'results');
    assert.match(root.innerHTML,/终局计分/);
  }
  for(const kind of ['deploy','build','explore','harvest','cover','reveal'])assert.ok(kinds.has(kind),kind);
});

test('联机回放只使用已收到的公开记录，保留对话框并避免玩家昵称造成 HTML 注入',()=>{
  const {F,H,S,start,root}=local();start(3);
  S.mode='lan';
  const view=JSON.parse(raw(S.v));view.players[1].name='旅人';view.players[2].name='旅人 乙';
  view.log.push('第1回合 · 旅人 乙 在 A1 部署 1 个影响力。','第1回合 · 旅人 乙 获得 <i>6 金券</i>。');
  F.syncGame(view);assert.ok(S.replay);assert.equal(F.playback.current().seat,2);
  assert.equal(S.replay.frames.length,1);
  assert.match(root.innerHTML,/&lt;i&gt;6 金券/);
  assert.match(root.innerHTML,/rp-target/);
  const second=JSON.parse(raw(view));
  second.log.push('第1回合 · 旅人 选择了奖励。');
  F.syncGame(second);assert.equal(S.replay.frames.length,2);assert.equal(S.v,second);
  H.replaySkip();F.open('pause');
  const next=JSON.parse(raw(second));next.log.push('第1回合 · 旅人 在 A2 部署 1 个影响力。');
  F.syncGame(next);assert.equal(S.modal,'pause');assert.equal(S.replay,null);
});
test('企业对局回放只显示已确认的合作与保留结果，完整八回合逐帧观看不更改存档',async()=>{
  const seen=new Set();
  for(const n of [2,3,4]){
    const {F,S,H,step,start,records,root}=local(n*131);
    start(n,'manual',true);
    assert.equal(S.v.phase,'company');
    let actions=0,frames=0;
    while(S.v.phase!=='end'){
      assert.ok(++actions<390);
      await step();
      const saved=records.get('nomad.v1.solo.0'),position=S.v;
      if(S.v.phase==='end')assert.equal(saved,undefined);
      else assert.equal(raw(JSON.parse(saved).state),raw(S.local));
      while(S.replay){
        assert.ok(++frames<620);
        const f=F.playback.current();
        seen.add(f.kind);
        assert.equal(S.v,position);
        assert.ok(f.seat!==0&&f.title);
        assert.ok(!['draft','company'].includes(f.kind));
        assert.doesNotMatch(root.innerHTML,/undefined|NaN|\[object Object\]/);
        for(const snapshot of [f.before,f.after]){
          assert.equal(snapshot.log.length,snapshot.logSeats.length);
          assert.ok(snapshot.log.length<=120);
          assert.ok(snapshot.logSeats.every(i=>Number.isInteger(i)&&i>=-1&&i<n));
          for(const key of ['seed','deck','roleDraft','companyDraft','rng'])assert.ok(!(key in snapshot));
          for(const player of snapshot.players.filter(p=>p.seat!==0)){
            for(const key of ['cover','hand','offers','selected'])assert.ok(!(key in player),key);
          }
        }
        if(['cover','keep','alliance'].includes(f.kind)){
          for(const key of ['card','company','selection','offers','selected'])assert.equal(f[key],undefined);
          if(f.kind==='keep')assert.equal((root.innerHTML.match(/alt="已选好五张手牌"/g)||[]).length,f.seats.length);
        }
        H.replayNext();
      }
      assert.equal(saved,records.get('nomad.v1.solo.0'));
    }
    assert.equal(S.v.round,8);
    assert.match(root.innerHTML,/终局计分/);
  }
  for(const k of ['alliance','keep','cover','reveal','harvest'])assert.ok(seen.has(k),k);
});

test('同名联机按席号归属，满 120 条后的相同动作和跨回合动作不丢失、不合并',()=>{
  const {F,S,start,root}=local();start(3);
  const v=JSON.parse(raw(S.v));v.players.forEach(p=>p.name='同行者');
  const line='第2回合 · 同行者 在 A1 部署 1 个影响力。';
  v.log=new Array(120).fill(line);v.logSeats=new Array(120).fill(0);v.logStart=8;
  v.round=2;S.v=v;S.mode='lan';
  const after=JSON.parse(raw(v));after.logStart+=1;after.logSeats[119]=2;
  F.syncGame(after);assert.equal(F.playback.current().seat,2);
  assert.equal(S.moves.length,1);assert.equal(S.moves[0].seat,2);
  assert.match(root.innerHTML,/3 号 · 同行者/);
  const multi=JSON.parse(raw(after));
  multi.logStart+=2;multi.logSeats[118]=2;multi.log[119]=line.replace('第2','第3');multi.round=3;
  const frames=F.playback.remote(v,multi);
  assert.deepEqual(Array.from(frames,f=>f.round),[2,3]);
  assert.equal(frames[0].seat,2);
  multi.logSeats[119]=-1; // system text that happens to start with a nickname
  assert.equal(F.playback.remote(after,multi).length,1);
});
test('感染者电脑逆选和奇数回合抉择都有公开回放，暗选角色全程保密',async()=>{
  const {S,F,H,register,root,step}=local(76);
  register();F.finishBriefing('home');H.playback('manual');
  H.solo();H.size(4);H.edition('infected');H.newSolo();
  assert.equal(S.v.step,'founder');
  assert.deepEqual(Array.from(S.replay.frames,f=>f.seat),[3,2,1]);
  assert.match(root.innerHTML,/选择企业家/);
  H.replaySkip();
  assert.equal(S.sheet,'founders');
  const seen=new Set();
  for(let k=0;k<55&&!seen.has('decision');k++){
    await step();
    if(!S.replay)continue;
    for(const frame of S.replay.frames){
      seen.add(frame.kind);
      if(['keep','cover'].includes(frame.kind)){
        assert.equal(frame.card,undefined);
        assert.equal(frame.label,undefined);
      }
      for(const p of frame.after.players.slice(1))assert.equal(p.hand,undefined);
    }
    H.replaySkip();
  }
  assert.ok(seen.has('keep'));assert.ok(seen.has('decision'));
});
