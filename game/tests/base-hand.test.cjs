"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../core/engine.js");

// 规则书 P03、05、11、14 的基础版名单。故意不从数据表推导，
// 否则误将 P16–17 企业扩展的七选五加入基础版时，测试也会跟着变。
const BASE = {liskarm:"雷蛇", elysium:"极境", texas:"德克萨斯", cannot:"坎诺特", tin:"锡人"};
const cards = Object.keys(BASE);
const sorted = xs => [...xs].sort();
const view = (s, seat = s.actor) => core.view(s, seat);

function create(n) {
  return core.create({
    seed: 647 + n,
    players: Array.from({length:n}, (_,seat) => ({
      name:"玩家"+(seat+1), avatar:seat, color:seat, bot:false, difficulty:"normal"
    }))
  });
}

function choose(s, seat, kind, where={}) {
  const v = view(s, seat);
  const o = v.options.find(o => o.kind === kind &&
    Object.entries(where).every(([key, value]) => o[key] === value));
  assert.ok(o, "第 "+s.round+" 回合，席位 "+seat+" 需要 "+kind+" "+JSON.stringify(where)+"，当前 "+v.prompt);
  return core.act(s, seat, {id:o.id});
}

// 只走玩家可见的合法操作。处理起点、双人移除供应、主要行动、
// 角色效果和采集时，不让辅助函数代替玩家盖牌或翻牌。
function advance(s) {
  const v = view(s);
  for (const kind of ["end","confirm","skip","deploy","select","start","event","prune",
    "place","explore","move","shift","build"]) {
    const o = v.options.find(x => x.kind === kind);
    if (o) return core.act(s, s.actor, {id:o.id});
  }
  assert.fail("无法推进 "+v.prompt+"，可选项 "+v.options.map(o => o.kind).join(" / "));
}
function until(s, done) {
  for (let i=0; i<100; i++) {
    if (done(s)) return s;
    s = advance(s);
  }
  assert.fail("超过 100 步仍未到达目标阶段");
}
const nextCover = s => until(s, state => state.phase === "cover");
const cover = (s, seat, card) => choose(s, seat, "cover", {card});

function checkHand(s, seat, discard=[], hidden=null) {
  const v = view(s, seat);
  const expected = cards.filter(id => id !== hidden && !discard.includes(id));
  assert.deepEqual(sorted(v.hand), sorted(expected));
  assert.equal(v.cover, hidden);
  assert.deepEqual(sorted(v.players[seat].discard), sorted(discard));
  assert.deepEqual(sorted([...v.hand, ...v.players[seat].discard, ...(hidden ? [hidden] : [])]), sorted(cards));
  if (s.phase === "cover") {
    assert.deepEqual(sorted(v.options.map(o => o.card)), hidden ? [] : sorted(expected));
    assert.ok(v.options.every(o => o.kind === "cover"));
  }
  for (const {seat:viewer} of s.players) {
    const p = view(s, viewer).players[seat];
    assert.equal(p.handCount, expected.length);
    assert.equal(p.covered, hidden !== null);
    assert.deepEqual(sorted(p.discard), sorted(discard));
    assert.ok(!("hand" in p) && !("cover" in p));
  }
}

// 每个计划注明盖哪张牌，在哪轮翻开。cycle=0 表示两轮都保留。
// 返回采集开始时的真实状态，分开检查收尾前与下一次盖放时的牌区。
function play(s, plans) {
  assert.equal(s.phase, "cover");
  assert.equal(plans.length, s.players.length);
  const used = new Set();
  for (const [seat, plan] of plans.entries()) s = cover(s, seat, plan.card);
  for (let i=0; i<100 && s.phase === "action"; i++) {
    const v = view(s);
    const plan = plans[v.seat];
    const reveals = v.options.filter(o => o.kind === "reveal");
    if (v.step === "action" && !used.has(v.seat)) {
      assert.equal(v.cover, plan.card);
      assert.ok(reveals.every(o => o.card === plan.card));
      const orders = v.first === v.seat ? ["S","T","ST","TS"] : ["S","T"];
      assert.deepEqual(sorted(reveals.map(o => o.order)), sorted(orders));
      if (plan.cycle === v.cycle) {
        s = choose(s, v.seat, "reveal", {card:plan.card, order:plan.order || "S"});
        assert.equal(view(s, v.seat).cover, null);
        used.add(v.seat);
        continue;
      }
    } else if (used.has(v.seat)) {
      assert.equal(reveals.length, 0, "翻开后本回合不能再用这张牌");
    }
    s = advance(s);
  }
  assert.equal(s.phase, "collect");
  assert.deepEqual(sorted(used), sorted(plans.flatMap((p,seat) => p.cycle ? [seat] : [])));
  return s;
}

for (const n of [2,3,4]) {
  test(n+" 人基础局每人直接获得相同五张角色，无扩展选牌", () => {
    const opening = create(n);
    const ready = nextCover(opening);
    for (const {seat} of opening.players) {
      const v = view(opening, seat);
      assert.equal(v.roles.length, 5);
      assert.deepEqual(Object.fromEntries(v.roles.map(r => [r.id,r.name])), BASE);
      checkHand(opening, seat);
      checkHand(ready, seat);
    }
    assert.equal(ready.round, 1);
    assert.equal(ready.actor, -1);
  });

  test(n+" 人局每个席位的五种盖牌对所有对手均不可区分，保留到收尾也不公开", () => {
    const ready = nextCover(create(n));
    const seats = ready.players.map(p => p.seat);
    for (const owner of seats) {
      const others = seats.filter(seat => seat !== owner);
      function compare(branches) {
        for (const observer of others) {
          const expected = view(branches[0], observer);
          for (const branch of branches.slice(1)) {
            // 比较完整视图，覆盖日志、提示、选项编号及其他可能泄漏身份的字段。
            assert.deepEqual(view(branch, observer), expected);
          }
        }
      }
      const hidden = cards.map(card => {
        const s = cover(ready, owner, card);
        checkHand(s, owner, [], card);
        const own = view(s, owner);
        assert.equal(own.options.length, 0);
        assert.throws(() => core.act(s, owner, {id:view(ready, owner).options[0].id}), /操作时机/);
        return s;
      });
      compare(hidden);
      const submitted = hidden.map(s => others.reduce((state, seat) => cover(state, seat, cards[seat]), s));
      compare(submitted);
      const acting = submitted.map(s => until(s, t => t.actor === owner && t.phase === "action"));
      compare(acting);
      const collecting = acting.map(s => until(s, t => t.phase === "collect"));
      compare(collecting);
      const kept = collecting.map(nextCover);
      compare(kept);
      for (const s of kept) checkHand(s, owner);
    }
  });

  test(n+" 人局连续翻完五张，逐张弃置，手牌用尽后下次盖放可再选全部角色", () => {
    let s = nextCover(create(n));
    const spent = s.players.map(() => []);
    for (let round=1; round<=5; round++) {
      assert.equal(s.round, round);
      const plans = s.players.map(({seat}) => ({
        card:cards[(seat+round-1)%5], cycle:1, order:"S" // 锡人使用策略，避免主动收回弃牌
      }));
      s = play(s, plans);
      for (const [seat, plan] of plans.entries()) {
        spent[seat].push(plan.card);
        checkHand(s, seat, spent[seat]);
      }
      s = nextCover(s);
      for (const {seat} of s.players) checkHand(s, seat, round === 5 ? [] : spent[seat]);
    }
    assert.equal(s.round, 6);
    for (const {seat} of s.players) s = cover(s, seat, spent[seat][0]);
    assert.equal(s.phase, "action");
  });

  test(n+" 人局第二轮仍可翻牌，收尾只为未翻牌的玩家收回盖牌和全部弃牌", () => {
    let s = nextCover(create(n));
    s = nextCover(play(s, s.players.map(() => ({card:"texas", cycle:1}))));
    s = play(s, s.players.map(({seat}) => ({card:"elysium", cycle:seat%2 ? 2 : 0})));
    for (const {seat} of s.players) {
      if (seat%2) checkHand(s, seat, ["texas","elysium"]);
      else checkHand(s, seat, ["texas"], "elysium");
    }
    s = nextCover(s);
    for (const {seat} of s.players) checkHand(s, seat, seat%2 ? ["texas","elysium"] : []);
    s = play(s, s.players.map(({seat}) => seat%2 ? {card:"tin", cycle:0} : {card:"texas", cycle:2}));
    s = nextCover(s);
    for (const {seat} of s.players) checkHand(s, seat, seat%2 ? [] : ["texas"]);
  });

  test(n+" 人局锡人计谋只回收先前弃牌，锡人自身在结算后弃置", () => {
    let s = nextCover(create(n));
    for (const card of ["texas","elysium"]) {
      s = nextCover(play(s, s.players.map(() => ({card, cycle:1}))));
    }
    for (const {seat} of s.players) checkHand(s, seat, ["texas","elysium"]);
    s = play(s, s.players.map(() => ({card:"tin", cycle:1, order:"T"})));
    for (const {seat} of s.players) checkHand(s, seat, ["tin"]);
    s = nextCover(s);
    for (const {seat} of s.players) checkHand(s, seat, ["tin"]);
  });
}
