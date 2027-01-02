"use strict";

// Actual desktop HTTP server bound to two loopback addresses. The data
// directory is unique to this invocation in build.py's temporary test tree.
const { start } = require("../../host/server.cjs");
const dataDir = process.argv[2];
if (!dataDir) throw Error("Missing private test storage");
(async () => {
  const server = await start({port:0, dataDir, loopbackLAN:true});
  const timeout = setTimeout(() => process.exit(1), 20000);
  process.stdin.resume();
  process.stdin.once("end", async () => {
    clearTimeout(timeout);
    await server.close();
  });
  process.stdout.write(String(server.port) + "\n");
})();
