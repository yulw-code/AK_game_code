"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const host = require("../host/session.js");
const core = require("../core/engine.js");
const home = "http://127.0.0.1:37682/";
const peer = "http://192.168.4.21:37682/";
const profile = {name:"银 & 雪🌙", avatar:5, color:4, title:"初来乍到"};
const previous = {name:"旧档案", avatar:1, color:2, title:"初来乍到"};
const dataKey = "nomad.v1.profile";
const fragment = value => "#profile=" + encodeURIComponent(JSON.stringify(value));

// Separate storage and history per page, with in-memory responses only.
async function page(url, saved) {
  const location = new URL(url);
  const local = location.hostname === "127.0.0.1";
  const visits = [], calls = [], qr = [];
  location.assign = dest => visits.push(dest);
  const storage = new Map();
  if (saved) storage.set(dataKey, JSON.stringify(saved));
  const element = () => ({dataset:{}, classList:{add(){}, toggle(){}}, querySelector:()=>null});
  const els = {root:element(), overlay:element(), toasts:element(), "ln-address":{value:peer}};
  const session = host.create({core, seed:()=>3, token:()=>crypto.randomUUID().replaceAll("-","")});
  if (!local) session.handle({op:"create", size:2, profile:previous, open:true}, {local:true});
  const room = {id:"1234567890abcdef", name:"测试桌", size:2, free:1, rev:1,
    version:1, release:"0.1.6", code:"100234", phase:"lobby", open:true, url:peer};
  const context = vm.createContext({
    location, history:{replaceState(_state, _title, path) {location.href=new URL(path,location).href;}},
    localStorage:{getItem:k=>storage.get(k), setItem:(k,v)=>storage.set(k,v), removeItem:k=>storage.delete(k)},
    document:{hidden:true, body:element(), getElementById:id=>els[id], querySelector:()=>null,
      querySelectorAll:()=>[], addEventListener(){}},
    crypto, AbortController, addEventListener(){}, setTimeout(){}, clearTimeout(){},
    qrcode:()=>({addData:url=>qr.push(url), make(){}, createSvgTag:()=>"<svg/>"}),
    fetch:async (_url, options) => {
      const req = JSON.parse(options.body);
      calls.push({req,hash:location.hash});
      const result = req.op === "discover" ? {ok:true, rooms:[room]} : session.handle(req,{local,links:[peer]});
      return {ok:result.ok, json:async()=>result};
    }
  });
  context.window = context;
  const load = file => vm.runInContext(fs.readFileSync(path.join(__dirname,"..",file),"utf8"),context,{filename:file});
  for (const file of ["core/data.js","kit.js","lan.js","welcome.js","profiles.js","updates.js","app.js"]) load(file);
  await new Promise(resolve => setImmediate(resolve));
  const {S,handlers:h} = context.FrontierUI;
  return {S,h,calls,location,storage,visits,els,qr};
}

test("手填和搜索沿用四个公开字段和完整版本号，扫码仍是纯地址", async () => {
  const sender = await page(home,{...profile, token:"private", state:{save:true}});
  await sender.h.lan();
  await sender.h.lnScan();
  assert.match(sender.els.root.innerHTML,/玩家名片保存在本机/);
  sender.h.lnGo();
  sender.h.lnVisit(peer);
  const visit = peer+fragment({...profile,release:"0.1.6"});
  assert.deepEqual(sender.visits,[visit,visit]);
  assert.ok(!visit.includes(JSON.parse(sender.storage.get("nomad.v1.localProfiles")).active));

  const guest = await page(sender.visits[0],previous);
  assert.equal(guest.location.href,peer);
  assert.deepEqual(guest.calls,[{req:{op:"hello",release:"0.1.6"}, hash:""}]);
  assert.deepEqual({...guest.S.profile},profile);
  assert.match(guest.els.root.innerHTML,/银 &amp; 雪🌙/);
  assert.deepEqual(JSON.parse(guest.storage.get(dataKey)),previous);
  assert.equal(await guest.h.lnEnter(),true);
  assert.deepEqual(guest.calls.at(-1).req.profile,profile);

  sender.h.lnNew();
  sender.h.lnToggleDraft();
  assert.equal(await sender.h.lnCreate(),true);
  sender.h.lnQR("0");
  assert.deepEqual(sender.qr,[peer]);
});

test("首次登记后可沿用已保存的档案，来访时可在加入前修改", async () => {
  const sender = await page(home);
  assert.equal(sender.S.screen, "register");
  assert.equal(sender.storage.has(dataKey), false);
  sender.els.registerName = {value:"测试房主"};
  sender.h.registerConfirm();
  assert.equal(sender.S.screen, "briefing");
  sender.h.briefFinish("home");
  await sender.h.lan();
  sender.h.lnProfile();
  sender.h.avatar("5");
  sender.h.color("4");
  sender.els.nickname = {value:profile.name};
  sender.h.saveProfile();
  sender.h.lnGo();
  const guest = await page(sender.visits[0]);
  assert.equal(guest.S.screen, "lan");
  assert.deepEqual({...guest.S.profile},profile);
  assert.equal(guest.storage.has(dataKey),false);
  guest.h.lnProfile();
  guest.h.color("3");
  guest.els.nickname = {value:"新昵称"};
  guest.h.saveProfile();
  assert.equal(await guest.h.lnEnter(),true);
  assert.deepEqual(guest.calls.at(-1).req.profile,{...profile,name:"新昵称",color:3});
  const scan = await page(peer);
  assert.equal(scan.S.screen,"register");
  assert.deepEqual({...scan.S.profile},{name:"拓荒者",avatar:0,color:0});
});

test("无效、越界、额外字段与非私网来源的档案片段会被清除且不覆盖资料", async () => {
  const bad = ["#profile=%zz","#profile="+"x".repeat(260), ...[
    {...profile,token:"123"}, {...profile,name:"<script>"}, {...profile,name:"字".repeat(13)},
    {...profile,avatar:6}, {...profile,color:"0"}, {...profile,color:-1}, {name:"缺项"}
  ].map(fragment)];
  for (const url of [...bad.map(hash=>peer+hash),home+fragment(profile),"http://203.0.113.8/"+fragment(profile)]) {
    const guest = await page(url,previous);
    assert.equal(guest.location.hash,"");
    assert.deepEqual({...guest.S.profile},previous);
    assert.deepEqual(JSON.parse(guest.storage.get(dataKey)),previous);
  }
});

test("携带旧客户端名片的链接不使用房主脚本绕过版本检查", async () => {
  for (const carried of [{name:profile.name,avatar:5,color:4}, {...profile,release:"0.1.5"}]) {
    const guest=await page(peer+fragment(carried),previous);
    assert.equal(guest.location.hash,"");
    assert.equal(guest.S.modal,"mismatch");
    assert.equal(guest.calls.length,0);
    await guest.h.lnEnter();
    assert.equal(guest.calls.length,0);
  }
});
