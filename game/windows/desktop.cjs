"use strict";

// Private line protocol between the Windows launcher and its child. A closed
// pipe means the launcher has exited, including an unexpected native crash.
const path = require("node:path");
const {start} = require("./host/server.cjs");

let server, stopping = false, stopped = false;
const ipc = process.argv.slice(2).includes("--ipc");
const smoke = process.argv.slice(2).includes("--smoke");
const port = Number(process.env.FRONTIER_HOST_PORT || 37682);
const dataDir = process.env.FRONTIER_HOST_DATA;
const fallbackDataDir = process.env.FRONTIER_FALLBACK_DATA;

// Pass only a launch id to the parent. A regular local tab may also be
// running the game, and closing an older app window must not stop its host.
function pageReady(referer) {
  let label = "";
  try {
    const url = new URL(referer);
    if (url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname) &&
        Number(url.port || 80) === server?.port) {
      const id = url.searchParams.get("fw");
      label = /^[a-f0-9]{32}$/.test(id || "") ? " " + id : " OTHER";
    }
  } catch { /* Older clients may omit the referrer. */ }
  process.stdout.write("UI_READY" + label + "\n");
}

function finish() {
  if (stopped) return;
  stopped = true;
  if (!ipc && !process.stdout.destroyed) process.stdout.write("STOPPING\n");
  process.stdin.pause();
  process.stdin.destroy();
  // After the server released its locks, an inherited Windows pipe must not
  // strand the launcher even if the OS delays its final close notification.
  setTimeout(() => process.exit(process.exitCode || 0), 350).unref();
}

function fail(error) {
  if (stopped) return;
  process.exitCode = 1;
  const message = String(error?.message || "主机启动失败").replace(/[\r\n]+/g, " ").slice(0, 320);
  process.stderr.write(message + "\n");
  finish();
}

async function quit() {
  stopping = true;
  if (!server || stopped) return;
  try {
    await server.close();
    finish();
  } catch (err) { fail(err); }
}

// The native app uses UTF-8, one request per line. Read one complete request at
// a time, including its output write, to preserve order and apply backpressure.
// A larger envelope allows escaped Unicode around the 16 KiB API body.
const MAX_FRAME = 64 * 1024;
const decoder = new TextDecoder("utf-8", {fatal: true});
async function reply(frame) {
  let item;
  try { if (frame) item = JSON.parse(decoder.decode(frame)); }
  catch { /* Keep the stream synchronized after a malformed line. */ }
  const id = Number.isSafeInteger(item?.id) && item.id > 0 ? item.id : 0;
  let result;
  if (!id) result = {ok: false, code: "BAD_REQUEST", error: "无效的请求编号或内容"};
  else {
    try { result = await server.request(item.body); }
    catch { result = {ok: false, code: "INTERNAL", error: "房间暂时不可用"}; }
  }
  await new Promise((resolve, reject) => {
    process.stdout.write(JSON.stringify({id, result}) + "\n", e => e ? reject(e) : resolve());
  });
  return result.ok && item.body.op === "shutdown";
}

async function readCommands() {
  const frame = Buffer.allocUnsafe(MAX_FRAME);
  let used = 0, oversized = false;
  for await (const chunk of process.stdin) {
    for (let start = 0; start < chunk.length && !stopping;) {
      const newline = chunk.indexOf(10, start);
      const end = newline < 0 ? chunk.length : newline;
      if (used + end - start > frame.length) oversized = true;
      if (!oversized) used += chunk.copy(frame, used, start, end);
      if (newline < 0) break;
      if (await reply(oversized ? null : frame.subarray(0, used))) return;
      used = 0;
      oversized = false;
      start = end + 1;
    }
  }
  // EOF also stops the child. A partial request cannot mutate a room.
}

if (!ipc) {
  process.stdin.on("end", quit);
  process.stdin.on("error", quit);
  process.stdin.on("data", quit);
}
process.stdout.on("error", quit);
process.once("SIGTERM", quit);
process.once("SIGINT", quit);

if (!dataDir || !fallbackDataDir) fail(new Error("请双击游城拓荒.exe 启动游戏。"));
else start({
  root: path.join(__dirname, "game"), port, dataDir, fallbackDataDir, rememberPort: true,
  ipc, loopbackLAN: smoke, onShutdown: finish,
  onLocalHello: ipc ? undefined : pageReady
}).then(instance => {
  server = instance;
  if (stopping) return quit();
  process.stdout.write("READY " + instance.port + " " + (instance.portable ? 1 : 0) +
    " " + instance.preferredPort + "\n");
  if (ipc) return readCommands().then(quit, quit);
}).catch(fail);
