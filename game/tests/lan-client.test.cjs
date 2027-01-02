"use strict";

// Drive the actual browser-side LAN handlers and HTML builders against the
// Windows HTTP host. A tiny document only records markup. Rendering, hardware
// networking and Android lifecycle tests are separate concerns.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const vm = require("node:vm");
const {start} = require("../host/server.cjs");
const core = require("../core/engine.js");
const scripts = ["core/data.js", "core/engine.js", "vendor/qrcode.js", "kit.js", "lan.js", "table.js", "gallery.js", "welcome.js"].map(file => ({
  file, source: fs.readFileSync(path.join(__dirname, "..", file), "utf8")
}));
const app = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
const full = Array.from(fs.readFileSync(path.join(__dirname,"..","index.html"),"utf8")
  .matchAll(/<script defer src="([^"]+)"/g),m=>m[1]).filter(file=>file!=="app.js")
  .map(file=>({file,source:fs.readFileSync(path.join(__dirname,"..",file),"utf8")}));
const seed = 971317;

async function launch(t) {
  const parent = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent, "frontier-client-"));
  fs.writeFileSync(path.join(root, "web-files.json"), '["index.html"]');
  fs.writeFileSync(path.join(root, "index.html"), "局域网联机测试");
  const dataDir = path.join(root, "private");
  const stopped = Promise.withResolvers();
  const errors = [];
  const host = await start({root, dataDir, port: 0, loopbackLAN: true,
    onShutdown: () => stopped.resolve(), onError: e => errors.push(e),
    core: {...core, create: values => core.create({...values, seed})}});
  t.after(async () => {
    await host.close();
    const real = fs.realpathSync(root);
    assert.equal(path.dirname(real), parent);
    assert.match(path.basename(real), /^frontier-client-[A-Za-z0-9]{6}$/);
    fs.rmSync(real, {recursive: true, force: true, maxRetries: 3});
  });
  return {...host, dataDir, errors, stopped: stopped.promise,
    readRoom: () => JSON.parse(fs.readFileSync(path.join(dataDir, "room.json"), "utf8")).room};
}

function client(url, storage = new Map([["nomad.v1.profile", JSON.stringify({name:"联机测试", avatar:0, color:0})]]), allModules=false) {
  const location = new URL(url);
  const visits = [];
  location.assign = destination => visits.push(destination);
  const element = () => ({
    innerHTML: "", dataset: {}, classList: {add() {}, remove() {}, toggle() {}},
    querySelector: () => null, setAttribute() {}, focus() {}, remove() {}, appendChild() {}
  });
  const elements = {root: element(), overlay: element(), toasts: element()};
  const clicks = [], errors = [];
  let milliseconds = 0;
  const document = {
    // Suppress automatic polling. Tests deliver precise updates via lnRetry.
    hidden: true, body: element(), getElementById: id => elements[id] || null,
    querySelector: () => null, querySelectorAll: () => [], createElement: element,
    addEventListener(type, listener) { if (type === "click") clicks.push(listener); }
  };
  let drop, delay, rejectNext;
  const windowClosed = Promise.withResolvers();
  let closeCount = 0;
  const writes = [];
  const sandbox = vm.createContext({
    location, document, addEventListener() {}, AbortController,
    close() { closeCount++; windowClosed.resolve(); },
    crypto: {getRandomValues(array) {
      // The UI asks for one uint32 to seed a solo game. Supply the deterministic
      // fixture seed for that call, while generating real random join tickets.
      if (array.BYTES_PER_ELEMENT === 4 && array.length === 1) { array[0] = seed; return array; }
      return globalThis.crypto.getRandomValues(array);
    }},
    console: {warn: e => errors.push(e), error: e => errors.push(e)},
    performance: {now: () => milliseconds},
    setTimeout: (cb, ms) => setTimeout(cb, ms).unref(), clearTimeout,
    localStorage: {
      setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k),
      getItem: k => storage.get(k) ?? null
    },
    fetch: async (target, opts) => {
      if (target !== "/api" || opts.mode !== "same-origin" || opts.referrerPolicy !== "same-origin")
        throw new Error("Expected same-origin JSON");
      const request = JSON.parse(opts.body);
      writes.push(request);
      if (request.op === rejectNext) {
        rejectNext = null;
        throw new TypeError("模拟请求未送达");
      }
      const response = await fetch(location.origin + target, {
        ...opts, headers: {...opts.headers, Origin: location.origin, "Sec-Fetch-Site": "same-origin"}
      });
      if (request.op === drop?.op) {
        const lost = drop;
        drop = null;
        await response.arrayBuffer();
        // The server may already have committed the operation and stopped by
        // the time the client notices that the response did not arrive.
        if (lost.after) await lost.after;
        throw new TypeError("模拟响应丢失");
      }
      if (request.op === delay?.op) {
        const pending = delay;
        delay = null;
        pending.arrived.resolve();
        await pending.release.promise;
      }
      return response;
    }
  });
  sandbox.window = sandbox;
  for (const {file, source} of allModules ? full : scripts) vm.runInContext(source, sandbox, {filename: file});
  const F = sandbox.FrontierUI;
  const {S, handlers: h, lan} = F;
  function boot() {
    // app.js automatically starts the first hello. Observe the promise so the
    // test can wait for it instead of relying on wall-clock delays.
    const initialize = lan.init;
    let pending;
    lan.init = () => (pending = initialize());
    vm.runInContext(app, sandbox, {filename: "app.js"});
    lan.init = initialize;
    return pending;
  }
  async function click(key, value = "") {
    const html = elements.root.inert ? elements.overlay.innerHTML : elements.root.innerHTML;
    const tag = html.match(/<button\b[^>]*>/g)?.find(button =>
      button.includes('data-do="' + key + '" data-v="' + value + '"') && !/\sdisabled\b/.test(button));
    assert.ok(tag, "应可点击 " + key + " " + value);
    milliseconds += 450;
    const target = {
      dataset: {do: key, v: value}, disabled: false,
      closest(selector) { return selector === "[data-do]" ? this : null; }
    };
    for (const handler of clicks) await handler({target});
    if (errors.length) throw errors.shift();
  }
  return {
    S, h, lan, visits, writes, elements, storage, boot, click,
    windowClosed: windowClosed.promise, closeCount: () => closeCount, title: () => document.title,
    failNext: op => { rejectNext = op; },
    dropNext: (op, after) => { drop = {op, after}; },
    delayNext(op) {
      delay = {op, arrived: Promise.withResolvers(), release: Promise.withResolvers()};
      return {arrived: delay.arrived.promise, release: delay.release.resolve};
    }
  };
}

// Observe a simulated window.close and the real loopback server callbacks.
// Nothing launches a system browser or closes a user window.
async function untilObserved(event) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("未收到退出回调")), 4000);
  });
  try { await Promise.race([event, timeout]); }
  finally { clearTimeout(timer); }
}
const frameId = "171825ca287950441a4f1fece6449751";
const appURL = server => server.url + "?fw=" + frameId;
const ops = page => page.writes.map(x => x.op);
async function quitFromMenu(page) {
  await page.click("quit");
  assert.equal(page.S.modal, "confirm");
  assert.match(page.elements.overlay.innerHTML, /保存并退出/);
  await page.click("yes");
  assert.equal(page.S.busy, false);
}
async function openLobby(server) {
  const owner = client(server.url);
  await owner.boot();
  await owner.click("lan");
  await owner.click("lnNew");
  await owner.click("lnToggleDraft");
  await owner.click("lnCreate");
  assert.equal(owner.S.room.open, true);
  return owner;
}
function assertUnknownSave(page) {
  assert.match(page.elements.toasts.textContent, /联机房间.*无法确认保存状态/);
  assert.doesNotMatch(page.elements.root.innerHTML, /ln-quit|游戏已退出|房间已挂起|房间已保存/);
  assert.equal(page.closeCount(), 0);
  assert.equal(page.S.busy, false);
}

test("Windows 首次登记页退出须确认，取消不关服，确认后只关闭模拟的独立窗口", async t => {
  const server = await launch(t);
  const page = client(appURL(server), new Map());
  await page.boot();
  assert.equal(page.S.screen, "register");
  assert.match(page.title(), new RegExp(frameId));
  await page.click("quit");
  await page.click("dismiss");
  assert.equal(page.S.screen, "register");
  assert.equal(page.closeCount(), 0);
  assert.deepEqual(ops(page), ["hello"]);
  await quitFromMenu(page);
  await untilObserved(Promise.all([server.stopped, page.windowClosed]));
  assert.deepEqual(ops(page), ["hello", "hello", "shutdown"]);
  assert.equal(page.closeCount(), 1);
  assert.match(page.elements.root.innerHTML, /游戏已退出/);
  assert.doesNotMatch(page.elements.root.innerHTML, /本机服务已断开/);
  await page.lan.shutdown();
  assert.equal(ops(page).filter(op => op === "shutdown").length, 1);
});

test("Windows 刷新回首页退出时找回房主身份，挂起原房间并保留凭据", async t => {
  const server = await launch(t);
  const owner = await openLobby(server);
  const before = server.readRoom();
  const page = client(server.url, owner.storage);
  await page.boot();
  assert.equal(page.S.screen, "home");
  assert.ok(!page.S.room);
  await quitFromMenu(page);
  await untilObserved(server.stopped);
  assert.deepEqual(ops(page), ["hello", "hello", "resume", "shutdown"]);
  assert.equal(page.writes.at(-1).token, before.seats[0].token);
  assert.match(page.elements.root.innerHTML, /游戏已退出/);
  assert.ok(!page.elements.root.innerHTML.includes(before.seats[0].token));
  const after = server.readRoom();
  assert.equal(after.id, before.id);
  assert.equal(after.open, false);
  assert.deepEqual(after.seats, before.seats);
  assert.equal(page.closeCount(), 0);
});

test("Windows 主机已断开时显示断开提示，不能推断退出或保存成功", async t => {
  const server = await launch(t);
  const page = client(appURL(server));
  await page.boot();
  await server.close();
  await quitFromMenu(page);
  await untilObserved(page.windowClosed);
  assert.deepEqual(ops(page), ["hello", "hello", "hello"]);
  assert.match(page.elements.root.innerHTML, /本机服务已断开/);
  assert.doesNotMatch(page.elements.root.innerHTML, /游戏已退出|房间已挂起|已保存/);
});

test("Windows 退出请求丢失但主机仍活着时保留页面，可再次确认退出", async t => {
  const server = await launch(t);
  const page = client(appURL(server));
  await page.boot();
  page.failNext("shutdown");
  await quitFromMenu(page);
  assert.deepEqual(ops(page), ["hello", "hello", "shutdown", "hello"]);
  assert.equal(page.S.screen, "home");
  assert.equal(page.closeCount(), 0);
  assert.match(page.elements.toasts.textContent, /仍在运行/);
  assert.doesNotMatch(page.elements.root.innerHTML, /游戏已退出|本机服务已断开/);
  await quitFromMenu(page);
  await untilObserved(Promise.all([server.stopped, page.windowClosed]));
  assert.match(page.elements.root.innerHTML, /游戏已退出/);
});

test("Windows 单机退出应答途中丢失，主机已关时只提示连接中断", async t => {
  const server = await launch(t);
  const page = client(server.url);
  await page.boot();
  page.dropNext("shutdown", untilObserved(server.stopped));
  await quitFromMenu(page);
  assert.deepEqual(ops(page), ["hello", "hello", "shutdown", "hello"]);
  assert.match(page.elements.root.innerHTML, /本机服务已断开/);
  assert.doesNotMatch(page.elements.root.innerHTML, /游戏已退出|房间已挂起|已保存/);
});

test("Windows 已知有联机桌但首页尚未恢复房主身份时，断线不得误报保存", async t => {
  const server = await launch(t);
  const owner = await openLobby(server);
  const page = client(appURL(server), owner.storage);
  await page.boot();
  assert.equal(page.S.screen, "home");
  assert.ok(!page.S.room);
  await server.close();
  await quitFromMenu(page);
  assertUnknownSave(page);
  assert.equal(page.S.screen, "home");
  assert.deepEqual(ops(page), ["hello", "hello", "hello"]);
});

test("Windows 联机局退出应答丢失，即使写盘完成仍不能向房主误报已保存", async t => {
  const server = await launch(t);
  const owner = await openLobby(server);
  const guest = client("http://127.0.0.2:" + server.port + "/");
  await guest.boot();
  await guest.click("lnEnter");
  await guest.click("lnReady", "1");
  await owner.h.lnRetry();
  await owner.click("lnStart");
  const before = server.readRoom();
  owner.dropNext("shutdown", untilObserved(server.stopped));
  await owner.lan.shutdown();
  assertUnknownSave(owner);
  assert.equal(owner.S.screen, "game");
  assert.equal(owner.S.room.id, before.id);
  assert.deepEqual(ops(owner).slice(-2), ["shutdown", "hello"]);
  const after = server.readRoom();
  assert.equal(after.open, false);
  assert.deepEqual(after.game, before.game);
  assert.deepEqual(after.seats, before.seats);
});

test("Windows 联机房间写盘失败保留原桌和原入口，修复后可重试退出", async t => {
  const server = await launch(t);
  const owner = await openLobby(server);
  const before = server.readRoom();
  // An empty directory in the disposable test root blocks the backup rename.
  const backup = path.join(server.dataDir, "room.previous.json");
  fs.mkdirSync(backup);
  try {
    await owner.lan.shutdown();
    assert.equal(server.errors.length, 1);
    assert.match(owner.elements.toasts.textContent, /写入失败/);
    assert.doesNotMatch(owner.elements.root.innerHTML, /ln-quit|游戏已退出|房间已保存/);
    assert.equal(owner.S.room.id, before.id);
    assert.equal(owner.S.room.open, true);
    assert.deepEqual(server.readRoom(), before);
    assert.equal(owner.closeCount(), 0);
    const guest = client("http://127.0.0.2:" + server.port + "/");
    await guest.boot();
    assert.match(guest.elements.root.innerHTML, /lnEnter/);
  } finally { fs.rmdirSync(backup); }
  await owner.lan.shutdown();
  await untilObserved(server.stopped);
  assert.equal(server.readRoom().open, false);
  assert.match(owner.elements.root.innerHTML, /游戏已退出/);
});

test("Windows 访客在登记、等候和入座时均无本机关机按钮，不能借启动参数退出主机", async t => {
  const server = await launch(t);
  const owner = await openLobby(server);
  const url = "http://127.0.0.2:" + server.port + "/?fw=" + frameId;
  for (const storage of [new Map(), undefined]) {
    const guest = client(url, storage);
    await guest.boot();
    assert.equal(guest.S.remote, true);
    assert.equal(guest.S.platform, "web");
    assert.equal(guest.S.screen, storage ? "register" : "lan");
    assert.doesNotMatch(guest.elements.root.innerHTML, /data-do="quit"|退出游戏/);
    if (!storage) {
      await guest.click("lnEnter");
      assert.doesNotMatch(guest.elements.root.innerHTML, /data-do="quit"|退出游戏/);
    }
    await guest.lan.shutdown();
    assert.ok(!ops(guest).includes("shutdown"));
    assert.equal(guest.closeCount(), 0);
  }
  await owner.h.lnRetry();
  assert.equal(owner.S.room.seats[1].kind, "guest");
});

test("联机客户端可手填私网 IPv4，拒绝外网、内嵌凭据和非标准写法", async () => {
  const page = client("http://127.0.0.1:37682/", new Map());
  page.S.screen = "lan";
  const address = page.elements["ln-address"] = {focus() {}};
  for (const value of ["https://192.168.1.2", "example.invalid", "203.0.113.1", "127.0.0.1",
    "10.0.0.001", "10.1.0.1:65536", "172.32.1.1", "192.168.0.2?token=abc", "http://user@10.0.0.2"]) {
    address.value = value;
    page.h.lnGo();
  }
  assert.deepEqual(page.visits, []);
  for (const value of ["192.168.0.2", " http://10.1.0.2:38000/ "]) {
    address.value = value;
    page.h.lnGo();
  }
  assert.deepEqual(page.visits, ["http://192.168.0.2:37682/", "http://10.1.0.2:38000/"]);
});

test("网页房主与访客交互，响应丢失、乱序、刷新、挂起与托管后重连", {timeout: 15000}, async t => {
  const server = await launch(t);
  let owner = client(server.url);
  const guestURL = "http://127.0.0.2:" + server.port + "/";
  owner.S.profile.name = "领队 & 伙伴";
  await owner.boot();
  assert.equal(owner.S.platform, "windows");
  assert.match(owner.elements.root.innerHTML, /data-do="quit"/);
  await owner.h.lan();
  owner.h.lnNew();
  owner.h.lnSize("3");
  owner.h.lnLevel("1:hard");
  owner.h.lnToggleDraft();
  assert.equal(await owner.h.lnCreate(), true, owner.elements.toasts.textContent);
  assert.equal(owner.S.room.seats[2].difficulty, "hard");
  assert.match(owner.elements.root.innerHTML, /领队 &amp; 伙伴/);
  assert.ok(owner.elements.root.innerHTML.includes("127.0.0.2:" + server.port));
  owner.h.lnQR("0");
  assert.match(owner.elements.overlay.innerHTML, /ln-code"><svg/);
  owner.h.dismiss();

  const guest = client(guestURL, new Map());
  await guest.boot();
  assert.equal(guest.S.remote, true);
  assert.equal(guest.S.screen, "register");
  assert.doesNotMatch(guest.elements.root.innerHTML, /lnEnter/);
  guest.elements.registerName = {value: "首次来访"};
  await guest.click("registerConfirm");
  await guest.h.lnRefresh();
  assert.equal(guest.S.screen, "lan");
  assert.equal(guest.S.profile.name, "首次来访");
  assert.match(guest.elements.root.innerHTML, /lnEnter/);
  guest.dropNext("join");
  assert.equal(await guest.h.lnEnter(), true, guest.elements.toasts.textContent);
  const joins = guest.writes.filter(entry => entry.op === "join");
  assert.equal(joins.length, 2);
  assert.equal(joins[0].id, joins[1].id);
  assert.equal(guest.S.me, 1);
  assert.equal(await guest.h.lnReady("1"), true);
  await owner.h.lnRetry();
  assert.equal(owner.S.room.seats[1].ready, true);
  assert.equal(await owner.h.lnStart(), true);
  await guest.h.lnRetry();
  assert.equal(guest.S.v.seat, 1);
  assert.equal(owner.S.v.seat, 0);
  assert.match(owner.elements.root.innerHTML, /data-do="manage"/);
  assert.equal(owner.S.room.free, 0);
  const beforeProbes = owner.writes.length;
  await owner.click("manage");
  assert.doesNotMatch(owner.elements.overlay.innerHTML, /lnCopy|lnQR|lnToggle|lnInvite|联机邀请|接替/);
  await owner.h.lnToggle("0");
  await owner.h.lnQR("0");
  await owner.h.lnCopy("0");
  assert.equal(owner.S.modal, "lnManage");
  await owner.click("lnSeat", "2");
  assert.doesNotMatch(owner.elements.overlay.innerHTML, /接替|lnInvite|留给真人/);
  assert.equal(owner.writes.length, beforeProbes);
  owner.h.dismiss();
  const outsider = client(guestURL, new Map());
  await outsider.boot();
  assert.equal(outsider.S.screen, "lan");
  assert.match(outsider.elements.root.innerHTML, /仅限原玩家/);
  assert.doesNotMatch(outsider.elements.root.innerHTML, /lnEnter|接替电脑|registerConfirm|加入房间|来访登记/);
  await outsider.h.lnEnter();
  assert.deepEqual(outsider.writes.map(x => x.op), ["hello"]);
  assert.doesNotMatch(guest.elements.root.innerHTML, /data-do="hint"/);

  const stale = owner.delayNext("poll");
  const oldPoll = owner.h.lnRetry();
  await stale.arrived;
  const before = owner.S.room.rev;
  owner.dropNext("act");
  try {
    const choice = owner.S.v.options[0];
    owner.h.pin(choice.target);
    assert.equal(owner.S.pick, choice.id);
    assert.match(owner.elements.root.innerHTML, /data-do="commit"/);
    await owner.h.commit(choice.id);
  }
  finally { stale.release(); }
  await oldPoll;
  const moves = owner.writes.filter(entry => entry.op === "act");
  assert.equal(moves.length, 2);
  assert.equal(moves[0].id, moves[1].id);
  assert.equal(owner.S.room.rev, before + 1);

  // A player who cleared their display profile still owns the original seat.
  guest.storage.delete("nomad.v1.profile");
  const reloaded = client(guestURL, guest.storage);
  await reloaded.boot();
  assert.equal(reloaded.S.me, 1);
  assert.equal(reloaded.S.room.rev, owner.S.room.rev);
  assert.deepEqual(reloaded.writes.map(entry => entry.op), ["hello", "poll"]);
  const credential = reloaded.writes[1].token;
  assert.ok(credential && !JSON.stringify(reloaded.S).includes(credential));
  assert.ok(!reloaded.elements.root.innerHTML.includes(credential));
  reloaded.lan.exit();
  assert.equal(await reloaded.h.yes(), true);
  assert.equal(reloaded.S.room, null);
  assert.equal(await reloaded.h.lnEnter(), true);
  assert.equal(reloaded.S.room.seats[1].reserved, true);
  await reloaded.h.lnReclaim("1");
  assert.equal(reloaded.S.room.seats[1].kind, "guest");

  await owner.h.lnRetry();
  // A normal exit now disbands. Simulate the native interruption hook instead.
  async function interrupt() {
    const res=await fetch(server.url+"api",{
      method:"POST",headers:{"Content-Type":"application/json",Origin:new URL(server.url).origin,"Sec-Fetch-Site":"same-origin"},
      body:JSON.stringify({op:"close",token:server.readRoom().seats[0].token})
    });
    assert.equal((await res.json()).ok,true);
    owner=client(server.url,owner.storage);
    await owner.boot();
  }
  await interrupt();
  await owner.lan.open();
  assert.match(owner.elements.root.innerHTML, /仅本机恢复/);
  assert.match(owner.elements.root.innerHTML, /恢复联机/);
  await owner.click("lnResume");
  assert.equal(owner.S.room.open, false);
  await owner.click("manage");
  assert.match(owner.elements.overlay.innerHTML, /当前仅本机/);
  assert.doesNotMatch(owner.elements.overlay.innerHTML, /lnCopy|lnQR|lnToggle|lnInvite/);
  owner.h.dismiss();
  await owner.h.lnToggle("1");
  assert.equal(owner.S.room.open, false);
  await interrupt();
  await owner.lan.open();
  owner.dropNext("resume");
  await owner.click("lnResume", "1");
  assert.equal(owner.S.room.open, true);
  assert.equal(owner.S.room.free, 0);
  await owner.click("manage");
  assert.equal(owner.S.modal, "lnManage");
  assert.doesNotMatch(owner.elements.overlay.innerHTML, /lnCopy|lnQR|lnToggle|lnInvite|联机邀请/);
  owner.h.dismiss();
  await reloaded.h.lnRetry();
  assert.equal(reloaded.S.room.rev, owner.S.room.rev);
  await owner.lan.shutdown();
  assert.equal(owner.S.room, null);
  assert.match(owner.elements.root.innerHTML, /ln-quit/);
});

test("两份完整网页脚本通过牌桌可见操作完成八回合并得到相同结算", {timeout: 90000}, async t => {
  const server = await launch(t);
  const owner = client(server.url);
  const guest = client("http://127.0.0.2:" + server.port + "/");
  await owner.boot();
  await owner.click("lan");
  await owner.click("lnNew");
  await owner.click("lnSize", "2");
  await owner.click("lnToggleDraft");
  await owner.click("lnCreate");
  await guest.boot();
  guest.S.profile.name = "测试访客";
  await guest.click("lnEnter");
  await guest.click("lnReady", "1");
  await owner.h.lnRetry();
  await owner.click("lnStart");
  await guest.h.lnRetry();
  const clients = [owner, guest];
  const players = Array.from(owner.S.room.seats, p => ({
    name: p.name, avatar: p.avatar, color: p.color, difficulty: p.difficulty, bot: false
  }));
  // A separate deterministic oracle picks legal actions. Neither page gets
  // access to it, the save, the other player's hand or the server's state.
  let oracle = core.create({players, seed});
  let revision = owner.S.room.rev, commands = 0, confirms = 0;
  const rounds = new Set();
  while (oracle.phase !== "end") {
    assert.ok(commands < 1200);
    rounds.add(oracle.round);
    const actions = clients.map((_, i) => core.suggest(oracle, i));
    const seat = actions.findIndex(Boolean);
    assert.ok(seat >= 0);
    const next = actions[seat];
    const page = clients[seat];
    if (page.S.room.rev !== revision) await page.h.lnRetry();
    assert.equal(page.S.room.rev, revision);
    assert.equal(page.S.v.seat, seat);
    assert.equal(page.S.v.phase, oracle.phase);
    assert.ok(page.S.v.players.every(p => !("hand" in p) && !("cover" in p)));
    await page.click("moreActions");
    const html = page.elements.root.innerHTML;
    for (const choice of page.S.v.options) {
      assert.ok(html.includes('data-v="' + choice.id + '"'), "操作列表应包含 " + choice.kind);
    }
    if (html.includes('data-do="pick" data-v="' + next.id + '"')) {
      await page.click("pick", next.id);
      confirms++;
    }
    await page.click("commit", next.id);
    oracle = core.act(oracle, seat, next);
    assert.equal(page.S.room.rev, ++revision, page.elements.toasts.textContent);
    commands++;
  }
  for (const page of clients) {
    await page.h.lnRetry();
    assert.equal(page.S.room.phase, "end");
    assert.equal(page.S.sheet, "results");
    assert.match(page.elements.root.innerHTML, /终局计分/);
    assert.deepEqual(JSON.parse(JSON.stringify(page.S.v.results)), oracle.results);
  }
  assert.equal(rounds.size, 8);
  t.diagnostic(commands + " 次提交，含 " + confirms + " 次预览后确认");
});

test("单机对局中不出现联机入口，旧事件不能提交或修改单机进度", async t => {
  const server = await launch(t);
  const owner = client(server.url);
  await owner.boot();
  await owner.click("solo");
  await owner.click("size", "3");
  await owner.click("newSolo");
  assert.equal(owner.S.mode, "solo");
  for (let i = 0; i < 60 && owner.S.local.round < 2; i++) {
    const pick = core.suggest(owner.S.local, 0);
    await owner.h.commit(pick.id);
  }
  assert.equal(owner.S.local.round, 2);
  const original = JSON.parse(JSON.stringify(owner.S.local));
  const saved = () => JSON.parse(owner.storage.get("nomad.v1.solo.0")).state;
  assert.deepEqual(saved(), original);
  await owner.click("open", "pause");
  assert.doesNotMatch(owner.elements.overlay.innerHTML, /shareMatch|lnShare|lnPublish|向局域网开放/);
  assert.equal(owner.lan.share, undefined);
  for (const action of ["lnPublish", "lnOffer", "lnInvite", "lnShareRetry"]) assert.equal(owner.h[action], undefined);
  const before = owner.writes.length;
  owner.elements["ln-address"] = {value:"192.168.0.2:37682"};
  await owner.h.lnGo();
  assert.deepEqual(owner.visits, []);
  await owner.lan.open();
  await owner.h.lnNew();
  await owner.h.lnCreate();
  await owner.h.lnResume("1");
  assert.equal(owner.writes.length, before);
  assert.equal(owner.S.screen, "game");
  assert.equal(owner.S.mode, "solo");
  assert.ok(!owner.S.room);
  assert.deepEqual(saved(), original);
  assert.deepEqual(JSON.parse(JSON.stringify(owner.S.local)), original);
});
for(const infected of [false,true]) test(infected?"感染者联机从真人逆选、八选五到八回合结算，两端抉择和计分一致":"同名朋友与两档电脑完成企业局，准备页能改难度，实装页面可选牌、回放并结算", {timeout:120000}, async t=>{
  const server=await launch(t);
  const owner=client(server.url,undefined,true);
  const guest=client("http://127.0.0.2:"+server.port+"/",undefined,true);
  await owner.boot();
  await owner.click("lan");await owner.click("lnNew");await owner.click("lnSize","4");
  await owner.click("lnEdition",infected?"infected":"enterprise");
  await owner.click("lnLevel","1:easy");await owner.click("lnLevel","2:normal");
  assert.match(owner.elements.root.innerHTML,/熟悉规则/);
  assert.match(owner.elements.root.innerHTML,/均衡发展/);
  await owner.click("lnToggleDraft");await owner.click("lnCreate");
  assert.equal(owner.S.room.enterprise,true);
  await owner.click("lnSeat","3");
  assert.match(owner.elements.overlay.innerHTML,/争夺区块/);
  await owner.click("lnAssign","hard");
  assert.equal(owner.S.room.seats[2].difficulty,"easy");
  assert.equal(owner.S.room.seats[3].difficulty,"hard");
  await guest.boot();await guest.click("lnEnter");await guest.click("lnReady","1");
  await owner.h.lnRetry();
  for(const page of [owner,guest]){
    page.S.prefs.playback="manual";
    assert.match(page.elements.root.innerHTML,/入门电脑/);
    assert.match(page.elements.root.innerHTML,/困难电脑/);
  }
  await owner.click("lnStart");await guest.h.lnRetry();
  const players=Array.from(owner.S.room.seats,p=>({name:p.name,avatar:p.avatar,color:p.color,difficulty:p.difficulty,bot:p.bot}));
  assert.equal(players[0].name,players[1].name);
  const decisions=[[],[]],clients=[owner,guest],replayed=[false,false],drafted=[0,0];
  function view(page,i){
    if(page.S.replay){
      assert.match(page.elements.root.innerHTML,/对手行动/);
      if(page.S.replay.frames.some(f=>f.seat===1-i))replayed[i]=true;
      page.h.replaySkip();
    }
    assert.doesNotMatch(page.elements.root.innerHTML,/undefined|NaN|\[object Object\]|lnQR|lnInvite/);
  }
  let oracle=core.advanceBots(core.create({players,seed,enterprise:true,infected}));
  if(infected)for(const page of clients){
    assert.equal(page.S.room.infected,true);
    assert.equal(page.S.v.step,"founder");assert.equal(page.S.v.actor,1);
  }
  let rev=owner.S.room.rev, actions=0;
  while(oracle.phase!=="end"){
    assert.ok(++actions<1000);
    const choices=clients.map((_,i)=>core.suggest(oracle,i));
    const i=choices.findIndex(Boolean);
    assert.ok(i>=0);
    const page=clients[i], next=choices[i].id;
    if(page.S.room.rev!==rev)await page.h.lnRetry();
    view(page,i);
    assert.equal(page.S.v.phase,oracle.phase);
    assert.equal(page.S.room.rev,rev);
    const v=page.S.v;
    const choice=v.options.find(o=>o.id===next);
    assert.ok(choice,v.step+" has "+next);
    if(choice.kind==="draft"){
      drafted[i]++;assert.equal(v.hand.length,infected?8:7);
      assert.equal(v.players[1-i].hand,undefined);
    }
    if(choice.kind==="decision")decisions[i].push(v.round);
    const available=action=>page.elements.root.innerHTML.includes('data-do="'+action+'" data-v="'+next+'"');
    if(!available("commit")&&!available("pick"))await page.click("moreActions");
    if(!available("commit")&&available("pick"))await page.click("pick",next);
    assert.ok(available("commit"),"seat "+i+" "+v.phase+" / "+v.step+" "+choice.kind+" "+next);
    await page.click("commit",next);
    assert.equal(page.S.room.rev,++rev,page.elements.toasts.textContent);
    oracle=core.advanceBots(core.act(oracle,i,{id:next}));
  }
  for(const [i,page] of clients.entries()){
    await page.h.lnRetry();view(page,i);
    assert.equal(page.S.sheet,"results");
    assert.match(page.elements.root.innerHTML,/终局计分/);
    assert.deepEqual(JSON.parse(JSON.stringify(page.S.v.results)),oracle.results);
  }
  assert.deepEqual(replayed,[true,true]);
  assert.deepEqual(drafted,infected?[3,3]:[2,2]);
  if(infected)assert.deepEqual(decisions,[[1,3,5,7],[1,3,5,7]]);
  assert.equal(oracle.round,8);
  const id=owner.S.room.id;
  assert.equal(fs.existsSync(path.join(server.dataDir,"room.json")),false);
  for (const page of clients) {
    const profile=JSON.parse(page.storage.get("nomad.v1.localProfiles")).active;
    const career=JSON.parse(page.storage.get("nomad.v1.career."+profile));
    assert.equal(career.count,1);
    assert.equal(career.lan,1);
  }
  await owner.click("lnRematch");
  await guest.h.lnRetry();
  for(const page of clients){
    assert.equal(page.S.screen,"lan");
    assert.equal(page.S.room.id,id);
    assert.equal(page.S.room.gameNo,2);
    assert.equal(page.S.room.seats[1].kind,"guest");
    assert.equal(page.S.room.seats[1].ready,false);
    assert.ok(!page.S.v && !page.S.sheet);
    assert.equal(!!page.S.room.infected,infected);
    const profile=JSON.parse(page.storage.get("nomad.v1.localProfiles")).active;
    assert.equal(JSON.parse(page.storage.get("nomad.v1.career."+profile)).count,1);
  }
  await guest.click("lnReady","1");
  await owner.h.lnRetry();
  await owner.click("lnStart");
  await guest.h.lnRetry();
  assert.equal(guest.S.room.phase,"playing");
  assert.equal(guest.S.room.gameNo,2);
  await owner.lan.exit(); await owner.click("yes");
  assert.equal(owner.S.screen,"home");
  assert.equal(fs.existsSync(path.join(server.dataDir,"room.json")),false);
});
test("拓荒计划只允许房主在大厅修改，取消保留准备，确认后双方按同一计划开局", async t=>{
  const server=await launch(t);
  const owner=client(server.url,undefined,true);
  const guest=client("http://127.0.0.2:"+server.port+"/",undefined,true);
  const planCards=(html,op,enabled,readonly=false)=>{
    const cards=html.match(/<button role="checkbox"[^>]*>/g)||[];
    assert.equal(cards.length,3);
    for(const [i,id] of ["base","enterprise","infected"].entries()){
      assert.ok(cards[i].includes(`data-do="${op}" data-v="${id}"`));
      assert.ok(cards[i].includes(`aria-checked="${i===0||i===1&&enabled}"`));
      assert.equal(/\sdisabled\b/.test(cards[i]),i===0||readonly);
    }
  };
  const root=page=>page.elements.root.innerHTML;
  const modal=page=>page.elements.overlay.innerHTML;
  await owner.boot();await owner.click("lan");await owner.click("lnNew");
  planCards(root(owner),"lnEdition",false);
  await owner.click("lnEdition","enterprise");await owner.click("lnSize","2");
  planCards(root(owner),"lnEdition",true);
  await owner.click("lnEdition","enterprise");
  await owner.click("lnToggleDraft");await owner.click("lnCreate");
  await guest.boot();await guest.click("lnEnter");await guest.click("lnReady","1");
  await owner.h.lnRetry();
  assert.equal(owner.S.room.seats[1].ready,true);
  await owner.click("lnPlan");
  planCards(modal(owner),"lnPlanToggle",false);
  assert.match(modal(owner),/其他玩家需要重新准备/);
  await owner.click("lnPlanToggle","enterprise");
  await owner.click("dismiss");
  assert.equal(owner.S.room.seats[1].ready,true);
  assert.equal(!!owner.S.room.enterprise,false);
  assert.ok(!ops(owner).includes("plan"));
  await guest.click("lnPlan");
  planCards(modal(guest),"lnPlanToggle",false,true);
  await guest.h.lnPlanToggle("enterprise");await guest.h.lnPlanSave();
  assert.ok(!ops(guest).includes("plan"));
  await owner.click("lnPlan");
  await owner.click("lnPlanToggle","enterprise");
  planCards(modal(owner),"lnPlanToggle",true);
  owner.dropNext("plan");
  await owner.click("lnPlanSave");
  const attempts=owner.writes.filter(r=>r.op==="plan");
  assert.equal(attempts.length,2);
  assert.equal(attempts[0].id,attempts[1].id);
  assert.ok(!owner.S.modal);
  assert.equal(owner.S.room.enterprise,true);
  assert.ok(owner.S.room.planRev>0);
  const rev=owner.S.room.planRev;
  await guest.h.lnRetry();
  planCards(modal(guest),"lnPlanToggle",true,true);
  assert.doesNotMatch(modal(guest),/lnPlanSave/);
  await guest.click("dismiss");
  for(const page of [owner,guest]){
    assert.match(root(page),/铸基者 ＋ 企业扩展/);
    assert.equal(page.S.room.seats[1].ready,false);
  }
  await guest.click("lnReady","1");
  assert.equal(guest.writes.at(-1).planRev,rev);
  await owner.h.lnRetry();await owner.click("lnStart");await guest.h.lnRetry();
  assert.equal(owner.writes.at(-1).planRev,rev);
  for(const page of [owner,guest]){
    assert.equal(page.S.v.phase,"company");
    assert.doesNotMatch(root(page),/data-do="lnPlan/);
    page.h.lnPlan();assert.notEqual(page.S.modal,"lnPlan");
  }
});
