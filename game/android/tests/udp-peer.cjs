"use strict";
const assert = require("node:assert/strict");
const desktop = require("../../host/discovery.cjs");

// Parse the app's actual announcement, then return the same room using the
// desktop's real UDP responder. The socket is never visible outside localhost.
(async () => {
  const raw = Buffer.from(process.argv[2], "base64");
  const room = desktop.parseRoom(raw, "192.168.2.3");
  assert.ok(room);
  assert.equal(room.url, "http://192.168.2.3:37682/");
  const {url, ...summary} = room;
  const server = await desktop.advertise(() => summary, 37682, {
    bindAddress: "127.0.0.1", port: 0, allow: source => source === "127.0.0.1"
  });
  assert.ok(server.port);
  const timer = setTimeout(() => process.exit(1), 6000);
  process.stdin.resume();
  process.stdin.once("end", () => {
    clearTimeout(timer);
    server.close();
  });
  process.stdout.write(String(server.port) + "\n");
})();
