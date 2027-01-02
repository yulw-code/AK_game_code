"use strict";

// Exercise the actual line protocol in a disposable, packaged-style tree. No
// browser or desktop application is launched. Only --smoke opens any room.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const net = require("node:net");
const http = require("node:http");
const dgram = require("node:dgram");
const readline = require("node:readline");
const {spawn} = require("node:child_process");
const {start, DEFAULT_PORT} = require("../host/server.cjs");
const discovery = require("../host/discovery.cjs");

const hostAddress = "127.0.0.1";
const guestAddress = "127.0.0.2";
const hello = {op: "hello"};
const create = {op: "create", size: 2, name: "游城小桌", open: false,
  profile: {name: "红叶🌿", avatar: 4, color: 2}};

async function deadline(action) {
  let timer;
  try {
    return await Promise.race([action, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("本地管道未在规定时间内响应")), 8000);
    })]);
  } finally { clearTimeout(timer); }
}

function fixture(t) {
  const temp = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temp, "frontier-ipc-"));
  const game = path.join(root, "game");
  const dataDir = path.join(root, "profile");
  const fallbackDataDir = path.join(root, "temporary-fallback");
  const active = new Set();
  t.after(async () => {
    for (const child of active) {
      if (child.exitCode === null) child.kill();
      await deadline(child.exited);
    }
    const actual = fs.realpathSync(root);
    assert.equal(path.dirname(actual), temp);
    assert.match(path.basename(actual), /^frontier-ipc-[a-zA-Z0-9]{6}$/);
    fs.rmSync(actual, {recursive: true, force: true, maxRetries: 3});
  });
  fs.mkdirSync(path.join(game, "core"), {recursive: true});
  fs.mkdirSync(path.join(root, "host"));
  for (const name of ["server.cjs", "storage.cjs", "discovery.cjs", "session.js"])
    fs.copyFileSync(path.join(__dirname, "..", "host", name), path.join(root, "host", name));
  for (const name of ["data.js", "engine.js"])
    fs.copyFileSync(path.join(__dirname, "..", "core", name), path.join(game, "core", name));
  fs.copyFileSync(path.join(__dirname, "..", "windows", "desktop.cjs"), path.join(root, "desktop.cjs"));
  fs.writeFileSync(path.join(game, "index.html"), "回环测试入口");
  fs.writeFileSync(path.join(game, "web-files.json"), '["index.html"]');

  async function run(port, flags = ["--ipc", "--smoke"]) {
    const child = spawn(process.execPath, [path.join(root, "desktop.cjs"), ...flags], {
      cwd: root, windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
      env: {...process.env, FRONTIER_HOST_PORT: String(port), FRONTIER_HOST_DATA: dataDir,
        FRONTIER_FALLBACK_DATA: fallbackDataDir}
    });
    active.add(child);
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", data => { stderr += data; });
    child.stdin.on("error", () => {}); // A failed child is reported with stderr below.
    child.exited = new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", code => { active.delete(child); resolve(code); });
    });
    const lines = readline.createInterface({input: child.stdout, crlfDelay: Infinity})[Symbol.asyncIterator]();
    const line = async () => {
      const row = await deadline(lines.next());
      assert.equal(row.done, false, stderr || "子进程未输出预期行");
      return row.value;
    };
    const banner = await line();
    const ready = /^READY (\d+) ([01]) (\d+)$/.exec(banner);
    assert.ok(ready, banner);
    let sequence = 0;
    function write(value) { child.stdin.write(value); }
    async function read(id) {
      const packet = JSON.parse(await line());
      assert.deepEqual(Object.keys(packet).sort(), ["id", "result"]);
      assert.equal(packet.id, id);
      assert.equal(typeof packet.result.ok, "boolean");
      return packet.result;
    }
    async function request(body) {
      const id = ++sequence;
      write(JSON.stringify({id, body}) + "\n");
      return read(id);
    }
    async function exited() {
      assert.equal(await deadline(child.exited), 0, stderr);
      const extra = await deadline(lines.next());
      assert.equal(extra.done, true, "回应后多出控制行 " + extra.value);
      assert.equal(stderr, "");
    }
    return {port: +ready[1], portable: +ready[2], original: +ready[3], request, line, write, read,
      exited, disconnect: partial => child.stdin.end(partial)};
  }
  return {root: game, dataDir, fallbackDataDir, run};
}

async function bind(address, port = 0) {
  const socket = net.createServer();
  await new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.listen({host: address, port, exclusive: true}, resolve);
  });
  return {port: socket.address().port, close: () => new Promise(resolve => socket.close(resolve))};
}
async function assertFree(address, port) {
  const probe = await bind(address, port);
  await probe.close();
}
async function remote(port, body) {
  const base = "http://" + guestAddress + ":" + port;
  const response = await fetch(base + "/api", {method: "POST", signal: AbortSignal.timeout(3000),
    headers: {"Content-Type": "application/json", Origin: base, Connection: "close"}, body: JSON.stringify({release:"0.1.6",...body})});
  assert.equal(response.status, 200);
  return response.json();
}

test("本地 IPC 启动、未开放房间、纯电脑对手和退出均不创建 TCP 或 UDP 套接字", async t => {
  const {root, dataDir} = fixture(t);
  const rejectSocket = () => { throw new Error("测试期间禁止打开网络套接字"); };
  const httpSpy = t.mock.method(http, "createServer", rejectSocket);
  const tcpSpy = t.mock.method(net.Server.prototype, "listen", rejectSocket);
  const udpSpy = t.mock.method(dgram, "createSocket", rejectSocket);
  const scanSpy = t.mock.method(discovery, "discover", async () => []);
  const host = await start({ipc: true, port: 0, root, dataDir, rememberPort: true});
  try {
    assert.equal(host.url, null);
    assert.equal(host.port, DEFAULT_PORT);
    assert.equal((await host.request(hello)).platform, "windows");
    const owner = await host.request({...create, levels: ["normal"]});
    assert.equal(owner.room.open, false);
    const room = await host.request({op: "start", token: owner.token});
    assert.equal(room.room.phase, "playing");
    assert.equal((await host.request({op: "poll", token: owner.token})).game.seat, 0);
    assert.equal(scanSpy.mock.callCount(), 0);
    assert.deepEqual(await host.request({op: "discover"}), {ok: true, rooms: []});
    assert.equal(scanSpy.mock.callCount(), 1);
    assert.equal((await host.request({op: "shutdown", token: owner.token})).ok, true);
    assert.equal((await host.request({op: "discover"})).code, "CLOSED");
    assert.equal(scanSpy.mock.callCount(), 1);
    assert.equal(fs.existsSync(path.join(dataDir, "port.txt")), false);
  } finally { await host.close(); }
  for (const spy of [httpSpy, tcpSpy, udpSpy]) assert.equal(spy.mock.callCount(), 0);
});

test("真实回环 UDP 仅在主动搜索时短暂使用，房主关闭联机或开局即停止广播", async t => {
  const {root, dataDir} = fixture(t);
  const local = await bind(hostAddress);
  t.after(local.close);
  const allowed = address => [hostAddress, guestAddress].includes(address);
  const config = {bindAddress: hostAddress, allow: allowed, port: 0};
  const {advertise, discover} = discovery;
  // The neighbouring test room uses an ephemeral port on 127.0.0.1. Force
  // every HTTP and UDP operation in the host to stay on loopback too.
  const peer = await advertise(() => ({id: "abcd1234abcd1234", name: "回环测试桌",
    phase: "lobby", open: true, size: 2, free: 1, version: 1, rev: 1}), local.port, config);
  t.after(peer.close);
  assert.ok(peer.port > 0);
  t.mock.method(discovery, "interfaces", () => [{address: guestAddress}]);
  t.mock.method(discovery, "privateIP", allowed);
  t.mock.method(discovery, "advertise", (summary, port) => advertise(summary, port, config));
  t.mock.method(discovery, "discover", opts => discover({...opts, port: peer.port, wait: 300,
    allow: allowed, adapters: [{address: hostAddress, broadcast: hostAddress}]}));
  const active = new Set();
  const createSocket = dgram.createSocket;
  const sockets = t.mock.method(dgram, "createSocket", (...args) => {
    const socket = createSocket(...args);
    active.add(socket);
    socket.once("close", () => active.delete(socket));
    return socket;
  });
  const host = await start({ipc: true, root, dataDir, port: local.port});
  const assertIdle = async () => {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(active.size, 0);
  };
  try {
    const owner = await host.request(create);
    const token = owner.token;
    assert.equal(sockets.mock.callCount(), 0);
    const found = await host.request({op: "discover"});
    assert.deepEqual(found.rooms.map(r => r.name), ["回环测试桌"]);
    assert.equal(sockets.mock.callCount(), 1);
    await assertIdle();
    const toggle = open => host.request({op: "lan", open, token});
    assert.equal((await toggle(true)).room.open, true);
    assert.equal(active.size, 1);
    assert.equal((await toggle(false)).room.open, false);
    await assertIdle();
    await assertFree(guestAddress, local.port);
    await toggle(true);
    assert.equal(active.size, 1);
    const guest = await remote(local.port, {op: "join", profile: {name: "本局访客"}});
    assert.equal((await remote(local.port, {op: "ready", token: guest.token, ready: true})).ok, true);
    assert.equal((await host.request({op: "start", token})).room.open, true);
    await assertIdle();
    assert.equal((await remote(local.port, {op: "poll", token: guest.token})).game.seat, 1);
    await host.request({op: "close", token});
    await assertFree(guestAddress, local.port);
    await host.request({op: "resume", open: true});
    assert.equal((await remote(local.port, {op: "poll", token: guest.token})).game.seat, 1);
    await assertIdle();
  } finally { await host.close(); }
  await assertIdle();
  await assertFree(guestAddress, local.port);
});

test("桌面管道不预占端口，按行读取 UTF-8，限制无效和超大请求，回应后结束", async t => {
  const {run, dataDir} = fixture(t);
  const held = await bind(hostAddress);
  t.after(held.close);
  const app = await run(held.port, ["--ipc"]);
  assert.equal(app.port, held.port);
  assert.equal(app.original, 0);
  assert.equal(app.portable, 0);
  assert.equal((await app.request({...hello, local: false})).local, true);
  assert.equal((await app.request({op: "snapshot"})).code, "FORBIDDEN");
  const first = Buffer.from("\ufeff" + JSON.stringify({id: 40, body: create}) + "\r\n");
  const split = first.indexOf(Buffer.from("🌿")) + 1;
  app.write(first.subarray(0, split));
  app.write(Buffer.concat([first.subarray(split), Buffer.from('{"id":41,"body":{"op":"hello"}}\n')]));
  const owner = await app.read(40);
  assert.equal(owner.room.seats[0].name, create.profile.name);
  assert.equal((await app.read(41)).room.id, owner.room.id);
  for (const line of ["{", "null", "[]", '{"id":-2}', '{"id":1.1}', '{"id":9007199254740992}', "x".repeat(70000)]) {
    app.write(line + "\n");
    assert.equal((await app.read(0)).code, "BAD_REQUEST");
  }
  for (const body of [null, false, [], undefined, {...hello, blob: "游".repeat(5600)}])
    assert.equal((await app.request(body)).code, "BAD_REQUEST");
  assert.equal((await app.request({op: "shutdown"})).code, "AUTH");
  assert.equal((await app.request(hello)).room.id, owner.room.id);
  assert.equal((await app.request({op: "shutdown", token: owner.token})).ok, true);
  await app.exited();
  assert.equal(fs.existsSync(path.join(dataDir, "port.txt")), false);
  assert.equal(fs.existsSync(path.join(dataDir, "room.lock")), false);
});

test("仅在明确开放后监听，端口冲突回滚，开局保留原玩家，挂起与断管均释放", async t => {
  const {run, dataDir} = fixture(t);
  const local = await bind(hostAddress);
  t.after(local.close);
  const port = local.port;
  const app = await run(port);
  assert.equal(app.port, port);
  assert.deepEqual(await app.request({op: "discover"}), {ok: true, rooms: []});
  const owner = await app.request(create);
  const token = owner.token;
  const open = {op: "lan", token, open: true, id: "open-command-1"};
  const taken = await bind(guestAddress, port);
  try {
    assert.equal((await app.request(open)).code, "NO_LAN");
    assert.equal((await app.request(hello)).room.rev, owner.room.rev);
    assert.equal(fs.existsSync(path.join(dataDir, "port.txt")), false);
  } finally { await taken.close(); }
  const address = "http://" + guestAddress + ":" + port + "/";
  assert.deepEqual((await app.request(open)).links, [address]);
  assert.equal(fs.readFileSync(path.join(dataDir, "port.txt"), "utf8"), String(port));
  assert.equal(await (await fetch(address, {headers: {Connection: "close"}})).text(), "回环测试入口");
  assert.equal((await app.request({op: "lan", token, open: false})).room.open, false);
  await assertFree(guestAddress, port);
  assert.equal((await app.request({...open, id: "open-command-2"})).room.open, true);
  assert.equal((await remote(port, {op: "shutdown", local: true, token})).code, "FORBIDDEN");
  const guest = await remote(port, {op: "join", profile: {name: "玩家二", color: 3}});
  assert.equal(guest.me, 1);
  await remote(port, {op: "ready", token: guest.token, ready: true});
  const started = await app.request({op: "start", token});
  assert.equal(started.room.open, true);
  assert.deepEqual(started.links, []);
  const poll = {op: "poll", token: guest.token};
  const initial = await remote(port, poll);
  assert.equal(initial.game.seat, 1);
  assert.equal((await remote(port, {op: "join", profile: {name: "中途加入"}})).code, "PHASE");
  const paused = await app.request({op: "close", token});
  assert.equal(paused.save.canReconnect, true);
  await assertFree(guestAddress, port);
  const resume = {op: "resume", roomId: owner.room.id, open: true};
  assert.equal((await app.request(resume)).room.open, true);
  assert.deepEqual((await remote(port, poll)).game, initial.game);
  app.disconnect('{"id":100,"body":{"op":"close","token":"' + token);
  await app.exited();
  await assertFree(guestAddress, port);
  const restored = await run(port === 65000 ? 65001 : 65000);
  assert.equal(restored.port, port);
  assert.equal(restored.original, port);
  const status = await restored.request(hello);
  assert.equal(status.room, null);
  assert.equal(status.save.open, false);
  assert.equal(status.save.canReconnect, true);
  await assertFree(guestAddress, port);
  assert.equal((await restored.request(resume)).token, token);
  assert.deepEqual((await remote(port, poll)).game, initial.game);
  assert.equal((await restored.request({op: "shutdown", token})).ok, true);
  await restored.exited();
  await assertFree(guestAddress, port);
  assert.equal(fs.existsSync(path.join(dataDir, "room.lock")), false);
});

test("IPC 启动时支持便携目录，初次明确开放即监听，断管不执行末尾不完整请求", async t => {
  const {run, dataDir, fallbackDataDir} = fixture(t);
  fs.writeFileSync(dataDir, "阻止把文件当作目录使用");
  const local = await bind(hostAddress);
  t.after(local.close);
  const app = await run(local.port);
  assert.equal(app.portable, 1);
  assert.ok((await app.request(hello)).warning);
  await assertFree(guestAddress, local.port);
  const owner = await app.request({...create, open: true});
  assert.equal(owner.room.open, true);
  assert.equal((await remote(local.port, hello)).room.id, owner.room.id);
  const incomplete = JSON.stringify({id: 11, body: {op: "seat", token: owner.token, seat: 1, level: "hard"}});
  app.disconnect(incomplete); // Deliberately omit the line terminator.
  await app.exited();
  await assertFree(guestAddress, local.port);
  const room = JSON.parse(fs.readFileSync(path.join(fallbackDataDir, "room.json"), "utf8")).room;
  assert.equal(room.seats[1].kind, "open");
  assert.equal(fs.existsSync(path.join(fallbackDataDir, "room.lock")), false);
});

test("旧版 --smoke 仍按原协议提供回环 HTTP 和窗口就绪信号", async t => {
  const {run} = fixture(t);
  const old = await run(0, ["--smoke"]);
  assert.ok(old.port > 0);
  const base = "http://" + hostAddress + ":" + old.port + "/";
  const id = "0".repeat(32);
  const response = await fetch(base + "api", {method: "POST", headers: {
    "Content-Type": "application/json", Origin: new URL(base).origin, Referer: base + "?fw=" + id
  }, body: JSON.stringify(hello)});
  assert.equal((await response.json()).platform, "windows");
  assert.equal(await old.line(), "UI_READY " + id);
  old.write("STOP\n");
  assert.equal(await old.line(), "STOPPING");
  await old.exited();
  await assertFree(hostAddress, old.port);
});
