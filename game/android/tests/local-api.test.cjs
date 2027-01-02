"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const read = filename => fs.readFileSync(path.resolve(__dirname, filename), "utf8");
const bootstrap = read("../local-api.js");
const lan = read("../../lan.js");
const key = "1ab7".repeat(8);

function page(address = "http://127.0.0.1:49159/", framed = false, secret = key) {
  const events = new Map(), timers = new Map(), calls = [];
  let timer = 0, removed = false, reloads = 0, network = 0;
  const emit = (type, event) => events.get(type)?.forEach(fn => fn(event));
  const S = {screen:"home", profile:{}};
  const F = {S, pages:{}, dialogs:{}, handlers:{}, $:() => null, render() {}, go(name) {S.screen = name;}};
  const window = {
    FrontierUI:F,
    addEventListener(type, fn) {
      if (!events.has(type)) events.set(type, new Set());
      events.get(type).add(fn);
    },
    removeEventListener(type, fn) { events.get(type)?.delete(fn); }
  };
  window.top = framed ? {} : window;
  const location = new URL(address);
  location.reload = () => { reloads++; };
  const context = vm.createContext({
    window, location, TextEncoder, AbortController, URL,
    document:{
      currentScript:{ dataset:{key:secret}, remove() {removed = true;} },
      querySelector:() => null, getElementById:() => null, addEventListener() {}
    },
    fetch() { network++; throw Error("Unexpected HTTP fallback"); },
    setTimeout(fn) { timers.set(++timer, fn); return timer; },
    clearTimeout(id) { timers.delete(id); }
  });
  vm.runInContext(bootstrap, context, {filename:"android/local-api.js"});
  assert.ok(removed);
  const channel = {
    closed:false,
    postMessage(data) {
      const [id, raw] = data.split("\n");
      assert.match(id, /^[1-9][0-9]*$/);
      calls.push({id, body:JSON.parse(raw)});
    },
    close() { this.closed = true; }
  };
  return {
    window, F, emit, channel, calls, timers, api:window.frontierAndroidApi,
    connect:() => emit("message", {data:"frontier-private:" + key, ports:[channel]}),
    lan:() => vm.runInContext(lan, context, {filename:"lan.js"}),
    reply(i, body) { channel.onmessage({data:calls[i].id + "\n" + JSON.stringify(body)}); },
    reloads:() => reloads, network:() => network
  };
}

test("Signed home bootstrap is ready before actual lan.js, startup and lobby never fetch or scan", async () => {
  for (const port of [37682, 49159]) {
    const p = page("http://127.0.0.1:" + port + "/");
    p.lan();
    await p.F.lan.init();
    assert.equal(p.calls.length, 0);
    const hello = {ok:true, local:true, platform:"android", room:null, save:null, links:[]};
    assert.equal(p.F.S.platform, "android");
    const open = p.F.lan.open();
    p.connect();
    assert.deepEqual(p.calls.map(call => call.body), [{op:"hello"}]);
    p.reply(0, hello);
    await open;
    assert.equal(p.F.S.screen, "lan");
    assert.deepEqual(p.calls.map(call => call.body), [{op:"hello"}]);
    const scan = p.F.handlers.lnScan();
    assert.deepEqual(p.calls[1].body, {op:"discover"});
    p.reply(1, {ok:true, rooms:[]});
    await scan;
    assert.equal(p.network(), 0);
    assert.equal(p.timers.size, 0);
  }
});

test("Native Android visitors stay on the signed page and preflight remote versions", async () => {
  const p = page();
  let mismatch;
  p.F.open = () => {};
  p.F.versionMismatch = version => { mismatch = version; };
  p.F.$ = id => id === "ln-address" ? {value:"192.168.3.5"} : null;
  p.lan();
  await p.F.lan.init();
  p.connect();
  const opened = p.F.lan.open();
  p.reply(0, {ok:true,local:true,room:null,save:null,links:[]});
  await opened;
  const attempted = p.F.handlers.lnGo();
  assert.deepEqual(p.calls[1].body, {op:"lanRequest",url:"http://192.168.3.5:37682/",
    body:{op:"hello",release:"0.1.6"}});
  p.reply(1, {ok:false,code:"VERSION",release:"0.1.5"});
  await attempted;
  assert.equal(mismatch, "0.1.5");
  assert.equal(p.calls.length, 2);
  assert.equal(p.network(), 0);
  assert.equal(p.timers.size, 0);
});

test("Only top-level virtual loopback pages can receive the channel", () => {
  for (const address of ["http://192.168.1.33:37682/", "https://127.0.0.1:37682/",
    "http://127.0.0.1/", "http://localhost:37682/"]) {
    assert.equal(page(address).api, undefined);
  }
  assert.equal(page(undefined, true).api, undefined);
  assert.equal(page(undefined, false, "bad").api, undefined);
  const p = page();
  assert.throws(() => {p.window.frontierAndroidApi = null;}, TypeError);
});

test("Ignore spoofed ports and stale replies, dispatch requests in either reply order, revoke on navigation", async () => {
  const p = page();
  const first = p.api({op:"create", name:"城🌆"});
  const second = p.api({op:"hello"});
  p.emit("message", {data:"frontier-private:untrusted", ports:[p.channel]});
  p.emit("message", {data:"frontier-private:" + key, ports:[p.channel,p.channel]});
  assert.equal(p.calls.length, 0);
  p.connect();
  p.connect();
  assert.equal(p.calls.length, 2);
  assert.equal(p.calls[0].body.name, "城🌆");
  p.channel.onmessage({data:"99\n{}"});
  p.reply(1, {ok:true});
  p.reply(0, {ok:false, code:"NETWORK"});
  assert.equal((await first).code, "NETWORK");
  assert.equal((await second).ok, true);
  const last = p.api({op:"poll"});
  p.emit("pagehide", {});
  await assert.rejects(last);
  await assert.rejects(p.api({op:"hello"}));
  assert.equal(p.channel.closed, true);
  assert.equal(p.timers.size, 0);
  p.emit("pageshow", {persisted:true});
  assert.equal(p.reloads(), 1);
  assert.equal(p.network(), 0);
});

test("Bounded UTF-8 requests, timeouts and invalid replies never retry over HTTP", async () => {
  const p = page();
  await assert.rejects(p.api({op:"create", name:"城".repeat(5500)}));
  await assert.rejects(p.api([]));
  const pending = Array.from({length:32}, () => p.api({op:"hello"}));
  await assert.rejects(p.api({op:"hello"}));
  const results = Promise.allSettled(pending);
  for (const fn of p.timers.values()) fn();
  assert.ok((await results).every(r => r.status === "rejected"));
  p.connect();
  assert.equal(p.calls.length, 0);
  const bad = p.api({op:"hello"});
  p.channel.onmessage({data:p.calls[0].id + "\ninvalid"});
  await assert.rejects(bad);
  assert.equal(p.network(), 0);
});
