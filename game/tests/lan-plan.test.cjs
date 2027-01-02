"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {randomBytes, randomUUID} = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const core = require("../core/engine.js");
const {create} = require("../host/session.js");
const {start} = require("../host/server.cjs");

const local = {local:true, links:["http://127.0.0.2:37682/"]}, remote = {local:false};
const profile = i => ({name:"队员"+i,color:i,avatar:i});
const openRoom = {op:"create",name:"拓荒计划",size:4,open:true,
  levels:["open","hard","open"],profile:profile(0)};
const plan = (token,enterprise,planRev=0) => ({op:"plan",token,id:randomUUID(),enterprise,planRev});
const ready = (token,planRev=0) => ({op:"ready",ready:true,token,id:randomUUID(),planRev});
const runtime = saved => {
  const host = create({core,saved,seed:()=>21,token:()=>randomBytes(16).toString("hex")});
  return {...host,handle:(req,ctx)=>host.handle(ctx.local?req:{release:"0.1.6",...req},ctx)};
};
const ok = result => {
  assert.equal(result.ok,true,result.code+" "+result.error);
  return result;
};
function lobby(extra={}) {
  const host = runtime();
  const owner = ok(host.handle({...openRoom,...extra},local)).token;
  const guests = [1,3].map(i=>ok(host.handle({op:"join",profile:profile(i),id:randomUUID()},remote)).token);
  const poll = () => ok(host.handle({op:"poll",token:owner},local));
  return {host,owner,guests,poll};
}

test("旧大厅和旧请求无需计划版本，未调整的企业桌仍可按原协议重开",()=>{
  for(const enterprise of [false,true]) {
    const {host,owner,guests,poll} = lobby(enterprise?{enterprise:true}:{});
    const before = poll();
    assert.equal("planRev" in before.room,false);
    assert.equal("planRev" in before.save,false);
    const original = guests.map(token=>({op:"ready",token,ready:true,id:randomUUID()}));
    original.forEach(req=>ok(host.handle(req,remote)));
    const stored = host.exportSave();
    assert.equal("planRev" in stored.room,false);
    // The old eight-slot fingerprint must still match an explicit initial zero.
    assert.equal(stored.room.seats[1].history[0][1],'["ready",null,null,null,null,true,null,null]');
    const restored = runtime(stored);
    const resume = ok(restored.handle({op:"resume",roomId:before.room.id},local));
    assert.equal(resume.token,owner);
    const opened = ok(restored.handle({op:"lan",token:owner,open:true},local));
    for(const req of original){
      const retry = ok(restored.handle({...req,planRev:0},remote));
      assert.equal(retry.room.rev,opened.room.rev);
    }
    const start = {op:"start",token:owner,id:randomUUID()};
    const playing = ok(restored.handle(start,local));
    assert.equal(playing.game.phase,enterprise?"company":"start");
    assert.deepEqual(ok(restored.handle({...start,planRev:0},local)),playing);
    assert.equal("planRev" in playing.room,false);
  }
});

test("拓荒计划仅接受房主本机提交的布尔开关和有效版本，失败不写房间",()=>{
  const {host,owner,guests} = lobby();
  const command = plan(owner,true);
  const before = host.exportSave(), revision = host.revision();
  assert.equal(host.handle(command,remote).code,"AUTH");
  assert.equal(host.handle({...command,token:guests[0]},remote).code,"FORBIDDEN");
  assert.equal(host.handle({...command,token:guests[0]},local).code,"FORBIDDEN");
  for(const invalid of [
    {id:undefined},{id:""},{enterprise:undefined},{enterprise:null},{enterprise:1},{enterprise:"true"},
    {enterprise:{enabled:true}},{infected:1},{infected:null},{enterprise:false,infected:true},
    {contents:[]},{profile:profile(2)},{open:false},
    {levels:["easy"]},{rev:before.room.rev},{seat:1},{force:true}
  ]) assert.equal(host.handle({...command,...invalid},local).code,"BAD_REQUEST");
  for(const planRev of [-1,0.1,Number.MAX_SAFE_INTEGER+1,NaN,Infinity,null,false,"0",[]]) {
    assert.equal(host.handle({...command,planRev},local).code,"BAD_REQUEST");
    assert.equal(host.handle(ready(guests[0],planRev),remote).code,"BAD_REQUEST");
    assert.equal(host.handle({op:"start",token:owner,planRev},local).code,"BAD_REQUEST");
  }
  assert.equal(host.handle({...command,planRev:before.room.rev},local).code,"STALE");
  assert.deepEqual(host.exportSave(),before);
  assert.equal(host.revision(),revision);
  // Even a matching old id must not bypass the field whitelist.
  ok(host.handle(command,local));
  assert.equal(host.handle({...command,contents:{}},local).code,"BAD_REQUEST");
});

test("修改仅撤回真人准备，重复提交不撤回新确认，改回基础版仍须核对新版本",()=>{
  const {host,owner,guests,poll} = lobby();
  const previous = guests.map(token=>ready(token));
  previous.forEach(r=>ok(host.handle(r,remote)));
  const original = poll();
  const enable = plan(owner,true);
  delete enable.planRev;
  const changed = ok(host.handle(enable,local));
  const v = changed.room.planRev;
  assert.equal(v,original.room.rev+1);
  assert.equal(changed.room.rev,v);
  assert.equal(changed.save.planRev,v);
  assert.equal(host.advertise().planRev,v);
  assert.equal(host.advertise().enterprise,true);
  assert.deepEqual(changed.links,original.links);
  assert.deepEqual(changed.room.seats,original.room.seats.map(s=>s.kind==="guest"?{...s,ready:false}:s));
  assert.deepEqual(host.exportSave().room.seats.map(s=>s.token),[owner,guests[0],null,guests[1]]);
  for(const old of previous) {
    assert.equal(host.handle(old,remote).code,"STALE");
    assert.equal(host.handle({op:"ready",ready:true,token:old.token},remote).code,"STALE");
  }
  const consent = ready(guests[0],v);
  ok(host.handle(consent,remote));
  assert.equal(host.handle({...consent,planRev:0},remote).code,"DUPLICATE");
  assert.equal(host.handle({op:"start",token:owner},local).code,"STALE");
  assert.equal(host.handle({op:"start",token:owner,planRev:v},local).code,"NOT_READY");
  const both = ok(host.handle(ready(guests[1],v),remote));
  const retry = ok(host.handle({...enable,planRev:0},local));
  assert.deepEqual(retry.room,both.room);
  assert.equal(host.handle({...enable,enterprise:false},local).code,"DUPLICATE");
  assert.equal(host.handle({...enable,planRev:v},local).code,"DUPLICATE");
  const unchanged = plan(owner,true,v);
  assert.deepEqual(ok(host.handle(unchanged,local)),retry);
  assert.equal(host.handle({...unchanged,enterprise:false},local).code,"DUPLICATE");
  const disable = plan(owner,false,v);
  const base = ok(host.handle(disable,local));
  assert.equal("enterprise" in base.room,false);
  assert.equal(base.room.planRev,both.room.rev+1);
  assert.deepEqual(base.room.seats.map(s=>s.ready),[true,false,true,false]);
  assert.deepEqual(ok(host.handle(enable,local)),base,"an old retry cannot reopen the superseded plan");
  assert.equal(host.handle(plan(owner,false,v),local).code,"STALE");
  assert.equal(host.handle(ready(guests[0],v),remote).code,"STALE");
  const v2 = base.room.planRev;
  guests.forEach(token=>ok(host.handle(ready(token,v2),remote)));
  ok(host.handle({op:"ready",token:guests[0],ready:false},remote));
  assert.equal(poll().room.seats[1].ready,false);
  ok(host.handle(ready(guests[0],v2),remote));
  assert.equal(host.handle({op:"start",token:owner,planRev:v},local).code,"STALE");
  const start = {op:"start",token:owner,planRev:v2,id:randomUUID()};
  const playing = ok(host.handle(start,local));
  assert.equal(playing.game.phase,"start");
  assert.equal(playing.room.planRev,v2);
  assert.equal(host.handle({...start,planRev:v},local).code,"DUPLICATE");
  assert.equal(host.handle(disable,local).code,"PHASE");
  assert.equal(host.handle(plan(owner,true,v2),local).code,"PHASE");
  assert.deepEqual(poll(),playing);
});

test("未开放的房间也能调整，存档校验拒绝损坏或超前的计划版本",()=>{
  const host = runtime();
  const initial = ok(host.handle({...openRoom,open:false,levels:["normal","open","easy"]},local));
  const noChange = plan(initial.token,false);
  assert.deepEqual(ok(host.handle(noChange,local)),initial);
  const selected = ok(host.handle(plan(initial.token,true),local));
  assert.equal(selected.room.open,false);
  assert.equal(host.isOpen(),false);
  assert.equal(host.advertise(),null);
  assert.equal(selected.room.free,1);
  const stored = host.exportSave();
  const restored = runtime(stored);
  const resume = ok(restored.handle({op:"resume"},local));
  assert.equal(resume.room.planRev,selected.room.planRev);
  assert.equal(resume.room.enterprise,true);
  assert.equal(restored.handle({...noChange,enterprise:true},local).code,"DUPLICATE");
  for(const planRev of [-1,1.25,"2",null,stored.room.rev+1])
    assert.throws(()=>runtime({...stored,room:{...stored.room,planRev}}),/存档/);
});

async function pc(t) {
  const parent = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent,"frontier-plan-"));
  const dataDir = path.join(root,"private");
  const errors = [];
  let server;
  t.after(async()=>{
    await server?.close();
    const dir = fs.realpathSync(root);
    assert.equal(path.dirname(dir),parent);
    assert.match(path.basename(dir),/^frontier-plan-[A-Za-z0-9]{6}$/);
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
  });
  fs.writeFileSync(path.join(root,"web-files.json"),'["index.html"]');
  fs.writeFileSync(path.join(root,"index.html"),"仅回环测试");
  const config = {core,root,dataDir,port:0,loopbackLAN:true,onError:e=>errors.push(e)};
  server = await start(config);
  const send = async (guest,body)=>{
    const origin = (guest?"http://127.0.0.2:":"http://127.0.0.1:")+server.port;
    const response = await fetch(origin+"/api",{
      method:"POST",headers:{origin,"content-type":"application/json",connection:"close"},
      body:JSON.stringify({release:"0.1.6",...body}),signal:AbortSignal.timeout(8000)
    });
    assert.equal(response.status,200);
    return response.json();
  };
  const local = req=>send(false,req), guest = req=>send(true,req);
  const owner = ok(await local(openRoom)).token;
  const guests = [];
  for(const i of [1,3]) guests.push(ok(await guest({op:"join",profile:profile(i),id:randomUUID()})).token);
  async function restart() {
    await server.close();
    server = await start(config);
  }
  return {owner,guests,local,guest,restart,errors,saveFile:path.join(dataDir,"room.json")};
}

test("PC 回环 · 两个房主页面竞写，轮询和准备只看到完整的计划及对应席位",async t=>{
  const {owner,guests,local,guest} = await pc(t);
  ok(await guest(ready(guests[0])));
  const requests = [plan(owner,true),plan(owner,true)];
  const snapshot = () => guest({op:"poll",token:guests[0]});
  const [a,p1,b,p2,late,p3] = await Promise.all([
    local(requests[0]),snapshot(),local(requests[1]),snapshot(),guest(ready(guests[1])),snapshot()
  ]);
  assert.equal([a,b].filter(r=>r.ok).length,1);
  assert.equal((a.ok?b:a).code,"STALE");
  const changed = ok(a.ok?a:b);
  const v = changed.room.planRev;
  if(!late.ok) assert.equal(late.code,"STALE");
  for(const response of [p1,p2,p3,changed,await snapshot()]){
    const {room} = ok(response);
    if(room.rev<v) {
      assert.equal("planRev" in room,false);
      assert.equal("enterprise" in room,false);
      assert.equal(room.seats[1].ready,true);
    } else {
      assert.equal(room.enterprise,true);
      assert.equal(room.planRev,v);
      assert.deepEqual(room.seats.map(s=>s.ready),[true,false,true,false]);
    }
  }
  const summary = ok(await guest({op:"hello"}));
  assert.equal(summary.room.planRev,v);
  assert.equal(summary.save,null);
  assert.equal("seats" in summary.room,false);
  const consents = await Promise.all(guests.map(token=>guest(ready(token,v))));
  consents.forEach(ok);
  const start = {op:"start",token:owner,id:randomUUID(),planRev:v};
  const playing = ok(await local(start));
  assert.equal(playing.game.phase,"company");
  assert.equal(playing.room.planRev,v);
  assert.equal((await local(requests[a.ok?0:1])).code,"PHASE");
  assert.equal((await guest(plan(guests[0],false,v))).code,"FORBIDDEN");
});

test("PC 回环 · 存盘失败回滚准备与计划，原请求重试后两次重启维持版本",async t=>{
  const {owner,guests,local,guest,saveFile,errors,restart} = await pc(t);
  for(const token of guests) ok(await guest(ready(token)));
  const old = ok(await local({op:"poll",token:owner}));
  const before = fs.readFileSync(saveFile,"utf8");
  const command = plan(owner,true);
  // Fail only the final replacement in this test's private save directory.
  const rename = fs.renameSync;
  const fail = t.mock.method(fs,"renameSync",(from,to)=>{
    if(to===saveFile) throw new Error("模拟写入失败");
    return rename(from,to);
  });
  try { assert.equal((await local(command)).code,"SAVE"); }
  finally { fail.mock.restore(); }
  assert.deepEqual(errors.map(e=>e.message),["模拟写入失败"]);
  assert.deepEqual(ok(await local({op:"poll",token:owner})),old);
  assert.equal(fs.readFileSync(saveFile,"utf8"),before);
  const next = ok(await local(command));
  const v = next.room.planRev;
  assert.equal(v,old.room.rev+1);
  const consent = ready(guests[0],v);
  ok(await guest(consent));
  ok(await local({op:"close",token:owner}));
  await restart();
  const saved = ok(await local({op:"hello"})).save;
  assert.equal(saved.planRev,v);
  assert.equal(saved.enterprise,true);
  const resumed = ok(await local({op:"resume",roomId:saved.id}));
  assert.equal(resumed.room.planRev,v);
  assert.deepEqual(resumed.room.seats.map(s=>s.ready),[true,true,true,false]);
  const reopened = ok(await local({op:"lan",token:owner,open:true}));
  assert.equal(ok(await local(command)).room.rev,reopened.room.rev);
  assert.equal(ok(await guest(consent)).room.rev,reopened.room.rev);
  assert.equal((await guest(ready(guests[1]))).code,"STALE");
  ok(await guest(ready(guests[1],v)));
  const played = ok(await local({op:"start",token:owner,id:randomUUID(),planRev:v}));
  await restart();
  const restored = ok(await local({op:"resume",roomId:saved.id,open:true}));
  assert.deepEqual(restored.game,played.game);
  assert.equal(restored.room.planRev,v);
  assert.equal(restored.save.planRev,v);
  assert.equal(ok(await guest({op:"poll",token:guests[0]})).room.planRev,v);
  assert.equal((await local(plan(owner,false,v))).code,"PHASE");
});

test("PC 回环 · 调整扩展和开局同时到达，只能按已确认的计划开局",async t=>{
  const {owner,guests,local,guest} = await pc(t);
  const selected = ok(await local(plan(owner,true)));
  const v = selected.room.planRev;
  for(const token of guests) ok(await guest(ready(token,v)));
  const command = {op:"start",token:owner,id:randomUUID(),planRev:v};
  const [startResult,changeResult] = await Promise.all([local(command),local(plan(owner,false,v))]);
  const observer = ok(await guest({op:"poll",token:guests[0]}));
  if(startResult.ok) {
    assert.equal(changeResult.code,"PHASE");
    assert.equal(observer.room.planRev,v);
    assert.equal(observer.room.enterprise,true);
    assert.equal(observer.game.phase,"company");
  } else {
    const changed = ok(changeResult);
    assert.equal(startResult.code,"STALE");
    assert.deepEqual(observer.room,changed.room);
    assert.ok(observer.room.planRev>v);
    assert.equal("enterprise" in observer.room,false);
    assert.equal(observer.game,null);
    assert.deepEqual(observer.room.seats.map(s=>s.ready),[true,false,true,false]);
  }
});

test("感染者大厅 · 创建时必须启用企业扩展，房间、广播与存档使用同一计划",()=>{
  const host = runtime();
  for(const flags of [{infected:true},{enterprise:false,infected:true},{enterprise:true,infected:"true"}])
    assert.equal(host.handle({...openRoom,...flags},local).code,"BAD_REQUEST");
  assert.equal(host.exportSave(),null);
  const created = ok(host.handle({...openRoom,enterprise:true,infected:true},local));
  const stored = host.exportSave();
  for(const room of [created.room,created.save,host.advertise(),stored.room]) {
    assert.equal(room.enterprise,true);
    assert.equal(room.infected,true);
    assert.equal("planRev" in room,false);
  }
  assert.throws(()=>runtime({...stored,room:{...stored.room,enterprise:false}}),/存档/);
});

test("感染者大厅 · 单独切换感染者需重新准备，恢复后仍识别重复请求并可切回企业桌",()=>{
  const {host,owner,guests,poll} = lobby({enterprise:true});
  guests.forEach(token=>ok(host.handle(ready(token),remote)));
  const before = poll().room;
  const enable = {...plan(owner,true),infected:true};
  const changed = ok(host.handle(enable,local)).room;
  const v = changed.planRev;
  assert.equal(v,before.rev+1);
  assert.equal(changed.infected,true);
  assert.deepEqual(changed.seats.map(s=>s.ready),[true,false,true,false]);
  assert.equal(host.handle(ready(guests[0]),remote).code,"STALE");
  assert.equal(host.handle({...enable,infected:false},local).code,"DUPLICATE");
  const consents = guests.map(token=>ready(token,v));
  consents.forEach(req=>ok(host.handle(req,remote)));

  const restored = runtime(host.exportSave());
  const resumed = ok(restored.handle({op:"resume",roomId:changed.id},local));
  assert.equal(resumed.room.infected,true);
  assert.equal(resumed.room.planRev,v);
  const opened = ok(restored.handle({op:"lan",token:owner,open:true},local));
  assert.deepEqual(ok(restored.handle(enable,local)).room,opened.room);
  assert.equal(restored.handle({...enable,infected:false},local).code,"DUPLICATE");
  assert.ok(opened.room.seats.every(s=>s.ready));
  const disable = {...plan(owner,true,v),infected:false};
  const back = ok(restored.handle(disable,local)).room;
  assert.equal(back.enterprise,true);
  assert.equal("infected" in back,false);
  assert.equal(back.planRev,opened.room.rev+1);
  assert.deepEqual(back.seats.map(s=>s.ready),[true,false,true,false]);
  assert.equal(restored.handle(consents[0],remote).code,"STALE");
  assert.equal(restored.handle({...disable,infected:true},local).code,"DUPLICATE");
  assert.deepEqual(ok(restored.handle(enable,local)).room,back);
});
