"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const scripts = ["core/data.js", "kit.js", "welcome.js"].map(filename =>
  new vm.Script(fs.readFileSync(path.join(__dirname, "..", filename), "utf8"), {filename})
);

// No browser profile or persistent storage. The integration layer owns both
// navigation callbacks. Capture their arguments at the welcome page boundary.
function welcome(platform = "windows") {
  const listeners = {}, registrations = [], destinations = [];
  const listen = (type, handler) => (listeners[type] ??= []).push(handler);
  const node = id => ({
    id, dataset:{}, style:{setProperty(){}}, classList:{add(){},remove(){},toggle(){}},
    setAttribute(){}, removeAttribute(){}, focus(){}, select(){}, scrollIntoView(){},
    querySelector(){return null;}, querySelectorAll(){return [];}, addEventListener:listen
  });
  const input = {...node("registerName"), value:""};
  const root = node("root");
  Object.defineProperty(root, "innerHTML", {
    get(){return this.html;},
    set(html){
      this.html = html;
      const field = html.match(/<input\b[^>]*id="registerName"[^>]*>/)?.[0];
      if (field) input.value = field.match(/\bvalue="([^"]*)"/)?.[1] ?? "";
    }
  });
  const elements = {root, registerName:input, overlay:node("overlay"), toasts:node("toasts")};
  const document = {
    body:node("body"), activeElement:input, addEventListener:listen,
    getElementById:id => elements[id] ??= node(id),
    querySelector(){return null;}, querySelectorAll(){return [];}
  };
  const context = vm.createContext({
    document, localStorage:{getItem:()=>null}, addEventListener:listen,
    setTimeout:()=>1, clearTimeout(){}, crypto:{getRandomValues:a=>a.fill(3)}
  });
  context.window = context;
  for (const script of scripts) script.runInContext(context);
  const F = context.FrontierUI, {S, handlers:H} = F;
  S.platform = platform;
  S.screen = "register";
  S.registration = {...S.profile, name:""};
  F.completeRegistration = profile => registrations.push({...profile});
  F.finishBriefing = destination => destinations.push(destination);
  F.render();
  function emit(type, event = {}) {
    for (const handler of listeners[type] || [])
      handler({type, target:input, preventDefault(){}, ...event});
  }
  function typeName(value, isComposing = false) {
    input.value = value;
    emit("input", {isComposing});
  }
  return {F, S, H, input, registrations, destinations, emit, typeName};
}

test("创建页提供六种头像和棋色，仅 Windows 显示退出游戏", () => {
  for (const platform of ["windows", "android", "file"]) {
    const {F, input} = welcome(platform);
    const html = F.pages.register();
    assert.match(html, /id="registerName"/);
    assert.equal(input.value, "");
    assert.match(html, /创建角色/);
    assert.equal(html.includes('data-do="quit"'), platform === "windows");
    assert.doesNotMatch(html, /data-do="(?:dismiss|home|nav|briefFinish)"/);
    for (const action of ["registerAvatar", "registerColor"]) {
      const tags = [...html.matchAll(/<button\b[^>]*>/g)].map(m=>m[0])
        .filter(tag => tag.includes('data-do="' + action + '"'));
      assert.deepEqual(tags.map(tag=>tag.match(/data-v="([^"]*)"/)[1]), ["0","1","2","3","4","5"]);
      assert.equal(tags.filter(tag=>tag.includes('aria-pressed="true"')).length, 1);
    }
  }
});

test("拒绝空昵称，切换头像和棋色保留草稿，确认时再提交", () => {
  const {F, S, H, typeName, input, registrations} = welcome();
  const initial = {...S.profile};
  typeName("   ");
  H.registerConfirm();
  assert.equal(registrations.length, 0);
  typeName("风沙旅人");
  H.registerAvatar("5");
  H.registerColor("4");
  assert.equal(input.value, "风沙旅人");
  assert.deepEqual({...S.profile}, initial);
  assert.equal(registrations.length, 0);
  assert.match(F.pages.register(), /风沙旅人/);
  H.registerConfirm();
  assert.deepEqual(registrations, [{name:"风沙旅人", avatar:5, color:4}]);
});

test("中文输入法选词时回车不会提前创建角色", () => {
  const {H, typeName, emit, registrations} = welcome();
  emit("compositionstart");
  typeName("tuohuang", true);
  emit("keydown", {key:"Enter", isComposing:true, keyCode:229});
  emit("keydown", {key:"Enter", isComposing:false});
  H.registerConfirm();
  assert.equal(registrations.length, 0);
  typeName("拓荒", true);
  emit("compositionend");
  typeName("拓荒");
  H.registerConfirm();
  assert.deepEqual(registrations, [{name:"拓荒", avatar:0, color:0}]);
});

test("昵称预览按文本处理，普通回车提交，弹窗期间不会继续提交", () => {
  const {F, S, emit, typeName, registrations} = welcome();
  typeName('夏夜&"<a>');
  const html = F.pages.register();
  assert.ok(html.includes('夏夜&amp;&quot;&lt;a&gt;'));
  assert.equal(F.$("registerPreview").textContent,'夏夜&"a');
  S.modal = "confirm";
  emit("keydown", {key:"Enter"});
  S.modal = null;
  emit("keydown", {key:"Enter",keyCode:229});
  emit("keydown", {key:"Enter",repeat:true});
  assert.equal(registrations.length, 0);
  emit("keydown", {key:"Enter"});
  assert.deepEqual(registrations, [{name:'夏夜&"a',avatar:0,color:0}]);
});

test("随机昵称可直接提交，手动输入沿用十二字限制", () => {
  const random = welcome();
  random.H.registerRandom();
  assert.ok(random.input.value.trim());
  random.H.registerConfirm();
  assert.equal(random.registrations[0].name, random.input.value);
  const manual = welcome();
  manual.typeName("一二三四五六七八九十甲乙丙");
  manual.H.registerConfirm();
  assert.equal(manual.registrations[0].name, "一二三四五六七八九十甲乙");
});

test("入门概览解释双人规则，可回主菜单或开始教学局", () => {
  for (const destination of ["home", "guided"]) {
    const {F, S, H, destinations} = welcome();
    S.screen = "briefing";
    const html = F.pages.briefing();
    for (const text of [/创建|起点|停靠/, /(?:8|八)\s*回合/, /移除/, /盖放|盖牌/, /行动/, /采集/, /返回主菜单/, /开始教学局/])
      assert.match(html, text);
    assert.ok(html.includes('data-do="briefFinish" data-v="' + destination + '"'));
    H.briefFinish(destination);
    assert.deepEqual(destinations, [destination]);
  }
});
