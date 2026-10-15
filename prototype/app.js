(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const catalog = new Map(DemoCards.map(card => [card.id, card]));
  let state = CardGame.create(DemoCards.map(card => card.id));
  let drag = null, reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let logItems = ["指挥台已连接。拖动手牌开始拓荒。"];
  const handEl = $("hand"), playedEl = $("played-cards"), dropEl = $("drop-zone"), drawBtn = $("draw"), resetBtn = $("reset"), deckBtn = $("deck"), motionBtn = $("motion");

  function cardMarkup(card) {
    return `<span class="card-shell"><span class="card-cost">${card.cost}</span><span class="card-rarity"></span><span class="card-art"><img src="assets/cards.svg#${card.art}" alt=""></span><span class="card-title">${card.name}</span><span class="card-type">${card.type} · ${card.tag}</span><span class="card-copy">${card.description}</span><span class="card-flavor">“${card.flavor}”</span><span class="card-serial">NC—${card.serial}</span></span>`;
  }
  function createCard(id, played = false) {
    const card = catalog.get(id), el = document.createElement("button");
    el.className = "card"; el.type = "button"; el.dataset.id = id; el.style.setProperty("--accent", card.accent);
    el.setAttribute("aria-label", `${card.name}，费用 ${card.cost}，${card.description}`); el.innerHTML = cardMarkup(card);
    if (!played) { el.addEventListener("pointerdown", beginDrag); el.addEventListener("keydown", keyboardCard); }
    return el;
  }
  function handTransform(index, total, hover = false) {
    const middle = (total - 1) / 2, offset = index - middle;
    const spread = Math.min(82, Math.max(54, 640 / Math.max(total, 1)));
    const x = offset * spread, y = Math.abs(offset) * Math.min(5, 18 / Math.max(total, 1)), rotate = offset * Math.min(3.8, 15 / Math.max(total, 1));
    return `translateX(calc(-50% + ${x}px)) translateY(${hover ? -58 : y}px) rotate(${rotate * (hover ? .2 : 1)}deg) scale(${hover ? 1.16 : 1})`;
  }
  function positionHand() {
    [...handEl.children].forEach((el, i) => {
      if (drag && el.dataset.id === drag.id) return;
      el.style.transform = handTransform(i, state.hand.length, el.matches(":hover,:focus-visible")); el.style.zIndex = String(i + 1);
      el.onmouseenter = () => { if (!drag) { el.style.transform = handTransform(i, state.hand.length, true); el.style.zIndex = "100"; } };
      el.onmouseleave = () => { if (!drag) { el.style.transform = handTransform(i, state.hand.length); el.style.zIndex = String(i + 1); } };
      el.onfocus = el.onmouseenter; el.onblur = el.onmouseleave;
    });
  }
  function render(options = {}) {
    const current = new Map([...handEl.children].map(el => [el.dataset.id, el])); handEl.innerHTML = "";
    state.hand.forEach(id => handEl.append(current.get(id) || createCard(id))); positionHand();
    playedEl.innerHTML = ""; state.played.slice(-4).forEach((id, i) => { const el = createCard(id, true); el.style.setProperty("--played-rotate", `${(i - 1.5) * 5}deg`); playedEl.append(el); });
    dropEl.classList.toggle("has-played", state.played.length > 0); $("empty-hand").hidden = state.hand.length !== 0;
    $("hand-count").textContent = state.hand.length; $("deck-count").textContent = String(state.deck.length).padStart(2,"0"); $("played-count").textContent = String(state.played.length).padStart(2,"0");
    drawBtn.disabled = Boolean(state.dragging); resetBtn.disabled = Boolean(state.dragging); deckBtn.disabled = Boolean(state.dragging);
    if (options.log) addLog(options.log); else renderLog(); updateStatus();
  }
  function updateStatus() {
    const text = { ready:"指挥台就绪", drawn:"已抽取新卡牌", full:"手牌已满", empty:"牌堆已空", held:"选择部署区域", cancelled:"已取消部署", played:"部署完成" }[state.notice] || "指挥台就绪";
    $("status").textContent = text;
  }
  function addLog(text) {
    logItems.unshift(text); logItems = logItems.slice(0, 4); renderLog();
  }
  function renderLog() {
    const log = $("event-log"); log.innerHTML = "";
    logItems.forEach((entry, i) => { const li = document.createElement("li"); li.innerHTML = `<span>${String(i + 1).padStart(2,"0")}</span> ${entry}`; log.append(li); });
  }
  function dispatch(action, log) { state = CardGame.reduce(state, action); render({ log }); }

  function beginDrag(event) {
    if (drag || event.button !== 0) return; const el = event.currentTarget, id = el.dataset.id;
    state = CardGame.reduce(state, { type:"begin", id }); if (state.dragging !== id) return;
    const rect = el.getBoundingClientRect(); drag = { id, el, pointerId:event.pointerId, offsetX:event.clientX - rect.left, offsetY:event.clientY - rect.top, startRect:rect };
    el.setPointerCapture(event.pointerId); el.classList.add("is-dragging"); document.body.append(el); moveCard(event.clientX,event.clientY); setDropValid(event.clientX,event.clientY);
    el.addEventListener("pointermove", moveDrag); el.addEventListener("pointerup", endDrag); el.addEventListener("pointercancel", cancelDrag); drawBtn.disabled = resetBtn.disabled = deckBtn.disabled = true; updateStatus();
  }
  function moveCard(x,y){ drag.el.style.left = `${x - drag.offsetX}px`; drag.el.style.top = `${y - drag.offsetY}px`; drag.el.style.bottom = "auto"; drag.el.style.transform = "rotate(2deg) scale(1.08)"; }
  function moveDrag(event){ if (!drag || event.pointerId !== drag.pointerId) return; moveCard(event.clientX,event.clientY); setDropValid(event.clientX,event.clientY); }
  function insideDrop(x,y){ const r = dropEl.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; }
  function setDropValid(x,y){ const valid = insideDrop(x,y); dropEl.classList.toggle("is-valid",valid); $("zone-title").textContent = valid ? "松开以部署" : "部署你的下一步"; $("zone-description").textContent = valid ? "行动将被记录到拓荒日志" : "将手牌拖入此处，开始拓荒"; }
  function resetDropPrompt(){ dropEl.classList.remove("is-valid"); $("zone-title").textContent="部署你的下一步"; $("zone-description").textContent="将手牌拖入此处，开始拓荒"; }
  function clearDragListeners(el){ el.removeEventListener("pointermove",moveDrag); el.removeEventListener("pointerup",endDrag); el.removeEventListener("pointercancel",cancelDrag); }
  function endDrag(event){ if (!drag || event.pointerId !== drag.pointerId) return; const valid = insideDrop(event.clientX,event.clientY); valid ? commitPlay(event.clientX,event.clientY) : returnCard(); }
  function cancelDrag(){ if (drag) returnCard(); }
  function returnCard(){ const old = drag; clearDragListeners(old.el); resetDropPrompt(); state = CardGame.reduce(state,{type:"cancel"}); drag = null; old.el.classList.remove("is-dragging"); render({log:`「${catalog.get(old.id).name}」返回手牌。`}); }
  function commitPlay(x,y){ const old = drag, card = catalog.get(old.id); clearDragListeners(old.el); resetDropPrompt(); state = CardGame.reduce(state,{type:"play"}); drag = null; old.el.remove(); impact(x,y); render({log:`部署「${card.name}」—— ${card.type}行动。`}); }
  function impact(x,y){ if(reducedMotion)return; const el=document.createElement("span");el.className="impact";el.style.left=`${x}px`;el.style.top=`${y}px`;document.body.append(el);setTimeout(()=>el.remove(),550); }
  function keyboardCard(event){ if(event.key==="Enter"||event.key===" "){event.preventDefault(); const id=event.currentTarget.dataset.id; state=CardGame.reduce(state,{type:"begin",id}); state=CardGame.reduce(state,{type:"play"});render({log:`键盘部署「${catalog.get(id).name}」。`});} }
  function drawCard(){ const before=state, source=deckBtn.getBoundingClientRect(); state=CardGame.reduce(state,{type:"draw"}); if(state===before||state.notice==="full"||state.notice==="empty"){drawBtn.classList.remove("shake");void drawBtn.offsetWidth;drawBtn.classList.add("shake");render({log:state.notice==="full"?"手牌已达到 10 张上限。":"牌堆已经空了。"});return;} const id=state.hand.at(-1), card=catalog.get(id); render({log:`抽取「${card.name}」。`}); if(!reducedMotion){const target=[...handEl.children].find(el=>el.dataset.id===id).getBoundingClientRect(),ghost=createCard(id);ghost.classList.add("draw-ghost");ghost.style.left=`${source.left+(source.width-184)/2}px`;ghost.style.top=`${source.top}px`;ghost.style.transform="scale(.5) rotate(8deg)";document.body.append(ghost);requestAnimationFrame(()=>{ghost.style.transform=`translate(${target.left-source.left}px,${target.top-source.top}px) scale(1) rotate(0)`;ghost.style.opacity=".2"});setTimeout(()=>ghost.remove(),500);} }
  function reset(){ if(drag)return; state=CardGame.reduce(state,{type:"reset"});logItems=["新的拓荒演示已就绪。"];render(); }
  drawBtn.addEventListener("click",drawCard);deckBtn.addEventListener("click",drawCard);resetBtn.addEventListener("click",reset);motionBtn.addEventListener("click",()=>{reducedMotion=!reducedMotion;document.documentElement.classList.toggle("is-motion-reduced",reducedMotion);motionBtn.setAttribute("aria-pressed",String(reducedMotion));addLog(reducedMotion?"已启用简化动画。":"已恢复完整动画。");render();});
  addEventListener("keydown",e=>{if(e.key==="Escape"&&drag)returnCard();});addEventListener("blur",()=>{if(drag)returnCard();});addEventListener("resize",positionHand);
  render();
})();
