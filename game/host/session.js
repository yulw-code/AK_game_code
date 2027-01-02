/* Local trusted room service. The same synchronous runtime is used by Node and
 * the Android host WebView. Never serve a save, a checkpoint or a raw engine
 * state to any browser, including the host's player UI. */
(function (scope) {
  "use strict";

  const VERSION = 1; // Storage and discovery schema, not client compatibility.
  const RELEASE = "0.1.6";
  // Human-readable LAN lookup only. Never use a short code as a credential.
  const roomCode = id => String(parseInt(id.slice(0, 8), 16) % 1000000).padStart(6, "0");
  const finished = room => room?.game?.phase === "end";
  const PRESENCE_MS = 15000;
  const RETRIES = 96;
  const difficulties = ["easy", "normal", "hard"];
  const writable = ["create", "join", "resume", "plan", "ready", "seat", "start", "act",
    "leave", "close", "reclaim", "lan", "profile", "rematch", "disband"];
  const copy = value => JSON.parse(JSON.stringify(value));
  const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const inRange = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
  const isToken = value => typeof value === "string" && /^[0-9a-f]{32,128}$/.test(value);

  class RoomError extends Error {
    constructor(code, reason) {
      super(reason);
      this.code = code;
    }
  }
  function check(condition, code, reason) {
    if (!condition) throw new RoomError(code, reason);
  }
  function valid(condition, reason) {
    check(condition, "BAD_REQUEST", reason || "请求参数有误");
  }
  function checkPlan(room, req) {
    check((req.planRev || 0) === (room.planRev || 0), "STALE", "拓荒计划已更新，请先查看最新玩法再确认");
  }
  const validPlan = plan => (plan.enterprise === undefined || typeof plan.enterprise === "boolean")
    && (plan.infected === undefined || typeof plan.infected === "boolean")
    && (!plan.infected || plan.enterprise === true);
  const ruleFlags = plan => ({
    ...(plan.enterprise ? {enterprise:true} : {}),
    ...(plan.infected ? {infected:true} : {})
  });
  function fingerprintOf(req) {
    const fields = [req.op, req.rev, req.action && req.action.id, req.seat,
      req.level, req.ready, req.open, req.force];
    // Keep the exact v1 fingerprint for unchanged lobbies and saved retries.
    if (req.op === "plan") {
      fields.push(req.enterprise, req.planRev || 0);
      if (req.infected) fields.push(true);
    }
    else if ((req.op === "ready" || req.op === "start") && req.planRev) fields.push(req.planRev);
    else if (req.op === "profile") {
      const p = req.profile || {};
      fields.push(p.name, p.avatar, p.color, p.title);
    }
    return JSON.stringify(fields);
  }
  function nameOf(value, length) {
    valid(typeof value === "string", "请填写名称");
    const name = value.trim();
    valid(name && Array.from(name).length <= length, "请填写 1 至 " + length + " 个字符的名称");
    valid(!/[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(name),
      "名称中含有不支持的字符");
    return name;
  }
  function uniqueColor(seats, index, preferred) {
    const used = seats.filter((s, i) => i !== index && s.kind !== "open").map(s => s.color);
    let color = preferred;
    while (used.includes(color)) color = (color + 1) % 6;
    return color;
  }
  function human(seats, index, profile, token, ticket) {
    valid(object(profile), "缺少玩家档案");
    const name = nameOf(profile.name, 20);
    const title = profile.title === undefined || profile.title === "" ? "" : nameOf(profile.title, 16);
    const avatar = profile.avatar === undefined ? 0 : profile.avatar;
    const color = profile.color === undefined ? index : profile.color;
    valid(inRange(avatar, 5) && inRange(color, 5), "请选择有效的头像和颜色");
    return {
      kind: index === 0 ? "host" : "guest", name, avatar, title,
      color: uniqueColor(seats, index, color), difficulty: "normal", bot: false,
      ready: index === 0, token, ticket, history: []
    };
  }
  function slot(seats, index, level) {
    const bot = level !== "open";
    valid(!bot || difficulties.includes(level), "请选择空位或有效的电脑难度");
    return {
      kind: bot ? "bot" : "open", name: bot ? "电脑 " + index : "空位", avatar: index,
      color: uniqueColor(seats, index, index), difficulty: bot ? level : "normal",
      ready: bot, bot, token: null, ticket: null, history: []
    };
  }
  function publicPlayer(s) {
    return {name: s.name, avatar: s.avatar, color: s.color, title: s.title || "",
      difficulty: s.difficulty, bot: s.bot};
  }
  const canReconnect = room => !!(room?.game && room.seats.some((s, i) => i > 0 && isToken(s.token)));
  function summary(room, live) {
    if (!room) return null;
    const {id, name, seats, game, rev} = room;
    return {
      id, name, rev, version: VERSION, release: RELEASE, size: seats.length,
      code: roomCode(id), gameNo: room.gameNo || 1,
      ...ruleFlags(room),
      ...(room.planRev ? {planRev: room.planRev} : {}),
      free: game ? 0 : seats.filter(s => s.kind === "open").length,
      phase: !game ? "lobby" : game.phase === "end" ? "end" : "playing",
      round: game ? game.round : 0, open: live && room.open
    };
  }
  function readSave(save, core) {
    if (save === null || save === undefined) return null;
    const corrupt = "局域网存档格式错误或版本不兼容";
    const checkSave = flag => { if (!flag) throw new Error(corrupt); };
    checkSave(object(save) && save.schema === VERSION && object(save.room));
    const r = copy(save.room);
    checkSave(Array.isArray(r.seats) && r.seats.length >= 2 && r.seats.length <= 4
      && typeof r.id === "string" && /^[a-f0-9]{16}$/.test(r.id)
      && typeof r.name === "string" && r.name.length <= 64
      && Number.isSafeInteger(r.rev) && r.rev > 0 && typeof r.open === "boolean"
      && (r.gameNo === undefined || Number.isSafeInteger(r.gameNo) && r.gameNo > 0 && r.gameNo <= r.rev)
      && (r.planRev === undefined || inRange(r.planRev, r.rev))
      && validPlan(r));
    if(r.game)checkSave(!!r.game.enterprise===!!r.enterprise && !!r.game.infected===!!r.infected);
    const tokens = new Set();
    const colors = new Set();
    const validName = (name, length) => {
      try { return nameOf(name, length) === name; } catch { return false; }
    };
    checkSave(validName(r.name, 32));
    r.seats.forEach((s, i) => {
      checkSave(object(s) && (i === 0 ? s.kind === "host" : ["open", "guest", "bot"].includes(s.kind))
        && validName(s.name, 20) && inRange(s.avatar, 5) && inRange(s.color, 5)
        && (s.title === undefined || s.title === "" || validName(s.title, 16))
        && typeof s.ready === "boolean"
        && difficulties.includes(s.difficulty) && s.bot === (s.kind === "bot")
        && Array.isArray(s.history) && s.history.length <= RETRIES
        && s.history.every(h => Array.isArray(h) && h.length === 2 && typeof h[0] === "string"
          && typeof h[1] === "string")
        && (s.kind === "open" ? s.token === null :
          s.kind === "bot" && s.token === null || isToken(s.token)));
      // v0.1.0 allowed late invitations. Preserve the original credentials and
      // board but discard pending invitations and obsolete lobby tickets.
      delete s.invitable;
      if (r.game) s.ticket = null;
      if (s.kind !== "open") {
        checkSave(!colors.has(s.color));
        colors.add(s.color);
      }
      if (s.token !== null) {
        checkSave(!tokens.has(s.token));
        tokens.add(s.token);
      }
    });
    checkSave(r.game === null || (object(r.game) && Array.isArray(r.game.players)
      && r.game.players.length === r.seats.length && typeof r.game.phase === "string"
      && r.seats.every(s => s.kind !== "open")));
    // A truncated but still parseable save must not take precedence over the
    // backup when the rules can no longer project it to one of the seats.
    if (r.game) {
      r.seats.forEach((seat, i) => {
        const player = r.game.players[i];
        checkSave(object(player) && player.bot === seat.bot && player.difficulty === seat.difficulty);
        try { checkSave(Array.isArray(core.view(r.game, i).options)); }
        catch { throw new Error(corrupt); }
      });
    }
    r.open = false;
    return r;
  }

  function create(config) {
    const core = config.core || scope.FrontierCore;
    const now = config.now || Date.now;
    if (!core || typeof config.seed !== "function" || typeof config.token !== "function")
      throw new Error("缺少游戏规则或本机随机数生成器");
    let current = null, suspended = readSave(config.saved, core), revision = 0;
    let lastSeen = [0, 0, 0, 0];
    // A fast rematch can precede the last guest poll. Keep one private score
    // receipt per original credential in memory only, never in recovery data.
    let receipts = new Map();

    function secureToken() {
      const token = config.token();
      if (!isToken(token)) throw new Error("本机令牌格式错误");
      return token;
    }
    function online(i, seat) {
      if (seat.kind === "host" || seat.kind === "bot" && !seat.token) return true;
      return !!(seat.token && current.open && lastSeen[i] > 0 && now() - lastSeen[i] < PRESENCE_MS);
    }
    function ownerOnly(i, local) {
      check(i === 0 && local, "FORBIDDEN", "此操作仅限房主");
    }
    function identity(token, local) {
      check(current && (current.open || local), "CLOSED", "房间已关闭，请等待房主重新开放");
      const i = isToken(token) ? current.seats.findIndex(s => s.token === token) : -1;
      check(i >= 0 && (i !== 0 || local), "AUTH", "席位凭据无效，请重新加入");
      return i;
    }
    function reply(local, links, index) {
      const room = summary(current, true);
      const result = {
        ok: true, local, room, release: RELEASE,
        links: local && room?.phase === "lobby" && room.open && Array.isArray(links) ? links.slice() : [],
        save: local && !finished(current || suspended) ? summary(current || suspended, false) : null
      };
      if (result.save) result.save.canReconnect = !current && canReconnect(suspended);
      if (index === undefined) return result;
      const me = current.seats[index];
      lastSeen[index] = now();
      room.seats = current.seats.map((seat, i) => ({
        ...publicPlayer(seat), kind: seat.kind, ready: seat.ready, online: online(i, seat),
        reserved: seat.kind === "bot" && !!seat.token
      }));
      result.me = index;
      result.token = me.token;
      const receipt = receipts.get(me.token);
      if (receipt && !finished(current)) result.previousResult = {...receipt};
      result.game = current.game ? copy(core.view(current.game, index)) : null;
      if (result.game && me.bot) result.game.options = [];
      return result;
    }
    function boot(req) {
      const {size} = req;
      valid(inRange(size, 4) && size >= 2, "游戏人数应为 2 至 4 人");
      valid(validPlan(req),"《感染者》需要同时启用企业扩展");
      valid(req.open === undefined || typeof req.open === "boolean");
      const levels = req.levels === undefined ? Array(size - 1).fill("open") : req.levels;
      valid(Array.isArray(levels) && levels.length === size - 1, "席位数量与游戏人数不符");
      const host = human([], 0, req.profile, secureToken(), req.id || null);
      const name = nameOf(req.name || host.name + "的房间", 32);
      const seats = [host];
      for (let i = 1; i < size; i++) seats.push(slot(seats, i, levels[i - 1]));
      return {id: secureToken().slice(0, 16), name, seats, game: null, gameNo: 1, rev: 1, open: req.open === true,
        ...ruleFlags(req)};
    }
    function assignBot(r, index, level) {
      const seat = r.seats[index], p = r.game.players[index];
      seat.bot = p.bot = true;
      seat.kind = "bot";
      seat.difficulty = p.difficulty = level;
      r.game = core.advanceBots(r.game);
    }
    function mutate(r, i, req, local) {
      const seat = r.seats[i];
      switch (req.op) {
        case "profile": {
          check(!r.game, "PHASE", "只能在大厅修改名片");
          const revised = human(r.seats, i, req.profile, seat.token, seat.ticket);
          revised.history = seat.history;
          r.seats[i] = revised;
          break;
        }
        case "rematch":
          ownerOnly(i, local);
          check(finished(r), "PHASE", "本局结算后才能再来一局");
          // Keep credentials and the monotonic revision. An old ready/start
          // message must never count as consent for the next game.
          receipts = new Map();
          for (const row of r.game.results || []) {
            const player = r.seats[row.seat];
            if (player?.token && !player.left) receipts.set(player.token, {
              gameNo: r.gameNo || 1, total: row.total, rank: row.rank, won: row.won,
              enterprise: !!r.enterprise, infected: !!r.infected
            });
          }
          r.game = null;
          r.gameNo = (r.gameNo || 1) + 1;
          r.planRev = r.rev + 1;
          r.seats.forEach((s, n) => {
            if (!n || !s.token) return;
            if (s.left) r.seats[n] = slot(r.seats, n, "open");
            else Object.assign(s, {kind:"guest", bot:false, ready:false, difficulty:"normal"});
          });
          break;
        case "plan":
          checkPlan(r, req);
          if (!!r.enterprise === req.enterprise && !!r.infected === !!req.infected) break;
          delete r.enterprise;
          delete r.infected;
          Object.assign(r,ruleFlags(req));
          r.planRev = r.rev + 1;
          for (const guest of r.seats) if (guest.kind === "guest") guest.ready = false;
          break;
        case "ready":
          check(i !== 0 && !r.game, "PHASE", "只有大厅中的访客需要准备");
          valid(typeof req.ready === "boolean");
          if (req.ready) checkPlan(r, req);
          seat.ready = req.ready;
          break;
        case "seat": {
          ownerOnly(i, local);
          const n = req.seat;
          valid(inRange(n, r.seats.length - 1) && n > 0, "请选择其他席位");
          if (!r.game) {
            r.seats[n] = slot(r.seats, n, req.level);
            lastSeen[n] = 0;
          } else {
            check(r.game.phase !== "end", "PHASE", "本局已经结束");
            valid(difficulties.includes(req.level), "游戏中请指定电脑难度");
            check(r.seats[n].bot || !online(n, r.seats[n]) || req.force === true,
              "ONLINE", "这位玩家仍然在线，请确认是否交给电脑");
            assignBot(r, n, req.level);
          }
          break;
        }
        case "lan":
          ownerOnly(i, local);
          valid(typeof req.open === "boolean");
          r.open = req.open;
          if (!r.open) lastSeen.fill(0);
          break;
        case "start":
          ownerOnly(i, local);
          check(!r.game, "PHASE", "对局已经开始");
          checkPlan(r, req);
          check(r.seats.every(s => s.kind !== "open"), "OPEN_SEAT", "还有空位，请等待玩家或添加电脑");
          check(r.seats.every((s, n) => s.ready && online(n, s)), "NOT_READY", "请等待所有玩家上线并准备");
          r.game = core.create({players: r.seats.map(publicPlayer), seed: config.seed() >>> 0,...ruleFlags(r)});
          r.game = core.advanceBots(r.game);
          // From this point only the original players' tokens may enter.
          r.seats.forEach(s => { s.ticket = null; });
          if (!canReconnect(r)) r.open = false;
          break;
        case "act":
          check(r.game && r.game.phase !== "end", "PHASE", "当前没有进行中的对局");
          check(!seat.bot, "BOT", "请先取回自己的席位");
          valid(req.id && Number.isSafeInteger(req.rev) && object(req.action)
            && typeof req.action.id === "string" && req.action.id.length <= 2048, "缺少操作标识或版本");
          // Players choose their face-down roles simultaneously. Other players'
          // choices don't invalidate options in this window. Changes to room
          // membership, a restart or a different phase always reset the window.
          if (req.rev !== r.rev) {
            const simultaneous = ["cover","draft"].includes(r.game.phase) && req.rev >= r.coverRev &&
              req.rev < r.rev && core.view(r.game, i).options.some(o =>
                (r.game.phase==="draft"?(o.kind==="draft"||o.kind==="confirm"):o.kind==="cover") && o.id === req.action.id);
            check(simultaneous, "STALE", "局面已更新，请刷新后重试");
          }
          try {
            r.game = core.act(r.game, i, {id: req.action.id});
          } catch (e) {
            const message = e && typeof e.message === "string" && /[\u4e00-\u9fff]/.test(e.message)
              ? e.message.slice(0, 120) : "请重新选择合法操作";
            throw new RoomError("INVALID_ACTION", message);
          }
          r.game = core.advanceBots(r.game);
          break;
        case "leave":
          check(i !== 0, "FORBIDDEN", "房主请使用解散房间");
          lastSeen[i] = 0;
          if (!r.game) r.seats[i] = slot(r.seats, i, "open");
          else if (finished(r)) seat.left = true;
          else if (!seat.bot) assignBot(r, i, seat.difficulty);
          break;
        case "reclaim": {
          const n = req.seat === undefined ? i : req.seat;
          valid(inRange(n, r.seats.length - 1));
          if (n !== i) ownerOnly(i, local);
          const target = r.seats[n];
          check(r.game && r.game.phase !== "end" && target.bot && target.token, "PHASE", "此席位无法恢复");
          target.kind = "guest";
          target.bot = r.game.players[n].bot = false;
          break;
        }
        default:
          throw new RoomError("BAD_REQUEST", "不支持的操作");
      }
    }
    function dispatch(req, context) {
      const {links} = context;
      const local = context.local === true;
      valid(object(req) && typeof req.op === "string");
      // Never infer a peer's game build from its protocol number or platform.
      check((local && req.release === undefined) || req.release === RELEASE,
        "VERSION", "联机版本不一致，请使用与房主相同的 v" + RELEASE + " 版本");
      check(!["snapshot", "import", "invite", "invites", "share"].includes(req.op) &&
        !["snapshot", "import", "invite", "invites"].some(key => key in req),
        "FORBIDDEN", "只能从局域网大厅创建新房间，开局后不能邀请玩家");
      if (req.op === "hello") {
        check(local || current && current.open, "CLOSED", "房间暂未开放");
        return reply(local, links);
      }
      if (req.op === "poll") return reply(local, links, identity(req.token, local));
      valid(writable.includes(req.op), "未知的房间操作");
      if (req.id !== undefined)
        valid(typeof req.id === "string" && /^[A-Za-z0-9_.:-]{1,100}$/.test(req.id), "无效请求编号");
      if (req.op === "create") {
        check(local, "FORBIDDEN", "请在自己的设备创建房间");
        valid(Object.keys(req).every(k => ["op","release","id","profile","name","size","open","levels","enterprise","infected"].includes(k)),
          "请在局域网大厅创建新房间");
        if (current && !current.game && req.id && current.seats[0].ticket === req.id) return reply(true, links, 0);
        check(!current, "BUSY", "本机已有房间，请先返回或解散");
        current = boot(req);
        receipts = new Map();
        suspended = null;
        lastSeen.fill(0);
        revision++;
        return reply(true, links, 0);
      }
      if (req.op === "resume") {
        check(local, "FORBIDDEN", "只有房主设备可载入存档");
        valid(req.open === undefined || typeof req.open === "boolean");
        if (req.roomId !== undefined)
          check(req.roomId === (current || suspended)?.id, "CLOSED", "房间已切换，请刷新大厅");
        if (current && req.open !== undefined)
          check(current.open === req.open, "PHASE", "请先挂起当前房间，再从大厅选择恢复方式");
        if (!current) {
          check(suspended, "NO_SAVE", "没有可恢复的存档");
          check(!req.open || canReconnect(suspended), "PHASE", "此存档没有可以重连的原玩家");
          current = {...suspended, open: req.open === true, rev: suspended.rev + 1};
          if (current.game && ["cover","draft"].includes(current.game.phase)) current.coverRev = current.rev;
          suspended = null;
          lastSeen.fill(0);
          revision++;
        }
        return reply(true, links, 0);
      }
      if (req.op === "join") {
        check(current && current.open, "CLOSED", "房间暂未开放");
        check(!current.game, "PHASE", "本局已经开始，仅限原玩家使用原设备重连");
        if (req.roomId !== undefined) check(req.roomId === current.id, "CLOSED", "房间已切换，请重新加入");
        // An initial join has no player credential. Only a high-entropy ticket may
        // replay that exchange and return the original credential.
        const ticket = req.id && /^[a-fA-F0-9-]{32,64}$/.test(req.id)
          && req.id.replace(/-/g, "").length >= 32 ? req.id : null;
        if (ticket) {
          const existing = current.seats.findIndex((s, i) => i > 0 && s.token && s.ticket === ticket);
          if (existing >= 1) return reply(local, links, existing);
        }
        const n = current.seats.findIndex(s => s.kind === "open");
        check(n >= 1, "FULL", "已没有空位");
        const next = copy(current);
        next.seats[n] = human(next.seats, n, req.profile, secureToken(), ticket);
        next.rev++;
        current = next;
        revision++;
        return reply(local, links, n);
      }
      if (req.op === "disband") {
        check(local, "FORBIDDEN", "仅房主可解散房间");
        valid(Object.keys(req).every(k => ["op","release","token","id","roomId"].includes(k)));
        if (current) ownerOnly(identity(req.token, local), local);
        else check(suspended && req.roomId === suspended.id, "CLOSED", "房间已关闭或已更换");
        if (req.roomId !== undefined)
          check(req.roomId === (current || suspended).id, "CLOSED", "请确认当前房间");
        current = suspended = null;
        receipts = new Map();
        lastSeen.fill(0);
        revision++;
        return reply(true, links);
      }
      const i = identity(req.token, local);
      if (req.op === "profile" || req.op === "rematch") {
        if (req.op === "rematch") ownerOnly(i, local);
        valid(Object.keys(req).every(k => ["op","release","token","id","roomId"].includes(k) ||
          (k === "profile" && req.op === "profile")), "房间指令中含有不支持的选项");
        if (req.roomId !== undefined) check(req.roomId === current.id, "CLOSED", "房间已切换");
      }
      if (req.op === "plan") {
        ownerOnly(i, local);
        check(!current.game, "PHASE", "只能在开局前调整拓荒计划");
        valid(Object.keys(req).every(k => ["op", "release", "token", "id", "enterprise", "infected", "planRev"].includes(k)),
          "拓荒计划含有不支持的设置");
        valid(req.id && typeof req.enterprise === "boolean", "请提供操作编号和企业扩展开关");
        valid(validPlan(req),"《感染者》需要同时启用企业扩展");
      }
      if (["plan", "ready", "start"].includes(req.op))
        valid(req.planRev === undefined || Number.isSafeInteger(req.planRev) && req.planRev >= 0,
          "拓荒计划版本无效");
      if (req.op === "lan" || (req.op === "seat" && req.level === "open")) {
        ownerOnly(i, local);
        check(!current.game, "PHASE", "只有开局前的大厅可以开放席位或切换局域网");
      }
      if (req.op === "close") {
        ownerOnly(i, local);
        suspended = finished(current) ? null : {...current, open: false};
        receipts = new Map();
        current = null;
        lastSeen.fill(0);
        revision++;
        return reply(true, links);
      }
      const old = current.seats[i];
      const fingerprint = fingerprintOf(req);
      if (req.id) {
        const retry = old.history.find(h => h[0] === req.id);
        if (retry) {
          check(retry[1] === fingerprint, "DUPLICATE", "同一请求编号不能用于不同操作");
          // An acknowledgement for a superseded plan is no longer consent.
          if (req.op === "ready" && req.ready && !current.game) checkPlan(current, req);
          return reply(local, links, i);
        }
      }
      const next = copy(current);
      mutate(next, i, req, local);
      // A no-op plan needs a durable retry record but no visible refresh.
      if (req.op !== "plan" || next.planRev !== current.planRev) next.rev++;
      if (next.game && ["cover","draft"].includes(next.game.phase)) {
        const sameWindow = req.op === "act" && current.game && current.game.phase === next.game.phase
          && current.game.round === next.game.round;
        next.coverRev = sameWindow ? (current.coverRev || current.rev) : next.rev;
      } else {
        delete next.coverRev;
      }
      if (req.id && next.seats[i].token) {
        const entries = next.seats[i].history;
        entries.push([req.id, fingerprint]);
        if (entries.length > RETRIES) entries.shift();
      }
      current = next;
      revision++;
      return reply(local, links, req.op === "leave" ? undefined : i);
    }
    function checkpoint() {
      return {current, suspended, lastSeen: lastSeen.slice(), revision, receipts};
    }
    function restore(value) {
      current = value.current;
      suspended = value.suspended;
      lastSeen = value.lastSeen.slice();
      revision = value.revision;
      receipts = value.receipts;
    }
    function handle(request, context = {}) {
      const before = checkpoint();
      try {
        return dispatch(request, context);
      } catch (e) {
        restore(before);
        if (e instanceof RoomError) return {ok: false, code: e.code, error: e.message, release: RELEASE};
        if (typeof config.onError === "function") config.onError(e);
        return {ok: false, code: "INTERNAL", error: "处理失败，已保留之前的局面"};
      }
    }
    return Object.freeze({
      handle, checkpoint, restore,
      revision: () => revision,
      isOpen: () => !!(current && current.open),
      advertise: () => current && !current.game && current.open ? summary(current, true) : null,
      exportSave: () => (current || suspended) && !finished(current || suspended)
        ? {schema: VERSION, room: copy(current || suspended)} : null
    });
  }
  const api = Object.freeze({create, VERSION, RELEASE, PRESENCE_MS});
  if (typeof module === "object" && module.exports) module.exports = api;
  else scope.FrontierHost = api;
})(globalThis);
