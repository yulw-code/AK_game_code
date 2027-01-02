"use strict";

// Full-game protocol tests. Local loopback clients exercise the actual Windows
// HTTP server. A clean JavaScript VM loads the same four files as the Android
// rules WebView to check bridge behavior without claiming a real device test.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const vm = require("node:vm");
const core = require("../core/engine.js");
const {start} = require("../host/server.cjs");
const ticket = () => crypto.randomBytes(16).toString("hex");
const copy = data => JSON.parse(JSON.stringify(data));
const profile = i => ({name: "拓荒者" + (i + 1), avatar: i, color: i});
const seed = 731908;

async function pc(t) {
  const parent = fs.realpathSync(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(parent, "frontier-real-"));
  const dataDir = path.join(dir, "private");
  // Deliberately use a tiny white-listed page: rules tests can run during a UI rebuild.
  fs.writeFileSync(path.join(dir, "web-files.json"), JSON.stringify(["index.html"]));
  fs.writeFileSync(path.join(dir, "index.html"), "<html lang=zh-CN>测试</html>");
  const config = {root: dir, port: 0, dataDir, loopbackLAN: true,
    core: {...core, create: opts => core.create({...opts, seed})}};
  let server = await start(config);
  t.after(async () => {
    await server.close();
    const real = fs.realpathSync(dir);
    assert.equal(path.dirname(real), parent);
    assert.match(path.basename(real), /^frontier-real-[A-Za-z0-9]{6}$/);
    fs.rmSync(real, {recursive: true, force: true, maxRetries: 3});
  });
  return {
    async call(i, body) {
      const base = i === 0 ? server.url : "http://127.0.0.2:" + server.port + "/";
      const result = await fetch(base + "api", {
        method: "POST", headers: {origin: new URL(base).origin, "content-type": "application/json"},
        body: JSON.stringify({release:"0.1.6",...body}), signal: AbortSignal.timeout(8000)
      });
      assert.equal(result.status, 200);
      return result.json();
    },
    save: () => fs.existsSync(path.join(dataDir,"room.json"))
      ? JSON.parse(fs.readFileSync(path.join(dataDir, "room.json"), "utf8")) : null,
    async restart() {
      await server.close();
      server = await start(config);
    }
  };
}

function androidScript() {
const scripts = ["core/data.js", "core/companies.js", "core/operators.js", "core/enterprise-cards.js", "core/infected.js", "core/engine.js", "host/session.js", "android/engine.js"];
  let sandbox, saved = null;
  function restart() {
    sandbox = vm.createContext({});
    for (const file of scripts) {
      const source = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
      vm.runInContext(source, sandbox, {filename: file});
    }
    const initialized = sandbox.frontierServe({mode: "init", saved});
    assert.equal(initialized.ready, true);
    assert.equal(initialized.invalidSave, undefined);
  }
  restart();
  return {
    async call(i, body) {
      const data = sandbox.frontierServe({mode: "request", local: i === 0, request: copy({release:"0.1.6",...body}),
        links: ["http://192.168.0.9:37682/"], tokens: [ticket(), ticket()], seed});
      if (data.changed) saved = copy(data.save);
      if (data.advert) assert.doesNotMatch(JSON.stringify(data.advert), /token|seats|hand/);
      return copy(data.response);
    },
    save: () => copy(saved),
    restart
  };
}

async function playGame(t, transport, size, humanCount, enterprise=false) {
  const {call, save} = transport;
  const levels = Array.from({length: size - 1}, (_, n) =>
    n + 1 < humanCount ? "open" : n % 2 ? "hard" : "normal");
  const initial = await call(0, {op: "create", profile: profile(0), name: "混合桌", size, levels, open: true,enterprise});
  assert.equal(initial.ok, true, initial.error);
  assert.equal(!!initial.room.enterprise,enterprise);
  const tokens = [initial.token];
  for (let seat = 1; seat < humanCount; seat++) {
    const guest = await call(seat, {op: "join", roomId: initial.room.id, profile: profile(seat), id: ticket()});
    assert.equal(guest.me, seat);
    tokens.push(guest.token);
    const ready = await call(seat, {op: "ready", ready: true, token: guest.token});
    assert.equal(ready.ok, true, ready.error);
  }
  const owner = tokens[0];
  const started = await call(0, {op: "start", token: owner});
  assert.equal(started.game.phase, enterprise?"company":"start");
  if(enterprise){
    const observer=await call(1,{op:"poll",token:tokens[1]});
    assert.equal(observer.game.draft,null);
    assert.deepEqual(observer.game.enterprise.companies,[]);
    assert.equal(observer.game.options.length,0);
    assert.equal(started.game.draft.required,size===2?2:1);
  }
  assert.equal(started.room.free, 0);
  assert.deepEqual(started.links, []);
  assert.equal((await call(1, {op: "join", profile: profile(1), id: ticket()})).code, "PHASE");
  assert.equal((await call(0, {op: "invite", token: owner, seat: 1, open: true})).code, "FORBIDDEN");
  assert.equal(started.game.redFrom, {2: 6, 3: 5, 4: 4}[size]);
  const poll = i => call(i, {op: "poll", token: tokens[i]});
  const phases = new Set();
  const rounds = new Set();
  let commands = 0, parallel = 0, restored = false, duplicates = 0;
  let draftRounds=0;
  for (;;) {
    const {room} = save();
    const g = room.game;
    rounds.add(g.round);
    phases.add(g.phase);
    if (g.phase === "end") break;
    assert.ok(commands < 1500, "对局应能结束");
    if (!restored && g.round >= 4 && g.phase === "action") {
      await transport.restart();
      const status = await call(0, {op: "hello"});
      assert.equal(status.room, null);
      assert.equal(status.save.open, false);
      assert.equal(status.save.canReconnect, true);
      const resumed = await call(0, {op: "resume", roomId: initial.room.id, open: true});
      assert.equal(resumed.token, owner);
      assert.equal(resumed.room.id, initial.room.id);
      assert.deepEqual(resumed.game, copy(core.view(g, 0)));
      assert.deepEqual(resumed.links, []);
      assert.equal(resumed.room.open, true);
      assert.equal(resumed.room.free, 0);
      assert.equal((await call(0, {op: "lan", token: owner, open: false})).code, "PHASE");
      const guest = await poll(1);
      assert.equal(guest.me, 1);
      assert.deepEqual(guest.game, copy(core.view(g, 1)));
      restored = true;
      continue;
    }
    const choices = [];
    for (let i = 0; i < humanCount; i++) {
      const action = core.suggest(g, i);
      if (action) choices.push([i, {op: "act", token: tokens[i], id: ticket(), rev: room.rev, action}]);
    }
    assert.ok(choices.length > 0, "人机房间必须有一个可操作的真人");
    if (g.phase === "cover") {
      assert.equal(choices.length, humanCount);
      parallel++;
    }
    if(g.phase==="draft"){
      assert.equal(choices.length,humanCount);
      draftRounds++;
    }
    if (commands === 0) {
      const wrong = await call(1, {...choices[0][1], token: tokens[1]});
      assert.equal(wrong.code, "INVALID_ACTION");
      assert.equal(save().room.rev, room.rev);
    }
    const responses = await Promise.all(choices.map(([i, packet]) => call(i, packet)));
    for (let n = 0; n < responses.length; n++) {
      const result = responses[n];
      const seat = choices[n][0];
      assert.equal(result.ok, true, result.error);
      assert.equal(result.me, seat);
      assert.equal(result.game.seat, seat);
      assert.equal(result.game.rng, undefined);
      assert.equal(result.game.deck, undefined);
      assert.equal(result.game.queue, undefined);
      assert.ok(result.game.players.every(p => !("hand" in p) && !("cover" in p)));
      assert.ok(result.room.seats.every(s => !("token" in s) && !("ticket" in s) && !("history" in s)));
      if (g.phase === "cover") assert.ok(result.game.cover);
      if(g.phase==="draft"){
        assert.ok(!('roleDraft' in result.game));
        assert.equal(result.game.enterprise.companies.length,4);
        assert.ok(result.game.players.every(p=>!('selected' in p)&&!('choices' in p)));
        if(draftRounds<=2){
          assert.deepEqual(result.game.draft.selected,copy(save().room.game.roleDraft[seat].selected));
          assert.equal(result.game.draft.selected.length,draftRounds);
        }else{
          assert.equal(result.game.draft,null);
          assert.equal(result.game.hand.length,5);
        }
      }
    }
    const after = responses.at(-1).room.phase==="end" ? responses.at(-1).room : save().room;
    assert.equal(after.rev, room.rev + choices.length);
    if (commands % 24 === 0 || g.phase === "cover") {
      const retry = await call(choices[0][0], choices[0][1]);
      assert.equal(retry.ok, true);
      assert.equal(retry.room.rev, after.rev);
      if (after.phase !== "end") assert.equal(save().room.game.serial, after.game.serial);
      else assert.deepEqual(retry.game.results, responses[0].game.results);
      duplicates++;
    }
    commands += choices.length;
    if (after.phase === "end") {
      assert.equal(save(), null, "finished table has no recovery save");
      break;
    }
  }
  const outcome = await Promise.all(tokens.map((_, i) => poll(i)));
  assert.equal(outcome[0].room.phase, "end");
  assert.equal(outcome[0].room.free, 0);
  assert.deepEqual(outcome[0].links, []);
  assert.equal((await call(1, {op: "join", profile: profile(1), id: ticket()})).code, "PHASE");
  assert.equal(outcome[0].game.results.length, size);
  assert.equal(outcome[0].game.results[0].won, true);
  for (const peer of outcome.slice(1)) {
    assert.deepEqual(peer.game.results, outcome[0].game.results);
    assert.deepEqual(peer.game.players, outcome[0].game.players);
    assert.deepEqual(peer.game.log, outcome[0].game.log);
  }
  const again = {op:"rematch",token:owner,id:ticket()};
  assert.equal((await call(1,{...again,token:tokens[1]})).code,"FORBIDDEN");
  const lobby = await call(0,again);
  assert.equal(lobby.room.phase,"lobby");
  assert.equal(lobby.room.id,initial.room.id);
  assert.equal(lobby.room.gameNo,2);
  assert.equal(lobby.room.code,initial.room.code);
  assert.equal(lobby.room.seats[1].ready,false);
  assert.equal((await call(0,again)).room.rev,lobby.room.rev);
  assert.equal((await call(1,{op:"hello"})).previousResult, undefined);
  assert.ok(!JSON.stringify(save()).includes("previousResult"));
  for(let i=0; i<tokens.length; i++) {
    const row=outcome[0].game.results.find(r=>r.seat===i);
    assert.deepEqual((await poll(i)).previousResult, {
      gameNo:1,total:row.total,rank:row.rank,won:row.won,enterprise,infected:false
    });
  }
  assert.equal((await call(1, {op:"ready",ready:true,token:tokens[1]})).code,"STALE");
  const planRev=lobby.room.planRev;
  assert.equal((await call(0,{op:"start",token:owner,planRev})).code,"NOT_READY");
  for(let i=1; i<tokens.length; i++) {
    assert.equal((await poll(i)).game,null);
    assert.equal((await call(i,{op:"ready",token:tokens[i],ready:true,planRev})).ok,true);
  }
  assert.equal((await call(0,{op:"start",token:owner,planRev})).room.phase,"playing");
  assert.equal((await call(0,{op:"disband",token:owner})).ok,true);
  assert.equal(save(),null);
  await transport.restart();
  assert.equal((await call(0,{op:"hello"})).save,null);
  assert.equal(rounds.size, 8);
  assert.equal(parallel, 8);
  assert.equal(draftRounds,enterprise?3:0);
  assert.equal(restored, true);
  assert.equal(phases.has("prune"), size === 2);
  assert.ok(phases.has("collect"));
  t.diagnostic(size + " 席 · " + humanCount + " 真人协议客户端 · " + commands +
    " 次有效操作 · " + duplicates + " 次重复提交 · 8 次并发盖牌 · 中途重启续局");
}

test("Windows HTTP 双人局全流程", async t => playGame(t, await pc(t), 2, 2));
test("Windows HTTP 三人混合局全流程", async t => playGame(t, await pc(t), 3, 2));
test("Windows HTTP 四人并发全流程", async t => playGame(t, await pc(t), 4, 4));
test("企业版 Windows 回环双人并发选牌、开局和中途恢复", async t => playGame(t, await pc(t), 2, 2,true));
test("企业版 Windows 回环四席同时七选五、确认及八回合终局", async t => playGame(t, await pc(t), 4, 4,true));
test("企业版 Android 规则桥三人混合桌，同时选牌和中途恢复", async t => playGame(t, androidScript(), 3, 2,true));
test("Android 内置 JS 房间桥接与桌面协议兼容", async t => playGame(t, androidScript(), 4, 2));

async function lobbyOnly(transport) {
  const {call} = transport;
  const create = {op: "create", size: 3, profile: profile(0), levels: ["open", "easy"], open: true};
  for (const op of ["invite", "snapshot", "import"]) {
    assert.equal((await call(0, {op})).code, "FORBIDDEN");
  }
  const snapshot = {players: [{bot: false}, {bot: true}], phase: "cover"};
  assert.equal((await call(0, {...create, snapshot})).code, "FORBIDDEN");
  assert.equal((await call(0, {...create, invites: [1]})).code, "FORBIDDEN");
  const initial = await call(0, create);
  assert.ok(initial.links.length);
  const join = {op: "join", id: ticket(), profile: profile(1)};
  const guest = await call(1, join);
  await call(1, {op: "ready", token: guest.token, ready: true});
  const current = await call(0, {op: "start", token: initial.token});
  assert.equal(current.room.free, 0);
  assert.equal((await call(1, join)).code, "PHASE");
  assert.equal((await call(0, {op: "seat", seat: 2, token: initial.token, level: "open"})).ok, false);
  const paused = await call(0, {op: "close", token: initial.token});
  assert.equal(paused.save.canReconnect, true);
  const localOnly = await call(0, {op: "resume", roomId: paused.save.id});
  assert.equal(localOnly.room.open, false);
  assert.equal((await call(0, {op: "resume", open: true})).code, "PHASE");
  await call(0, {op: "close", token: initial.token});
  const online = await call(0, {op: "resume", open: true, roomId: paused.save.id});
  assert.equal(online.room.open, true);
  assert.deepEqual(online.links, []);
  assert.equal((await call(1, join)).code, "PHASE");
  const restored = await call(1, {op: "poll", token: guest.token});
  assert.equal(restored.me, 1);
  assert.deepEqual(online.game, current.game);
}

test("Windows 仅大厅开新桌，原玩家可从挂起档恢复联机", async t => lobbyOnly(await pc(t)));
test("Android 仅大厅开新桌，原玩家可从挂起档恢复联机", async () => lobbyOnly(androidScript()));

async function roomContract(transport) {
  const {call,save} = transport;
  const owner = await call(0,{op:"create",open:true,size:3,levels:["open","open"],
    profile:{name:"同名",title:"荒原开拓者",avatar:1,color:2,id:"device-SECRET"}});
  assert.equal(owner.release,"0.1.6");
  assert.equal(owner.room.release,owner.release);
  assert.match(owner.room.code,/^\d{6}$/);
  const initial = save();
  const join={op:"join",profile:{name:"同名",avatar:1,color:2,title:"先锋",bot:true,
    id:"guest-SECRET",stats:{wins:221},signature:"signature-SECRET",token:"fake-SECRET",ready:true}};
  for(const release of [undefined,1,"0.1.5","v0.1.6","0.1.60","0.1.6-beta"," 0.1.6",null]) {
    for(const body of [{op:"hello"},join]) {
      const reply=await call(1,{...body,release,local:true,version:1});
      assert.equal(reply.code,"VERSION");
      assert.equal(reply.release,"0.1.6");
      assert.equal(reply.room,undefined);
      assert.equal(reply.token,undefined);
    }
  }
  assert.deepEqual(save(),initial,"wrong version cannot change anything");
  const one=await call(1,join);
  const two=await call(2,{op:"join",profile:profile(2)});
  assert.deepEqual(one.room.seats.map(s=>s.title),["荒原开拓者","先锋",""]);
  assert.equal(one.room.seats[1].ready,false);
  assert.equal(one.room.seats[1].bot,false);
  assert.notEqual(one.room.seats[0].color,one.room.seats[1].color);
  assert.doesNotMatch(JSON.stringify([one,two,save()]),/SECRET|signature|stats/);
  for(const token of [one.token,two.token]) assert.equal((await call(1,{op:"ready",token,ready:true})).ok,true);
  const before=save();
  const edit={op:"profile",id:ticket(),token:one.token,profile:{...join.profile,title:"商人",color:4}};
  for (const extra of [{seat:0},{force:true},{open:false},{levels:["hard"]},{ready:true}])
    assert.equal((await call(1,{...edit,...extra})).code,"BAD_REQUEST");
  for (const title of ["<img>", "bad\nname", "不".repeat(17), {text:"test"}])
    assert.equal((await call(1,{...edit,profile:{...edit.profile,title}})).code,"BAD_REQUEST");
  assert.equal((await call(1,{op:"ready",token:one.token,ready:false,release:"0.1.7"})).code,"VERSION");
  assert.equal((await call(1,{op:"poll",token:one.token,release:undefined})).code,"VERSION");
  assert.equal((await call(1,{op:"start",token:owner.token,local:true})).code,"AUTH");
  assert.equal((await call(1,{op:"disband",token:owner.token,local:true})).code,"FORBIDDEN");
  assert.deepEqual(save(),before);
  const edited=await call(1,edit);
  assert.deepEqual(edited.room.seats.map(s=>s.ready),[true,false,true]);
  assert.equal(edited.room.seats[1].title,"商人");
  assert.equal(edited.room.seats[2].color,4);
  assert.equal(edited.room.seats[1].color,5,"color conflict must move only the edited seat");
  assert.equal((await call(1,{...edit,profile:join.profile})).code,"DUPLICATE");
  await call(1,{op:"ready",token:one.token,ready:true});
  assert.equal((await call(1,edit)).room.seats[1].ready,true);
  const playing=await call(0,{op:"start",token:owner.token});
  assert.equal(playing.room.phase,"playing");
  assert.equal((await call(0,{op:"rematch",token:owner.token})).code,"PHASE");
  assert.equal((await call(1,{...edit,id:ticket()})).code,"PHASE");
  await transport.restart();
  const recovery = await call(0,{op:"hello"});
  assert.equal(recovery.save.code,owner.room.code);
  assert.equal(recovery.save.canReconnect,true);
  assert.equal((await call(0,{op:"disband",roomId:"wrong"})).code,"CLOSED");
  assert.equal((await call(0,{op:"disband",roomId:owner.room.id})).ok,true);
  assert.equal(save(),null);
  await transport.restart();
  assert.equal((await call(0,{op:"hello"})).save,null);
  assert.equal((await call(0,{op:"resume"})).code,"NO_SAVE");
}

test("Windows · 拒绝旧版与伪造档案字段，保留同名席位，仅房主可清除中断恢复",async t=>roomContract(await pc(t)));
test("Android · 版本、房间码、名片、单独重新准备和清除中断恢复与 Windows 一致",async ()=>roomContract(androidScript()));
