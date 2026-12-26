/* Loaded only into the APK's virtual, top-level home document. The Android
 * side delivers a MessagePort to that exact origin, never to a LAN page. */
(() => {
  "use strict";
  const script = document.currentScript;
  const key = script.dataset.key;
  script.remove();
  if (window !== window.top || location.protocol !== "http:" ||
      location.hostname !== "127.0.0.1" || !location.port || !/^[a-f0-9]{32}$/.test(key)) return;

  let channel = null, sequence = 0, closed = false;
  const pending = new Map();
  function finish(id, result) {
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    clearTimeout(request.timer);
    if (result && typeof result.ok === "boolean") request.resolve(result);
    else request.reject(new Error("本机房间暂时无法响应"));
  }

  function send(id, request) {
    try { channel.postMessage(id + "\n" + request.json); }
    catch { finish(id); }
  }

  function receive(event) {
    if (closed || channel || event.data !== "frontier-private:" + key ||
        !event.ports || event.ports.length !== 1) return;
    channel = event.ports[0];
    window.removeEventListener("message", receive);
    channel.onmessage = ({data}) => {
      if (typeof data !== "string") return;
      const pos = data.indexOf("\n");
      if (pos < 1 || pos > 10) return;
      const id = data.slice(0, pos);
      if (!pending.has(id)) return;
      try { finish(id, JSON.parse(data.slice(pos + 1))); }
      catch { finish(id); }
    };
    pending.forEach((request, id) => send(id, request));
  }

  window.addEventListener("message", receive);
  window.addEventListener("pagehide", () => {
    closed = true;
    window.removeEventListener("message", receive);
    if (channel) channel.close();
    for (const id of pending.keys()) finish(id);
  }, {once:true});

  // A page restored from the back-forward cache has a revoked port.
  window.addEventListener("pageshow", event => {
    if (event.persisted && closed) location.reload();
  });

  // Install synchronously before lan.js. A startup hello may need to wait
  // for WebView.onPageFinished before the native end can transfer its port.
  Object.defineProperty(window, "frontierAndroidApi", { value(body) {
    return new Promise((resolve, reject) => {
      if (closed || pending.size >= 32) throw new Error("本机房间暂时不可用");
      const json = JSON.stringify(body);
      if (!json || json[0] !== "{" || new TextEncoder().encode(json).length > 16384)
        throw new Error("本机请求无效");
      const id = String(++sequence);
      const timer = setTimeout(() => finish(id), body.op === "discover" ? 4800 : 8500);
      const request = {json, resolve, reject, timer};
      pending.set(id, request);
      if (channel) send(id, request);
    });
  }});
})();
