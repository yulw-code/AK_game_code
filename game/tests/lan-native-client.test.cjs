"use strict";
// Run both native transport adapters with deterministic, in-process room
// services. No guest navigation, LAN permissions, real browser or emulator.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const core = require("../core/engine.js");
const {create} = require("../host/session.js");
const release = "0.1.6";
const address = "http://192.168.2.5:37682/";
const service = () => create({core,seed:()=>123,token:()=>crypto.randomBytes(16).toString("hex")});
const scripts = [...fs.readFileSync(path.join(__dirname,"../index.html"),"utf8").matchAll(/<script defer src="([^"]+)"/g)]
  .map(([,file])=>new vm.Script(fs.readFileSync(path.join(__dirname,"..",file),"utf8"),{filename:file}));

async function app(windows,local,remote,storage=new Map()) {
  const location = new URL(windows?"https://frontier.invalid/index.html":"http://127.0.0.1:37682/");
  const element = ()=>({dataset:{},classList:{add(){},toggle(){},remove(){}},querySelector:()=>null,
    setAttribute(){},appendChild(){},remove(){},focus(){}});
  const els = {root:element(),overlay:element(),toasts:element()};
  const calls = [], listeners = new Set(), options = {};
  if (!storage.has("nomad.v1.profile")) storage.set("nomad.v1.profile",JSON.stringify({name:"同桌",avatar:2,color:0,title:"城市规划师"}));
  storage.set("nomad.v1.seenRelease",JSON.stringify(release));
  function bridge(req) {
    calls.push(JSON.parse(JSON.stringify(req)));
    if (req.op==="hasRecovery") return {ok:true,available:!!local.exportSave()};
    if (req.op==="checkUpdate") return {ok:true,version:release};
    if (req.op==="discover") return {ok:true,rooms:options.rooms||[{...remote.advertise(),url:address}]};
    if (req.op==="lanRequest") {
      assert.equal(req.url,address);
      assert.equal(req.body.release,release);
      if (options.reply) return options.reply;
      return remote.handle(req.body,{local:false});
    }
    return {...local.handle(req,{local:true,links:[address]}),platform:windows?"windows":"android"};
  }
  const native = windows ? {chrome:{webview:{
    addEventListener:(_event,cb)=>listeners.add(cb),removeEventListener:(_event,cb)=>listeners.delete(cb),
    postMessage:({id,body})=>{
      if (!body) return;
      const result=bridge(body);
      queueMicrotask(()=>[...listeners].forEach(cb=>cb({data:{id,result}})));
    }
  }}} : {frontierAndroidApi:async body=>bridge(body)};
  const context = vm.createContext({...native,location,crypto:crypto.webcrypto,AbortController,performance,
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    document:{hidden:true,body:element(),getElementById:id=>els[id],addEventListener(){},
      querySelector:()=>null,querySelectorAll:()=>[],createElement:element},
    addEventListener(){},setTimeout:(fn,ms)=>setTimeout(fn,ms).unref(),clearTimeout});
  context.window=context;
  for(const script of scripts) script.runInContext(context);
  await new Promise(resolve=>setImmediate(resolve));
  const F=context.FrontierUI;
  return {F,h:F.handlers,S:F.S,els,calls,options,storage,remoteCalls:()=>calls.filter(r=>r.op==="lanRequest").map(r=>r.body)};
}

for (const windows of [true,false]) {
  const os=windows?"Windows":"Android";
  test(os+" 房间码加入使用本机 UI，名片修改取消准备，档案隔离重连凭据",async()=>{
    const local=service(), remote=service();
    const owner=remote.handle({op:"create",name:"甲板",profile:{name:"同桌",avatar:2,color:0},size:2,open:true},{local:true});
    const client=await app(windows,local,remote);
    const {h,S,F,els,storage}=client;
    assert.ok(!client.calls.some(r=>r.op==="hello"||r.op==="discover"));
    const player=F.profileId();
    await h.lan();
    h.lnCode();
    els["ln-digits"]={value:owner.room.code};
    await h.lnLookup();
    assert.equal(S.remote,true);
    assert.equal(S.platform,windows?"windows":"android");
    assert.equal(F.lan.appGuest(),true);
    assert.deepEqual(client.remoteCalls(),[{op:"hello",release}]);
    assert.equal(await h.lnEnter(),true);
    const req=client.remoteCalls().at(-1);
    assert.deepEqual(req.profile,{name:"同桌",avatar:2,color:0,title:"城市规划师"});
    assert.ok(!JSON.stringify(req).includes(player));
    assert.notEqual(S.room.seats[1].color,S.room.seats[0].color);
    assert.match(els.root.innerHTML,/城市规划师/);
    assert.equal(await h.lnReady("1"),true);
    h.lnProfile();
    assert.doesNotMatch(els.overlay.innerHTML,/switchAccount|data-do="accounts"/);
    h.profileTitle("移动城主");
    els.nickname={value:"新名字"};
    assert.equal(await h.saveProfile(),true);
    assert.equal(S.room.seats[1].title,"移动城主");
    assert.equal(S.room.seats[1].name,"新名字");
    assert.equal(S.room.seats[1].ready,false);
    const token=remote.exportSave().room.seats[1].token;
    assert.ok(!JSON.stringify(S).includes(token));
    const guest=await app(windows,local,remote,storage);
    await guest.h.lan();
    assert.match(guest.els.root.innerHTML,/重连上桌/);
    await guest.h.lnReconnect();
    assert.equal(guest.S.me,1);
    assert.equal(guest.remoteCalls().at(-1).token,token);
    const shared=await app(windows,local,remote,storage);
    shared.h.createAccount();
    shared.els.nickname={value:"另一份档案"};
    await shared.h.saveProfile();
    assert.notEqual(shared.F.profileId(),player);
    await shared.h.lan();
    assert.doesNotMatch(shared.els.root.innerHTML,/重连上桌/);
    shared.els["ln-address"]={value:address};
    await shared.h.lnGo();
    assert.deepEqual(shared.remoteCalls(),[{op:"hello",release}]);
    assert.ok(!shared.S.room);
    guest.h.lnLeave();
    assert.equal(await guest.h.yes(),true);
    assert.equal(guest.S.remote,false);
    assert.equal(guest.S.screen,"lan");
    assert.equal(guest.S.room,null);
    assert.equal(remote.advertise().free,1);
  });

  test(os+" 搜索和地址加入均拒绝版本不一致，重码不自动选择房主",async()=>{
    const local=service(), remote=service();
    const {room}=remote.handle({op:"create",profile:{name:"Z"},open:true,size:2},{local:true});
    const c=await app(windows,local,remote);
    await c.h.lan();
    c.options.rooms=[{...room,url:address,release:"0.1.5"}];
    await c.h.lnScan();
    c.F.render();
    assert.match(c.els.root.innerHTML,/版本不同/);
    assert.match(c.els.root.innerHTML,/0\.1\.5/);
    await c.h.lnVisit(address);
    assert.equal(c.S.modal,"mismatch");
    assert.equal(c.remoteCalls().length,0);
    c.h.dismiss();
    c.options.rooms=[{...room,url:address},{...room,url:"http://192.168.5.33:37682/",id:"deadbeefdeadbeef"}];
    c.h.lnCode();
    c.els["ln-digits"]={value:room.code};
    await c.h.lnLookup();
    assert.match(c.els.overlay.innerHTML,/多个房间/);
    assert.equal(c.remoteCalls().length,0);
    c.h.dismiss();
    c.options.reply={ok:true,local:false,room:{...room,release:undefined}};
    c.els["ln-address"]={value:address};
    await c.h.lnGo();
    assert.equal(c.S.modal,"mismatch");
    await c.h.lnEnter();
    assert.deepEqual(c.remoteCalls(),[{op:"hello",release}]);
  });

  test(os+" 房主可修改公开名片，主动散桌删除临时进度，中断恢复可选继续或散桌",async()=>{
    const local=service(),remote=service();
    const owner=await app(windows,local,remote);
    await owner.h.lan();
    owner.h.lnNew();
    await owner.h.lnCreate();
    owner.h.lnProfile();
    owner.h.profileTitle("移动城主");
    owner.els.nickname={value:"本机房主"};
    assert.equal(await owner.h.saveProfile(),true);
    assert.equal(owner.S.room.seats[0].title,"移动城主");
    assert.equal(owner.S.room.seats[0].name,"本机房主");
    owner.h.lnLeave();
    assert.match(owner.els.overlay.innerHTML,/确认解散/);
    await owner.h.yes();
    assert.equal(owner.S.screen,"home");
    assert.equal(local.exportSave(),null);
    assert.equal(owner.F.get("hostOwner"),null);
    await owner.h.lan(); owner.h.lnNew(); await owner.h.lnCreate();
    const initial=local.exportSave().room;
    local.handle({op:"close",token:initial.seats[0].token},{local:true});
    const restored=await app(windows,local,remote,owner.storage);
    assert.equal(restored.S.modal,"recovery");
    await restored.h.recoverTable();
    assert.equal(restored.S.room.id,initial.id);
    local.handle({op:"close",token:initial.seats[0].token},{local:true});
    const next=await app(windows,local,remote,owner.storage);
    next.h.clearRecovery();
    await next.h.yes();
    assert.equal(local.exportSave(),null);
    assert.equal(next.S.screen,"home");
  });
}
