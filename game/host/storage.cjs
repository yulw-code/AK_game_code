"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

function defaultDataDir() {
  return path.join(process.env.LOCALAPPDATA || os.homedir(), "FrontierTable", "host");
}

// Refuse a second writer to the same save slot. A stale lock left by a power
// cut is reclaimed only after the OS confirms its process no longer exists.
function acquire(dir) {
  const file = path.join(dir, "room.lock");
  const value = process.pid + " " + crypto.randomBytes(16).toString("hex");
  try {
    fs.writeFileSync(file, value, {flag: "wx", mode: 0o600});
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    const lock = fs.readFileSync(file, "utf8");
    const pid = Number(lock.split(" ")[0]);
    let stale = false;
    if (Number.isSafeInteger(pid) && pid > 0) {
      try { process.kill(pid, 0); } catch (err) { stale = err.code === "ESRCH"; }
    } else {
      stale = Date.now() - fs.statSync(file).mtimeMs > 30000;
    }
    if (!stale || lock !== fs.readFileSync(file, "utf8"))
      throw new Error("已有主机占用此存档，请先关闭旧的主机窗口");
    fs.unlinkSync(file);
    fs.writeFileSync(file, value, {flag: "wx", mode: 0o600});
  }
  return () => {
    try {
      if (fs.readFileSync(file, "utf8") === value) fs.unlinkSync(file);
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
  };
}

function replace(file, text) {
  const temporary = file + "." + crypto.randomBytes(8).toString("hex") + ".tmp";
  try {
    fs.writeFileSync(temporary, text, {mode: 0o600, flag: "wx", flush: true});
    fs.renameSync(temporary, file);
  } catch (e) {
    try { fs.unlinkSync(temporary); } catch { /* Do not hide the original failure. */ }
    throw e;
  }
}

function openAt(dir, portable, notice) {
  fs.mkdirSync(dir, {recursive: true, mode: 0o700});
  const file = path.join(dir, "room.json");
  const backup = path.join(dir, "room.previous.json");
  const preferences = path.join(dir, "port.txt");
  for (const target of [file, backup]) {
    if (fs.existsSync(target)) fs.accessSync(target, fs.constants.R_OK | fs.constants.W_OK);
  }
  const release = acquire(dir);
  let previousText, warning = notice;
  function read(createHost) {
    for (const candidate of [file, backup]) {
      if (!fs.existsSync(candidate)) continue;
      try {
        const raw = fs.readFileSync(candidate, "utf8");
        const saved = JSON.parse(raw);
        if (!saved) throw new Error("空存档");
        const host = createHost(saved);
        previousText = raw;
        if (candidate === backup) {
          warning = "上次存档不可用，已改用前一份自动存档";
          replace(file, raw);
        }
        return host;
      } catch (e) {
        if (e.code && e.code !== "ERR_STRING_TOO_LONG") throw e;
        // Keep the unreadable bytes in the private save directory for repair.
        fs.renameSync(candidate, candidate + ".unreadable-" + Date.now() + "-" + crypto.randomBytes(4).toString("hex"));
        warning = "旧存档无法载入，原文件已保留在存档目录";
      }
    }
    return createHost(null);
  }
  function write(saved) {
    if (!saved) {
      // Clearing must never resurrect a finished/disbanded table through backup
      // fallback. If removing the backup fails, the current save remains intact.
      for (const target of [backup, file]) {
        try { fs.unlinkSync(target); }
        catch (e) { if (e.code !== "ENOENT") throw e; }
      }
      previousText = undefined;
      return;
    }
    const text = JSON.stringify(saved);
    if (text === previousText) return;
    if (previousText) replace(backup, previousText);
    replace(file, text);
    previousText = text;
  }
  // Local browser storage uses the complete origin, including the port.
  // Record the first working port. Never replace it during a temporary conflict.
  function preferredPort() {
    try {
      const n = Number(fs.readFileSync(preferences, "utf8").replace(/^\ufeff/, "").trim());
      if (Number.isInteger(n) && n > 1024 && n <= 65535) return n;
    } catch { /* A new installation has no port preference yet. */ }
    return 0;
  }
  function rememberPort(port) {
    try { fs.writeFileSync(preferences, String(port), {flag: "wx", mode: 0o600}); }
    catch (err) {
      if (err.code !== "EEXIST") warning = "本次未能记录游戏端口。下次启动时单机存档可能暂时不可见。";
    }
  }
  return {dir, portable, read, write, preferredPort, rememberPort, release, warning: () => warning};
}

function containsGameData(dir) {
  return ["room.json", "room.previous.json", "room.lock", "port.txt", "../window-Edge", "../window-Chrome"]
    .some(name => fs.existsSync(path.join(dir, name)));
}

function openStorage(directory = defaultDataDir(), fallbackDirectory) {
  const primary = path.resolve(directory);
  if (!fallbackDirectory) return openAt(primary, false);
  const portable = path.resolve(fallbackDirectory);
  if (primary === portable) return openAt(primary, false);
  // An existing profile takes priority over a fresh install. If both exist,
  // prefer the normal per-user directory. Do not copy or merge either one.
  const preferPortable = containsGameData(portable) && !containsGameData(primary);
  const candidates = preferPortable ? [portable, primary] : [primary, portable];
  for (const dir of candidates) {
    const usePortable = dir === portable;
    const notice = usePortable ? "本次使用游戏目录下的 userdata 保存数据，备份时请保留此文件夹。" :
      preferPortable ? "游戏目录中的存档暂时无法写入，本次数据保存在系统用户目录。" : undefined;
    try { return openAt(dir, usePortable, notice); }
    catch (err) {
      // A busy or corrupt save is never a reason to silently open another room.
      if (!["EACCES","EPERM","EROFS","ENOSPC","EDQUOT","ENOTDIR","EEXIST"].includes(err.code) ||
          fs.existsSync(path.join(dir, "room.lock"))) throw err;
    }
  }
  throw new Error("存档目录无法写入。请把完整游戏文件夹解压到可写的本地目录后重新启动。");
}

module.exports = {openStorage, defaultDataDir};
