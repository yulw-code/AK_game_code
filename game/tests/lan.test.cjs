"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const vm = require("node:vm");
const sessions = require("../host/session.js");
const {start} = require("../host/server.cjs");
const discovery = require("../host/discovery.cjs");
const board = require("../core/engine.js");

const random = () => crypto.randomBytes(16).toString("hex");
const local = {local: true, links: ["http://192.168.69.22:37682/"]};
const remote = {local: false};
const profile = n => ({name: "玩家 " + n, avatar: n, color: 0});
const create = (size, open = true) => ({op: "create", profile: profile(0), size, open, name: "沙丘对局"});
const play = (who, id = random()) => ({op: "act", token: who.token, rev: who.room.rev, id, action: {id: "coin"}});

// A small state machine exercises transport behavior independently of the
// complete rule engine. lan-live.test.cjs runs the full real game as well.
const fixture = {
  create({players, seed}) {
    return {players, seed, actor: 0, round: 1, phase: "action", coins: 0, hidden: "未揭示牌序"};
  },
  view(state, seat) {
    return {seat, actor: state.actor, round: state.round, coins: state.coins, players: state.players,
      options: state.actor === seat ? [{id: "coin"}] : [], hand: ["私有手牌-" + seat]};
  },
  act(state, seat, action) {
    if (state.actor !== seat || action.id !== "coin") throw new Error("无效的选择");
    return {...state, coins: state.coins + 1, actor: (state.actor + 1) % state.players.length};
  },
  advanceBots(state) {
    while (state.players[state.actor].bot) state = fixture.act(state, state.actor, {id: "coin"});
    return state;
  }
};

function roomRuntime({saved, core = fixture, now} = {}) {
  const host = sessions.create({saved, core, now, token: random, seed: () => 127374});
  return {...host, handle: (req, ctx) => host.handle(ctx.local ? req : {release:sessions.RELEASE, ...req}, ctx)};
}

function seats(host) {
  const owner = host.handle(create(2), local);
  const guest = host.handle({op: "join", profile: profile(1), id: random()}, remote);
  const ready = host.handle({op: "ready", ready: true, token: guest.token}, remote);
  assert.equal(ready.ok, true);
  const started = host.handle({op: "start", token: owner.token}, local);
  assert.equal(started.ok, true);
  return {owner: started, guest};
}

function tempDir(t) {
  const temp = fs.realpathSync(os.tmpdir());
  const created = fs.mkdtempSync(path.join(temp, "frontier-host-test-"));
  t.after(() => {
    const destination = fs.realpathSync(created);
    assert.equal(path.dirname(destination), temp);
    assert.match(path.basename(destination), /^frontier-host-test-[a-zA-Z0-9]{6}$/);
    fs.rmSync(destination, {recursive: true, force: true, maxRetries: 3});
  });
  return created;
}

async function tempHost(t, options = {}) {
  const root = tempDir(t);
  const dataDir = path.join(root, "private");
  fs.writeFileSync(path.join(root, "web-files.json"), JSON.stringify(["index.html", "app.js", "piece.svg"]));
  fs.writeFileSync(path.join(root, "index.html"), "游戏入口");
  fs.writeFileSync(path.join(root, "app.js"), "console.log('local')");
  fs.writeFileSync(path.join(root, "piece.svg"), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  fs.writeFileSync(path.join(root, "personal.txt"), "不在允许列表中");
  const config = {port: 0, root, core: fixture, dataDir, loopbackLAN: true, ...options};
  const server = await start(config);
  t.after(() => server.close());
  return {root, dataDir, config, server};
}

function send(url, body, headers = {}, target = "/api") {
  const endpoint = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request({hostname: endpoint.hostname, port: endpoint.port, method: "POST", path: target,
      headers: {"content-type": "application/json", origin: endpoint.origin, ...headers}, timeout: 5000},
    res => {
      const chunks = [];
      res.on("data", chunk => chunks.push(chunk));
      res.on("end", () => {
        try { resolve({status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString("utf8"))}); }
        catch (e) { reject(e); }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("test request timeout")));
    req.end(typeof body === "string" ? body : JSON.stringify(body));
  });
}
const api = async (url, body) => (await send(url, {release:sessions.RELEASE, ...body})).body;

test("私密摘要、档案颜色、房主权限、独立席位与断线身份", () => {
  const host = roomRuntime();
  assert.equal(host.handle(create(2), remote).code, "FORBIDDEN");
  assert.equal(host.handle(create(5), local).code, "BAD_REQUEST");
  assert.equal(host.handle({...create(3), name: "<桌子>"}, local).ok, false);
  const open = {...create(4), levels: ["open", "easy", "hard"], id: random()};
  const owner = host.handle(open, local);
  assert.equal(host.handle(open, local).token, owner.token);
  assert.equal(owner.room.free, 1);
  assert.deepEqual(owner.room.seats.map(s => s.kind), ["host", "open", "bot", "bot"]);
  assert.equal(host.handle({op: "start", token: owner.token}, local).code, "OPEN_SEAT");
  const request = {op: "join", profile: profile(1), id: random(), roomId: owner.room.id};
  assert.equal(host.handle({...request, roomId: "old"}, remote).code, "CLOSED");
  const guest = host.handle(request, remote);
  assert.equal(guest.me, 1);
  assert.equal(host.handle(request, remote).token, guest.token);
  assert.equal(host.handle({...request, id: random()}, remote).code, "FULL");
  assert.equal(new Set(guest.room.seats.map(s => s.color)).size, 4);
  assert.equal(guest.save, null);
  assert.deepEqual(guest.links, []);
  assert.equal(host.handle({op: "poll", token: owner.token}, remote).code, "AUTH");
  assert.equal(host.handle({op: "resume"}, remote).code, "FORBIDDEN");
  assert.equal(host.handle({op: "start", token: guest.token}, remote).code, "FORBIDDEN");
  assert.equal(host.handle({op: "start", token: owner.token}, local).code, "NOT_READY");
  assert.equal(host.handle({op: "poll", token: "玩家 1"}, remote).code, "AUTH");
  assert.equal(host.handle({op: "hello"}, remote).room.seats, undefined);
  assert.doesNotMatch(JSON.stringify(host.advertise()), /token|玩家|profiles|history|seats/);
  assert.ok(!JSON.stringify(guest).includes(owner.token));
  assert.equal(host.handle({op: "seat", token: owner.token, seat: 1, level: "open"}, local).ok, true);
  assert.equal(host.handle({op: "poll", token: guest.token}, remote).code, "AUTH");
});

test("私有手牌只发给本人，重复、过时和越权的指令均不改变对局", () => {
  const host = roomRuntime();
  const {owner, guest} = seats(host);
  const auth = {op: "poll", token: guest.token};
  const privateReply = host.handle(auth, remote);
  assert.deepEqual(privateReply.game.hand, ["私有手牌-1"]);
  assert.doesNotMatch(JSON.stringify(privateReply), /私有手牌-0|未揭示牌序|seed|history|ticket/);
  const oldRevision = host.revision();
  assert.equal(host.handle(play(privateReply), remote).code, "INVALID_ACTION");
  assert.equal(host.revision(), oldRevision);
  const request = play(owner);
  assert.equal(host.handle(request, local).game.coins, 1);
  assert.equal(host.handle(request, local).game.coins, 1);
  assert.equal(host.handle({...request, action: {id: "different"}}, local).code, "DUPLICATE");
  assert.equal(host.handle({...request, id: random()}, local).code, "STALE");
  assert.equal(host.revision(), oldRevision + 1);
  assert.equal(host.handle(play(host.handle(auth, remote)), remote).game.coins, 2);
  assert.equal(host.handle(request, local).game.coins, 2);
  const leaked = host.exportSave();
  leaked.room.game.coins = 120;
  privateReply.game.players[0].name = "已修改";
  assert.equal(host.handle(auth, remote).game.coins, 2);
  assert.equal(host.handle(auth, remote).room.seats[0].name, "玩家 0");
});

test("临时掉线可接管，重连保留原人的牌；关房和重启均默认不开放", () => {
  let time = 1500;
  const host = roomRuntime({now: () => time});
  const {owner, guest} = seats(host);
  const poll = {op: "poll", token: guest.token};
  const assign = {op: "seat", seat: 1, level: "hard", token: owner.token};
  assert.equal(host.handle(assign, local).code, "ONLINE");
  assert.equal(host.handle(play(owner), local).game.actor, 1);
  time += sessions.PRESENCE_MS + 1;
  const substituted = host.handle(assign, local);
  assert.equal(substituted.game.coins, 2);
  assert.equal(substituted.room.seats[1].reserved, true);
  assert.equal(substituted.room.seats[1].difficulty, "hard");
  assert.equal(host.handle(poll, remote).room.seats[1].kind, "bot");
  const reclaimed = host.handle({op: "reclaim", token: guest.token}, remote);
  assert.equal(reclaimed.room.seats[1].kind, "guest");
  assert.deepEqual(reclaimed.game.hand, ["私有手牌-1"]);
  const resumed = roomRuntime({saved: JSON.parse(JSON.stringify(host.exportSave()))});
  assert.equal(resumed.isOpen(), false);
  assert.equal(resumed.advertise(), null);
  assert.equal(resumed.handle(poll, remote).code, "CLOSED");
  assert.equal(resumed.handle({op: "hello"}, local).save.id, owner.room.id);
  const restored = resumed.handle({op: "resume"}, local);
  assert.equal(restored.token, owner.token);
  assert.equal(restored.room.open, false);
  assert.equal(restored.game.coins, 2);
  assert.equal(resumed.handle({op: "lan", token: owner.token, open: true}, local).code, "PHASE");
  assert.equal(resumed.handle({op: "resume", open: true}, local).code, "PHASE");
  const paused = resumed.handle({op: "close", token: owner.token}, local);
  assert.equal(paused.save.canReconnect, true);
  assert.equal(resumed.handle({op: "resume", roomId: "wrong", open: true}, local).code, "CLOSED");
  const reconnected = resumed.handle({op: "resume", roomId: paused.save.id, open: true}, local);
  assert.equal(reconnected.room.open, true);
  assert.deepEqual(reconnected.links, []);
  assert.equal(resumed.advertise(), null);
  assert.equal(resumed.handle({op: "resume", open: true}, local).room.rev, reconnected.room.rev);
  assert.equal(resumed.handle(poll, remote).me, 1);
  assert.equal(resumed.handle({op: "close", token: owner.token}, local).room, null);
  assert.equal(resumed.handle({op: "resume"}, local).game.coins, 2);
});

test("异常的规则处理和存储回滚不能破坏上个版本", () => {
  const host = roomRuntime({core: {...fixture, act(state) {
    state.coins = 999;
    throw new Error("不能执行");
  }}});
  const {owner} = seats(host);
  const before = host.checkpoint();
  assert.equal(host.handle(play(owner), local).code, "INVALID_ACTION");
  assert.equal(host.exportSave().room.game.coins, 0);
  assert.equal(host.handle({op: "close", token: owner.token}, local).ok, true);
  assert.equal(host.isOpen(), false);
  host.restore(before);
  assert.equal(host.isOpen(), true);
  assert.equal(host.revision(), before.revision);
  assert.throws(() => roomRuntime({saved: {schema: 9, room: {}}}), /存档/);
  const bad = host.exportSave();
  bad.room.seats[1].token = bad.room.seats[0].token;
  assert.throws(() => roomRuntime({saved: bad}), /存档/);
});

test("经典脚本环境中主机不依赖 Node 或网络全局变量", () => {
  const sandbox = {FrontierCore: fixture, random};
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../host/session.js"), "utf8"), sandbox);
  const host = sandbox.FrontierHost.create({token: random, seed: () => 19});
  const owner = host.handle({...create(3, false), levels: ["easy", "hard"]}, local);
  assert.equal(owner.room.free, 0);
  assert.equal(host.handle({op: "start", token: owner.token}, local).game.coins, 0);
  assert.equal(host.isOpen(), false);
});

test("同源 HTTP 使用独立主客入口，关闭时撤回，恢复时持久化，连点只执行一次", async t => {
  const {server, config} = await tempHost(t);
  const url = server.url;
  assert.equal((await api(url, {op: "hello"})).platform, "windows");
  const owner = await api(url, create(2, false));
  const lan = {op: "lan", token: owner.token, open: true};
  assert.deepEqual(owner.links, []);
  const opened = await api(url, lan);
  assert.equal(opened.ok, true);
  const guestUrl = opened.links[0];
  assert.equal(guestUrl, "http://127.0.0.2:" + server.port + "/");
  assert.equal(await (await fetch(guestUrl)).text(), "游戏入口");
  const hello = await api(guestUrl, {op: "hello"});
  assert.equal(hello.local, false);
  assert.equal(hello.platform, undefined);
  const guest = await api(guestUrl, {op: "join", profile: profile(1)});
  assert.equal(guest.me, 1);
  assert.equal((await api(guestUrl, {op: "discover"})).code, "FORBIDDEN");
  assert.equal((await api(guestUrl, {op: "shutdown"})).code, "FORBIDDEN");
  await api(guestUrl, {op: "ready", token: guest.token, ready: true});
  const started = await api(url, {op: "start", token: owner.token});
  const action = play(started);
  const [first, second] = await Promise.all([api(url, action), api(url, action)]);
  assert.equal(first.game.coins, 1);
  assert.equal(second.room.rev, first.room.rev);
  const poll = {op: "poll", token: guest.token};
  const guestState = await api(guestUrl, poll);
  assert.equal(guestState.game.actor, 1);
  assert.equal((await api(guestUrl, play(guestState))).game.coins, 2);
  assert.equal((await api(url, {...lan, open: false})).code, "PHASE");
  assert.deepEqual(started.links, []);
  assert.deepEqual((await api(url, {op: "hello"})).links, []);
  assert.equal((await api(guestUrl, {op: "join", profile: profile(2)})).code, "PHASE");
  const closed = await api(url, {op: "close", token: owner.token});
  assert.equal(closed.save.canReconnect, true);
  assert.deepEqual(closed.links, []);
  await assert.rejects(api(guestUrl, poll));
  await server.close();
  const again = await start(config);
  try {
    const old = await api(again.url, {op: "hello"});
    assert.equal(old.save.id, owner.room.id);
    assert.equal(old.room, null);
    const restored = await api(again.url, {op: "resume", open: true, roomId: owner.room.id});
    assert.equal(restored.game.coins, 2);
    assert.deepEqual(restored.links, []);
    const remoteURL = "http://127.0.0.2:" + again.port + "/";
    assert.equal((await api(remoteURL, poll)).game.coins, 2);
    assert.equal((await api(again.url, action)).game.coins, 2);
  } finally { await again.close(); }
});

test("HTTP 文件白名单、同源检查、请求大小与本机退出", async t => {
  const shutdown = Promise.withResolvers();
  const {server} = await tempHost(t, {onShutdown: () => shutdown.resolve()});
  const {url} = server;
  assert.equal((await fetch(url + "app.js")).status, 200);
  for (const file of ["private/room.json", "host/server.cjs", "web-files.json", "personal.txt"])
    assert.equal((await fetch(url + file)).status, 404);
  const hello = {op: "hello"};
  const artwork = await fetch(url + "piece.svg");
  const etag = artwork.headers.get("etag");
  assert.match(artwork.headers.get("cache-control"), /private, max-age=300/);
  assert.ok(etag);
  await artwork.text();
  const cached = await fetch(url + "piece.svg", {headers: {"if-none-match": etag}});
  assert.equal(cached.status, 304);
  for (const reply of [await fetch(url), await fetch(url + "app.js"), await fetch(url + "api", {
    headers: {"content-type": "application/json"}, method: "POST", body: JSON.stringify(hello)
  })]) {
    assert.equal(reply.headers.get("cache-control"), "no-store");
    assert.equal(reply.headers.get("referrer-policy"), "same-origin");
    await reply.text();
  }
  assert.equal((await send(url, hello, {origin: "https://example.invalid"})).status, 403);
  assert.equal((await send(url, hello, {origin: "null"})).status, 403);
  assert.equal((await send(url, hello, {"sec-fetch-site": "cross-site"})).status, 403);
  assert.equal((await send(url, hello, {host: "wrong.invalid"})).status, 403);
  assert.equal((await send(url, hello, {"content-type": "text/plain"})).status, 415);
  assert.equal((await send(url, "[]")).status, 400);
  assert.equal((await send(url, "{}xx")).status, 400);
  assert.equal((await send(url, JSON.stringify(hello).padEnd(16 * 1024))).status, 200);
  assert.equal((await send(url, JSON.stringify(hello).padEnd(16 * 1024 + 1))).status, 413);
  const room = await api(url, create(2, false));
  const opened = await api(url, {op: "lan", open: true, token: room.token});
  const remoteURL = opened.links[0];
  assert.equal((await send(remoteURL, JSON.stringify(hello).padEnd(16384))).status, 200);
  assert.equal((await send(remoteURL, JSON.stringify(hello).padEnd(16385))).status, 413);
  assert.equal((await send(remoteURL, JSON.stringify(hello).padEnd(16385),
    {"transfer-encoding": "chunked"})).status, 413);
  assert.equal((await api(url, {op: "shutdown"})).code, "AUTH");
  assert.equal((await api(url, {op: "shutdown", token: room.token})).ok, true);
  await shutdown.promise;
  await assert.rejects(api(url, hello));
});

test("开放端口冲突或保存失败时自动收回入口并回滚，修好后同一请求可重试", async t => {
  const errors = [];
  const {server, dataDir} = await tempHost(t, {onError: e => errors.push(e)});
  const owner = await api(server.url, create(2, false));
  const open = {op: "lan", token: owner.token, open: true, id: random()};
  const guest = "http://127.0.0.2:" + server.port + "/";
  const occupied = net.createServer();
  await new Promise((resolve, reject) => {
    occupied.once("error", reject);
    occupied.listen({host: "127.0.0.2", port: server.port, exclusive: true}, resolve);
  });
  try {
    assert.equal((await api(server.url, open)).code, "NO_LAN");
    assert.equal((await api(server.url, {op: "hello"})).room.rev, owner.room.rev);
  } finally { await new Promise(resolve => occupied.close(resolve)); }

  const backup = path.join(dataDir, "room.previous.json");
  fs.mkdirSync(backup); // A directory cannot be replaced by the backup file.
  assert.equal((await api(server.url, open)).code, "SAVE");
  assert.equal(errors.length, 1);
  assert.equal((await api(server.url, {op: "hello"})).room.open, false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, "room.json"), "utf8")).room.rev, owner.room.rev);
  await assert.rejects(api(guest, {op: "hello"}));
  fs.rmdirSync(backup);
  const retry = await api(server.url, open);
  assert.deepEqual(retry.links, [guest]);
  assert.equal((await api(guest, {op: "hello"})).room.rev, owner.room.rev + 1);
});

test("格式完整但席位或规则内容损坏的存档也能识别", () => {
  const host = roomRuntime();
  seats(host);
  for (const damage of [
    r => r.seats[0].history.push(null),
    r => r.seats[1].token = r.seats[0].token,
    r => r.seats[0].name = "<牌桌>",
    r => r.game.players[0].bot = true,
    r => r.game.players[1] = null
  ]) {
    const saved = host.exportSave();
    damage(saved.room);
    assert.throws(() => roomRuntime({saved}), /存档/);
  }
  const core = {...fixture, view(state, seat) {
    if (seat === 1) throw Error("无法还原访客手牌");
    return fixture.view(state, seat);
  }};
  assert.throws(() => roomRuntime({core, saved: host.exportSave()}), /存档/);
});

test("仅允许大厅创建空桌，禁止单机快照、导入、旧邀请操作和隐藏字段", () => {
  const host = roomRuntime();
  const snapshot = board.create({players: [0, 1].map(i => ({
    ...profile(i), color: i, bot: i > 0, difficulty: "normal"
  })), seed: 132});
  const previous = host.handle(create(2, false), local);
  host.handle({op: "close", token: previous.token}, local);
  const before = host.exportSave();
  for (const ctx of [local, remote]) {
    for (const req of [
      {...create(2), snapshot}, {...create(2), invites: []}, {...create(2), snapshot, invites: [1]},
      {...create(2), invite: null}, {op: "import", state: snapshot}, {op: "snapshot"},
      {op: "resume", snapshot}, {op: "invite", seat: 1, open: true}, {op: "share"}
    ]) {
      assert.equal(host.handle(req, ctx).code, "FORBIDDEN", req.op);
      assert.deepEqual(host.exportSave(), before);
    }
  }
  for (const field of ["game", "state", "save", "players", "seats"]) {
    assert.equal(host.handle({...create(2), [field]: snapshot}, local).code, "BAD_REQUEST");
    assert.deepEqual(host.exportSave(), before);
  }
  assert.equal(host.handle({op: "hello"}, local).save.canReconnect, false);
  assert.equal(host.handle({op: "resume", open: true}, local).code, "PHASE");
  const table = host.handle({op: "resume"}, local);
  assert.equal(table.room.phase, "lobby");
  assert.equal(host.handle({op: "lan", token: table.token, open: true}, local).room.open, true);
  assert.equal(host.advertise().id, previous.room.id);
});

test("旧联机存档保留已入座者的托管凭据与手牌，旧邀请及入座请求不能重放", () => {
  const first = roomRuntime();
  const initial = {...create(3), levels: ["open", "hard"], id: random()};
  const owner = first.handle(initial, local);
  const oldSlot = {op: "seat", token: owner.token, id: random(), seat: 1, level: "open"};
  const oldLan = {op: "lan", token: owner.token, id: random(), open: true};
  assert.equal(first.handle(oldSlot, local).ok, true);
  assert.equal(first.handle(oldLan, local).ok, true);
  const join = {op: "join", id: random(), profile: profile(1)};
  const guest = first.handle(join, remote);
  assert.equal(first.handle(join, remote).token, guest.token);
  first.handle({op: "ready", ready: true, token: guest.token}, remote);
  const start = first.handle({op: "start", token: owner.token}, local);
  assert.equal(start.room.open, true);
  assert.equal(start.room.free, 0);
  assert.equal(first.advertise(), null);
  assert.equal(first.handle(initial, local).code, "BUSY");
  assert.equal(first.handle(join, remote).code, "PHASE");
  assert.equal(first.handle({op: "leave", token: guest.token}, remote).ok, true);
  const old = first.exportSave();
  old.room.seats[0].ticket = initial.id;
  old.room.seats[1].ticket = join.id;
  old.room.seats[2].invitable = true;
  const host = roomRuntime({saved: old});
  const saved = host.handle({op: "hello"}, local).save;
  assert.equal(saved.free, 0);
  assert.equal(saved.canReconnect, true);
  const restored = host.handle({op: "resume", roomId: saved.id, open: true}, local);
  assert.equal(restored.token, owner.token);
  assert.equal(restored.room.seats[1].reserved, true);
  assert.deepEqual(restored.links, []);
  assert.equal(host.advertise(), null);
  assert.equal(host.handle({op: "hello"}, remote).save, null);
  assert.ok(host.exportSave().room.seats.every(p => !p.ticket && !("invitable" in p)));
  assert.ok(restored.room.seats.every(p => !("invitable" in p)));
  const before = host.exportSave();
  for (const req of [join, {...join, id: random()}, {...join, token: guest.token}])
    assert.equal(host.handle(req, remote).code, "PHASE");
  for (const replay of [oldSlot, oldLan]) assert.equal(host.handle(replay, local).code, "PHASE");
  for (const open of [false, true]) {
    assert.equal(host.handle({op: "invite", token: owner.token, seat: 2, open}, local).code, "FORBIDDEN");
    assert.equal(host.handle({op: "lan", token: owner.token, open}, local).code, "PHASE");
  }
  assert.equal(host.handle({op: "seat", token: owner.token, seat: 2, level: "open"}, local).ok, false);
  assert.deepEqual(host.exportSave(), before);
  const reclaimed = host.handle({op: "reclaim", token: guest.token}, remote);
  assert.equal(reclaimed.room.seats[1].kind, "guest");
  assert.deepEqual(reclaimed.game.hand, ["私有手牌-1"]);
  assert.equal(reclaimed.room.seats[2].kind, "bot");
});

test("仅有房主和电脑的联机桌在开局时撤回入口，挂起后不可恢复联网", async t => {
  const {server} = await tempHost(t);
  const room = await api(server.url, {...create(2), levels: ["normal"]});
  const address = room.links[0];
  const started = await api(server.url, {op: "start", token: room.token});
  assert.equal(started.room.open, false);
  assert.deepEqual(started.links, []);
  await assert.rejects(api(address, {op: "hello"}));
  const paused = await api(server.url, {op: "close", token: room.token});
  assert.equal(paused.save.canReconnect, false);
  assert.equal((await api(server.url, {op: "resume", open: true})).code, "PHASE");
  assert.equal((await api(server.url, {op: "resume"})).room.open, false);
});

test("原玩家重连入口绑定失败时保留挂起档，可释放端口后重试", async t => {
  const {server} = await tempHost(t);
  const room = await api(server.url, create(2));
  const address = room.links[0];
  const guest = await api(address, {op: "join", profile: profile(1)});
  await api(address, {op: "ready", token: guest.token, ready: true});
  await api(server.url, {op: "start", token: room.token});
  const paused = await api(server.url, {op: "close", token: room.token});
  const restore = {op: "resume", id: random(), roomId: room.room.id, open: true};
  const occupied = net.createServer();
  await new Promise((resolve, reject) => {
    occupied.once("error", reject);
    occupied.listen({host: "127.0.0.2", port: server.port, exclusive: true}, resolve);
  });
  try {
    assert.equal((await api(server.url, restore)).code, "NO_LAN");
    const hello = await api(server.url, {op: "hello"});
    assert.equal(hello.room, null);
    assert.deepEqual(hello.save, paused.save);
  } finally { await new Promise(resolve => occupied.close(resolve)); }
  const reopened = await api(server.url, restore);
  assert.equal(reopened.room.open, true);
  assert.deepEqual(reopened.links, []);
  assert.equal((await api(address, {op: "poll", token: guest.token})).me, 1);
});

test("第二个进程不能覆盖同一存档，文件损坏时使用上一份且保留原件", async t => {
  const {server, dataDir, config} = await tempHost(t);
  await assert.rejects(start(config), /占用/);
  const owner = await api(server.url, {...create(2, false), levels: ["easy"]});
  const game = await api(server.url, {op: "start", token: owner.token});
  assert.equal((await api(server.url, play(game))).game.coins, 2);
  await server.close();
  fs.writeFileSync(path.join(dataDir, "room.json"), "模拟损坏");
  const repair = await start(config);
  try {
    const restored = await api(repair.url, {op: "resume"});
    assert.match(restored.warning, /自动存档/);
    assert.equal(restored.game.coins, 0);
    assert.ok(fs.readdirSync(dataDir).some(file => file.startsWith("room.json.unreadable-")));
  } finally { await repair.close(); }
});

test("用户路径不可写时保留便携存档，恢复访问后按已有数据选择，不越过存档锁", async t => {
  const root = tempDir(t);
  const primary = path.join(root, "user", "host");
  const portable = path.join(root, "package", "userdata", "host");
  const blocked = path.join(root, "file-instead-of-directory");
  fs.writeFileSync(path.join(root, "web-files.json"), '["index.html"]');
  fs.writeFileSync(path.join(root, "index.html"), "启动自检");
  fs.writeFileSync(blocked, "不可作为文件夹");
  const options = {port: 0, loopbackLAN: true, rememberPort: true, root, core: fixture,
    dataDir: primary, fallbackDataDir: portable};
  const initial = await start({...options, dataDir: blocked});
  let old, preferred;
  try {
    assert.equal(initial.portable, true);
    preferred = initial.port;
    old = await api(initial.url, create(2, false));
    assert.match(old.warning, /userdata/);
    assert.equal(fs.readFileSync(path.join(portable, "port.txt"), "utf8"), String(preferred));
    await assert.rejects(start(options), /占用/);
    assert.equal(fs.existsSync(primary), false);
  } finally { await initial.close(); }
  const previous = fs.readFileSync(path.join(portable, "room.json"), "utf8");
  const retained = await start(options);
  try {
    assert.equal(retained.portable, true);
    assert.equal(retained.port, preferred);
    assert.equal((await api(retained.url, {op: "hello"})).save.id, old.room.id);
  } finally { await retained.close(); }

  // An existing system save and the portable profile must remain independent.
  const normal = await start({...options, fallbackDataDir: null});
  let system;
  try {
    assert.equal(normal.portable, false);
    system = await api(normal.url, create(3, false));
    assert.equal(system.warning, undefined);
    await assert.rejects(start(options), /占用/);
  } finally { await normal.close(); }
  const both = await start(options);
  try {
    assert.equal(both.portable, false);
    assert.equal((await api(both.url, {op: "hello"})).save.id, system.room.id);
    assert.equal(fs.readFileSync(path.join(portable, "room.json"), "utf8"), previous);
  } finally { await both.close(); }
  await assert.rejects(start({...options, dataDir: blocked, fallbackDataDir: path.join(root, "index.html")}),
    /无法写入/);
  assert.equal(fs.readFileSync(blocked, "utf8"), "不可作为文件夹");
});

test("UDP 发现使用发送方的内网地址并限制公开字段", async () => {
  const allowed = discovery.privateIP;
  for (const ip of ["10.0.0.1", "192.168.1.1", "172.16.0.1", "172.31.5.6", "169.254.3.1"])
    assert.equal(allowed(ip), true);
  for (const ip of ["127.0.0.1", "192.169.1.1", "172.32.0.1", "0.0.0.0", "203.0.113.2"])
    assert.equal(allowed(ip), false);
  assert.equal(discovery.broadcastAddress("192.168.100.75", "255.255.255.192"), "192.168.100.127");
  assert.equal(discovery.broadcastAddress("10.31.12.87", "255.255.252.0"), "10.31.15.255");
  const active = roomRuntime();
  const lobby = active.handle(create(2), local);
  const bytes = Buffer.from(JSON.stringify({...active.advertise(), type: "FRONTIER_ROOM_1",
    port: 37682, url: "http://example.invalid", token: "不可见"}));
  assert.equal(discovery.parseRoom(bytes, "203.0.113.2"), null);
  const summary = discovery.parseRoom(bytes, "192.168.0.20");
  assert.equal(summary.url, "http://192.168.0.20:37682/");
  assert.equal(summary.token, undefined);
  // Use an ephemeral loopback socket. Tests never announce a room on the LAN.
  const allow = ip => ip === "127.0.0.1";
  const server = await discovery.advertise(() => active.advertise(), 37682,
    {allow, bindAddress: "127.0.0.1", port: 0});
  try {
    assert.ok(server.port > 0);
    const rooms = await discovery.discover({allow, port: server.port, wait: 400,
      adapters: [{address: "127.0.0.1", broadcast: "127.0.0.1"}]});
    assert.equal(rooms.length, 1);
    assert.equal(rooms[0].url, "http://127.0.0.1:37682/");
    assert.equal(rooms[0].name, "沙丘对局");
    assert.equal(rooms[0].release, "0.1.6");
    assert.equal(rooms[0].code, lobby.room.code);
    assert.equal(rooms[0].gameNo, 1);
    const member = active.handle({op: "join", profile: profile(1)}, remote);
    active.handle({op: "ready", token: member.token, ready: true}, remote);
    const started = active.handle({op: "start", token: lobby.token}, local);
    assert.equal(started.room.open, true);
    const playing = await discovery.discover({allow, port: server.port, wait: 180,
      adapters: [{address: "127.0.0.1", broadcast: "127.0.0.1"}]});
    assert.deepEqual(playing, []);
  } finally { server.close(); }
});

test("发现可显示其他版本或无版本的旧房间，拒绝未经校验的代码与隐私字段",()=>{
  const addr = "192.168.1.33";
  const before = {id:"bbbbaaaaeeee5555",type:"FRONTIER_ROOM_1",name:"流沙营地",version:1,
    phase:"lobby",port:37682,size:4,free:3,profile:{title:"title-SECRET"},url:"http://invalid.invalid/"};
  const packet = values => discovery.parseRoom(Buffer.from(JSON.stringify({...before,...values})),addr);
  assert.equal(packet({}).release,undefined);
  assert.equal(packet({}).code,undefined);
  assert.equal(packet({release:"0.1.5"}).release,"0.1.5");
  const hostile=packet({gameNo:-1,code:"3 0001",release:"<img>",seats:[{name:"SECRET"}]});
  for(const key of ["gameNo","code","release","seats","profile"]) assert.equal(hostile[key],undefined);
  assert.equal(hostile.url,"http://192.168.1.33:37682/");
  assert.equal(packet({code:"012345"}).code,"012345");
});

test("原桌再来 · 恢复公开广播、重新确认、释放离席者，重试不会覆盖新玩家",async t=>{
  const ip="127.0.0.2";
  const ads=[];
  t.mock.method(discovery,"interfaces",()=>[{address:ip}]);
  t.mock.method(discovery,"privateIP",ip=>ip.startsWith("127."));
  t.mock.method(discovery,"advertise",async getSummary=>{
    const ad={ended:false,getSummary,close(){this.ended=true;}};
    ads.push(ad);
    return ad;
  });
  const core={...fixture,act(s,i,a){
    return {...fixture.act(s,i,a),phase:"end",results:s.players.map((_,seat)=>({
      seat,total:100-seat,rank:seat+1,won:!seat
    }))};
  }};
  const {server,dataDir}=await tempHost(t,{loopbackLAN:false,core});
  const owner=await api(server.url,create(3));
  const host = request=>api(server.url,{token:owner.token,...request});
  const address=owner.links[0];
  const alice=await api(address,{op:"join",profile:profile(1)});
  const bob=await api(address,{op:"join",profile:profile(2)});
  const asAlice = request=>api(address,{token:alice.token,...request});
  const oldReady={op:"ready",ready:true,id:random()};
  await asAlice(oldReady);
  await api(address,{op:"ready",token:bob.token,ready:true});
  const started=await host({op:"start"});
  assert.equal(ads.length,1);
  assert.equal(ads[0].ended,true);
  const finish=await host(play(started));
  assert.equal(finish.room.phase,"end");
  assert.equal(finish.save,null);
  for(const name of ["room.json","room.previous.json"]) assert.equal(fs.existsSync(path.join(dataDir,name)),false);
  assert.ok((await api(address,{op:"leave",token:bob.token})).ok);
  const change={op:"rematch",id:random()};
  assert.equal((await host({...change,ready:true})).code,"BAD_REQUEST");
  assert.equal((await asAlice(change)).code,"FORBIDDEN");
  const lobby=await host(change);
  assert.equal(ads.length,2);
  assert.equal(ads[1].getSummary().code,owner.room.code);
  assert.equal(ads[1].getSummary().free,1);
  assert.deepEqual(lobby.room.seats.map(s=>s.kind),["host","guest","open"]);
  assert.equal((await api(address,{op:"poll",token:bob.token})).code,"AUTH");
  const next=await api(address,{op:"join",profile:profile(2)});
  assert.equal(next.previousResult,undefined);
  assert.equal(next.me,2);
  assert.deepEqual((await asAlice({op:"poll"})).previousResult,{
    gameNo:1,total:99,rank:2,won:false,enterprise:false,infected:false
  });
  assert.equal((await asAlice(oldReady)).code,"STALE");
  assert.equal((await host({op:"start"})).code,"STALE");
  const planRev=lobby.room.planRev;
  assert.equal((await asAlice({op:"start",planRev})).code,"FORBIDDEN");
  await asAlice({op:"ready",ready:true,planRev});
  assert.equal((await host({op:"start",planRev})).code,"NOT_READY");
  const retry=await host(change);
  assert.equal(retry.room.seats[1].ready,true);
  assert.equal(retry.room.seats[2].kind,"guest");
  assert.equal(retry.room.gameNo,2);
  const disband=await host({op:"disband"});
  assert.equal(disband.room,null);
  assert.equal(disband.save,null);
  assert.equal(ads[1].ended,true);
  await assert.rejects(api(address,{op:"hello"}));
});

test("散桌清理失败时保留主机、联机访问与主存档，修复后安全重试",async t=>{
  const errors=[];
  const {server,dataDir}=await tempHost(t,{onError:e=>errors.push(e)});
  const owner=await api(server.url,create(2));
  const req={op:"disband",roomId:owner.room.id,token:owner.token};
  const backup=path.join(dataDir,"room.previous.json");
  fs.mkdirSync(backup);
  assert.equal((await api(server.url,req)).code,"SAVE");
  assert.equal(errors.length,1);
  assert.equal((await api(owner.links[0],{op:"hello"})).room.id,owner.room.id);
  assert.ok(fs.existsSync(path.join(dataDir,"room.json")));
  fs.rmdirSync(backup);
  assert.equal((await api(server.url,req)).save,null);
  assert.equal(fs.existsSync(path.join(dataDir,"room.json")),false);
  assert.equal((await api(server.url,{op:"resume"})).code,"NO_SAVE");
});
