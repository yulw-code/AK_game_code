/* Local trusted room service. The same synchronous runtime is used by Node and
 * the Android host WebView. Never serve a save, a checkpoint or a raw engine
 * state to any browser, including the host's player UI. */
(function (scope) {
  "use strict";

  const VERSION = 1;
  const PRESENCE_MS = 15000;
  const RETRIES = 96;
  const difficulties = ["easy", "normal", "hard"];
  const writable = ["create", "join", "resume", "ready", "seat", "start", "act",
    "leave", "close", "reclaim", "lan", "invite"];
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
    const avatar = profile.avatar === undefined ? 0 : profile.avatar;
    const color = profile.color === undefined ? index : profile.color;
    valid(inRange(avatar, 5) && inRange(color, 5), "请选择有效的头像和颜色");
    return {
      kind: index === 0 ? "host" : "guest", name, avatar,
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
    return {name: s.name, avatar: s.avatar, color: s.color, difficulty: s.difficulty, bot: s.bot};
  }
  const nativeBot = s => s.kind === "bot" && s.token === null;
  const invited = (game, seat) => !!(game && game.phase !== "end" && nativeBot(seat) && seat.invitable);
  function summary(room, live) {
    if (!room) return null;
    const {id, name, seats, game, rev} = room;
    return {
      id, name, rev, version: VERSION, size: seats.length,
      free: seats.filter(s => game ? invited(game, s) : s.kind === "open").length,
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
      && Number.isSafeInteger(r.rev) && r.rev > 0 && typeof r.open === "boolean");
    const tokens = new Set();
    const colors = new Set();
    const validName = (name, length) => {
      try { return nameOf(name, length) === name; } catch { return false; }
    };
    checkSave(validName(r.name, 32));
    r.seats.forEach((s, i) => {
      checkSave(object(s) && (i === 0 ? s.kind === "host" : ["open", "guest", "bot"].includes(s.kind))
        && validName(s.name, 20) && inRange(s.avatar, 5) && inRange(s.color, 5)
        && typeof s.ready === "boolean"
        && (s.invitable === undefined || s.invitable === false || s.invitable === true && nativeBot(s) && !!r.game)
        && difficulties.includes(s.difficulty) && s.bot === (s.kind === "bot")
        && Array.isArray(s.history) && s.history.length <= RETRIES
        && s.history.every(h => Array.isArray(h) && h.length === 2 && typeof h[0] === "string"
          && typeof h[1] === "string")
        && (s.kind === "open" ? s.token === null :
          s.kind === "bot" && s.token === null || isToken(s.token)));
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

  // Only the local launcher may import. A solo save contains the entire board,
  // including hidden cards. Work on a deep copy and check all player views
  // before issuing credentials or exposing a network listener. The public view
  // or a multiplayer room export is never sufficient to recreate a game.
  function soloSnapshot(snapshot, core) {
    const malformed = "单机存档不完整或版本不兼容";
    const expect = ok => valid(ok, malformed);
    const list = (xs, n) => Array.isArray(xs) && xs.length <= n;
    const integer = (x, min, max) => Number.isSafeInteger(x) && x >= min && x <= max;
    const safeTree = (v, depth) => {
      expect(depth < 20);
      if (typeof v === "string") {
        expect(v.length < 4096 && !/[<>\u0000-\u001f\u007f-\u009f]/.test(v));
      } else if (typeof v === "number") expect(Number.isSafeInteger(v));
      else if (v && typeof v === "object") {
        for (const key of Object.keys(v)) {
          expect(!["__proto__", "prototype", "constructor"].includes(key));
          safeTree(v[key], depth + 1);
        }
      }
    };
    try {
      expect(object(snapshot) && snapshot.version === 1 && list(snapshot.players, 4) && snapshot.players.length >= 2);
      check(snapshot.phase !== "end", "PHASE", "已结算的单机对局无法开放");
      const g = copy(snapshot);
      safeTree(g, 0);
      const n = g.players.length;
      const index = i => inRange(i, n - 1);
      expect(["start", "bonus", "prune", "cover", "action", "collect", "cleanup"].includes(g.phase) &&
        g.results === null && integer(g.serial, 0, Number.MAX_SAFE_INTEGER) && inRange(g.rng, 4294967295) &&
        g.rounds === 8 && integer(g.round, 1, g.rounds) && index(g.first) && inRange(g.cycle, 2) &&
        (g.phase === "cover" ? g.actor === -1 : index(g.actor)) && (g.nextFirst === null || index(g.nextFirst)) &&
        list(g.log, 120) && g.log.every(line => typeof line === "string") &&
        list(g.queue, 100) && g.queue.every(e => object(e) && typeof e.type === "string") &&
        typeof g.cardPlayed === "boolean" && typeof g.forbidCard === "boolean" &&
        (g.collection === null || object(g.collection)) && Array.isArray(g.points) && Array.isArray(g.routes));
      const colors = new Set();
      const card = c => object(c) && typeof c.id === "string" && /^[a-zA-Z0-9_-]+$/.test(c.id) &&
        typeof c.name === "string" && ["blue","red","yellow","wild"].includes(c.color) &&
        object(c.cost) && typeof c.used === "boolean" && Number.isInteger(c.points);
      for (const cards of [g.supply, g.deck, g.extensions]) expect(list(cards, 100) && cards.every(card));
      expect(object(g.events) && ["green","yellow","red"].every(color =>
        list(g.events[color], 100) && g.events[color].every(e =>
          object(e) && e.color === color && typeof e.name === "string" && Array.isArray(e.rewards))));
      g.players.forEach((p, i) => {
        expect(object(p) && p.seat === i && nameOf(p.name, 20) === p.name && inRange(p.avatar, 5) &&
          inRange(p.color, 5) && !colors.has(p.color) && difficulties.includes(p.difficulty));
        valid(p.bot === (i !== 0), "请选择只有你和电脑参加的单机存档");
        colors.add(p.color);
        expect(["cash","rock","ore","iron","pure","withdraw"].every(k => inRange(p[k], 1000000)) &&
          integer(p.score, -1000000, 1000000) && list(p.grid, 12) && p.grid.length === 12 &&
          p.grid.every(x => x === null || card(x)) && p.grid[7]?.id === "core" &&
          list(p.styles, 20) && list(p.usedStyles, 20) && object(p.charges) &&
          Array.isArray(p.hand) && Array.isArray(p.discard) && (p.cover === null || typeof p.cover === "string"));
      });
      const template = core.create({players: g.players.map(publicPlayer), seed: 0});
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      expect(template.version === g.version && template.redFrom === g.redFrom &&
        same(Object.keys(template).sort(), Object.keys(g).sort()) &&
        Object.keys(template.awards).length === Object.keys(g.awards).length &&
        Object.keys(template.awards).every(id => g.awards[id] === template.awards[id]));
      for (const key of ["points","routes"]) {
        expect(g[key].length === template[key].length);
        g[key].forEach((site, i) => {
          const source = template[key][i];
          expect(object(site) && ["id","xy","area","slots","color","points"].every(k => same(site[k], source[k])) &&
            list(site.marks, site.slots) && site.marks.every(index));
          if (key === "points") expect((site.city === null || index(site.city) && g.players[site.city].city === site.id) &&
            [null,"rock","ore","iron","pure"].includes(site.resource) && inRange(site.amount, 100));
        });
      }
      const roles = template.players[0].hand;
      let active = false;
      g.players.forEach((p, i) => {
        const hand = p.hand.concat(p.discard, p.cover === null ? [] : [p.cover]);
        expect(hand.length >= roles.length - 1 && hand.every(id => roles.includes(id)) &&
          new Set(hand).size === hand.length && (p.city === null || g.points.some(x => x.id === p.city && x.city === i)));
        const view = core.view(g, i);
        expect(view.seat === i && Array.isArray(view.options));
        if (i === 0 && view.options.length) active = true;
      });
      valid(active, "请等待电脑行动完成后再开放对局");
      return g;
    } catch (err) {
      if (err instanceof RoomError) throw err;
      throw new RoomError("BAD_REQUEST", malformed);
    }
  }

  function create(config) {
    const core = config.core || scope.FrontierCore;
    const now = config.now || Date.now;
    if (!core || typeof config.seed !== "function" || typeof config.token !== "function")
      throw new Error("缺少游戏规则或本机随机数生成器");
    let current = null, suspended = readSave(config.saved, core), revision = 0;
    let lastSeen = [0, 0, 0, 0];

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
        ok: true, local, room,
        links: local && room && room.open && Array.isArray(links) ? links.slice() : [],
        save: local ? summary(current || suspended, false) : null
      };
      if (index === undefined) return result;
      const me = current.seats[index];
      lastSeen[index] = now();
      room.seats = current.seats.map((seat, i) => ({
        ...publicPlayer(seat), kind: seat.kind, ready: seat.ready, online: online(i, seat),
        reserved: seat.kind === "bot" && !!seat.token,
        invitable: invited(current.game, seat)
      }));
      result.me = index;
      result.token = me.token;
      result.game = current.game ? copy(core.view(current.game, index)) : null;
      if (result.game && me.bot) result.game.options = [];
      return result;
    }
    function boot(req) {
      if (req.snapshot !== undefined) return bootSnapshot(req);
      valid(req.invites === undefined || Array.isArray(req.invites) && req.invites.length === 0);
      const {size} = req;
      valid(inRange(size, 4) && size >= 2, "游戏人数应为 2 至 4 人");
      valid(req.open === undefined || typeof req.open === "boolean");
      const levels = req.levels === undefined ? Array(size - 1).fill("open") : req.levels;
      valid(Array.isArray(levels) && levels.length === size - 1, "席位数量与游戏人数不符");
      const host = human([], 0, req.profile, secureToken(), req.id || null);
      const name = nameOf(req.name || host.name + "的房间", 32);
      const seats = [host];
      for (let i = 1; i < size; i++) seats.push(slot(seats, i, levels[i - 1]));
      return {id: secureToken().slice(0, 16), name, seats, game: null, rev: 1, open: req.open === true};
    }
    function bootSnapshot(req) {
      valid(req.open === undefined || typeof req.open === "boolean");
      const game = soloSnapshot(req.snapshot, core);
      const size = game.players.length;
      valid(req.size === undefined || req.size === size, "单机存档和房间人数不一致");
      const invites = req.invites === undefined ? [] : req.invites;
      valid(Array.isArray(invites) && invites.length < size && new Set(invites).size === invites.length &&
        invites.every(i => Number.isInteger(i) && i > 0 && i < size), "请选择有效的电脑席位");
      const name = nameOf(req.name || game.players[0].name + "的房间", 32);
      const seats = game.players.map((player, i) => ({
        ...publicPlayer(player), kind: i === 0 ? "host" : "bot", ready: true, invitable: invites.includes(i),
        token: i === 0 ? secureToken() : null, ticket: i === 0 ? req.id || null : null, history: []
      }));
      const room = {id: secureToken().slice(0, 16), name, seats, game, rev: 1, open: req.open === true};
      if (game.phase === "cover") room.coverRev = room.rev;
      return room;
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
        case "ready":
          check(i !== 0 && !r.game, "PHASE", "只有大厅中的访客需要准备");
          valid(typeof req.ready === "boolean");
          seat.ready = req.ready;
          break;
        case "invite": {
          ownerOnly(i, local);
          check(r.game && r.game.phase !== "end", "PHASE", "只能在进行中的对局邀请朋友");
          valid(inRange(req.seat, r.seats.length - 1) && req.seat > 0 && typeof req.open === "boolean",
            "请选择有效的电脑席位");
          const other = r.seats[req.seat];
          check(nativeBot(other), "RESERVED", "该席位属于原玩家，无法交给其他人");
          other.invitable = req.open;
          break;
        }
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
          check(r.seats.every(s => s.kind !== "open"), "OPEN_SEAT", "还有空位，请等待玩家或添加电脑");
          check(r.seats.every((s, n) => s.ready && online(n, s)), "NOT_READY", "请等待所有玩家上线并准备");
          r.game = core.create({players: r.seats.map(publicPlayer), seed: config.seed() >>> 0});
          r.game = core.advanceBots(r.game);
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
            const simultaneous = r.game.phase === "cover" && req.rev >= r.coverRev &&
              req.rev < r.rev && core.view(r.game, i).options.some(o =>
                o.kind === "cover" && o.id === req.action.id);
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
          check(i !== 0, "FORBIDDEN", "房主请使用挂起房间");
          lastSeen[i] = 0;
          if (!r.game) r.seats[i] = slot(r.seats, i, "open");
          else if (!seat.bot && r.game.phase !== "end") assignBot(r, i, seat.difficulty);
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
        if (current && req.id && current.seats[0].ticket === req.id) return reply(true, links, 0);
        check(!current, "BUSY", "本机已有房间，请先返回或挂起");
        current = boot(req);
        suspended = null;
        lastSeen.fill(0);
        revision++;
        return reply(true, links, 0);
      }
      if (req.op === "resume") {
        check(local, "FORBIDDEN", "只有房主设备可载入存档");
        if (!current) {
          check(suspended, "NO_SAVE", "没有可恢复的存档");
          current = {...suspended, open: false, rev: suspended.rev + 1};
          if (current.game && current.game.phase === "cover") current.coverRev = current.rev;
          suspended = null;
          lastSeen.fill(0);
          revision++;
        }
        return reply(true, links, 0);
      }
      if (req.op === "join") {
        check(current && current.open, "CLOSED", "房间暂未开放");
        if (req.roomId !== undefined) check(req.roomId === current.id, "CLOSED", "房间已切换，请重新加入");
        // An initial join has no player credential. Only a high-entropy ticket may
        // replay that exchange and return the original credential.
        const ticket = req.id && /^[a-fA-F0-9-]{32,64}$/.test(req.id)
          && req.id.replace(/-/g, "").length >= 32 ? req.id : null;
        if (ticket) {
          const existing = current.seats.findIndex((s, i) => i > 0 && s.token && s.ticket === ticket);
          if (existing >= 1) return reply(local, links, existing);
        }
        const game = current.game;
        const n = current.seats.findIndex(s => game ? invited(game, s) : s.kind === "open");
        if (game) check(n >= 1, "PHASE", "本局暂未开放可接手的电脑席位，请使用原设备恢复");
        else check(n >= 1, "FULL", "已没有空位");
        const next = copy(current);
        const guest = human(next.seats, n, req.profile, secureToken(), ticket);
        if (game) {
          const previous = next.seats[n];
          guest.ready = true;
          guest.color = previous.color;
          guest.difficulty = previous.difficulty;
          Object.assign(next.game.players[n], publicPlayer(guest));
        }
        next.seats[n] = guest;
        next.rev++;
        if (next.game && next.game.phase === "cover") next.coverRev = next.rev;
        current = next;
        revision++;
        return reply(local, links, n);
      }
      const i = identity(req.token, local);
      if (req.op === "close") {
        ownerOnly(i, local);
        suspended = {...current, open: false};
        current = null;
        lastSeen.fill(0);
        revision++;
        return reply(true, links);
      }
      const old = current.seats[i];
      const fingerprint = JSON.stringify([req.op, req.rev, req.action && req.action.id, req.seat,
        req.level, req.ready, req.open, req.force]);
      if (req.id) {
        const retry = old.history.find(h => h[0] === req.id);
        if (retry) {
          check(retry[1] === fingerprint, "DUPLICATE", "同一请求编号不能用于不同操作");
          return reply(local, links, i);
        }
      }
      const next = copy(current);
      mutate(next, i, req, local);
      if (next.game && next.game.phase === "end") next.seats.forEach(s => { s.invitable = false; });
      next.rev++;
      if (next.game && next.game.phase === "cover") {
        const sameWindow = req.op === "act" && current.game && current.game.phase === "cover"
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
      return {current, suspended, lastSeen: lastSeen.slice(), revision};
    }
    function restore(value) {
      current = value.current;
      suspended = value.suspended;
      lastSeen = value.lastSeen.slice();
      revision = value.revision;
    }
    function handle(request, context = {}) {
      const before = checkpoint();
      try {
        return dispatch(request, context);
      } catch (e) {
        restore(before);
        if (e instanceof RoomError) return {ok: false, code: e.code, error: e.message};
        if (typeof config.onError === "function") config.onError(e);
        return {ok: false, code: "INTERNAL", error: "处理失败，已保留之前的局面"};
      }
    }
    return Object.freeze({
      handle, checkpoint, restore,
      revision: () => revision,
      isOpen: () => !!(current && current.open),
      advertise: () => current && current.open ? summary(current, true) : null,
      exportSave: () => current || suspended ? {schema: VERSION, room: copy(current || suspended)} : null
    });
  }
  const api = Object.freeze({create, VERSION, PRESENCE_MS});
  if (typeof module === "object" && module.exports) module.exports = api;
  else scope.FrontierHost = api;
})(globalThis);
