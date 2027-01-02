"use strict";

// Real application handlers, engine and host, without a browser or a listener.
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const core = require("../core/engine.js");
const {create} = require("../host/session.js");
const localURL = "http://127.0.0.1:37682/";
const remoteURL = "http://192.168.3.12:37682/";
const server = () => create({core,seed:()=>19,token:()=>crypto.randomBytes(16).toString("hex")});
const scripts = ["core/data.js","core/engine.js","vendor/qrcode.js","kit.js","lan.js","table.js","gallery.js","welcome.js","app.js"]
  .map(file=>new vm.Script(fs.readFileSync(path.resolve(__dirname,"..",file),"utf8"),{filename:file}));

async function player(session, url = localURL, platform = "windows", stored = new Map()) {
  const local = url === localURL;
  const calls = [], storage = stored, mock = {};
  if (local || platform === "file")
    storage.set("nomad.v1.profile", JSON.stringify({name:"测试房主",avatar:0,color:0}));
  const element = () => ({dataset:{},classList:{add(){},toggle(){}},querySelector:()=>null,appendChild(){}});
  const els = {root:element(),overlay:element(),toasts:element()};
  const context = vm.createContext({
    location:new URL(url), crypto:crypto.webcrypto, AbortController, performance,
    addEventListener(){}, setTimeout(){}, clearTimeout(){},
    document:{hidden:true,body:element(),getElementById:id=>els[id],createElement:element,
      querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    fetch:async (target,opts)=>{
      const req = JSON.parse(opts.body);
      calls.push(req);
      assert.equal(target,"/api");
      assert.equal(opts.mode,"same-origin");
      assert.equal(opts.redirect,"error");
      await mock.before?.(req);
      const result = req.op === "discover" ? {ok:true,rooms:mock.rooms || []} :
        session.handle(req,{local,links:[remoteURL]});
      if (local) result.platform = platform;
      mock.after?.(req,result);
      return {ok:result.ok,json:async()=>result};
    }
  });
  context.window=context;
  for (const script of scripts) script.runInContext(context);
  await new Promise(resolve=>setImmediate(resolve));
  const F = context.FrontierUI;
  return {F,S:F.S,h:F.handlers,calls,mock,storage,html:()=>els.root.innerHTML+els.overlay.innerHTML};
}

async function solo(client) {
  const {F,h,S} = client;
  S.size=4;
  S.levels=["easy","hard","normal"];
  h.newSolo();
  await F.commit(S.v.options[0].id);
  F.open("pause");
}

test("安卓、Windows 和文件版都不从单机暂停页创建或覆盖联机桌", async () => {
  for (const [url, platform] of [[localURL, "windows"], [localURL, "android"], ["file:///index.html", "file"]]) {
    const session = server();
    const owner = session.handle({op:"create", size:3, name:"已挂起", profile:{name:"原房主"}}, {local:true});
    assert.equal(owner.ok, true);
    session.handle({op:"close", token:owner.token}, {local:true});
    const prior = session.exportSave();
    const client = await player(session, url, platform);
    await solo(client);
    const {F, S, h, calls} = client;
    const before = calls.length;
    const soloSave = JSON.stringify(S.local);
    assert.equal(S.mode, "solo");
    assert.doesNotMatch(client.html(), /shareMatch|向局域网开放|lnPublish|lnShare|lnInvite/);
    assert.equal(h.shareMatch, undefined);
    assert.equal(F.dialogs.lnShare, undefined);
    assert.equal(F.lan.share, undefined);
    await F.lan.open();
    await h.lnNew();
    await h.lnCreate();
    await h.lnResume("1");
    assert.equal(calls.length, before);
    assert.equal(S.screen, "game");
    assert.equal(JSON.stringify(S.local), soloSave);
    assert.deepEqual(session.exportSave(), prior);
  }
});

test("过滤旧版主机广播的在局席位，保留未开局的可加入桌", async () => {
  const local = await player(server());
  await local.h.lan();
  const base = {id:"0123456789abcdef", size:3, free:1, rev:1, open:true, version:1};
  local.mock.rooms = [
    {...base, name:"旧版电脑席", phase:"playing", url:"http://192.168.0.22:37682/"},
    {...base, name:"旧版终局", phase:"end", url:"http://192.168.0.24:37682/"},
    {...base, name:"友好等候室", phase:"lobby", url:remoteURL}
  ];
  await local.h.lnScan();
  // The mock records top-level HTML only. A redraw consumes the last scan.
  local.F.render();
  assert.match(local.html(), /友好等候室/);
  assert.doesNotMatch(local.html(), /旧版电脑席|旧版终局|接替/);
});

test("旧版在局摘要和过期入座票据不能恢复分享，原令牌可重连", async () => {
  const session = server();
  const owner = session.handle({op:"create",size:3,profile:{name:"原房主"},open:true,levels:["open","normal"]},{local:true});
  const ticket = crypto.randomBytes(16).toString("hex");
  const guest = session.handle({op:"join",id:ticket,release:"0.1.6",profile:{name:"原访客"}},{local:false});
  session.handle({op:"ready",release:"0.1.6",token:guest.token,ready:true},{local:false});
  assert.equal(session.handle({op:"start",token:owner.token},{local:true}).ok,true);
  const legacy = {handle(req, env) {
    const result = session.handle(req, env);
    if (result.room) {
      result.room.free = 1;
      if (result.room.seats) result.room.seats[2].invitable = true;
      result.links = [remoteURL];
    }
    return result;
  }};
  const id = owner.room.id;
  const credentials = data => new Map([["nomad.v1.lan."+id, JSON.stringify({room:id,...data})]]);
  const stale = await player(legacy, remoteURL, "web", credentials({ticket}));
  assert.match(stale.html(), /仅限原玩家/);
  assert.doesNotMatch(stale.html(), /lnEnter|接替|重试入座/);
  await stale.h.lnEnter();
  assert.deepEqual(stale.calls.map(r=>r.op), ["hello"]);
  const original = await player(legacy, remoteURL, "web", credentials({token:guest.token}));
  assert.equal(original.S.me,1);
  assert.equal(original.S.room.free,0);
  assert.equal(original.S.room.seats[2].invitable,undefined);
  assert.deepEqual(original.calls.map(r=>r.op), ["hello","poll"]);
  const host = await player(legacy, localURL,"android");
  await host.h.lan();
  assert.equal(await host.h.lnResume(), true);
  host.h.lnManage();
  assert.doesNotMatch(host.html(), /接替|lnInvite|lnQR|lnCopy|lnToggle|192\.168\.3\.12/);
  assert.equal(host.F.dialogs.lnQR(),"");
  const count = host.calls.length;
  await host.h.lnToggle("0");
  await host.h.lnCopy("0");
  await host.h.lnQR("0");
  assert.equal(host.calls.length,count);
});
