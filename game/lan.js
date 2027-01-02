(function (F) {
  "use strict";
  const {S, $, esc, btn, icon, face, dot, levels, toast} = F;
  const PORT = 37682;
  const release = F.version || "0.1.6";
  const validRelease = v => typeof v==="string" && /^\d{1,5}\.\d{1,5}\.\d{1,5}(?:[-+][\w.-]{1,32})?$/.test(v) ? v : "";
  const validCode = code => typeof code==="string" && /^\d{6}$/.test(code) ? code : "";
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
  const me = () => ({name: F.clean(short(S.profile.name)) || "拓荒者", color: swatch(S.profile.color), avatar: swatch(S.profile.avatar), title: short(S.profile.title || "初来乍到").slice(0,16)});
  const host = () => S.me === 0 && !S.remote;
  const currentSeat = () => S.room?.seats?.[S.me];
  const error = (code, message) => Object.assign(new Error(message), {code});
  const unavailable = () => error("NET", "暂时联系不上主机，请检查网络和房间开放状态。");

  // Keep private replies and first-join tickets out of UI state, links and logs.
  let token = "", remembered = null, pending = null;
  let planEdit = null;
  // A native guest stays on the packaged page. The address is passed to the
  // native HTTP transport, never used as a WebView navigation target.
  let remoteURL = "", expectedRoom = "", mismatch = false, lookup = false;
  const scope = () => F.profileId?.() || "";
  const lastKey = () => "lan.peer." + scope();
  function lastPeer() {
    const v = F.get(lastKey());
    return v && privateURL(v.url) && v.release===release && /^[a-f0-9]{16}$/.test(v.id) ? v : null;
  }
  const versionError = v => Object.assign(error("VERSION", "联机需要相同版本，请核对双方游戏版本。"), {release:validRelease(v)});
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
    if (p.title!==undefined && (typeof p.title!=="string" || Array.from(p.title).length >16 || /[<>]/.test(p.title) || short(p.title)!==p.title)) return null;
    return {name:p.name, avatar:p.avatar, color:p.color, title:p.title || "初来乍到"};
  }
  function savedProfile() {
    if (guestOrigin || S.remote || S.firstVisit) return null;
    const p = publicProfile(F.get("profile"));
    return p && p.name === S.profile.name && p.avatar === S.profile.avatar && p.color === S.profile.color ? p : null;
  }
  let legacyProfile = false;
  function receiveProfile() {
    const hash = location.hash;
    if (!hash?.startsWith(profileTag)) return null;
    try {
      history.replaceState(null, "", location.pathname);
    } catch {
      location.replace?.(location.pathname);
      return null;
    }
    if (!guestOrigin || !privateURL(location.origin) || hash.length > 650) return null;
    try {
      const p = JSON.parse(decodeURIComponent(hash.slice(profileTag.length)));
      // Older packaged clients navigated to the host carrying this fragment.
      // Do not silently upgrade such a client by executing the host's UI.
      if (p && publicProfile(p) && p.release!==release) { legacyProfile=true; return null; }
      return p && Object.keys(p).length===5 && p.release===release ? publicProfile(p) : null;
    } catch { return null; }
  }
  // Strip the fragment before app startup. Import only for this visit. Saving
  // on the guest origin remains an explicit action in the profile editor.
  const carriedProfile = receiveProfile();

  function nonce() {
    if (!window.crypto?.getRandomValues) throw error("CLIENT", "此浏览器不支持安全随机数，请换用系统浏览器或游戏客户端。");
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), b=> b.toString(16).padStart(2, "0")).join("");
  }
  const credentialKey = id => "lan." + (remoteURL ? scope()+"."+remoteURL+"." : "") + id;
  function credential(id) {
    if (!id || !S.remote) return null;
    const key = credentialKey(id);
    const value = remembered?.key === key ? remembered : F.get(key);
    if (value?.room !== id || (!ticketOK(value.token) && !ticketOK(value.ticket))) return null;
    return value;
  }
  function remember(id, data) {
    if (!id || !S.remote) return;
    const key = credentialKey(id);
    remembered = data ? {key,room:id,...data} : null;
    if (remoteURL && data?.token) {
      const previous = lastPeer();
      if (previous && previous.id!==id && previous.url===remoteURL) F.set(credentialKey(previous.id),null);
      F.set(lastKey(),{id,url:remoteURL,name:active?.name||"上次的房间",release});
    } else if (remoteURL && !data && lastPeer()?.id===id) F.set(lastKey(),null);
    if (!F.set(key, remembered) && data?.token)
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
      rev:r.rev, version:1, release:validRelease(r.release), code:validCode(r.code),
      gameNo:Number.isSafeInteger(r.gameNo) && r.gameNo>0 ? r.gameNo : 1, size:r.size, round:Number.isInteger(r.round) ? r.round : 0,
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
        if (body.op!=="lanRequest") roomWorkerRequested = true;
        waiting.set(id, resolve);
        desktop.postMessage({id, body});
      } else {
        Promise.resolve(window.frontierAndroidApi(body)).then(resolve, reject);
      }
    }).finally(() => waiting.delete(id));
  }
  async function api(body, timeout) {
    if (!web) throw error("FILE", "直接打开文件仅支持单机。请从游戏客户端开房。");
    const destination = remoteURL, guest = guestOrigin || !!destination;
    if (guest && (legacyProfile || mismatch && body.op!=="hello")) throw versionError("");
    if (guest) body = {...body, release};
    const controller = new AbortController();
    const abort = setTimeout(()=>controller.abort(), timeout || (body.op === "discover" ? 4800 : 8500));
    let result;
    try {
      if (desktop || android) {
        result = await nativeRequest(destination ? {op:"lanRequest",url:destination,body} : body, controller.signal);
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
    if (result?.code==="NETWORK" || result?.code==="NET") throw unavailable();
    if (guest && (result?.code==="VERSION" || result?.ok===true && (result.release!==release || result.room && result.room.release!==release)))
      throw versionError(result?.release);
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
    scanning = false; lookup = false;
  }
  function schedule() {
    clearTimeout(timer);
    if (!token || busy || document.hidden || leaving) return;
    const wait = failures ? Math.min(8000, 1100 * 2 ** Math.min(failures,3)) : 1450;
    timer = setTimeout(poll, wait);
  }
  function retryWelcome(auto) {
    clearTimeout(timer);
    if (mismatch || token || !S.remote || leaving || document.hidden || S.screen !== "lan" || panel !== "welcome") return;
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
    if (typeof data.local !== "boolean" || data.local === (guestOrigin || !!remoteURL))
      throw error("VERSION", "主机地址不匹配，请使用房主提供的局域网地址。");
    S.remote = !data.local;
    S.platform = desktop ? "windows" : android ? "android" : data.local && ["windows","android"].includes(data.platform) ? data.platform : "web";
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
      return {seat:i, name:short(p.name), title:short(p.title).slice(0,16), kind:p.kind, avatar:swatch(p.avatar), color:swatch(p.color),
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
    if (data.previousResult) F.previousResult?.(data.previousResult);
    if (host() && (!prev || prev.phase!==room.phase)) F.rememberHost?.(room.phase!=="end");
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
      S.v = null; S.replay = S.lastReplay = null; S.sheet = ""; S.pick = S.focus = null;
      panel = "lobby"; F.go("lan");
    } else if (changed || presence || restored || oldLinks !== links.join()) repaint();
    if (prev && !game && index>0 && prev.id===room.id && prev.gameNo!==S.room.gameNo) {
      toast("房主已发起下一局，请重新准备。",4500);
    } else if (prev && !game && index>0 && prev.id===room.id && (prev.planRev||0)!==(room.planRev||0)) {
      toast("房主调整了拓荒计划，请查看后重新准备。",5200);
    } else if (restored) toast("连接已恢复");
  }

  function localHub(notice) {
    reset();
    active = saved = remembered = null;
    remoteURL = expectedRoom = "";
    ready = mismatch = S.remote = false;
    panel = "hub"; rooms = [];
    F.go("lan");
    if (notice) toast(notice,4000);
    return hello(false);
  }
  function blockVersion(v) {
    mismatch = true;
    const hostVersion=validRelease(v);
    problem = "版本不同。房主"+(hostVersion ? " v"+hostVersion : "版本未知")+"，本机 v"+release+"。";
    if (F.versionMismatch) F.versionMismatch(hostVersion);
    else toast(problem,4200);
  }
  function disconnected(err) {
    if (err.code==="VERSION") {
      if (remoteURL) {setBusy(false); localHub();}
      else {reset(); panel="welcome"; F.go("lan");}
      blockVersion(err.release);
      return;
    }
    if (remoteURL && err.code==="AUTH") {
      remember(S.room?.id,null);
      setBusy(false);
      localHub("席位已失效，请重新进入房间。");
      return;
    }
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
    problem = S.remote && ["NET","CLOSED"].includes(err.code) ?
      "主机暂不可达，正在重连。如果房主已解散，请离开这桌。" : err.message;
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
      if ($("ln-count")) $("ln-count").textContent = scanning ? "搜索中…" : "发现 "+rooms.length+" 个房间";
    }
    refreshList();
    try {
      const data = await api({op:"discover"});
      if (run !== scanID) return;
      rooms = (Array.isArray(data.rooms) ? data.rooms : []).slice(0,32)
        .filter(r=>roomOK(r) && r.phase === "lobby" && r.open && privateURL(r.url))
        .map(r=>({...brief(r),url:privateURL(r.url)}))
        .filter((r,i,all)=>i===all.findIndex(x=>x.url===r.url && x.id===r.id));
      return rooms;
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
      if (remoteURL && expectedRoom && result.room?.id!==expectedRoom) {
        if (lastPeer()?.id===expectedRoom) remember(expectedRoom,null);
        return localHub("房间已解散或发生变化，请重新搜索。");
      }
      mismatch=false;
      record(result);
      if (S.remote) {
        panel = "welcome";
        const last = credential(active?.id);
        if (!remoteURL && active?.phase === "lobby" && !last && !carriedProfile && S.firstVisit && F.enterRegistration?.()) return;
        if (S.screen !== "lan") F.go("lan");
        if (auto && last && (last.token || active?.phase === "lobby") && !last.away && !S.modal) return enter();
      } else if (S.screen === "home" && !S.modal ||
          S.screen === "register" && S.platform === "windows" && !S.modal && !document.getElementById("welcomeView")?.querySelector('[data-do="quit"]')) F.render();
    } catch (e) {
      if (run !== generation) return;
      ready = false; active = saved = null;
      if (e.code==="VERSION" && S.remote) { blockVersion(e.release); return; }
      problem = S.remote ? e.message : "未连接本机主机，请从客户端启动，或直接输入朋友的局域网地址。";
      if (e.code === "NET" || e.code === "CLOSED") retryWelcome(auto);
    } finally {
      if (run === generation) {
        connecting = false;
        if (S.screen === "lan") {
          repaint();
          if (ready && !S.remote && !desktop && !android && !S.modal) discover();
        }
      }
    }
  }
  async function init() {
    S.remote = guestOrigin;
    // Solo play never starts the room process, even to check for an old save.
    if (desktop || android) { S.platform = desktop ? "windows" : "android"; return; }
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
    const retiring = op === "leave" || op === "disband";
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
        if (op === "leave") remember(S.room.id, S.room.phase === "playing" ? {token,away:true} : null);
        else F.rememberHost?.(false);
        if (remoteURL) {
          // Return to the packaged hub, keeping a playing seat available for rejoin.
          setBusy(false);
          await localHub();
          return true;
        }
        record(data);
        reset();
        if (S.remote) { panel = "welcome"; F.go("lan"); }
        else { F.handlers.home(); toast("已解散房间，本桌进度已清除。"); }
      } else {
        pending = null;
        accept(data,initial);
        if (op === "act") F.sound?.("piece");
        if (op === "resume" && S.room.seats.some(p=>p.kind === "guest" || p.reserved)) {
          if (S.room.open) toast("已恢复联机。原玩家可以用原地址重新连接。", 4700);
          else if (S.room.phase !== "lobby") toast("已在本机恢复。可在房间管理中将离线席位交给电脑。", 5200);
        }
      }
      return true;
    } catch (e) {
      const msg = e.code ? e.message : "无法同步房间，请重试。";
      if (op === "act" && e.code !== "NET") pending = null;
      if (e.code==="VERSION" && S.remote) {
        if (initial) {ready=false; blockVersion(e.release); repaint();}
        else disconnected(e);
        return false;
      }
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
    if (!active || !ready || busy || !S.remote || token || S.screen !== "lan" || mismatch || active.release!==release) return;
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
    if (S.platform !== "windows" || !loopback || busy || leaving) return;
    if (S.remote) {
      if (remoteURL && desktop) {
        invalidate(); leaving = true;
        desktop.postMessage({command:"close"});
      }
      return;
    }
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
        if (remoteURL) return localHub();
        reset();
        if (S.remote) { panel = "welcome"; F.go("lan"); hello(false); }
        else F.handlers.home();
      });
      return;
    }
    const own = host();
    const body = own ? "所有人都会离开这桌。本桌进度将被清除，玩家档案和已结算的成绩会保留。" :
      phase === "lobby" ? "离开后席位会腾空，其他玩家可以入座。" :
      phase === "end" ? "离开后将不再参加原桌下一局。" :
      "离开后电脑将暂时托管你的席位。使用同一设备和档案重连，可以取回控制。";
    F.ask(own ? "解散房间" : "离开房间",body,own ? "确认解散" : "离开",()=>{
      if (S.room?.id !== roomId || S.room.phase !== phase) return toast("房间状态变了，请重新确认。");
      return write({op:own ? "disband" : "leave"});
    },own);
  }
  function manage() {
    if (S.room && !busy) F.open("lnManage");
  }
  function back() {
    if (S.screen !== "lan") return false;
    if (busy || leaving) return true;
    if (S.modal) { F.handlers.dismiss(); return true; }
    if (token) { exit(); return true; }
    if (remoteURL) {localHub();return true;}
    if (S.remote) return false;
    invalidate();
    if (panel === "create") { panel = "hub"; problem = ""; F.go("lan"); if (!desktop && !android) discover(); }
    else F.handlers.home();
    return true;
  }
  function navigate(value, room = null) {
    if (S.screen !== "lan" || panel !== "hub" || token || busy || leaving || S.remote) return;
    const url = privateURL(value);
    if (!url) {
      toast("请填写内网 IPv4 和端口，例如 192.168.1.8:37682。");
      $("ln-address")?.focus();
      return;
    }
    if (url === privateURL(location.origin)) return hello(false);
    if (active && !S.remote) return toast("请先返回并解散本机房间，再加入其他桌。");
    if (room && room.release!==release) return blockVersion(room.release);
    if (android || desktop) {
      invalidate();
      F.open(null);
      mismatch = false;
      ready = false; saved = null;
      remoteURL = url; expectedRoom = room?.id || "";
      S.remote = true; panel = "welcome";
      F.go("lan");
      return hello();
    }
    const profile = savedProfile();
    invalidate();
    idle();
    location.assign(profile ? url + profileTag + encodeURIComponent(JSON.stringify({...profile,release})) : url);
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
  const city = `<svg class="ft-scene" viewBox="0 0 340 190" preserveAspectRatio="none" aria-hidden="true">
    <circle cx="240" cy="78" r="69" fill="#fff5ce" opacity=".7"/>
        <g fill="none" stroke="#212b29" stroke-width=".8" opacity=".37">
          <path d="M0 46h94l14 14h189l43-32M0 116h54l71-71h97l19-19h99M0 52h80l82 82h178" stroke-dasharray="3 4"/>
          <circle cx="240" cy="78" r="78" stroke-dasharray="2 4"/>
        </g>
        <path d="M0 115l52-35 24 4 14-6 43 12 25 25 43-39 24 17 14-5 40 14 24-17 37-13v118H0" fill="#b47b27" opacity=".43"/>
        <path d="M0 142l42-27 24 3 30-15 55 29 50-18 19 3 19-10 27 4 45-17 29 14v82H0" fill="#6f6034" opacity=".68"/>
        <g fill="#414032" stroke="#414032" stroke-width="1.6">
          <path d="M40 93v47m-14-37l14-11 19 8m-25-2v9m17-10v9m250-30v56m-11-47l11-10 16 10m-21-6v10m16-10v10" fill="none"/>
          <path d="M0 96q18 13 33 9m17-1q120 49 246-16m14 0q16 11 30 4" fill="none" stroke-width=".8"/>
        </g>
        <g fill="#242a29">
          <path d="M72 120l17-14 9 1 5-19h25V72h14V52h20v41h14V60h27v38h8V76h14v32h15v8l25 5-18 20H92z"/>
          <path d="M136 73V42h6v31m5-20V22h2v30m4-19h21v2h-21m13 42V44h4v30m15-12V30h8v30m-13-27h17v3h-17m16 28V18h2v45m31 47V55h8v46m9 12V70h6v42M105 98V68h6v30"/>
          <path d="M96 110h-9v-8h35v10m39-50h45v4h-45m-29-16h33v6h-33m74 27h39v4h-39"/>
          <path d="M66 116h204l-7 9H78zM97 139h144l-9 15H108z"/>
          <g stroke="#242a29" stroke-width="2" fill="none"><path d="M113 87l33-31m0-17h15m32 6l42 37m-36-43l34 27m-53-7l-31-30M92 100V79m-8 11h18m34-49h19"/></g>
          <path d="M149 23l-22-4v10l22 1" fill="#bc502c"/>
          <g fill="#f5c542">
            <path d="M148 61h7v3h-7zm0 6h7v3h-7zm33 10h17v2h-17zm0 5h17v2h-17zm0 5h17v2h-17zM110 93h12v4h-12zm26-16h2v14h-2zM83 122h171v2H83zm25 15h119v1H108z"/>
            <path d="M126 106h63m12 0h38m-79-10h-26" fill="none" stroke="#f5c542" stroke-width="4" stroke-dasharray="6 3"/>
          </g>
          <g stroke="#242a29" stroke-width="9" fill="none"><rect x="87" y="142" width="75" height="19" rx="9"/><rect x="177" y="142" width="73" height="19" rx="9"/></g>
          <path d="M0 154l30-10 36 8 18 9 100-2 49 2 13-7 21 6 55-25 18 4v51H0"/>
        </g>
        <path d="M6 168l51-3 38 5m154-1 44-11 15 1 32-12" fill="none" stroke="#f5c542" stroke-width="1" opacity=".7"/>
  </svg>`;
  function header() {
    const lobby = panel==="lobby";
    const title = panel==="create" ? "创建房间" : panel==="welcome" ? active && active.phase!=="lobby" ? "房间重连" : "来访登记" : "游城拓荒";
    const back = lobby ? "" : btn("lnBack","",icon("back"),"ft-back",false,panel==="hub"?"返回主菜单":"返回");
    const profile = btn("lnProfile","",icon("edit")+"玩家名片","ft-ghost");
    const news = btn("changelog","","<svg class=\"icon\" fill=\"none\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" stroke=\"currentColor\" stroke-width=\"1.8\"><path d=\"M5 17h14l-2-4V9a5 5 0 0 0-10 0v4zM10 20q2 2 4 0M12 4V2\"/></svg>版本更新","ft-ghost");
    return `<header class="ft-head">
      <div class="ft-inline">${back}<div class="ft-brand">
        <svg viewBox="0 0 40 40" aria-hidden="true"><path fill="currentColor" d="M3 33h34l-6-9h-7l4 5H11l9-16 4 7h7L20 2zM16 26h8l-4-7z"/></svg>
        <div>${title}<small>FRONTIER　/　LAN</small></div></div>
      </div>
      <div class="ft-inline">${profile}${F.handlers.changelog ? news : ""}
        ${btn("help","3",icon("help"),"ft-back",false,"局域网指南")}</div>
    </header>`;
  }
  function poster(label,title,caption,bar,extra="") {
    return `<section class="ft-poster">
      <div class="ft-poster-top">
        <div class="ft-label">${esc(label)}</div>
        <h1 title="${esc(title)}">${esc(title)}</h1>
        ${caption}
      </div>
      <div class="ft-visual">${city}</div>${extra}
      <div class="ft-invite">${bar}</div>
    </section>`;
  }
  function paper(title, content, extra = "", cls = "") {
    return `<section class="ln-paper ${cls}"><header class="ln-ribbon"><h2>${esc(title)}</h2>${extra}</header>
      <div class="ln-content">${content}</div></section>`;
  }
  function note(text, attention=false) {
    return text ? `<p class="ln-note${attention ? " ln-warn" : ""}" role="status">${esc(text)}</p>` : "";
  }
  let manualCode = "", joinProblem = "";
  function joinDialog(isCode) {
    const label=isCode?"六位数字房间码":"房主的局域网地址";
    const id=isCode?"ln-digits":"ln-address";
    const value=isCode?manualCode:address;
    return F.dialog(isCode?"输入房间码":"地址加入",`<div class="ln-join">
      <label for="${id}">${label}</label>
      <input id="${id}" type="text" inputmode="${isCode?"numeric":"url"}" placeholder="${isCode?"000 000":"192.168.1.8:37682"}" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" maxlength="${isCode?12:48}" value="${esc(value)}">
      ${note(isCode?"房间码仅限同一局域网。请让房主保持房间开放。":"可粘贴完整地址。省略端口时使用 37682。也可以直接用手机相机扫码，在浏览器中加入。")}
      ${note(joinProblem,true)}
    </div>`,btn("dismiss","","取消","plain")+action(isCode?"Lookup":"Go","next",lookup?"搜索中…":"加入房间","gold",lookup),"compact ln-modal ft-dialog");
  }
  F.dialogs.lnManual = () => joinDialog(false);
  F.dialogs.lnCode = () => joinDialog(true);
  function openJoin(code) {
    if (token || busy || active || S.remote || panel!=="hub" || S.screen!=="lan") return;
    address = manualCode = joinProblem = ""; lookup=false;
    F.open(code?"lnCode":"lnManual");
    $(code?"ln-digits":"ln-address")?.focus();
  }
  async function findCode() {
    if (!atHub() || lookup || S.modal!=="lnCode") return;
    const digits = ($("ln-digits")?.value ?? manualCode).replace(/\s/g,"");
    if (!validCode(digits)) {
      joinProblem="请输入房主提供的六位数字房间码。"; F.overlay(); return;
    }
    lookup = true; manualCode = digits; joinProblem = "";
    F.overlay();
    const found = await discover();
    lookup = false;
    if (!atHub() || S.modal!=="lnCode") return;
    const matches = (found || []).filter(r=>r.code===digits);
    const unique = new Set(matches.map(r=>r.id));
    if (unique.size===1) {
      F.open(null);
      return navigate(matches[0].url,matches[0]);
    }
    joinProblem=matches.length?"多个房间使用这个号码，请核对房主地址后从列表加入。":
      discoveryError || "附近没有找到这桌，请核对房间码或使用地址加入。";
    F.overlay();
  }
  function nearby() {
    const message = !web ? "文件模式无法搜索，请直接输入房主地址。" : !ready ?
      (connecting ? "正在连接本机…" : "可手动连接房主。") :
      scanning ? "正在搜索附近房间…" : discoveryError || "暂未发现房间，请确认房主已开放局域网。";
    return `<div class="ft-line"><h2>附近的房间</h2>
      ${web ? action("Scan","load",scanning || connecting ? "搜索中" : "刷新","ft-outline",scanning || connecting || lookup) : ""}
      </div><div class="ft-rooms" role="status">${rooms.length ? rooms.map(r=>{
        const same = r.release === release;
        const details = [r.code,r.size-r.free+" / "+r.size+" 人",F.plans?.name(r)||"铸基者",r.release?"v"+r.release:"版本未知"].filter(Boolean).join(" · ");
        return btn("lnVisit",r.url,`<span class="ft-name"><b>${esc(r.name)}</b><small>${esc(details)}</small>
          <small class="ft-url">${esc(textAddress(r.url))}</small></span><span class="ft-access">${same?(hasSeat(r)?"加入":"查看"):"版本不同"}</span>`,
          "ft-near"+(same?"":" ft-conflict"),!!active);
      }).join("") :
        `<div class="ft-empty">${icon("lan")}<span>${esc(message)}</span></div>`}</div>`;
  }
  const owns = () => F.ownsRecovery?.()!==false;
  function hub() {
    const old = active || saved;
    const restoreLan = !active && saved?.canReconnect;
    const peer = !old && (desktop||android) && lastPeer();
    const recovery = old ? `<div class="ft-restore"><b>${active?"本机正在托管":"意外中断"} · ${esc(old.name)}</b>
      <small>${esc(summary(old))}</small>
      <div class="ft-actions">${!owns() ? note("切换回开桌时的玩家档案才能恢复。") :
        (restoreLan ? action("Resume","lan","恢复联机","ft-primary",false,"1") : "")+
        action("Resume","load",active?"返回房间":restoreLan?"仅本机恢复":"恢复房间","ft-outline")+
        (!active?action("Forget","","散桌","ft-outline"):"")}</div></div>` :
      peer ? `<div class="ft-line ft-restore"><b>${esc(peer.name)}</b>${action("Reconnect","load","重连上桌","ft-outline")}${btn("lnForgetPeer","",icon("close"),"ft-back",false,"清除重连记录")}</div>` : "";
    const intro = poster("LOCAL NETWORK","局域网大厅","<p>同一网络，附近入座</p>",
      `<span class="ft-inline">${icon("lan")}局域网</span><small id="ln-count">发现 ${rooms.length} 个房间</small>`);
    const create = !web || active ? "" : ready ? action("New","plus","创建房间","ft-primary",!!old&&!owns()) :
      action("Refresh","load",connecting?"正在连接…":"重试连接","ft-primary",connecting);
    return `<div class="ft-interior">${intro}<section class="ft-board">
      <div id="ln-discovery">${nearby()}</div>${recovery}
      ${note(problem,true)}
      <div class="ft-actions">
        ${!active ? action("Manual","","地址加入","ft-outline")+(web?action("Code","","输入房间码","ft-outline",!ready):""):""}
        ${create}
      </div>
    </section></div>`;
  }
  function welcome() {
    const last = credential(active?.id);
    const reconnectOnly = active && active.phase !== "lobby";
    const canJoin = ready && active?.open && (last?.token || (!reconnectOnly && (last?.ticket || hasSeat(active))));
    const label = last?.token ? "回到原席位" : last?.ticket ? "重试入座" : "加入房间";
    const explanation = !ready ? (connecting ? "正在连接房主…" : mismatch?"请与房主使用相同的游戏版本。":"请确认房主已开放局域网。") :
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
      <span>${active ? esc(summary(active)) + " · " : ""}${esc(remoteURL ? textAddress(remoteURL) : location.host)}</span>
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
    return `<ol class="ft-seats">${S.room.seats.map((p,n)=>{
      const free = p.kind==="open";
      const checked = !free && !p.bot && p.kind!=="host" && p.online && p.ready;
      const role = p.kind==="host"?"房主":p.bot&& !p.reserved?"电脑":"玩家";
      const note = free ? "等待朋友或添加电脑" :
        [role+(S.me===n?" · 你":""),p.title,F.colorNames[p.color]+"棋"].filter(Boolean).join(" · ");
      const title = p.name + (p.reserved ? " · 托管" : "");
      const state = p.kind==="host" ? "在线" : seatStatus(p);
      const tone = [2,5].includes(p.color) ? "#172322" : "#fff";
      return `<li class="ft-row${free?" ft-vacant":""}">
        <span class="ft-badge" style="background:${free?"#707977":F.colors[p.color]};color:${free?"white":tone}">${seatNumber(n)}</span>
        ${free ? `<span class="ln-blank">${icon("people")}</span>` : face(p.avatar)}
        <div class="ft-name"><b title="${esc(title)}">${esc(title)}</b><small>${esc(note)}</small></div>
        <span class="ft-role${!checked&&p.kind!=="host"&&!p.bot?" ft-wait":""}">${checked ? icon("tick") : ""}${esc(state)}</span>
        ${canEdit&&n>0 ? btn("lnSeat",n,icon(free?"plus":"edit"),"ft-edit",!!failures,free?"分配席位 "+seatNumber(n):"调整席位 "+seatNumber(n)) : ""}
      </li>`;
    }).join("")}</ol>`;
  }
  const inLobby = () => host() && S.screen === "lan" && panel === "lobby" && S.room?.phase === "lobby";
  const displayCode = room => room.code ? room.code.slice(0,3)+" "+room.code.slice(3) : "—";
  function lobbyInvite() {
    const room = S.room;
    if (!room.open) return `<span>仅本机可见</span>${host()?action("Toggle","lan","开放局域网","ft-ghost",!!failures,"1"):""}`;
    const code = `<div><small>局域网房间码</small><strong>${displayCode(room)}</strong></div>`;
    return code + (host() ? action("QR","expand","邀请好友","ft-ghost",!!failures,"0") :
        `<span class="ft-inline">${icon("lan")}${failures?"重连中":"已连接"}</span>`);
  }
  function connection() {
    return !failures ? "" : `<div class="ln-alert">${note(problem || "连接中断，正在重试。",true)}
      ${action("Retry","load","立即重连","plain")}</div>`;
  }
  function lobby() {
    const room = S.room, own = host(), self = currentSeat();
    const startable = room.seats.every(p=>p.kind!=="open" && p.ready && p.online);
    const bots = room.seats.filter(p=>p.bot).length;
    const humans = room.size - room.free - bots;
    const reason = room.free ? "还有 "+room.free+" 个空位，"+(own?"可点 ＋ 添加电脑。":"等待其他玩家。") :
      startable ? "全员就绪，等待房主开局。" : "等待所有真人上线并准备。";
    const command = own ? action("Start","play","开始游戏","ft-primary",!startable || !!failures) :
      action("Ready",self.ready?"close":"tick",self.ready?"取消准备":"准备入局",self.ready?"ft-outline":"ft-primary",!!failures,self.ready?"0":"1");
    const plan = F.plans ? btn("lnPlan","",esc(F.plans.name(room))+icon(own?"edit":"next"),"ft-plan",false,own?"调整拓荒计划":"查看拓荒计划") : "铸基者";
    const caption = `<div class="ft-inline">${plan}<span>· ${room.size} 人桌</span></div>`;
    const network = own && room.open ? `<div class="ft-line ft-network">
      <span>${links.length ? esc(textAddress(links[0])) : "请检查无线网络"}</span>
      ${action("Toggle","","关闭局域网","ft-link",!!failures,"0")}</div>` : "";
    const card = poster("TABLE　/　"+String(room.size).padStart(2,"0"),room.name,caption,lobbyInvite(),network);
    return `<div class="ft-interior">${card}<section class="ft-board">
      <div class="ft-line"><h2>入座名单</h2><small>${humans} 位玩家 · ${bots} 位电脑</small></div>
      ${connection()}${seats()}
      <div class="ft-bottom">
        <small>${esc(reason)}</small>
        <div class="ft-actions">${action("Leave","",own?"解散房间":"离开房间","ft-outline")}${command}</div>
      </div>
    </section></div>`;
  }
  F.pages.lan = () => {
    if (panel === "quit") return `<section class="ln-page ln-quit"><div>${icon("save")}<h1>${quitConfirmed?"游戏已退出":"本机服务已断开"}</h1><p>${quitConfirmed?"可以关闭此窗口。":"已写入的单机存档保留在这台设备上。可以关闭此窗口，重新启动游戏。"}</p></div></section>`;
    const footer = panel==="hub" || panel==="lobby" ? `<footer class="ft-foot">
      <span>${panel==="lobby"?"临时牌桌　·　散桌后不保留牌局":"玩家名片保存在本机"}</span><span>本机 v${esc(release)}</span>
    </footer>` : "";
    return `<section class="ln-page ft" aria-busy="${busy}">${header()}
      <div class="ln-scroll" id="ln-scroll">${({hub,create:createPage,welcome,lobby})[panel]()}</div>${footer}
    </section>`;
  };

  function parentPanel() {
    F.open(S.screen === "game" && S.room ? "lnManage" : null);
  }
  F.dialogs.lnManage = () => {
    const held = currentSeat()?.reserved && S.room.phase !== "end";
    const own = host();
    const guidance = !own ? "用原设备、档案和地址重连，可继续使用自己的席位。" :
      S.room.open ? "开局后仅原玩家能重连。解散后本局进度将清除。" :
      "当前仅本机。解散后本局进度将清除。";
    const reclaim = held ? `<div class="ln-alert">${note("你的席位正由电脑托管。")}
      ${action("Reclaim","people","取回控制","gold",!!failures,S.me)}</div>` : "";
    return F.dialog("房间管理",connection()+reclaim+seats()+note(guidance),
      action("Leave","exit",failures ? "暂离" : own ? "解散房间" : "离开房间")+
      (own&&S.room.phase==="end"?action("Rematch","load","原桌再来一局","plain",!!failures):"")+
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
      s.reserved && !S.room.open ? "当前仅本机，原玩家无法重连。可调整电脑难度继续游戏。" :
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
    return F.dialog("邀请好友 · "+displayCode(S.room),url ?
      `<div class="ln-qr"><div class="ln-code">${codeFor(url)}</div><div class="ln-qr-caption">
      ${choices}<b>${esc(textAddress(url))}</b>${note("同一网络的朋友可在多人游戏里输入六位房间码，也可用手机相机扫码，在浏览器中加入。")}</div></div>` :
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
    if (!owns()) return toast("请切换回原档案后再解散这桌。");
    F.ask("替换中断的牌桌","创建新房间后将清除「"+saved.name+"」的临时进度。","替换并创建",create,true);
  }
  const atHub = () => ready && !S.remote && !token && !S.room && S.screen === "lan" && panel === "hub";
  function profileChanged() {
    if (token && S.room?.phase==="lobby" && !busy && !leaving) return write({op:"profile",profile:me()});
  }
  function rematch() {
    if (!host() || !token || S.room?.phase!=="end" || failures || busy || leaving) return;
    return write({op:"rematch"});
  }
  // Startup recovery runs only on explicit consent, leaving solo play and
  // registration independent of the room process. Never discard by stale ID.
  async function recovery(open,discard=false) {
    if (token || S.remote || busy || leaving || !["home","lan"].includes(S.screen)) return false;
    if (!owns()) {toast("请切换回开桌时的玩家档案。");return false;}
    const oldID = saved?.id;
    if (!atHub()) await F.lan.open();
    if (!atHub() || !owns()) return false;
    const prior = active || saved;
    if (!prior) {F.rememberHost?.(false);toast("未找到可恢复的牌桌。");return false;}
    if (!discard) return resume(open && !active && saved.canReconnect ? "1" : "");
    if (oldID && oldID!==prior.id) {toast("中断的牌桌已更换，请重新确认。");return false;}
    setBusy(true);
    invalidate();
    try {
      const request = {op:"disband",roomId:prior.id};
      if (active) request.token = (await api({op:"resume",roomId:prior.id})).token;
      record(await api(request));
      F.rememberHost?.(false);
      F.handlers.home();
      toast("已清除中断的牌桌。");
      return true;
    } catch (e) {toast(e.message); return false;}
    finally {setBusy(false);}
  }
  function resume(value) {
    const old = active || saved;
    if (!atHub() || !old) return;
    if (!owns()) return toast("请切换回开桌时的玩家档案。");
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
    lnCode:()=>openJoin(true), lnManual:()=>openJoin(false), lnLookup:findCode,
    lnGo:()=>navigate($("ln-address")?.value ?? address),
    lnVisit:value=>{
      const room = rooms.find(r=>r.url===value);
      if (room) return navigate(value,room);
    },
    lnForget:()=>{ if (atHub() && saved && !active && owns()) F.ask("解散中断的牌桌","将清除「"+saved.name+"」的临时进度。","确认解散",()=>recovery(false,true),true); },
    lnForgetPeer:()=>{
      const peer = lastPeer();
      if (!atHub() || !peer) return;
      F.ask("清除重连记录","清除后将无法取回这桌的原席位。","确认清除",()=>{
        if (!atHub() || peer.id!==lastPeer()?.id) return;
        F.set("lan."+scope()+"."+peer.url+"."+peer.id,null);
        F.set(lastKey(),null);
        repaint();
      },true);
    },
    lnReconnect:()=>{const peer=lastPeer();if (peer && atHub()) return navigate(peer.url,peer);},
    lnRematch:rematch,
    lnEnter:enter, lnCreate:makeRoom, lnManage:manage, lnRetry:poll, lnLeave:exit,
    lnCopy:copyAddress, lnParent:parentPanel, lnReclaim:reclaim,
    lnNew:()=>{
      if (!atHub() || active || (saved && !owns())) return;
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
      if (inLobby() && S.room.open && (+v===0 || links[+v])) {qrIndex=+v;F.open("lnQR");}
    }),
    lnStart:()=>hostAction(()=>inLobby() && !S.modal && write({op:"start",planRev:S.room.planRev||0})),
    lnReady:v=>token && !host() && S.room.phase==="lobby" && !S.modal && write({op:"ready",ready:v==="1",planRev:S.room.planRev||0})
  });
  document.addEventListener("input",({target})=>{
    if (target.id === "ln-name" && draft) draft.name = target.value;
    if (target.id === "ln-address") address = target.value;
    if (target.id === "ln-digits") manualCode = target.value;
  });
  document.addEventListener("keydown",e=>{
    if (S.screen !== "lan" || busy || e.key !== "Enter" || e.isComposing || e.repeat) return;
    if (e.target.id === "ln-digits" && S.modal==="lnCode") {e.preventDefault();findCode();return;}
    if (S.modal && S.modal!=="lnManual") return;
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
  F.lan = {init,open,back,exit,manage,shutdown,act,idle,rematch,profileChanged,
    appGuest:()=>!!remoteURL, recover:(open=true)=>recovery(open), discard:()=>recovery(false,true)};
})(window.FrontierUI);
