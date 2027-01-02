"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const {create} = require("./session.js");
const {openStorage} = require("./storage.cjs");
const discovery = require("./discovery.cjs");

const DEFAULT_PORT = 37682;
const MAX_BODY = 16384;
const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".avif": "image/avif", ".gif": "image/gif", ".ico": "image/x-icon",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf",
  ".wav": "audio/wav", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".m4a": "audio/mp4",
  ".webm": "video/webm", ".mp4": "video/mp4", ".txt": "text/plain; charset=utf-8"
};
const failure = (code, error) => ({ok: false, code, error});
const windows = {platform: "windows"};

function loadFiles(root) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "web-files.json"), "utf8").replace(/^\ufeff/, ""));
  if (!Array.isArray(manifest) || !manifest.includes("index.html"))
    throw new Error("web-files.json 缺少入口 index.html");
  const files = new Map();
  for (const relative of manifest) {
    if (typeof relative !== "string" || /[\\:\u0000?#]/.test(relative) ||
        relative.split("/").some(part => !part || part.startsWith(".")) ||
        relative === "web-files.json" || /^(?:host|tests|android|windows)\//i.test(relative))
      throw new Error("无效的公开文件路径 " + relative);
    const type = MIME[path.extname(relative).toLowerCase()];
    const file = fs.realpathSync(path.join(root, relative));
    const parent = path.relative(root, file);
    if (!type || !parent || parent.startsWith("..") || path.isAbsolute(parent) ||
          /^(?:host|tests|android|windows)[\\/]/i.test(parent) ||
          !fs.statSync(file).isFile())
      throw new Error("不支持的界面资源 " + relative);
    files.set("/" + relative, {file, type});
  }
  files.set("/", files.get("/index.html"));
  return files;
}

function setHeaders(res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Content-Security-Policy", [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", "font-src 'self' data:", "media-src 'self' blob: data:",
    "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'"
  ].join("; "));
}

function json(res, value, status = 200) {
  if (res.destroyed || res.writableEnded) return;
  const content = Buffer.from(JSON.stringify(value));
  res.writeHead(status, {"Content-Type": "application/json; charset=utf-8", "Content-Length": content.length});
  res.end(content);
}

function staticFile(req, res, file) {
  if (!file) return json(res, failure("NOT_FOUND", "资源不存在"), 404);
  const stat = fs.statSync(file.file);
  res.setHeader("Content-Type", file.type);
  // Board art is large and reused when a new turn rebuilds the DOM. This is
  // intentionally restricted to the public images. All scripts, pages, room
  // replies and private player state keep the no-store default.
  if (file.type.startsWith("image/")) {
    const tag = 'W/"' + stat.size.toString(16) + "-" + Math.floor(stat.mtimeMs).toString(16) + '"';
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("ETag", tag);
    if (req.headers["if-none-match"]?.split(",").some(t => t.trim() === tag)) {
      res.writeHead(304);
      return res.end();
    }
  }
  res.setHeader("Content-Length", stat.size);
  if (req.method === "HEAD") return res.end();
  const stream = fs.createReadStream(file.file);
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", chunk => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
      else reject(new RangeError());
    });
    req.once("end", () => {
      if (size > limit) return;
      try {
        const result = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!result || typeof result !== "object" || Array.isArray(result)) throw new TypeError();
        resolve(result);
      } catch (err) { reject(err); }
    });
    req.once("error", reject);
    req.once("aborted", () => reject(new Error("aborted")));
  });
}

function listen(server, address, port) {
  return new Promise((resolve, reject) => {
    const onError = err => {
      server.removeListener("listening", onReady);
      reject(err);
    };
    const onReady = () => {
      server.removeListener("error", onError);
      resolve(server.address().port);
    };
    server.once("error", onError);
    server.once("listening", onReady);
    server.listen({host: address, port, exclusive: true});
  });
}

function stop(server) {
  if (!server.listening) return Promise.resolve();
  return new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  });
}

async function start(options = {}) {
  const ipc = options.ipc === true;
  const root = fs.realpathSync(options.root || path.join(__dirname, ".."));
  const core = options.core || require(path.join(root, "core", "engine.js"));
  const files = loadFiles(root);
  let port = options.port === undefined ? DEFAULT_PORT : options.port;
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("无效的端口号");
  const fallback = options.fallbackDataDir || (!options.dataDir ? path.join(root, "..", "userdata", "host") : null);
  const storage = openStorage(options.dataDir, fallback);
  const preferredPort = options.rememberPort ? storage.preferredPort() : 0;
  if (preferredPort) port = preferredPort;
  // An IPC host reports a candidate, never a pre-bound socket. Reuse the same
  // origin on resume so guest credentials stay available in browser storage.
  if (ipc && !port) port = DEFAULT_PORT;
  let portRecorded = !!preferredPort;
  const onError = options.onError || (e => console.error("主机错误", e.message));
  const makeHost = saved => create({
    core, saved, onError, seed: () => crypto.randomBytes(4).readUInt32LE(0),
    token: () => crypto.randomBytes(16).toString("hex")
  });
  let host;
  try { host = storage.read(makeHost); } catch (e) {
    storage.release();
    throw e;
  }
  const lan = new Map();
  let udp = null, closing = null, shuttingDown = false, tail = Promise.resolve();
  const simulated = options.loopbackLAN === true;
  const allLinks = () => [...lan.keys()].map(ip => "http://" + ip + ":" + port + "/");
  function serialized(job) {
    const task = tail.then(job);
    tail = task.catch(() => {});
    return task;
  }

  async function openLan() {
    // Test hosts and launcher smoke tests can never reach a real LAN interface.
    const addresses = simulated ? ["127.0.0.2"] : discovery.interfaces().map(a => a.address);
    let occupied = false;
    for (const ip of addresses) {
      if (lan.has(ip)) continue;
      const server = makeServer(ip, false);
      try {
        await listen(server, ip, port);
        lan.set(ip, server);
      } catch (e) {
        if (e.code === "EADDRINUSE") occupied = true;
        // One unreachable / virtual interface must not block another usable NIC.
        await stop(server);
      }
    }
    if (!lan.size && ipc && occupied)
      throw new Error("局域网端口 " + port + " 正在使用，请关闭占用该端口的程序后重试");
    if (!lan.size) throw new Error("未找到可用的局域网 IPv4 地址。请连接同一路由器或先关闭局域网开关");
  }
  async function refreshAdvertisement() {
    if (udp && !host.advertise()) {
      udp.close();
      udp = null;
    }
    if (!simulated && !udp && host.advertise()) {
      try { udp = await discovery.advertise(() => host.advertise(), port); }
      catch { udp = null; }
    }
  }
  async function closeLan() {
    if (udp) udp.close();
    udp = null;
    const servers = [...lan.values()];
    lan.clear();
    await Promise.all(servers.map(stop));
  }
  async function dispatch(req, local) {
    if (closing || shuttingDown) return failure("CLOSED", "主机正在退出");
    const shutdown = req.op === "shutdown";
    let command = req;
    if (shutdown) {
      if (!local) return failure("FORBIDDEN", "只能在本机退出主机");
      const info = host.handle({op: "hello"}, {local: true});
      command = info.room ? {op: "close", token: req.token} : {op: "hello"};
    }
    const before = host.checkpoint();
    const wasOpen = host.isOpen();
    const result = host.handle(command, {local, links: allLinks()});
    if (!result.ok) return result;
    if (before.revision !== host.revision()) {
      const opening = !wasOpen && host.isOpen();
      if (opening) {
        try { await openLan(); }
        catch (e) {
          host.restore(before);
          await closeLan();
          return failure("NO_LAN", e.message);
        }
      }
      try { storage.write(host.exportSave()); }
      catch (e) {
        host.restore(before);
        if (opening) await closeLan();
        onError(e);
        return failure("SAVE", "进度写入失败，本次操作未生效，请检查存储空间与目录权限");
      }
      if (ipc && opening && options.rememberPort && !portRecorded) {
        storage.rememberPort(port);
        portRecorded = true;
      }
      if (wasOpen && !host.isOpen()) await closeLan();
      // Rematch returns to lobby without reopening the guest HTTP listeners.
      await refreshAdvertisement();
    }
    if (shutdown) shuttingDown = true;
    if (local) {
      Object.assign(result, windows);
      result.links = host.advertise() ? allLinks() : [];
      if (storage.warning()) result.warning = storage.warning();
    }
    return result;
  }
  async function scan() {
    if (closing || shuttingDown) return failure("CLOSED", "主机正在退出");
    const rooms = simulated ? [] : await discovery.discover({exclude: host.advertise()?.id});
    return {ok: true, rooms};
  }
  // Only returned to an in-process IPC caller. HTTP guest requests never
  // select their own local flag, even if they supply one in the JSON body.
  async function localRequest(message) {
    if (!message || typeof message !== "object" || Array.isArray(message))
      return failure("BAD_REQUEST", "无效的 JSON 请求");
    try {
      if (Buffer.byteLength(JSON.stringify(message)) > MAX_BODY)
        return failure("BAD_REQUEST", "请求数据过大");
    } catch {
      return failure("BAD_REQUEST", "无效的 JSON 请求");
    }
    // Keep a temporary scan in the same queue so close() drains it as well.
    return serialized(() => message.op === "discover" ? scan() : dispatch(message, true));
  }
  async function request(req, res, ip, local) {
    setHeaders(res);
    const authority = req.headers.host;
    const hostnames = local ? ["127.0.0.1", "localhost"] : [ip];
    const validAuthority = hostnames.some(name =>
      authority === name + ":" + port || port === 80 && authority === name);
    const peer = req.socket.remoteAddress;
    const validPeer = local || simulated ? peer && peer.startsWith("127.") : discovery.privateIP(peer);
    if (!validAuthority || !validPeer)
      return json(res, failure("FORBIDDEN", "请使用主机显示的地址"), 403);
    if (!local && (!lan.has(ip) || !host.isOpen()))
      return json(res, failure("CLOSED", "房间暂未开放"), 403);
    let resource;
    try { resource = decodeURIComponent(req.url.split("?", 1)[0]); }
    catch { return json(res, failure("BAD_REQUEST", "无效地址"), 400); }
    if (resource !== "/api") {
      if (!["GET", "HEAD"].includes(req.method)) return json(res, failure("METHOD", "请求方式错误"), 405);
      if (resource === "/favicon.ico" && !files.has(resource)) {
        res.writeHead(204);
        return res.end();
      }
      return staticFile(req, res, files.get(resource));
    }
    if (req.method !== "POST") return json(res, failure("METHOD", "请使用 POST"), 405);
    const origin = req.headers.origin;
    const site = req.headers["sec-fetch-site"];
    if ((origin !== undefined && origin !== "http://" + authority)
        || site && site !== "same-origin" && site !== "none")
      return json(res, failure("FORBIDDEN", "请在当前房间页面中操作"), 403);
    if (req.headers["content-encoding"] ||
        !/^application\/json(?:\s*;\s*charset\s*=\s*"?utf-8"?)?$/i.test(req.headers["content-type"] || ""))
      return json(res, failure("BAD_REQUEST", "仅支持 JSON 请求"), 415);
    const limit = MAX_BODY;
    if (Number(req.headers["content-length"]) > limit)
      return json(res, failure("BAD_REQUEST", "请求数据过大"), 413);
    let message;
    try { message = await readBody(req, limit); }
    catch (e) { return json(res, failure("BAD_REQUEST", "无效的 JSON 请求"), e instanceof RangeError ? 413 : 400); }
    if (message.op === "discover") {
      if (!local) return json(res, failure("FORBIDDEN", "只能从本机搜索房间"));
      return json(res, await scan());
    }
    const result = await serialized(() => dispatch(message, local));
    // The installed desktop page sends hello after rendering the main menu.
    // An open TCP socket or a guest's request cannot tell us that it started.
    if (local && result.ok && message.op === "hello" && options.onLocalHello)
      options.onLocalHello(req.headers.referer);
    if (result.ok && message.op === "shutdown") {
      // The HTTP 'finish' event only means that Node queued the response.
      // Do not destroy the keep-alive connection with the final JSON in flight.
      const socket = req.socket;
      res.setHeader("Connection", "close");
      let scheduled = false;
      const grace = setTimeout(shutdown, 750);
      function shutdown() {
        if (scheduled) return;
        scheduled = true;
        clearTimeout(grace);
        socket.removeListener("close", shutdown);
        setImmediate(() => close().then(() => options.onShutdown?.()).catch(onError));
      }
      socket.once("close", shutdown);
      if (socket.destroyed) shutdown();
    }
    json(res, result);
  }
  function makeServer(ip, local) {
    const server = http.createServer({
      headersTimeout: 8000, requestTimeout: 15000, keepAliveTimeout: 4000,
      maxHeaderSize: 8192
    }, (req, res) => {
      request(req, res, ip, local).catch(e => {
        onError(e);
        if (res.headersSent) res.destroy();
        else json(res, failure("INTERNAL", "房间暂时不可用"), 500);
      });
    });
    server.maxConnections = 96;
    server.maxHeadersCount = 64;
    server.setTimeout(20000, socket => socket.destroy());
    return server;
  }
  const localServer = ipc ? null : makeServer("127.0.0.1", true);
  function close() {
    if (!closing) closing = (async () => {
      try {
        await tail;
        await Promise.all([closeLan(), localServer && stop(localServer)]);
      } finally {
        storage.release();
      }
    })();
    return closing;
  }
  if (ipc) return {url: null, port, close, request: localRequest, portable: storage.portable, preferredPort};
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        port = await listen(localServer, "127.0.0.1", port);
        break;
      } catch (e) {
        if (!["EADDRINUSE", "EACCES"].includes(e.code) || port === 0) throw e;
        port = attempt >= 10 || port === 65535 ? 0 : port + 1;
      }
    }
  } catch (e) { await close(); throw e; }
  if (options.rememberPort && !preferredPort) storage.rememberPort(port);
  return {url: "http://127.0.0.1:" + port + "/", port, close, portable: storage.portable, preferredPort};
}

function cli(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === "--port" && /^\d{1,5}$/.test(argv[i + 1])) opts.port = Number(argv[++i]);
    else if (flag === "--data-dir" && argv[i + 1]) opts.dataDir = argv[++i];
    else throw new Error("用法：node game/host/server.cjs [--port 37682] [--data-dir 目录]");
  }
  return start(opts).then(server => {
    console.log("本机游戏地址 " + server.url);
    console.log("默认仅本机可见。在房间中开放局域网后，朋友可用显示的地址加入。");
    const finish = () => server.close().catch(e => {
      process.exitCode = 1;
      console.error(e.message);
    });
    process.once("SIGINT", finish);
    process.once("SIGTERM", finish);
  });
}

module.exports = {start, DEFAULT_PORT};
if (require.main === module) {
  Promise.resolve().then(() => cli(process.argv.slice(2))).catch(e => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
