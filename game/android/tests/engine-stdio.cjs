"use strict";
// JVM integration test only. Run the same strings passed to
// WebView.evaluateJavascript in a private JS context with browser globals.
const vm = require("node:vm");
const {createInterface} = require("node:readline");
const scope = vm.createContext({atob, TextDecoder});
createInterface({input: process.stdin}).on("line", line => {
  const code = Buffer.from(line, "base64").toString("utf8");
  const value = vm.runInContext(code, scope, {timeout: 4000});
  process.stdout.write(JSON.stringify(value) + "\n");
});
