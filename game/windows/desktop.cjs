"use strict";

// Private line protocol between the Windows launcher and its child. A closed
// pipe means the launcher has exited, including an unexpected native crash.
const path = require("node:path");
const {start} = require("./host/server.cjs");

let server, stopping = false, stopped = false;
const smoke = process.argv[2] === "--smoke";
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
  if (!process.stdout.destroyed) process.stdout.write("STOPPING\n");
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

process.stdin.on("end", quit);
process.stdin.on("error", quit);
process.stdin.on("data", quit);
process.stdout.on("error", quit);
process.once("SIGTERM", quit);
process.once("SIGINT", quit);

if (!dataDir || !fallbackDataDir) fail(new Error("请双击游城拓荒.exe 启动游戏。"));
else start({
  root: path.join(__dirname, "game"), port, dataDir, fallbackDataDir, rememberPort: true,
  loopbackLAN: smoke, onShutdown: finish,
  onLocalHello: pageReady
}).then(instance => {
  server = instance;
  if (stopping) return quit();
  process.stdout.write("READY " + instance.port + " " + (instance.portable ? 1 : 0) +
    " " + instance.preferredPort + "\n");
}).catch(fail);
