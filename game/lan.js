(function (F) {
  "use strict";
  const {S, $, esc, btn, icon, face, dot, levels, toast} = F;
  const PORT = 37682;
  const modes = ["open", "easy", "normal", "hard"];
  // The PC game is loaded from a virtual origin in its own WebView. Nothing
  // listens on this origin. Only the packaged top-level page owns the bridge.
  const desktop = location.origin === "https://frontier.invalid" && window.chrome?.webview;
  const loopback = !!desktop || ["127.0.0.1", "localhost"].includes(location.hostname);
  const android = loopback && !desktop && typeof window.frontierAndroidApi === "function";
  F.nativeDesktop = !!desktop;
  const web = location.protocol === "http:" || location.protocol === "https:";
  const guestOrigin = web && !loopback;
  const ticketOK = v => typeof v === "string" && /^[0-9a-f]{32,128}$/.test(v);
  const seatNumber = n => String(n + 1).padStart(2, "0");
  const short = v => String(v || "").replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "").slice(0, 64);
  const swatch = n => Number.isInteger(n) && n >= 0 && n < 6 ? n : 0;
  const me = () => ({name: F.clean(short(S.profile.name)) || "拓荒者", color: swatch(S.profile.color), avatar: swatch(S.profile.avatar)});
  const host = () => S.me === 0 && !S.remote;
  const currentSeat = () => S.room?.seats?.[S.me];
  const error = (code, message) => Object.assign(new Error(message), {code});
  const unavailable = () => error("NET", "暂时联系不上主机，请检查网络和房间开放状态。");

  // Keep private replies and first-join tickets out of UI state, links and logs.
  let token = "", remembered = null, pending = null;
  let planEdit = null;
  let panel = "hub", ready = false, active = null, saved = null;
  let links = [], address = "", rooms = [], scanning = false, discoveryError = "";
  let draft, seatIndex = 0, qrCache = null;
  let problem = "", failures = 0, busy = false, timer = 0, generation = 0, scanID = 0;
  let connecting = false, leaving = false, checkedWarning = "";
  const textAddress = url => url.slice(7, -1);

  // Validate the literal before handing it to the URL parser. Reject octal/hex,
  // credentials, extra path segments, queries, fragments and external hosts.
  function privateURL(value, fromHost = false) {
    if (typeof value !== "string") return "";
    const match = /^(?:http:\/\/)?((?:\d{1,3}\.){3}\d{1,3})(?::([1-9]\d{0,4}))?\/?$/i.exec(value.trim());
    if (!match) return "";
    const octets = match[1].split(".");
    const port = Number(match[2] || PORT);
    if (port > 65535 || octets.some(x => +x > 255 || String(+x) !== x)) return "";
    const [a,b] = octets.map(Number);
    const privateIP = a === 10 || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 169 && b === 254);
    // The Node host's explicit in-process test mode advertises this one loopback.
    if (!privateIP && !(fromHost && loopback && match[1] === "127.0.0.2" &&
        port === Number(location.port || 80))) return "";
    return "http://" + match[1] + ":" + port + "/";
  }

  // Only an explicit client-to-room visit may carry a public profile. QR codes,
  // clipboard links and the discovery list always use the bare room URL.
  const profileTag = "#profile=";
  function publicProfile(p) {
    if (!p || typeof p.name !== "string" || !p.name || p.name !== F.clean(short(p.name)) ||
        /[\uD800-\uDFFF]/u.test(p.name) || swatch(p.avatar) !== p.avatar || swatch(p.color) !== p.color) return null;
    return {name:p.name, avatar:p.avatar, color:p.color};
  }
  function savedProfile() {
    if (guestOrigin || S.remote || S.firstVisit) return null;
    const p = publicProfile(F.get("profile"));
    return p && p.name === S.profile.name && p.avatar === S.profile.avatar && p.color === S.profile.color ? p : null;
  }
  function receiveProfile() {
    const hash = location.hash;
    if (!hash?.startsWith(profileTag)) return null;
    try {
      history.replaceState(null, "", location.pathname);
    } catch {
      location.replace?.(location.pathname);
      return null;
    }
    if (!guestOrigin || !privateURL(location.origin) || hash.length > 256) return null;
    try {
      const p = JSON.parse(decodeURIComponent(hash.slice(profileTag.length)));
      return p && Object.keys(p).length === 3 ? publicProfile(p) : null;
    } catch { return null; }
  }
  // Strip the fragment before app startup. Import only for this visit. Saving
  // on the guest origin remains an explicit action in the profile editor.
  const carriedProfile = receiveProfile();

  function nonce() {
    if (!window.crypto?.getRandomValues) throw error("CLIENT", "此浏览器不支持安全随机数，请换用系统浏览器或游戏客户端。");
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), b=> b.toString(16).padStart(2, "0")).join("");
  }
  function credential(id) {
    if (!id || !S.remote) return null;
    const value = remembered?.room === id ? remembered : F.get("lan." + id);
    if (value?.room !== id || (!ticketOK(value.token) && !ticketOK(value.ticket))) return null;
    return value;
  }
  function remember(id, data) {
    if (!id || !S.remote) return;
    remembered = data ? {room:id, ...data} : null;
    if (!F.set("lan." + id, remembered) && data?.token)
      toast("无法保存席位，请保留本页以便重连。");
  }
  function roomOK(r) {
    return r && typeof r.id === "string" && /^[a-f0-9]{16}$/.test(r.id) &&
      r.version === 1 && typeof r.name === "string" && [2,3,4].includes(r.size) &&
      Number.isSafeInteger(r.rev) && Number.isInteger(r.free) && r.free >= 0 && r.free < r.size &&
      (!r.infected||r.infected===true&&r.enterprise===true) &&
      ["lobby","playing","end"].includes(r.phase) && typeof r.open === "boolean";
  }
  function brief(r) {
    if (!roomOK(r)) throw error("VERSION", "房间资料不兼容，请确认双方使用相同版本。");
    return {id:r.id, name:short(r.name), free:r.phase === "lobby" ? r.free : 0, phase:r.phase, open:r.open,
      rev:r.rev, version:1, size:r.size, round:Number.isInteger(r.round) ? r.round : 0,
      ...(Number.isSafeInteger(r.planRev)&&r.planRev>0?{planRev:r.planRev}:{}),
      ...(r.enterprise===true?{enterprise:true}:{}),...(r.infected===true?{infected:true}:{})};
  }
  function summary(room) {
    const status = room.phase === "lobby" ? (room.free ? "空位 " + room.free : "已满座") :
      room.phase === "end" ? "已结算" : "第 " + room.round + " 回合";
    return (F.plans?.name(room)||"铸基者")+" · "+room.size + " 人桌 · " + status;
  }
  const hasSeat = r => r?.open && r.free > 0 && r.phase === "lobby";
  const waiting = new Map();
  let serial = 0, roomWorkerRequested = false;
  if (desktop) desktop.addEventListener("message", ({data}) => {
    const done = waiting.get(data?.id);
    if (done) done(data.result);
  });
  function nativeRequest(body, signal) {
    const id = ++serial;
    return new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(unavailable()), {once:true});
      if (desktop) {
        roomWorkerRequested = true;
        waiting.set(id, resolve);
        desktop.postMessage({id, body});
      } else {
        Promise.resolve(window.frontierAndroidApi(body)).then(resolve, reject);
      }
    }).finally(() => waiting.delete(id));
  }
  async function api(body, timeout) {
    if (!web) throw error("FILE", "直接打开文件仅支持单机。请从游戏客户端开房。");
    const controller = new AbortController();
    const abort = setTimeout(()=>controller.abort(), timeout || (body.op === "discover" ? 4800 : 8500));
    let result;
    try {
      if (desktop || android) {
        result = await nativeRequest(body, controller.signal);
      } else {
        const res = await fetch("/api", {
          method:"POST", mode:"same-origin", credentials:"same-origin", cache:"no-store",
          redirect:"error", referrerPolicy:"same-origin", signal:controller.signal,
          headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)
        });
        result = await res.json();
        if (!res.ok && result?.ok !== false) throw unavailable();
      }
    } catch { throw unavailable(); }
    finally { clearTimeout(abort); }
    if (result?.ok !== true) {
      if (result?.ok !== false) throw error("VERSION", "没有收到有效的房间资料，请检查主机版本。");
      // Never print a raw server response, request, or credential in the UI.
      const message = short(result.error).replace(/[a-f\d]{32,}/ig,"…");
      throw error(result.code, message || "操作没有完成，请刷新房间。");
    }
    return result;
  }

  // A write invalidates outstanding read-only requests. A late poll must never
  // replace a newer revision, restart a suspended room, or dismiss a selection.
  function invalidate() {
    generation++;
    clearTimeout(timer);
    connecting = false;
    scanID++;
    scanning = false;
  }
  function schedule() {
    clearTimeout(timer);
    if (!token || busy || document.hidden || leaving) return;
    const wait = failures ? Math.min(8000, 1100 * 2 ** Math.min(failures,3)) : 1450;
    timer = setTimeout(poll, wait);
  }
  function retryWelcome(auto) {
    clearTimeout(timer);
    if (token || !S.remote || leaving || document.hidden || S.screen !== "lan" || panel !== "welcome") return;
    timer = setTimeout(() => {
      if (S.modal) retryWelcome(auto);
      else hello(auto);
    }, 5000);
  }
  function repaint() {
    if (S.screen === "lan") {
      const y = $("ln-scroll")?.scrollTop || 0;
      const overlayY = document.querySelector(".ln-modal .dialog-body")?.scrollTop || 0;
      const input = document.activeElement;
      // Updating a room must not discard edits to a profile or a confirmation.
      if (S.modal && !S.modal.startsWith("ln")) $("root").innerHTML = F.pages.lan();
      else F.render();
      if (!S.modal && ["ln-address","ln-name"].includes(input?.id)) {
        const field = $(input.id);
        field?.focus({preventScroll:true});
        field?.setSelectionRange(input.selectionStart, input.selectionEnd);
      }
      if ($("ln-scroll")) $("ln-scroll").scrollTop = y;
      const body = document.querySelector(".ln-modal .dialog-body");
      if (body) body.scrollTop = overlayY;
    } else if (S.modal === "lnManage" || S.modal === "lnSeat") {
      const y = document.querySelector(".ln-modal .dialog-body")?.scrollTop || 0;
      F.overlay();
      const el = document.querySelector(".ln-modal .dialog-body");
      if (el) el.scrollTop = y;
    }
  }
  function status() {
    if (!S.room) return;
    const old = $("ln-offline");
    if (!failures || S.screen !== "game") { old?.remove(); return; }
    if (old) return;
    const bar = document.createElement("div");
    bar.id = "ln-offline";
    bar.className = "ln-offline";
    bar.setAttribute("role","status");
    bar.innerHTML = icon("lan") + "连接中断，正在重连" + btn("lnManage", "", "查看房间", "ln-link");
    document.body.appendChild(bar);
  }
  function setBusy(value) {
    S.busy = busy = value;
    for (const el of document.querySelectorAll(".ln-page,.ln-modal"))
      el.setAttribute("aria-busy", String(value));
  }
  function reset() {
    invalidate();
    $("ln-offline")?.remove();
    token = ""; pending = null; planEdit = null; links = []; qrCache = null; failures = 0;
    S.room = null; S.me = null;
    if (S.mode === "lan") {
      S.v = null; S.pick = null; S.group = ""; S.sheet = ""; S.focus = null;
      S.mode = "solo"; S.busy = false;
    }
    problem = "";
  }
  function record(data) {
    if (typeof data.local !== "boolean" || (data.local && guestOrigin))
      throw error("VERSION", "主机地址不匹配，请使用房主提供的局域网地址。");
    S.remote = !data.local;
    S.platform = data.local && ["windows","android"].includes(data.platform) ? data.platform : "web";
    active = data.room ? brief(data.room) : null;
    saved = data.local && data.save ? {...brief(data.save), canReconnect:data.save.canReconnect === true} : null;
    links = data.local && active?.phase === "lobby" && active.open && Array.isArray(data.links)
      ? [...new Set(data.links.map(link=>privateURL(link,true)).filter(Boolean))] : [];
    if (!links.length) qrCache = null;
    ready = true;
    if (data.warning && data.local && data.warning !== checkedWarning) {
      checkedWarning = data.warning;
      toast(short(data.warning), 5000);
    }
  }
  function accept(data, entering = false) {
    const {room, me:index, game} = data;
    if (!roomOK(room) || !ticketOK(data.token) || !Number.isInteger(index) ||
        !Array.isArray(room.seats) || room.seats.length !== room.size ||
        index < 0 || index >= room.size || (index === 0) !== data.local ||
        (room.phase !== "lobby" && (!game || !Array.isArray(game.options) || game.seat !== index)) ||
        (room.phase === "lobby" && game != null))
      throw error("VERSION", "席位资料不完整，请更新客户端或重新连接。");
    const prev = S.room;
    if (prev && (prev.id !== room.id || room.rev < prev.rev || index !== S.me)) return;
    const seats = room.seats.map((p,i) => {
      if (!p || !["host","guest","bot","open"].includes(p.kind) || typeof p.name !== "string")
        throw error("VERSION", "席位资料不完整，请重新连接。");
      return {seat:i, name:short(p.name), kind:p.kind, avatar:swatch(p.avatar), color:swatch(p.color),
        bot:p.kind === "bot", difficulty:modes.slice(1).includes(p.difficulty) ? p.difficulty : "normal",
        ready:!!p.ready, online:!!p.online, reserved:!!p.reserved};
    });
    const oldLinks = links.join(), restored = failures > 0;
    const changed = entering || !prev || room.rev !== prev.rev;
    const presence = seats.some((s,i)=>s.online !== prev?.seats[i]?.online);
    const newlyManaged = seats[index].reserved && !prev?.seats[index]?.reserved;
    record(data);
    if (token !== data.token) {
      token = data.token;
      remember(room.id,{token});
    }
    S.room = {...active,seats}; S.me = index; S.mode = "lan";
    failures = 0; problem = "";
    status();
    if (game) {
      if (changed || S.screen !== "game") {
        const keep = S.screen === "game" && ["lnManage","lnSeat","confirm"].includes(S.modal) ? S.modal : null;
        if (S.screen !== "game") S.modal = null;
        F.syncGame(game);
        if (keep && !S.modal && keep !== "confirm") F.open(keep);
      } else if (presence || restored || oldLinks !== links.join()) {
        // Presence can change without a game revision. Keep the current map,
        // selected action and scroll positions intact.
        if (presence) for (const p of seats) {
          if (p.bot || p.online === prev.seats[p.seat].online) continue;
          const label = document.querySelector('.player-pill[data-v="'+p.seat+'"] .r-info small');
          if (label) label.textContent = !p.online ? "离线" : p.seat === game.first ? "先手" : "玩家";
        }
        repaint();
      }
      if (newlyManaged && room.phase !== "end" && !S.modal) F.open("lnManage");
    } else if (panel !== "lobby" || S.screen !== "lan") {
      panel = "lobby"; F.go("lan");
    } else if (changed || presence || restored || oldLinks !== links.join()) repaint();
    if (prev && !game && index>0 && prev.id===room.id && (prev.planRev||0)!==(room.planRev||0)) {
      toast("房主调整了拓荒计划，请查看后重新准备。",5200);
    } else if (restored) toast("连接已恢复");
  }

  function disconnected(err) {
    if (err.code === "AUTH" || (err.code === "CLOSED" && host())) {
      if (err.code === "AUTH") remember(S.room?.id, null);
      reset();
      active = null;
      panel = S.remote ? "welcome" : "hub";
      F.go("lan");
      if (err.code === "AUTH") toast("席位已失效，请重新进入房间。");
      if (!busy) hello(false);
      return;
    }
    failures++;
    problem = err.code === "CLOSED" ? "房主已暂停或关闭局域网。重新开放后将自动连接。" : err.message;
    if (failures === 1) { repaint(); status(); }
  }
  async function poll() {
    if (busy || connecting || !token || leaving) return;
    connecting = true;
    clearTimeout(timer);
    const run = generation;
    try {
      const data = await api({op:"poll",token});
      if (run === generation) accept(data);
    } catch (e) {
      if (run === generation) disconnected(e);
    } finally {
      if (run === generation) { connecting = false; schedule(); }
    }
  }

  async function discover() {
    if (!ready || S.remote || busy || panel !== "hub" || S.screen !== "lan") return;
    const run = ++scanID;
    scanning = true; discoveryError = "";
    function refreshList() {
      if ($("ln-discovery")) $("ln-discovery").innerHTML = nearby();
    }
    refreshList();
    try {
      const data = await api({op:"discover"});
      if (run !== scanID) return;
      rooms = (Array.isArray(data.rooms) ? data.rooms : []).slice(0,32)
        .filter(r=>roomOK(r) && r.phase === "lobby" && r.open && privateURL(r.url))
        .map(r=>({...brief(r),url:privateURL(r.url)}));
    } catch {
      if (run === scanID) { rooms = []; discoveryError = "搜索失败，仍可直接输入房主地址。"; }
    } finally {
      if (run === scanID) { scanning = false; refreshList(); }
    }
  }

  async function hello(auto = true) {
    if (busy || token || !web || leaving) return;
    invalidate();
    const run = generation;
    connecting = true; problem = "";
    if (S.screen === "lan") repaint();
    try {
      const result = await api({op:"hello"});
      if (run !== generation) return;
      record(result);
      if (S.remote) {
        panel = "welcome";
        const last = credential(active?.id);
        if (active?.phase === "lobby" && !last && !carriedProfile && S.firstVisit && F.enterRegistration?.()) return;
        if (S.screen !== "lan") F.go("lan");
        if (auto && last && (last.token || active?.phase === "lobby") && !last.away && !S.modal) return enter();
      } else if (S.screen === "home" && !S.modal ||
          S.screen === "register" && S.platform === "windows" && !S.modal && !document.getElementById("welcomeView")?.querySelector('[data-do="quit"]')) F.render();
    } catch (e) {
      if (run !== generation) return;
      ready = false; active = saved = null;
      problem = S.remote ? e.message : "未连接本机主机，请从客户端启动，或直接输入朋友的局域网地址。";
      if (e.code === "NET" || e.code === "CLOSED") retryWelcome(auto);
    } finally {
      if (run === generation) {
        connecting = false;
        if (S.screen === "lan") {
          repaint();
          if (ready && !S.remote && !desktop && !android) discover();
        }
      }
    }
  }
  async function init() {
    S.remote = guestOrigin;
    // Solo play never starts the room process, even to check for an old save.
    if (desktop) { S.platform = "windows"; return; }
    if (S.platform !== "windows") S.platform = web ? "web" : "file";
    if (carriedProfile) S.profile = carriedProfile;
    if (S.remote) { panel = "welcome"; F.go("lan"); }
    await hello();
  }
  function open() {
    if (!token && !["home","lan"].includes(S.screen)) return;
    if (busy || leaving) return;
    if (token) {
      if (S.room?.phase === "lobby") { panel = "lobby"; F.go("lan"); }
      else if (S.v) F.syncGame(S.v);
      return poll();
    }
    panel = S.remote ? "welcome" : "hub";
    rooms = []; discoveryError = desktop || android ? "点击刷新，搜索同一网络里开放的房间。" : ""; problem = "";
    F.go("lan");
    return hello();
  }

  // Only one mutation at a time. Resending the same command after a lost
  // response must use the same request ID (especially a guest's initial join).
  async function submit(req, retry = true) {
    try { return await api(req); }
    catch (e) {
      if (e.code !== "NET" || !retry) throw e;
      return api(req);
    }
  }
  async function write(body) {
    if (busy || leaving) return false;
    const {op} = body;
    const initial = ["create","join","resume","poll"].includes(op);
    const retiring = op === "leave" || op === "close";
    if (!initial && (!token || !S.room)) return false;
    invalidate();
    setBusy(true);
    let refresh = false, recheck = false, retrySeat = false;
    try {
      const req = {...body};
      if (!initial) req.token = token;
      if (op !== "poll" && !req.id) req.id = nonce();
      if (op === "act") {
        if (pending?.rev === req.rev && pending.action.id === req.action.id) req.id = pending.id;
        pending = req;
      }
      const data = await submit(req, !retiring && op !== "poll");
      if (retiring) {
        if (op === "leave") remember(S.room.id, S.room.phase === "lobby" ? null : {token,away:true});
        record(data);
        reset();
        if (S.remote) { panel = "welcome"; F.go("lan"); }
        else { F.handlers.home(); toast("房间已挂起，可从局域网联机继续。"); }
      } else {
        pending = null;
        accept(data,initial);
        if (op === "act") F.sound?.("piece");
        if (op === "resume" && S.room.seats.some(p=>p.kind === "guest" || p.reserved)) {
          if (S.room.open) toast("已恢复联机。原玩家可以用原地址重新连接。", 4700);
          else if (S.room.phase !== "lobby") toast("已在本机恢复。需要重连时，请挂起后在大厅选择恢复联机。", 5200);
        }
      }
      return true;
    } catch (e) {
      const msg = e.code ? e.message : "无法同步房间，请重试。";
      if (op === "act" && e.code !== "NET") pending = null;
      if (initial) {
        if (e.code === "AUTH" || (op === "join" && !["NET","VERSION"].includes(e.code)))
          remember(active?.id,null);
        problem = msg;
        recheck = ["BUSY","AUTH","FULL","CLOSED","NO_SAVE","PHASE"].includes(e.code) || (op === "create" && e.code === "NET");
        retrySeat = (op === "poll" || op === "join") && e.code === "NET";
        if (recheck && panel === "create") panel = "hub";
        repaint();
      } else if (["AUTH","CLOSED","NET"].includes(e.code)) {
        disconnected(e);
        refresh = !!token;
        recheck = !token;
      } else refresh = true;
      toast(e.code === "STALE" ? (["plan","ready","start"].includes(op)?"拓荒计划已更新，请先核对当前选择。":"牌桌已更新，请按新局面重新选择。") : msg, 4000);
      return false;
    } finally {
      setBusy(false);
      if (refresh) await poll();
      else if (recheck) await hello(false);
      else if (retrySeat) retryWelcome(true);
      else schedule();
    }
  }
  function enter() {
    if (!active || !ready || busy || !S.remote || token || S.screen !== "lan") return;
    const old = credential(active.id);
    if (old?.token) return write({op:"poll",token:old.token});
    if (active.phase !== "lobby" || !active.open) return;
    if (!old?.ticket && !hasSeat(active)) return hello(false);
    const ticket = old?.ticket || nonce();
    remember(active.id,{ticket});
    return write({op:"join",profile:me(),roomId:active.id,id:ticket});
  }
  function act(id) {
    if (!token || busy || S.mode !== "lan" || S.screen !== "game" || typeof id !== "string") return;
    if (failures) { toast("正在恢复连接，请核对局面后再行动。"); return poll(); }
    if (currentSeat()?.reserved) return manage();
    if (!S.v?.options?.some(o=>o.id===id)) { toast("这项操作已变更，请重新选择。"); return poll(); }
    return write({op:"act",rev:S.room.rev,action:{id}});
  }
  let quitConfirmed = false;
  function finishExit(confirmed) {
    quitConfirmed = confirmed;
    reset();
    leaving = true;
    panel = "quit";
    F.go("lan");
    const dedicated = F.identifyWindow?.();
    // --app windows normally close through the native launcher. If the host
    // already exited, a single-page app window can still dismiss itself.
    if (dedicated || window.matchMedia?.("(display-mode: standalone)")?.matches)
      setTimeout(()=>{try { window.close?.(); } catch {}}, confirmed ? 650 : 100);
  }
  async function shutdown() {
    if (S.platform !== "windows" || !loopback || S.remote || busy || leaving) return;
    invalidate();
    setBusy(true);
    let liveRoom = !!(S.room || active);
    try {
      if (desktop) {
        if (liveRoom) {
          const owner = token || (await api({op:"resume"})).token;
          await api({op:"shutdown",token:owner});
        }
        desktop.postMessage({command:"close"});
        leaving = true;
        return;
      }
      let owner = token;
      if (!owner) {
        const info = await api({op:"hello"},2200);
        liveRoom = !!info.room;
        if (liveRoom) owner = (await api({op:"resume"})).token;
      }
      await api({op:"shutdown",...(owner ? {token:owner} : {})});
      finishExit(true);
    } catch (e) {
      if (desktop) { toast(e.code === "NET" ? "暂时无法确认联机存档，请重试或关闭窗口。" : e.message,4400); return; }
      if (e.code !== "NET" && e.code !== "CLOSED") { toast(e.message,4400); return; }
      try {
        await api({op:"hello"},1300);
        toast("本机游戏仍在运行，请再试一次或从托盘保存并退出。",5000);
      } catch (probe) {
        if (probe.code === "CLOSED") finishExit(true);
        else if (probe.code === "NET" && !liveRoom) finishExit(false);
        else toast("联机房间暂时无法确认保存状态。请从托盘查看主机或重试。",5000);
      }
    } finally { setBusy(false); schedule(); }
  }

  function exit() {
    if (!token || busy) return;
    const roomId = S.room.id, phase = S.room.phase;
    if (failures) {
      F.ask("暂时离开", "未能联系主机。本次只退出当前页面，无法通知房主。稍后可用原设备重连。", "暂离", ()=>{
        if (S.room?.id !== roomId) return;
        if (S.remote) remember(roomId,{token,away:true});
        reset();
        if (S.remote) { panel = "welcome"; F.go("lan"); hello(false); }
        else F.handlers.home();
      });
      return;
    }
    const own = host();
    const body = own ? "保存全桌进度并暂停联机。下次可从联机大厅恢复。" +
      (phase !== "lobby" && S.room.seats.some(p=>p.kind === "guest" || p.reserved) ? "选择「恢复联机」即可让原玩家重连。" : "") :
      phase === "lobby" ? "离开后席位会腾空，其他玩家可以入座。" :
      phase === "end" ? "本局已结束，房主会保留结算记录。" :
      "离开后电脑将暂时托管你的席位。使用同一浏览器和地址重连，可以取回控制。";
    F.ask(own ? "挂起房间" : "离开房间",body,own ? "保存并挂起" : "离开",()=>{
      if (S.room?.id !== roomId || S.room.phase !== phase) return toast("房间状态变了，请重新确认。");
      return write({op:own ? "close" : "leave"});
    });
  }
  function manage() {
    if (S.room && !busy) F.open("lnManage");
  }
  function back() {
    if (S.screen !== "lan") return false;
    if (busy || leaving) return true;
    if (S.modal) { F.handlers.dismiss(); return true; }
    if (token) { exit(); return true; }
    if (S.remote) return false; // Native Android back loads its actual loopback URL.
    invalidate();
    if (panel === "create") { panel = "hub"; problem = ""; F.go("lan"); if (!desktop && !android) discover(); }
    else F.handlers.home();
    return true;
  }
  function navigate(value) {
    if (S.screen !== "lan" || panel !== "hub" || token || busy || leaving || S.remote) return;
    const url = privateURL(value);
    if (!url) {
      toast("请填写内网 IPv4 和端口，例如 192.168.1.8:37682。");
      $("ln-address")?.focus();
      return;
    }
    if (url === privateURL(location.origin)) return hello(false);
    if (active && !S.remote) return toast("请先返回并挂起本机房间，再加入其他桌。");
    const profile = savedProfile();
    invalidate();
    idle();
    location.assign(profile ? url + profileTag + encodeURIComponent(JSON.stringify(profile)) : url);
  }

  // Views. The lobby and the in-game room panel share the same seat renderer.
  const action = (key, glyph, label, cls="plain", disabled=false, value="") =>
    btn("ln"+key,value,(glyph ? icon(glyph) : "") + esc(label),cls+" ln-btn",disabled);
  function identity(inline = false) {
    const p = me();
    if (inline) {
      const tint = `<i style="background:${F.colors[p.color]}" title="${F.colorNames[p.color]}色棋子"></i>`;
      return btn("lnProfile","",face(p.avatar)+tint+`<b>${esc(p.name)}</b>`+icon("edit"),
        "ln-badge",false,"编辑玩家档案 · "+p.name+" · "+F.colorNames[p.color]+"色棋子");
    }
    return btn("lnProfile","",face(p.avatar)+`<span>${esc(p.name)}</span>`+icon("edit"),
      "ln-person",false,"编辑玩家档案 · "+p.name);
  }
  function header() {
    const title = panel === "hub" ? "局域网联机" : panel === "create" ? "创建房间" :
      panel === "lobby" ? S.room.name : active && active.phase !== "lobby" ? "房间重连" : "加入房间";
    const label = panel === "create" ? "返回" : token ? (host() ? "挂起" : "离开") : S.remote ? "返回本机" : "主菜单";
    return `<header class="ln-head">
      ${action("Back","back",label,"ln-glass")}
      <h1>${esc(title)}</h1>
      <div class="ln-tools">${panel === "hub" ? identity() : ""}${btn("help","3",icon("help"),"ln-glass ln-help",false,"局域网指南")}</div>
    </header>`;
  }
  function paper(title, content, extra = "", cls = "") {
    return `<section class="ln-paper ${cls}"><header class="ln-ribbon"><h2>${esc(title)}</h2>${extra}</header>
      <div class="ln-content">${content}</div></section>`;
  }
  function note(text, attention=false) {
    return text ? `<p class="ln-note${attention ? " ln-warn" : ""}" role="status">${esc(text)}</p>` : "";
  }
  function manual() {
    return `<div class="ln-join">
      <label for="ln-address">输入房主地址</label>
      <div class="ln-inline"><input id="ln-address" type="text" inputmode="url" placeholder="192.168.1.8:37682" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" maxlength="48" value="${esc(address)}">
      ${action("Go","next","连接","gold")}</div>
      ${note("可粘贴完整地址。省略端口时使用 37682。")}
    </div>`;
  }
  function nearby() {
    const message = !web ? "文件模式无法自动搜索，请直接输入房主地址。" : !ready ?
      (connecting ? "正在连接本机…" : "可手动连接房主。") :
      scanning ? "正在搜索附近房间…" : discoveryError || "暂未发现房间。请确认房主已开放局域网。";
    return `<div class="ln-inline ln-discover-title"><h3>附近房间</h3>
      ${web ? action("Scan","load",scanning || connecting ? "搜索中" : "刷新","ln-link",scanning || connecting) : ""}
      </div><div class="ln-rooms" role="status">${rooms.length ? rooms.map(r=>
        btn("lnVisit",r.url,`<span class="ln-room-info"><b>${esc(r.name)}</b><small>${esc(summary(r))} · ${esc(textAddress(r.url))}</small></span>`
         + `<span class="ln-access">${hasSeat(r) ? "进入" : "查看"}${icon("next")}</span>`,"ln-nearby")).join("") :
        `<div class="ln-empty">${icon("lan")}<span>${esc(message)}</span></div>`}</div>`;
  }
  function hub() {
    const old = active || saved;
    const profile = savedProfile();
    const notice = profile ? note("连接后将沿用游戏昵称「"+profile.name+"」、头像和棋子颜色。入座前可以修改。") : "";
    const restoreLan = !active && saved?.canReconnect;
    const paused = old ? `<div class="ln-last"><small>${active ? "本机正在托管" : "上次挂起"}</small><b>${esc(old.name)}</b>
      <span>${esc(summary(old))}${restoreLan ? " · 仅原玩家可重连" : ""}</span>
      <div class="ln-restore">${restoreLan ? action("Resume","lan","恢复联机","gold",false,"1") : ""}
        ${action("Resume","load",active ? "返回房间" : restoreLan ? "仅本机恢复" : "恢复房间",restoreLan ? "ln-glass" : "gold")}</div></div>` : "";
    const local = `<div class="ln-host-intro"><div class="ln-insignia">${icon("people")}</div>
      <h2>在本机开桌</h2><p>邀同一网络的朋友入座，<br>空位可由电脑补齐。</p></div>
      ${paused}
      ${!web ? note("当前为文件模式。使用 Windows 或安卓客户端可以开房。") :
        active ? note("挂起当前房间后，可以创建或加入另一桌。") :
        ready ? action("New","plus","创建房间",old ? "ln-glass" : "gold") :
        action("Refresh","load",connecting ? "正在连接…" : "重试连接","ln-glass",connecting)}
      ${note(problem,true)}`;
    return `<div class="ln-layout ln-hub"><section class="ln-host">${local}</section>
      ${paper("加入朋友",`<div id="ln-discovery">${nearby()}</div>${manual()}${notice}`, '<small>同一局域网</small>',"ln-find")}
    </div>`;
  }
  function welcome() {
    const last = credential(active?.id);
    const reconnectOnly = active && active.phase !== "lobby";
    const canJoin = ready && active?.open && (last?.token || (!reconnectOnly && (last?.ticket || hasSeat(active))));
    const label = last?.token ? "回到原席位" : last?.ticket ? "重试入座" : "加入房间";
    const explanation = !ready ? (connecting ? "正在连接房主…" : "请确认房主已开放局域网。") :
      !active?.open ? "请等待房主开放房间。" :
      last?.token ? "已在此设备找到你的席位，可恢复连接。" :
      active.phase === "end" ? "对局已经结束，原玩家可以重连查看结算。" :
      reconnectOnly ? "本局已开始。仅限原玩家使用原设备和原地址重新连接。" :
      last?.ticket ? "上次加入未收到确认，请重试。" :
      !active.free ? "目前已满座。请房主为你留一个真人席位。" :
      carriedProfile === S.profile ? "已沿用本机的游戏昵称、头像和棋子颜色，入座前可以修改。" : "入座前可以更换昵称、头像和棋子颜色。";
    const main = `<div class="ln-welcome">
      <div class="ln-insignia">${icon("lan")}</div>
      <h2>${esc(active?.name || "连接房间")}</h2>
      <span>${active ? esc(summary(active)) + " · " : ""}${esc(location.host)}</span>
      ${last || reconnectOnly ? "" : identity(true)}
      <p>${esc(explanation)}</p>
      ${note(problem,true)}
      <div class="ln-actions">${action("Refresh","load","刷新","plain",connecting)}
      ${reconnectOnly && !last?.token ? "" : action("Enter",last ? "load" : "next",label,"gold",!canJoin || connecting)}</div>
    </div>`;
    return `<div class="ln-layout ln-single">${paper(reconnectOnly ? "原席位重连" : "来访登记",main,'<small>局域网</small>')}</div>`;
  }
  function choice(key, v, label, on) {
    return btn("ln"+key,v,esc(label),on ? "ln-on" : "").replace("<button ","<button aria-pressed=\""+on+"\" ");
  }
  function createPage() {
    const {size, open, name} = draft;
    const seats = draft.levels.slice(0,size-1).map((level,i)=>`<div class="ln-config-seat">
      <span class="ln-seat-no">${seatNumber(i+1)}</span>
      <b>${level === "open" ? icon("people")+"真人" : icon("bot")+"电脑"+(F.tactics?`<small class="ln-approach">${F.tactics[level].short}</small>`:"")}</b>
      <div class="ln-tabs" role="group" aria-label="席位 ${i+2} · 真人或电脑难度">${modes.map(m=>btn("lnLevel",i+":"+m,m==="open"?"真人":(F.grade?.(m)||"")+levels[m],level===m?"ln-on":"",false,m==="open"?"预留真人席位":levels[m]+"电脑　"+(F.tactics?.[m]?.detail||""),level===m)).join("")}</div>
    </div>`).join("");
    const content = `${F.plans?F.plans.panel(draft,"lnEdition"):''}<div class="ln-create-fields">
      <label>房间名<input id="ln-name" maxlength="32" autocomplete="off" placeholder="${esc(me().name)}的房间" value="${esc(name)}"></label>
      <div><b>对局人数</b><div class="ln-tabs" role="group" aria-label="对局人数">${[2,3,4].map(n=>choice("Size",n,n+" 人",size===n)).join("")}</div></div>
      </div>
      <div class="ln-config">
        <div class="ln-config-seat"><span class="ln-seat-no">01</span>${identity(true)}<span>房主 · 你</span></div>${seats}
      </div>
      <div class="ln-inline ln-privacy"><div><b>开放局域网</b>
        ${note(open ? "同网可见，仅在可信网络开放。" : "可稍后在大厅开放。")}</div>
        ${btn("lnToggleDraft","",open ? "开放" : "关闭","ln-switch"+(open ? " ln-on" : ""),false,"创建时开放局域网").replace("<button ",`<button aria-pressed="${open}" `)}
      </div>
      ${note(problem,true)}
      <div class="ln-actions">${action("Back","","返回","plain")}${action("Create","plus",open ? "创建并开放" : "创建房间","gold")}</div>`;
    return `<div class="ln-layout ln-single ln-creation${F.plans?' with-plan':''}">${paper("安排席位",content,"<small>"+(F.plans?F.plans.name(draft):"铸基者")+" · 8 回合</small>")}</div>`;
  }
  function seatStatus(p) {
    if (p.kind === "open") return "等待入座";
    if (p.bot) return (p.reserved ? (p.online ? "玩家在线 · " : "玩家离线 · ") : "") + levels[p.difficulty] + "电脑";
    if (p.kind === "host") return "房主";
    if (!p.online) return "已离线";
    return S.room.phase !== "lobby" ? "在线" : p.ready ? "已准备" : "未准备";
  }
  function seats() {
    const canEdit = host() && S.room.phase !== "end";
    return `<ol class="ln-seats">${S.room.seats.map((p,n)=>{
      const free = p.kind === "open";
      const flag = !free && (p.bot || (p.online && p.ready)) ? " ln-ok" : "";
      const editable = canEdit && n>0;
      const title = p.name + (p.reserved ? " · 托管" : "");
      return `<li class="ln-seat${free ? " ln-vacant" : ""}">
        ${free ? `<span class="ln-blank">${icon("people")}</span>` : face(p.avatar)}
        <div class="ln-who"><div>${free ? `<span class="ln-seat-no">${seatNumber(n)}</span>` : dot(p)}
        <b>${esc(title)}</b>${S.me===n ? '<small>你</small>' : ""}</div>
        <span class="ln-seat-state${flag}">${p.bot ? icon("bot") : ""}${esc(seatStatus(p))}</span></div>
        ${editable ? action("Seat","edit",free ? "设席" : "调整","ln-seat-button",!!failures,n) : ""}
      </li>`;
    }).join("")}</ol>`;
  }
  const inLobby = () => host() && S.screen === "lan" && panel === "lobby" && S.room?.phase === "lobby";
  function lobbyInvite() {
    if (!inLobby()) return "";
    const open = S.room.open;
    return `<div class="ln-invite">
      <div class="ln-inline"><h3>联机邀请</h3>${action("Toggle","",open ? "关闭局域网" : "开放局域网","ln-link",!!failures,open ? "0" : "1")}</div>
      ${!open ? note("房间仅在本机可用。开放后朋友可以搜索或扫码加入。") :
        !links.length ? note("没有可用的内网地址，请检查 Wi-Fi 后重新开放。",true) :
        `<div class="ln-address"><span>${esc(textAddress(links[0]))}</span>
        ${btn("lnCopy",0,icon("copy"),"ln-link",false,"复制房间地址")}
        ${action("QR","expand","二维码","ln-seat-button",false,"0")}</div>
        ${note(links.length>1 ? "本机有多个地址，可在二维码中切换。" : "朋友可扫码或在浏览器打开此地址。")}`}
    </div>`;
  }
  function connection() {
    return !failures ? "" : `<div class="ln-alert">${note(problem || "连接中断，正在重试。",true)}
      ${action("Retry","load","立即重连","plain")}</div>`;
  }
  function lobby() {
    const room = S.room, own = host(), self = currentSeat();
    const startable = room.seats.every(p=>p.kind!=="open" && p.ready && p.online);
    const reason = room.free ? "还有 " + room.free + " 个空位，等待朋友或添加电脑。" :
      startable ? "玩家已到齐，可由房主开始对局。" : "等待所有真人上线并准备。";
    const commands = own ? action("Start","play","开始对局","gold",!startable || !!failures) :
      action("Ready",self.ready ? "close" : "tick",self.ready ? "取消准备" : "准备",self.ready ? "plain" : "gold",!!failures,self.ready ? "0" : "1");
    return `<div class="ln-layout ln-lobby">${paper("玩家席位",
      connection()+seats()+`<div class="ln-start"><span>${esc(reason)}</span>${commands}</div>`,
      `<small>${room.size-room.free} / ${room.size} 人</small>`)}
      <section class="ln-side"><div class="ln-inline"><h2>${room.size} 人桌</h2>
        <span class="ln-state${room.open && !failures ? " ln-active" : ""}">${failures ? "重连中" : room.open ? "局域网开放" : "仅本机"}</span></div>
        ${F.plans?btn("lnPlan","",`<span><small>拓荒计划</small><b>${F.plans.name(room)}</b></span><span>${own?"调整":"查看"}${icon(own?"edit":"next")}</span>`,"ln-plan",false,own?"调整拓荒计划":"查看拓荒计划"):""}
        ${note((F.plans?.hand(room)||"固定五张起手")+" · "+(room.size===2 ? "双人变体" : room.size+" 人地图")+" · 8 回合 · 第 "+(8-room.size)+" 回合开放红区")}
        ${own ? lobbyInvite() : `<div class="ln-invite"><h3>已入座</h3>${note("准备后等待房主开始。断线时请使用同一设备、浏览器和地址重连。")}</div>`}
        ${note(own ? "本机自动保存。联机时请让游戏保持在前台。" : "进度由房主保存。")}
      </section></div>`;
  }
  F.pages.lan = () => {
    if (panel === "quit") return `<section class="ln-page ln-quit"><div>${icon("save")}<h1>${quitConfirmed?"游戏已退出":"本机服务已断开"}</h1><p>${quitConfirmed?"可以关闭此窗口。":"已写入的单机存档保留在这台设备上。可以关闭此窗口，重新启动游戏。"}</p></div></section>`;
    return `<section class="ln-page" aria-busy="${busy}">${header()}
      <div class="ln-scroll" id="ln-scroll">${({hub,create:createPage,welcome,lobby})[panel]()}</div>
    </section>`;
  };

  function parentPanel() {
    F.open(S.screen === "game" && S.room ? "lnManage" : null);
  }
  F.dialogs.lnManage = () => {
    const held = currentSeat()?.reserved && S.room.phase !== "end";
    const own = host();
    const guidance = !own ? "房主负责保存进度。用原设备和地址重连，可继续使用自己的席位。" :
      S.room.open ? "开局后仅原玩家能重连。挂起后可在联机大厅恢复。" :
      S.room.seats.some(p=>p.kind === "guest" || p.reserved) ? "当前仅本机。如需原玩家重连，请先挂起，再到大厅选择「恢复联机」。" :
      "本桌只有房主和电脑。挂起后可在联机大厅恢复。";
    const reclaim = held ? `<div class="ln-alert">${note("你的席位正由电脑托管。")}
      ${action("Reclaim","people","取回控制","gold",!!failures,S.me)}</div>` : "";
    return F.dialog("房间管理",connection()+reclaim+seats()+note(guidance),
      action("Leave","exit",failures ? "暂离" : own ? "挂起房间" : "离开房间")+
      btn("dismiss","","返回牌桌","gold"),"ln-modal",S.room.name);
  };
  F.dialogs.lnSeat = () => {
    const s = S.room.seats[seatIndex], lobby = S.room.phase === "lobby";
    const items = modes.filter(m=>m !== "open" || lobby).map(m=>{
      const label = m === "open" ? "留给真人" : levels[m]+"电脑";
      const checked = m === "open" ? s.kind === "open" : s.bot && s.difficulty===m;
      return action("Assign",m==="open" ? "people" : "bot",label,checked ? "ln-assigned" : "plain",checked || !!failures,m);
    }).join("");
    const explain = lobby ? s.kind === "guest" ? "更换席位会移出当前玩家，需要对方重新加入。" :
      "选择真人空位，或为此席单独设置电脑难度。" :
      s.reserved && !S.room.open ? "此席为原玩家保留。如需重连，请先挂起，再到大厅恢复联机。" :
      s.reserved ? "原玩家仍可用同一设备重连。你也可以将控制权交还给对方。" :
      s.bot ? "本局可以调整此席的电脑难度。" : "交给电脑后将保留原玩家的身份和席位。";
    return F.dialog("席位 "+seatNumber(seatIndex)+" · "+s.name,
      note(seatStatus(s))+`<div class="ln-options">${items}</div>`+(F.tactics?note(Object.entries(F.tactics).map(([k,v])=>levels[k]+" · "+v.short).join("　")):"")+note(explain),
      action("Parent","back","返回")+(s.reserved ? action("Reclaim","people","交还控制","gold",!!failures,seatIndex) : ""),
      "compact ln-modal");
  };
  let qrIndex = 0;
  function codeFor(url) {
    if (!url) return "";
    if (qrCache?.url === url) return qrCache.svg;
    try {
      const qr = window.qrcode(0,"M");
      qr.addData(url); qr.make();
      const svg = qr.createSvgTag({cellSize:5,margin:20,scalable:true,title:"扫码打开房间地址"});
      qrCache = {url,svg};
      return svg;
    } catch { return note("二维码不可用，请输入下方地址。",true); }
  }
  F.dialogs.lnQR = () => {
    if (!inLobby() || !S.room.open) return "";
    if (qrIndex >= links.length) qrIndex = 0;
    const url = links[qrIndex];
    const choices = links.length > 1 ? `<div class="ln-tabs">${links.map((_,i)=>choice("QR",i,"地址 "+(i+1),i===qrIndex)).join("")}</div>` : "";
    return F.dialog("扫码加入",url ?
      `<div class="ln-qr"><div class="ln-code">${codeFor(url)}</div><div class="ln-qr-caption">
      ${choices}<b>${esc(textAddress(url))}</b>${note("同一局域网的朋友可用手机扫码，或在浏览器打开此地址。")}</div></div>` :
      note("当前没有可用的局域网地址。",true),
      action("Parent","back","返回")+action("Copy","copy","复制地址","gold",!url,qrIndex),
      "ln-modal ln-qr-dialog",S.room.name);
  };
  async function copyAddress(index) {
    if (!inLobby() || !S.room.open) return;
    const url = links[Number(index)];
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast("房间地址已复制");
    } catch {
      const field = document.createElement("input");
      field.className = "ln-copy-field";
      field.value = url;
      field.readOnly = true;
      document.body.appendChild(field);
      field.select(); field.setSelectionRange(0,url.length);
      let copied = false;
      try { copied = document.execCommand("copy"); } catch {}
      field.remove();
      toast(copied ? "房间地址已复制" : "请长按或选中地址复制。");
    }
  }
  function hostAction(fn) {
    if (!host() || !token || busy) return;
    if (failures) return poll();
    return fn();
  }
  function setSeat(level) {
    if (!modes.includes(level)) return;
    const room = S.room, seat = seatIndex, p = room.seats[seat];
    if (!seat || !p || room.phase === "end" || (level === "open" && room.phase !== "lobby")) return;
    const lobby = room.phase === "lobby";
    const assign = async () => {
      if (room.id !== S.room?.id || room.rev !== S.room.rev || p.online !== S.room.seats[seat]?.online) {
        parentPanel(); toast("席位已变化，请重新确认。"); return;
      }
      const ok = await write({op:"seat",seat,level,...(!lobby && p.online && !p.bot ? {force:true} : {})});
      if (ok && token) parentPanel();
    };
    if (p.kind !== "guest") return assign();
    const description = lobby ? (level === "open" ? "移出后此席将等待新的玩家。" : "移出后将由"+levels[level]+"电脑入座。") :
      (p.online ? "这位玩家仍在线。" : "这位玩家已断线。") + "改为"+levels[level]+"电脑后可能立刻行动。原玩家仍能取回控制。";
    F.ask((lobby ? "移出" : "托管")+"「"+p.name+"」的席位",description,lobby ? "确认移出" : "交给电脑",assign,true);
  }
  function reclaim(value) {
    const seat = Number(value);
    if (!token || busy || !S.room.seats[seat]?.reserved || (!host() && S.me !== seat)) return;
    const room = S.room;
    async function run() {
      if (room.id !== S.room?.id || !S.room.seats[seat]?.reserved) return;
      const ok = await write({op:"reclaim",...(host() ? {seat} : {})});
      if (ok && token) {
        F.open(null);
        toast(host() ? "已交还玩家控制" : "已取回席位");
      }
    }
    if (!host()) return run();
    const p = room.seats[seat];
    F.ask("交还控制",p.name+(p.online ? " 将继续操作这个席位。" : " 当前离线。交还后，轮到该席时需等待玩家重连。"),"交还控制",run);
  }
  function openPlan() {
    if (!F.plans || !token || S.screen!=="lan" || panel!=="lobby" || S.room?.phase!=="lobby" || busy) return;
    planEdit={id:S.room.id,rev:S.room.planRev||0,options:F.plans.read(S.room)};
    F.open("lnPlan");
  }
  const editingPlan=()=>S.modal==="lnPlan" && inLobby() && planEdit?.id===S.room.id &&
    planEdit.rev===(S.room.planRev||0) && !failures && !busy;
  function togglePlan(id) {
    if (!editingPlan() || !F.plans.toggle(planEdit.options,id)) return;
    F.overlay();F.plans.focus("lnPlanToggle",id);
  }
  async function savePlan() {
    if (!editingPlan() || F.plans.same(planEdit.options,S.room)) return;
    const desired=F.plans.read(planEdit.options);
    const ok=await write({op:"plan",...desired,planRev:planEdit.rev});
    if(ok){
      planEdit=null;
      if(S.modal==="lnPlan")F.open(null);
      toast("拓荒计划已更新 · "+F.plans.name(desired));
    }else if(S.modal==="lnPlan" && planEdit?.rev!==(S.room?.planRev||0))F.open(null);
    return ok;
  }
  F.dialogs.lnPlan=()=>{
    const editable=host()&&planEdit?.id===S.room.id&&planEdit.rev===(S.room.planRev||0);
    const config=editable?planEdit.options:S.room;
    const changed=editable&&!F.plans.same(config,S.room);
    const guests=S.room.seats.some(p=>p.kind==="guest");
    const line=editable?(guests?"调整后，其他玩家需要重新准备。":"开局后将锁定这份计划。"):"请核对房主选择的扩展，再返回大厅准备。";
    const foot=btn("dismiss","",editable?"取消":"知道了",editable?"plain":"gold")+
      (editable?btn("lnPlanSave","","确定调整","gold",!changed||!!failures):"");
    return F.dialog("拓荒计划",F.plans.panel(config,"lnPlanToggle",{readonly:!editable,dialog:true})+note(line),
      foot,"ln-modal plan-dialog",S.room.name);
  };
  function makeRoom() {
    if (busy || !ready || S.remote || active || token || S.room || S.screen!=="lan" || panel!=="create" || !draft) return;
    const roomName = ($("ln-name")?.value ?? draft.name).trim();
    if (/[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(roomName) || Array.from(roomName).length > 32) {
      toast("房间名最多 32 个字，请勿使用尖括号或控制字符。"); return;
    }
    const body = {op:"create",profile:me(),name:roomName,size:draft.size,open:draft.open,
      ...(draft.enterprise?{enterprise:true}:{}),
      ...(draft.enterprise&&draft.infected?{infected:true}:{}),
      levels:draft.levels.slice(0,draft.size-1)};
    const create = () => S.screen === "lan" && panel === "create" && !active && !token && write(body);
    if (!saved) return create();
    F.ask("替换已挂起的房间","本机只保留一桌联机存档。新建后将覆盖「"+saved.name+"」，原进度无法找回。","替换并创建",create,true);
  }
  const atHub = () => ready && !S.remote && !token && !S.room && S.screen === "lan" && panel === "hub";
  function resume(value) {
    const old = active || saved;
    if (!atHub() || !old) return;
    if (value === "1" && (active || !saved.canReconnect)) return;
    return write({op:"resume",roomId:old.id,...(value === "1" ? {open:true} : {})});
  }
  function toggle(value) {
    if (!inLobby()) return;
    const open = value === "1";
    if (open === S.room.open) return;
    const id = S.room.id;
    const change = () => inLobby() && S.room.id === id && write({op:"lan",open});
    if (open) return change();
    F.ask("关闭局域网","朋友将断开连接，原席位保留。再次开放后，原玩家可重连。","确认关闭",change,true);
  }
  Object.assign(F.handlers,{
    lnBack:()=>{
      if (back()) return;
      if (history.length > 1) history.back();
      else toast("请使用系统返回键回到客户端，扫码打开的页面可直接关闭。",4400);
    },
    lnProfile:()=>F.handlers.profile(),
    lnRefresh:()=>hello(false),
    lnScan:()=>ready ? discover() : hello(false),
    lnGo:()=>navigate($("ln-address")?.value ?? address),
    lnVisit:value=>{if (rooms.some(r=>r.url === value)) navigate(value);},
    lnEnter:enter, lnCreate:makeRoom, lnManage:manage, lnRetry:poll, lnLeave:exit,
    lnCopy:copyAddress, lnParent:parentPanel, lnReclaim:reclaim,
    lnNew:()=>{
      if (!atHub() || active) return;
      invalidate();
      draft = {name:"",size:[2,3,4].includes(S.size) ? S.size : 2,levels:["open","normal","normal"],open:false,...F.plans?.read()};
      panel = "create"; problem = ""; F.go("lan");
    },
    lnResume:resume,
    lnToggleDraft:()=>{if (draft && panel === "create") {draft.open=!draft.open;repaint();}},
    lnEdition:v=>{
      if (draft && panel==="create" && S.screen==="lan" && !S.modal && !busy && F.plans?.toggle(draft,v)){
        repaint(); F.plans.focus("lnEdition",v);
      }
    },
    lnPlan:openPlan, lnPlanToggle:togglePlan, lnPlanSave:savePlan,
    lnSize:v=>{if (draft && panel === "create" && [2,3,4].includes(+v)) {draft.size=+v;repaint();}},
    lnLevel:v=>{
      if (!draft || panel !== "create") return;
      const [i,level] = v.split(":");
      if (modes.includes(level) && [0,1,2].includes(+i)) {draft.levels[+i] = level;repaint();}
    },
    lnToggle:v=>hostAction(()=>toggle(v)),
    lnSeat:v=>hostAction(()=>{
      if (+v>0 && S.room.seats[+v] && S.room.phase !== "end") {seatIndex = +v; F.open("lnSeat");}
    }),
    lnAssign:v=>hostAction(()=>setSeat(v)),
    lnQR:v=>hostAction(()=>{
      if (inLobby() && S.room.open && links[+v]) {qrIndex=+v;F.open("lnQR");}
    }),
    lnStart:()=>hostAction(()=>inLobby() && !S.modal && write({op:"start",planRev:S.room.planRev||0})),
    lnReady:v=>token && !host() && S.room.phase==="lobby" && !S.modal && write({op:"ready",ready:v==="1",planRev:S.room.planRev||0})
  });
  document.addEventListener("input",({target})=>{
    if (target.id === "ln-name" && draft) draft.name = target.value;
    if (target.id === "ln-address") address = target.value;
  });
  document.addEventListener("keydown",e=>{
    if (S.modal || S.screen !== "lan" || busy || e.key !== "Enter" || e.isComposing || e.repeat) return;
    if (e.target.id === "ln-address") { e.preventDefault(); navigate(e.target.value); }
    if (e.target.id === "ln-name") { e.preventDefault(); makeRoom(); }
  });
  function wake() {
    if (document.hidden || connecting || busy || leaving) return;
    if (token) poll();
    else if (S.screen === "lan" && !S.modal && panel !== "create") hello(false);
  }
  document.addEventListener("visibilitychange",wake);
  window.addEventListener("online",wake);
  window.addEventListener("pageshow",e=>{if(e.persisted) wake();});
  function idle() {
    if (!desktop || !roomWorkerRequested || token || S.room || active || leaving) return;
    invalidate();
    ready = false;
    roomWorkerRequested = false;
    desktop.postMessage({command:"idle"});
  }
  F.lan = {init,open,back,exit,manage,shutdown,act,idle};
})(window.FrontierUI);
