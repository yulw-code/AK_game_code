"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const {randomBytes} = require("node:crypto");
const base = path.join(__dirname, "../..");
const read = name => fs.readFileSync(path.join(base, name), "utf8");
const scripts = ["core/data.js", "core/companies.js", "core/operators.js", "core/enterprise-cards.js", "core/infected.js", "core/engine.js", "host/session.js", "android/engine.js"];
const engineSource = scripts.map(read).join("\n;\n") + "\n;\n";
const token = () => randomBytes(16).toString("hex");

function engine(echo = false) {
  // A private browser-like JS context. RuntimeTest executes the actual Java
  // wire expression; this test additionally checks UTF-16 fragment boundaries.
  const context = vm.createContext({atob, TextDecoder});
  const run = code => vm.runInContext(code, context, {timeout: 4000});
  run(engineSource);
  if (echo) run("globalThis.frontierServe = value => value");
  return message => {
    const payload = Buffer.from(JSON.stringify(message)).toString("base64");
    let reply;
    const size = 48 * 1024;
    for (let i = 0; i < payload.length; i += size) {
      const piece = payload.slice(i, i + size);
      const last = i + size >= payload.length;
      reply = run("globalThis.frontierSend('" + piece + "'," + (i === 0) + "," + last + ")");
      if (!last) assert.equal(reply.received, i + size);
    }
    if (!reply.part) return JSON.parse(JSON.stringify(reply));
    let result = "";
    for (;;) {
      assert.ok(reply.part.length <= 24 * 1024);
      assert.doesNotMatch(reply.part, /[\ud800-\udbff]$/);
      result += reply.part;
      if (!reply.more) return JSON.parse(result);
      reply = run("globalThis.frontierRead()");
    }
  };
}
const command = (body, local = true) => ({
  mode: "request", local, request: {release:"0.1.6", ...body}, tokens: [token(), token()], seed: 123, links: []
});
const profile = {name: "琥珀🌇 ' 本地", avatar: 1, color: 2};
const create = command({op: "create", profile, size: 2, open: true, levels: ["open"]});

test("Android private JS bridge rolls back an unpublished room", () => {
  const dispatch = engine();
  assert.deepEqual(dispatch({mode: "init"}), {ready:true});
  const lobby = dispatch(create);
  assert.equal(lobby.response.ok, true);
  assert.equal(lobby.response.room.seats[0].name, profile.name);
  assert.equal(lobby.advert.open, true);
  assert.equal(lobby.changed, true);
  assert.equal(lobby.save.schema, 1);
  assert.deepEqual(dispatch({mode:"rollback"}), {ready:true});
  const home = dispatch(command({op:"hello"}));
  assert.equal(home.open, false);
  assert.equal(home.response.room, null);
  assert.equal(home.response.save, null);
});
test("Android can safely suspend, resume privately and retain intact identifiers", () => {
  const dispatch = engine();
  assert.equal(dispatch({mode:"init",saved:{schema:-1}}).invalidSave, true);
  const lobby = dispatch(create);
  const visitor = dispatch(command({op:"join",profile:{...profile,name:"访客"}},false));
  assert.equal(visitor.response.ok, true);
  assert.equal(visitor.response.me, 1);
  assert.equal(visitor.response.save, null);
  assert.equal(JSON.stringify(visitor.response).includes(lobby.response.token), false);
  const again = engine();
  assert.deepEqual(again({mode:"init",saved:visitor.save}), {ready:true});
  const home = again(command({op:"hello"}));
  assert.equal(home.open, false);
  assert.equal(home.response.room, null);
  assert.equal(home.response.save.id, lobby.advert.id);
  const resume = again(command({op:"resume"}));
  assert.equal(resume.response.token, lobby.response.token);
  assert.equal(resume.open, false);
  assert.equal(resume.response.room.seats[1].name, "访客");
  assert.equal(again(command({op:"hello"},false)).response.ok, false);
});

test("Android rejects mixed builds, removes suspended recoveries and refuses stale disbands", () => {
  const dispatch = engine();
  dispatch({mode:"init"});
  const lobby = dispatch(create);
  assert.equal(lobby.response.release, "0.1.6");
  assert.match(lobby.advert.code, /^[0-9]{6}$/);
  assert.equal(lobby.advert.release, lobby.response.release);
  for (const release of [undefined, "0.1.5", "0.1.6-beta", "0.1.7"]) {
    const result = dispatch(command({op:"join",profile,release},false));
    assert.equal(result.response.code, "VERSION");
    assert.equal(result.response.release, "0.1.6");
    assert.equal(result.changed, false);
  }
  const restart = engine();
  restart({mode:"init",saved:lobby.save});
  assert.equal(restart(command({op:"disband",roomId:"old"})).response.ok, false);
  const discard = restart(command({op:"disband",roomId:lobby.advert.id}));
  assert.equal(discard.changed, true);
  assert.equal(discard.save, null);
  assert.equal(restart(command({op:"hello"})).response.save, null);
});

test("Android private disk-save bridge handles long UTF-8 data and emoji boundaries", () => {
  const dispatch = engine(true);
  // Position the high surrogate of the skyline emoji exactly at the end of
  // the first reply slice. Only the private storage bridge carries large data.
  const body = {text: "a".repeat(24 * 1024 - 10) + "🌇" + "拓荒".repeat(70000)};
  assert.deepEqual(dispatch(body), body);
  assert.deepEqual(dispatch({next: true}), {next: true});
});
