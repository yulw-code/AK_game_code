"use strict";

// Windows desktop IPC on the host, real HTTP for the guest. Simulated LAN
// binds only to 127.0.0.2 and suppresses UDP. Use an isolated save per table.
const test = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const core = require("../core/engine.js");
const {start} = require("../host/server.cjs");
const {PRESENCE_MS} = require("../host/session.js");

const HOST = 0, FRIEND = 2;
const profile = (name, i) => ({name, avatar:i, color:i});
const playback = {S:{mode:"lan",screen:"game",prefs:{playback:"manual"}}, handlers:{},pages:{},dialogs:{},render(){}};
const sandbox = vm.createContext({
  window:{FrontierUI:playback, FrontierCore:core,addEventListener(){}},
  document:{addEventListener(){}},clearTimeout,setTimeout
});
for(const filename of ["table.js","playback.js"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,"..",filename),"utf8"),sandbox,{filename});
}
const replay = (a,b) => playback.playback.remote(a,b);
const accepted = data => {
  assert.equal(data.ok,true, data.code+" "+data.error);
  return data;
};
const act = (view, option) => {
  assert.ok(option && view.game.options.some(o=>o.id===option.id));
  return {op:"act", id:randomUUID(), rev:view.room.rev, action:{id:option.id}};
};

async function bindLoopback(port=0) {
  const probe = net.createServer();
  await new Promise((resolve,reject)=>{
    probe.once("error",reject);
    probe.listen({host:"127.0.0.2",port,exclusive:true},resolve);
  });
  return {port:probe.address().port, close:()=>new Promise(resolve=>probe.close(resolve))};
}

async function table(t,{seed=1,enterprise=false,guestName="朋友"}={}) {
  const parent = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent,"frontier-friends-"));
  const dataDir = path.join(root,"private");
  let server;
  t.after(async()=>{
    await server?.close();
    const real = fs.realpathSync(root);
    assert.equal(path.dirname(real),parent);
    assert.match(path.basename(real),/^frontier-friends-[A-Za-z0-9]{6}$/);
    fs.rmSync(real,{recursive:true,force:true,maxRetries:3});
  });
  fs.writeFileSync(path.join(root,"web-files.json"),'["index.html"]');
  fs.writeFileSync(path.join(root,"index.html"),"回环测试");
  const probe = await bindLoopback(), port = probe.port, origin = "http://127.0.0.2:"+port;
  await probe.close();
  const config = {root,dataDir,port,ipc:true,loopbackLAN:true,rememberPort:true,
    core:{...core, create:opts=>core.create({...opts,seed})}};
  server = await start(config);
  const tokens = {};
  const saved = () => JSON.parse(fs.readFileSync(path.join(dataDir,"room.json"),"utf8")).room;
  async function call(i,request) {
    const packet = tokens[i] ? {...request,token:tokens[i]} : request;
    if (i===HOST) return server.request(packet);
    assert.equal(i,FRIEND);
    const post = () => fetch(origin+"/api",{
      method:"POST",headers:{origin,"content-type":"application/json"},
      body:JSON.stringify({release:"0.1.6",...packet}),signal:AbortSignal.timeout(8000)
    });
    // An immediate host restart may leave one stale HTTP keep-alive socket.
    // Like the client, retry the identical request rather than mint another id.
    const response = await post().catch(err=>{
      if(!["ECONNRESET","UND_ERR_SOCKET"].includes(err.cause?.code)) throw err;
      return post();
    });
    assert.equal(response.status,200);
    return response.json();
  }
  const send = async (i,req={op:"poll"}) => accepted(await call(i,req));
  const created = await send(HOST,{op:"create",size:4,levels:["easy","open","hard"],
    open:true,enterprise,profile:profile("拓荒者",HOST)});
  assert.deepEqual(created.links,[origin+"/"]);
  const roomId = created.room.id;
  tokens[HOST] = created.token;
  const guest = await send(FRIEND,{op:"join",roomId,id:randomUUID(),profile:profile(guestName,FRIEND)});
  assert.equal(guest.me,FRIEND);
  assert.equal(guest.local,false);
  tokens[FRIEND] = guest.token;
  await send(FRIEND,{op:"ready",ready:true});
  await send(HOST,{op:"start"});

  async function restart() {
    const before = saved();
    await send(HOST,{op:"shutdown"});
    await server.close();
    server = await start({...config,port:0});
    assert.equal(server.port,port,"guest storage is tied to the original HTTP origin");
    const hello = accepted(await server.request({op:"hello"}));
    assert.equal(hello.save.canReconnect,true);
    const resumed = accepted(await server.request({op:"resume",roomId,open:true}));
    assert.equal(resumed.room.seats[FRIEND].online,false);
    assert.equal(resumed.token,tokens[HOST]);
    assert.deepEqual(saved().game,before.game);
    assert.deepEqual(resumed.links,[]);
    return resumed;
  }

  // Drive both human seats with legal actions through their own transports.
  // No turn or private information is injected via the save.
  async function until(done) {
    for(let i=0;i<600;i++){
      const {game} = saved();
      if(done(game)) return game;
      assert.notEqual(game.phase,"end","target decision was never reached");
      const seat = [HOST,FRIEND].find(n=>!game.players[n].bot && core.suggest(game,n));
      assert.ok(seat!==undefined, "no human decision available at "+game.phase);
      const state = await send(seat);
      const preferred = seat===FRIEND && game.phase==="company" &&
        state.game.options.find(o=>o.company==="rhodes" && !o.selected);
      const response = await send(seat,act(state,preferred || core.suggest(game,seat)));
      if(response.room.phase==="end"){
        assert.ok(done(response.game),"target decision was never reached");
        assert.equal(response.save,null);
        for(const file of ["room.json","room.previous.json"])
          assert.equal(fs.existsSync(path.join(dataDir,file)),false);
        return response.game;
      }
    }
    assert.fail("game did not progress");
  }
  return {call,send,saved,restart,until,port};
}

test("PC 回环 · 同名朋友的第一步可在房主视角回放",async t=>{
  const {until,send,saved} = await table(t,{guestName:"拓荒者"});
  await until(s=>s.phase==="start" && s.actor===FRIEND);
  const before = await send(HOST), friend = await send(FRIEND);
  await send(FRIEND,act(friend,core.suggest(saved().game,FRIEND)));
  const after = await send(HOST);
  const target = after.game.players[FRIEND].city;
  assert.ok(target);
  assert.ok(replay(before.game,after.game).some(f=>f.seat===FRIEND && f.targets.includes(target)),
    "same display name swallowed the friend's action");
  playback.syncGame(before.game);
  playback.syncGame(after.game);
  assert.ok(playback.S.moves.some(m=>m.seat===FRIEND && m.title.includes(target)));
  assert.ok(playback.S.replay.frames.some(f=>f.seat===FRIEND && f.targets.includes(target)));
  playback.handlers.replaySkip();
});

test("PC 回环 · 基础桌托管跨多轮，房主重开后迟到的请求不代替朋友行动",async t=>{
  const {until,send,call,restart,saved} = await table(t);
  await until(s=>s.phase==="cover");
  const past = await send(FRIEND);
  assert.equal(past.game.enterprise,undefined);
  assert.equal(past.game.hand.length,5);
  const delayed = act(past,past.game.options[0]);
  const away = {op:"leave", id:randomUUID()};
  await send(FRIEND,away);
  assert.equal((await call(FRIEND,delayed)).code,"BOT");
  const managed = await send(HOST);
  assert.equal(managed.room.seats[FRIEND].reserved,true);
  assert.equal(managed.game.players[FRIEND].covered,true);
  assert.equal(saved().game.players[FRIEND].bot,true);
  await until(s=>s.round>=4 && s.phase==="cover");
  const resume = await restart();
  const waiting = await send(FRIEND);
  assert.equal(waiting.room.seats[FRIEND].reserved,true);
  assert.deepEqual(waiting.game.options,[]);
  assert.equal(waiting.game.round,resume.game.round);
  assert.equal(waiting.game.players[FRIEND].covered,true);
  const frames = replay(past.game,waiting.game);
  assert.ok(frames.some(f=>f.seat===HOST));
  assert.ok(frames.every(f=>f.publicOnly && f.seat!==FRIEND && !f.card));
  assert.ok(new Set(frames.map(f=>f.round)).size>1,"catch-up must keep the true round of each action");
  assert.ok(frames.every(f=>f.extras.length<=3),"catch-up must not overflow the replay panel");
  assert.ok(frames.every((f,i)=>!i || frames[i-1].round<=f.round));
  assert.equal(waiting.game.logSeats.length,waiting.game.log.length);
  assert.ok(waiting.game.logStart>0,"cover catching up after the rolling log has wrapped");
  playback.syncGame(past.game);
  playback.syncGame(waiting.game);
  assert.ok(playback.S.replay.frames.length>0);
  assert.ok(playback.S.replay.frames.every(f=>f.publicOnly && !f.role));
  playback.handlers.replaySkip();
  assert.equal(playback.S.v.round,waiting.game.round);
  const regained = await send(FRIEND,{op:"reclaim", id:randomUUID()});
  assert.equal(regained.room.seats[FRIEND].bot,false);
  assert.deepEqual(regained.game.options,[],"the computer has already covered this round");
  assert.equal((await call(FRIEND,delayed)).code,"STALE");
  const lateLeave = await send(FRIEND,away);
  assert.equal(lateLeave.room.rev,regained.room.rev);
  assert.deepEqual((await send(FRIEND)).game,regained.game);
  const next = await until(s=>core.suggest(s,FRIEND));
  assert.equal(next.players[FRIEND].bot,false);
  const friend = await send(FRIEND);
  const chosen = act(friend,core.suggest(next,FRIEND));
  const [first,retry] = await Promise.all([send(FRIEND,chosen),send(FRIEND,chosen)]);
  assert.equal(first.room.rev,friend.room.rev+1);
  assert.deepEqual(first.game,retry.game);
  assert.equal(first.room.rev,retry.room.rev);
  const end = await until(s=>s.phase==="end");
  assert.equal(end.round,8);
  assert.deepEqual((await send(FRIEND)).game.results,(await send(HOST)).game.results);
});

test("PC 回环 · 七选五中途重开保留私选，改由电脑完成，原玩家取回同一手牌",async t=>{
  const {until,send,call,restart,saved} = await table(t,{enterprise:true,seed:10});
  await until(s=>s.phase==="draft");
  const host = await send(HOST), friend = await send(FRIEND);
  const choose = friend.game.options.find(o=>o.kind==="draft");
  const first = act(friend,choose);
  const partial = await send(FRIEND,first);
  assert.deepEqual(partial.game.draft.selected,[choose.card]);
  assert.deepEqual((await send(HOST)).game,host.game,"a private toggle must not change any public field");
  const unsent = act(partial,partial.game.options.find(o=>o.kind==="draft" && !o.selected));
  const resumed = await restart();
  assert.deepEqual(resumed.game,host.game);
  const retry = await send(FRIEND,first);
  assert.equal(retry.room.rev,resumed.room.rev);
  assert.deepEqual(retry.game,partial.game,"lost response must not toggle the card a second time");
  assert.equal((await call(FRIEND,unsent)).code,"STALE");
  const managed = await send(HOST,{op:"seat",seat:FRIEND,level:"hard",force:true,id:randomUUID()});
  assert.equal(managed.game.phase,"draft");
  assert.equal(managed.game.players[FRIEND].drafted,true);
  assert.equal(managed.game.players[FRIEND].handCount,5);
  assert.deepEqual(managed.game.players[FRIEND].removedRoles,[]);
  assert.deepEqual(managed.game.draft.selected,[]);
  const visible = replay(resumed.game,managed.game).filter(f=>f.seat===FRIEND);
  assert.equal(visible.length,1);
  assert.equal(visible[0].label,"已保留五张角色");
  assert.deepEqual([...visible[0].extras],[]);
  const reserved = await send(FRIEND);
  assert.equal(reserved.game.hand.length,5);
  assert.ok(!reserved.game.hand.includes(choose.card),"takeover should honor the player's first exclusion");
  const back = await send(FRIEND,{op:"reclaim",id:randomUUID()});
  assert.deepEqual(back.game.hand,reserved.game.hand);
  assert.deepEqual(back.game.options,[]);
  assert.equal(back.game.draft,null);
  assert.equal((await call(FRIEND,unsent)).code,"STALE");
  assert.equal(saved().game.players[FRIEND].difficulty,"hard");
  await until(s=>s.phase==="cover");
  assert.deepEqual((await send(FRIEND)).game.hand,back.game.hand);
});

test("PC 回环 · 干员特派切换候选并重启后，只回放公开移出的角色",async t=>{
  const {until,send,call,restart,saved} = await table(t,{seed:21,enterprise:true});
  await until(s=>s.actor===FRIEND && s.queue[0]?.type==="companyDispatch");
  const before = await send(HOST), offered = await send(FRIEND);
  const cards = offered.game.options.filter(o=>o.card);
  assert.equal(cards.length,2);
  const selected = await send(FRIEND,act(offered,cards[0]));
  const host = await send(HOST);
  assert.deepEqual(host.game,before.game,"candidate selection is private");
  const restored = await restart();
  assert.deepEqual(restored.game,host.game);
  const friend = await send(FRIEND);
  assert.deepEqual(friend.game,selected.game);
  const reconsidered = await send(FRIEND,act(friend,friend.game.options.find(o=>o.kind==="back")));
  assert.deepEqual(reconsidered.game.options.filter(o=>o.card).map(o=>o.card),cards.map(o=>o.card));
  const pick = await send(FRIEND,act(reconsidered,reconsidered.game.options.find(o=>o.card===cards[1].card)));
  assert.deepEqual((await send(HOST)).game,before.game,"backtracking must not leak the other candidate");
  const outgoing = pick.game.options.find(o=>o.card && o.card!==cards[1].card);
  const commit = act(pick,outgoing);
  const after = await send(FRIEND,commit);
  assert.ok(after.game.hand.includes(cards[1].card));
  assert.ok(!after.game.hand.includes(cards[0].card));
  assert.deepEqual(after.game.players[FRIEND].removedRoles.slice(-1),[outgoing.card]);
  const seen = await send(HOST);
  const frames = replay(before.game,seen.game).filter(f=>f.seat===FRIEND);
  const publicText = frames.flatMap(f=>[f.label,...f.extras]).join(" ");
  const roleName = id => offered.game.roles.find(r=>r.id===id).name;
  assert.ok(publicText.includes(roleName(outgoing.card)));
  for(const c of cards) assert.ok(!publicText.includes(roleName(c.card)));
  assert.equal((await call(FRIEND,{...commit,action:{id:pick.game.options.find(o=>o.kind==="back").id}})).code,"DUPLICATE");
  assert.equal(saved().rev,seen.room.rev);
  const end = await until(s=>s.phase==="end");
  assert.equal(end.round,8);
  const final = await send(FRIEND);
  assert.deepEqual(final.game.results,(await send(HOST)).game.results);
  assert.deepEqual((await send(FRIEND,commit)).game,final.game);
  const lobby = await send(HOST,{op:"rematch",id:randomUUID()});
  assert.equal(lobby.room.phase,"lobby");
  assert.equal(lobby.room.gameNo,2);
  assert.equal(lobby.room.id,final.room.id);
  assert.equal(lobby.room.seats[FRIEND].ready,false);
  assert.equal((await send(FRIEND)).game,null);
});

test("PC 回环 · 企业候选已勾选时断线，心跳过期后托管沿用玩家的选择",async t=>{
  let clock = Date.now();
  t.mock.method(Date,"now",()=>clock);
  const {until,send,call,saved} = await table(t,{enterprise:true,seed:21});
  await until(s=>s.phase==="company" && s.actor===FRIEND);
  const guest = await send(FRIEND);
  const choice = guest.game.options.find(o=>o.kind==="company");
  const partial = await send(FRIEND,act(guest,choice));
  const pending = act(partial,partial.game.options.find(o=>o.kind==="confirm"));
  const takeover = {op:"seat", seat:FRIEND, level:"easy", id:randomUUID()};
  clock+=PRESENCE_MS-1;
  assert.equal((await call(HOST,takeover)).code,"ONLINE");
  const waiting = await send(HOST);
  assert.equal(waiting.game.draft,null);
  assert.deepEqual(waiting.game.enterprise.companies,[]);
  clock+=2;
  const offline = await send(HOST);
  assert.equal(offline.room.seats[FRIEND].online,false);
  assert.equal(offline.room.rev,waiting.room.rev);
  assert.deepEqual(offline.game,waiting.game);
  const managed = await send(HOST,takeover);
  assert.equal(managed.room.seats[FRIEND].reserved,true);
  assert.equal(managed.game.players[FRIEND].levels[choice.company],1);
  assert.equal(managed.game.enterprise.companies.length,4);
  const current = await send(FRIEND,{op:"reclaim",id:randomUUID()});
  assert.equal((await call(FRIEND,pending)).code,"STALE");
  assert.equal(saved().rev,current.room.rev);
  await until(s=>s.phase==="draft");
  assert.equal((await send(FRIEND)).game.draft.choices.length,7);
});

test("PC 回环 · 原端口冲突时先离线续局，释放端口后朋友可使用原地址和席位重连",async t=>{
  const {until,send,call,saved,port,restart} = await table(t,{enterprise:true,seed:10});
  await until(s=>s.phase==="draft");
  const friend = await send(FRIEND);
  const partial = await send(FRIEND,act(friend,friend.game.options[0]));
  const pending = act(partial,partial.game.options.find(o=>o.kind==="draft"&&!o.selected));
  const roomId = friend.room.id;
  await send(HOST,{op:"close",id:randomUUID()});
  const occupied = await bindLoopback(port);
  try {
    const unavailable = await call(HOST,{op:"resume",open:true,roomId});
    assert.equal(unavailable.code,"NO_LAN");
    const offline = await send(HOST,{op:"resume",open:false,roomId});
    assert.equal(offline.room.open,false);
    assert.equal(offline.room.seats[FRIEND].online,false);
    await send(HOST,{op:"seat",seat:FRIEND,level:"normal",id:randomUUID()});
    await until(s=>s.phase==="action");
  } finally { await occupied.close(); }
  const resumed = await restart();
  const restored = await send(FRIEND);
  assert.equal(restored.room.id,roomId);
  assert.equal(restored.room.rev,resumed.room.rev);
  assert.equal(restored.room.seats[FRIEND].reserved,true);
  assert.equal(restored.game.phase,"action");
  assert.ok(!restored.game.hand.includes(friend.game.options[0].card));
  const latest = await send(FRIEND,{op:"reclaim",id:randomUUID()});
  assert.equal((await call(FRIEND,pending)).code,"STALE");
  assert.equal(saved().rev,latest.room.rev);
});

test("PC 回环 · 两种不同留牌在房主端产生相同公开快照，等待中的点选仍然有效",async t=>{
  async function run(indices) {
    const {until,send} = await table(t,{enterprise:true,seed:10});
    await until(s=>s.phase==="draft");
    const host = await send(HOST);
    const pending = act(host,host.game.options[2]);
    let friend = await send(FRIEND);
    const cards = friend.game.draft.choices;
    for(const index of indices){
      const item = friend.game.options.find(o=>o.card===cards[index]);
      friend = await send(FRIEND,act(friend,item));
    }
    friend = await send(FRIEND,act(friend,friend.game.options.find(o=>o.kind==="confirm")));
    const seen = await send(HOST);
    playback.S.v=null;
    playback.syncGame(host.game);
    playback.S.pick=pending.action.id;
    playback.syncGame(seen.game);
    assert.equal(playback.S.pick,pending.action.id);
    assert.equal(playback.S.replay,null);
    const kept = await send(HOST,pending);
    assert.deepEqual(kept.game.draft.selected,[host.game.options[2].card]);
    return {privateHand:friend.game.hand,publicView:seen.game,publicMoves:playback.S.moves};
  }
  const first = await run([0,1]);
  const second = await run([0,0,6,5]);
  assert.notDeepEqual(first.privateHand,second.privateHand);
  assert.deepEqual(first.publicView,second.publicView);
  assert.deepEqual(first.publicMoves,second.publicMoves);
});
