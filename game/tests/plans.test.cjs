"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const scripts = ["core/data.js", "kit.js", "plans.js"].map(filename =>
  new vm.Script(fs.readFileSync(path.join(__dirname, "..", filename), "utf8"), {filename})
);

function setup(querySelector = () => null) {
  const context = vm.createContext({document:{querySelector}, localStorage:{getItem:()=>null}});
  context.window = context;
  for (const script of scripts) script.runInContext(context);
  return context.FrontierUI.plans;
}

const base = {enterprise:false, infected:false};
const company = {enterprise:true, infected:false};
const both = {enterprise:true, infected:true};

test("拓荒计划只读取合法布尔开关，单独传入感染者不能绕过企业前置条件", () => {
  const plans = setup();
  for (const raw of [undefined, null, {}, {base:false}, {infected:true}, {enterprise:false, infected:true}])
    assert.deepEqual({...plans.read(raw)}, base);
  for (const value of ["true", "false", 1, 0, null, [], {}]) {
    assert.deepEqual({...plans.read({enterprise:value, infected:true})}, base);
    assert.deepEqual({...plans.read({enterprise:true, infected:value})}, company);
  }
  const room = Object.freeze({...both, base:false, extra:true});
  const draft = plans.read(room);
  assert.deepEqual({...draft}, both);
  assert.ok(plans.same(draft, room));
  assert.ok(plans.same(base, {}));
  assert.equal(plans.same(base, company), false);
  assert.equal(plans.same(company, both), false);
});

test("铸基者始终必选，非法选项不会改动当前计划", () => {
  const plans = setup();
  for (const flags of [base, company, both]) {
    const draft = plans.read(flags);
    for (const id of ["base", "unknown", "__proto__", "constructor", "", null, undefined, 1]) {
      assert.equal(plans.toggle(draft, id), false);
      assert.deepEqual({...draft}, flags);
    }
    assert.match(plans.name(draft), /^铸基者/);
  }
  assert.equal(plans.toggle(null, "infected"), false);
});

test("开感染者自动开企业，单关感染者保留企业，关企业同时取消感染者", () => {
  const plans = setup(), draft = plans.read();
  for (const [id, expected] of [
    ["enterprise", company], ["enterprise", base], ["infected", both],
    ["infected", company], ["infected", both], ["enterprise", base]
  ]) {
    assert.equal(plans.toggle(draft, id), true);
    assert.deepEqual({...draft}, expected);
    assert.equal(plans.name(draft).includes("企业扩展"), expected.enterprise);
    assert.equal(plans.name(draft).includes("感染者"), expected.infected);
    assert.match(plans.hand(draft), expected.infected ? /八选五/ : expected.enterprise ? /七选五/ : /固定五张/);
  }
});

test("单人、建房和大厅按计划显示复选状态，房客只能查看", () => {
  const plans = setup();
  for (const [command, options] of [
    ["edition", {}], ["lnEdition", {}], ["lnPlanToggle", {dialog:true}],
    ["lnPlanToggle", {dialog:true, readonly:true}]
  ]) {
    for (const flags of [base, company, both]) {
      const html = plans.panel(flags, command, options);
      assert.match(html, /role="group"[^>]*aria-label="拓荒计划"/);
      assert.match(html, /aria-live="polite"/);
      assert.equal(html.includes("由房主选择扩展"), !!options.readonly);
      const buttons = html.match(/<button\b[^>]*>/g);
      assert.equal(buttons.length, 3);
      for (const [id, title] of [["base","铸基者"], ["enterprise","企业扩展"], ["infected","感染者"]]) {
        const button = buttons.find(tag => tag.includes('data-v="' + id + '"'));
        assert.ok(button, id);
        assert.ok(button.includes('data-do="' + command + '"'));
        assert.match(button, /role="checkbox"/);
        assert.match(button, new RegExp('aria-label="' + title + '[^"]+"'));
        assert.ok(button.includes('aria-checked="' + (id === "base" || flags[id]) + '"'));
        assert.equal(/\sdisabled(?:\s|=|>)/.test(button), id === "base" || !!options.readonly);
      }
    }
  }
});

test("重绘后只恢复有效扩展的键盘焦点，不滚动页面", () => {
  const calls = [];
  const plans = setup(selector => ({focus:options => calls.push([selector, options.preventScroll])}));
  for (const id of ["base", "unknown", "infected", "enterprise"]) plans.focus("lnPlanToggle", id);
  assert.deepEqual(calls, [
    ['[data-do="lnPlanToggle"][data-v="infected"]', true],
    ['[data-do="lnPlanToggle"][data-v="enterprise"]', true]
  ]);
  assert.doesNotThrow(() => setup().focus("edition", "infected"));
});
