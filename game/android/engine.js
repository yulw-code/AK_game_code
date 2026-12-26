/* Private, network-free WebView. Only Java calls this function; the player UI
 * runs in a different WebView and never receives this page or its save data. */
(() => {
  "use strict";
  let host, before, serial, tokens = [], seed;
  function create(saved) {
    return FrontierHost.create({
      saved,
      token() {
        if (!tokens.length) throw new Error("Missing random input");
        return tokens.pop();
      },
      seed: () => seed
    });
  }

  globalThis.frontierServe = message => {
    // Only the outer message is constructed by native code. Untrusted input is
    // data under message.request, never an operation on this private bridge.
    if (message.mode === "init") {
      before = null;
      try {
        host = create(message.saved);
        return { ready: true };
      } catch (e) {
        if (!message.saved) throw e;
        host = create(null);
        return { ready: true, invalidSave: true };
      }
    }
    if (message.mode === "rollback") {
      if (before && serial === message.serial) {
        host.restore(before);
        before = null;
      }
      return { ready: true };
    }
    if (message.mode !== "request" || !host) return { ready: false };
    tokens = message.tokens;
    seed = message.seed;
    before = host.checkpoint();
    serial = message.serial;
    const rev = host.revision();
    try {
      const response = host.handle(message.request, {
        local: message.local === true,
        links: message.links
      });
      const changed = host.revision() !== rev;
      const output = {
        response, changed, open: host.isOpen(), advert: host.advertise()
      };
      if (changed) output.save = host.exportSave();
      return output;
    } catch (e) {
      host.restore(before);
      return { response: { ok: false, code: "INTERNAL", error: "本机处理失败，已恢复原有局面" } };
    } finally {
      tokens = [];
      seed = 0;
    }
  };

  // This transport is only available in the private engine. A new command
  // discards any partial request or response from a cancelled evaluation.
  let incoming = "", outgoing = "";
  const limit = 24 * 1024;
  globalThis.frontierRead = () => {
    if (!outgoing) throw new Error("No pending result");
    let end = Math.min(outgoing.length, limit);
    const last = outgoing.charCodeAt(end - 1);
    if (end < outgoing.length && last >= 0xd800 && last <= 0xdbff) end--;
    const part = outgoing.slice(0, end);
    outgoing = outgoing.slice(end);
    return {part, more: outgoing.length > 0};
  };
  globalThis.frontierSend = (piece, first, final) => {
    if (first) incoming = outgoing = "";
    incoming += piece;
    if (!final) return {received: incoming.length};
    const bytes = Uint8Array.from(atob(incoming), x => x.charCodeAt(0));
    incoming = "";
    const message = JSON.parse(new TextDecoder().decode(bytes));
    const result = globalThis.frontierServe(message);
    const text = JSON.stringify(result);
    if (text.length <= limit) return result;
    outgoing = text;
    return globalThis.frontierRead();
  };
})();
