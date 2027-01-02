'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const core=require('../core/engine.js');
function fixture(records=new Map(),native){
  const nodes={};
  const node=id=>nodes[id]||=( {id,addEventListener(){},querySelectorAll(){return []},dataset:{},classList:{add(){},toggle(){},remove(){}},scrollTo(){},querySelector(){return null},focus(){}} );
  const scope=vm.createContext({crypto,console,FrontierCore:core,setTimeout:()=>1,clearTimeout(){},
    document:{querySelector(){return null},body:node('body'),getElementById:node,addEventListener(){}},
    location:native?new URL('http://127.0.0.1:37682/'):new URL('file:///index.html'),
    frontierAndroidApi:native,addEventListener(){},
    localStorage:{getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v),removeItem:k=>records.delete(k)}});
  scope.window=scope;
  for(const f of ['core/data','kit','profiles','updates','table','welcome','app'])
    vm.runInContext(fs.readFileSync(path.join(__dirname,'..',f+'.js'),'utf8'),scope,{filename:f});
  const F=scope.FrontierUI;
  return {F,S:F.S,H:F.handlers,records,nodes};
}
const user={name:'南港',avatar:1,color:3};
const prior=()=>new Map([['nomad.v1.profile',JSON.stringify(user)]]);
const tick=()=>new Promise(r=>setImmediate(r));
test('旧档无损迁移，重名玩家拥有独立的练习、进度、成绩及房间归属',()=>{
  const store=prior();
  const {F,S,H}=fixture(store),a=F.profileId();
  assert.match(a,/^[a-f0-9]{32}$/);assert.equal(S.profile.title,'初来乍到');
  F.set('solo.0',{slot:0});F.set('practice.completed.v1',['start']);F.rememberHost(true);
  S.matchId=F.newMatchId();
  const end={seat:0,results:[{seat:0,rank:1,won:true,total:87}]};
  F.recordResult(end);F.recordResult(end);
  assert.equal(F.get('career.'+a).count,1);
  assert.ok(F.saveIdentity({...user,title:'远行商人'},true));
  const b=F.profileId();
  assert.notEqual(a,b);
  assert.equal(F.ownsRecovery(),false);
  assert.equal(F.get('solo.0'),null);assert.equal(F.get('practice.completed.v1'),null);
  F.set('solo.0',{slot:1});
  S.mode='lan';S.room={id:'room',gameNo:1};S.me=0;
  F.recordResult(end);F.recordResult(end);
  S.room.gameNo=2;F.previousResult({...end.results[0],gameNo:1});
  F.recordResult({seat:0,results:[{seat:0,rank:2,won:false,total:42}]});
  H.switchAccount(a);assert.equal(F.profileId(),b);
  const current=F.get('career.'+b);
  assert.deepEqual([current.wins,current.count,current.best,current.lan,current.sum],[1,2,87,2,129]);
  const next=fixture(store);
  assert.equal(next.F.profileId(),b);assert.equal(next.F.get('solo.0').slot,1);
  next.H.switchAccount(a);assert.equal(next.F.get('solo.0').slot,0);
  assert.equal(next.F.ownsRecovery(),true);
  assert.equal(next.F.get('career.'+a).count,1);
  assert.deepEqual(Object.keys(next.S.profile).sort(),['avatar','color','name','title']);
  assert.equal(next.F.get('practice.completed.v1')[0],'start');
});
test('完整单人局结算仅记一次成绩，清除临时进度，教学与练习排除在外',async()=>{
  const {H,F,S}=fixture(prior());
  H.solo();H.newSolo();
  for(let n=0;!S.v.results&&n<600;n++)await F.commit(core.suggest(S.local,0).id);
  assert.equal(S.v.phase,'end');
  assert.equal(F.get('solo.0'),null);
  const k='career.'+F.profileId();
  assert.equal(F.get(k).sum,S.v.results.find(r=>r.seat===0).total);
  F.syncGame(S.v);H.undo();
  assert.equal(S.v.phase,'end');
  S.matchId=F.newMatchId();S.tutorialGame=true;F.recordResult(S.v);
  S.tutorialGame=false;S.practice={};F.recordResult(S.v);
  assert.equal(F.get(k).count,1);
});
test('新开、替换、取消、正常散桌和意外恢复使用同一临时进度',()=>{
  const {F,H,records}=fixture(prior());
  H.solo();H.newSolo();
  const saved=F.get('solo.0');
  const again=fixture(records);
  again.H.resumeSolo(0);assert.equal(again.S.matchId,saved.matchId);
  again.H.exitMatch();again.H.dismiss();assert.equal(again.S.screen,'game');
  again.H.exitMatch();again.H.yes();assert.equal(again.S.screen,'home');
  assert.equal(F.get('solo.0'),null);
});
test('更新日志只自动展示一次，跳过版本、离线、版本校验和手动检查',async()=>{
  const store=prior(),requests=[];
  const api=async ({op})=>{
    requests.push(op);
    return op==='hasRecovery'?{ok:true,available:false}:{ok:true,version:'0.1.10',notes:'<img src=x>'};
  };
  const {F,H,S,nodes}=fixture(store,api);
  await tick();
  assert.equal(S.modal,'changelog');H.dismiss();await tick();
  assert.equal(S.modal,'releaseNotice');assert.ok(nodes.overlay.innerHTML.includes('&lt;img'));
  nodes.skipRelease={checked:true};H.dismiss();
  const next=fixture(store,api);await tick();
  assert.equal(next.S.modal,null);
  await next.H.checkUpdate();assert.equal(next.S.modal,'releaseNotice');
  await next.H.openUpdate();assert.ok(requests.includes('openUpdate'));
  assert.equal(F.notices.newer('0.1.5'),false);
  assert.equal(F.notices.newer('0.1.6-rc1'),false);
  F.versionMismatch('0.1.5');assert.match(nodes.overlay.innerHTML,/v0\.1\.5/);
  const offline=fixture(store,async()=>{throw Error('offline')});await tick();
  assert.equal(offline.S.modal,null);
  await offline.H.checkUpdate();assert.equal(offline.S.modal,'releaseInfo');
  assert.doesNotMatch(offline.nodes.overlay.innerHTML,/offline/);
});
test('恢复提示优先于更新，不自动开放房间；迟到的更新不打断对局',async()=>{
  const store=prior();store.set('nomad.v1.seenRelease','"0.1.6"');
  let resolve;
  const {S,H}=fixture(store,async({op})=>op==='hasRecovery'?{ok:true,available:true}:new Promise(done=>{resolve=done}));
  await tick();assert.equal(S.modal,'recovery');H.dismiss();H.solo();H.newSolo();
  resolve({ok:true,version:'0.2.0'});await tick();assert.equal(S.modal,null);
  H.exitMatch();H.yes();await tick();assert.equal(S.modal,'releaseNotice');
});
