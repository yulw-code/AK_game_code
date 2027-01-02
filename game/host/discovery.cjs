"use strict";

const dgram = require("node:dgram");
const os = require("node:os");
const net = require("node:net");

const PORT = 37683;
const QUESTION = Buffer.from("FRONTIER_DISCOVER_1", "ascii");
const ANSWER = "FRONTIER_ROOM_1";

function privateIP(address) {
  if (!net.isIPv4(address)) return false;
  const [a, b] = address.split(".").map(Number);
  return a === 10 || a === 172 && b >= 16 && b <= 31 ||
    a === 192 && b === 168 || a === 169 && b === 254;
}

function broadcastAddress(address, netmask) {
  if (!net.isIPv4(address) || !net.isIPv4(netmask)) return null;
  const mask = netmask.split(".").map(Number);
  if (mask[0] === 0 || mask[3] >= 254) return null;
  return address.split(".").map((s, i) => Number(s) | (255 - mask[i])).join(".");
}

function interfaces() {
  const found = new Map();
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    for (const {address, internal, netmask} of entries || []) {
      if (internal || !privateIP(address)) continue;
      const broadcast = broadcastAddress(address, netmask);
      // List ordinary home adapters before container / virtual network adapters.
      const virtual = /Virtual|vEthernet|Hyper-V|VMware|VBox|VPN|docker|WSL|TAP/i.test(name);
      found.set(address, {address, broadcast, virtual});
    }
  }
  return Array.from(found.values()).sort((a, b) => Number(a.virtual) - Number(b.virtual));
}

function parseRoom(buffer, address, isAllowed = privateIP) {
  if (buffer.length > 1024 || !isAllowed(address)) return null;
  let data;
  try { data = JSON.parse(buffer.toString("utf8")); } catch { return null; }
  if (!data || data.type !== ANSWER || data.version !== 1 ||
      !Number.isInteger(data.port) || data.port <= 0 || data.port > 65535 ||
      typeof data.id !== "string" || !/^[a-f0-9]{16}$/.test(data.id) ||
      typeof data.name !== "string" || !data.name.trim() || data.name.length > 64 ||
      /[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(data.name) ||
      ![2, 3, 4].includes(data.size) || !["lobby","playing","end"].includes(data.phase) ||
      !Number.isInteger(data.free) || data.free < 0 || data.free >= data.size) return null;
  // Never accept links, hosts or credentials from an incoming packet.
  return {
    id: data.id, name: data.name, size: data.size, free: data.free, phase: data.phase,
    ...(data.enterprise===true?{enterprise:true}:{}),
    ...(data.enterprise===true&&data.infected===true?{infected:true}:{}),
    // Legacy LAN packets have no release. Surface them for the incompatible
    // room badge but never synthesize a compatible version for unknown peers.
    ...(typeof data.release === "string" && /^[0-9A-Za-z.+-]{1,40}$/.test(data.release)
      ? {release:data.release} : {}),
    ...(typeof data.code === "string" && /^\d{6}$/.test(data.code) ? {code:data.code} : {}),
    ...(Number.isSafeInteger(data.gameNo) && data.gameNo > 0 ? {gameNo:data.gameNo} : {}),
    open: true, version: 1, rev: Number.isSafeInteger(data.rev) ? data.rev : 0,
    round: Number.isInteger(data.round) && data.round >= 0 && data.round <= 8 ? data.round : 0,
    url: "http://" + address + ":" + data.port + "/"
  };
}

function safeClose(socket) {
  try { socket.close(); } catch { /* Socket did not finish binding. */ }
}

// Discovery failure must not prevent manual address entry.
function advertise(getSummary, httpPort, options = {}) {
  const isAllowed = options.allow || privateIP;
  const bindAddress = options.bindAddress || "0.0.0.0";
  const discoveryPort = options.port === undefined ? PORT : options.port;
  const socket = dgram.createSocket({type: "udp4", reuseAddr: true});
  const recent = new Map();
  const server = {port: null, close: () => safeClose(socket)};
  return new Promise(resolve => {
    socket.on("error", () => {
      safeClose(socket);
      server.port = null;
      resolve(server);
    });
    socket.on("message", (data, remote) => {
      if (!data.equals(QUESTION) || !isAllowed(remote.address) || remote.port < 1) return;
      const summary = getSummary();
      if (!summary) return;
      const now = Date.now();
      if (now - (recent.get(remote.address) || 0) < 200) return;
      if (recent.size >= 128) recent.delete(recent.keys().next().value);
      recent.set(remote.address, now);
      const body = Buffer.from(JSON.stringify({...summary, type: ANSWER, port: httpPort}));
      socket.send(body, remote.port, remote.address, () => {});
    });
    socket.bind(discoveryPort, bindAddress, () => {
      server.port = socket.address().port;
      resolve(server);
    });
  });
}

function discover(options = {}) {
  const adapters = options.adapters || interfaces();
  if (!adapters.some(a => a.broadcast)) return Promise.resolve([]);
  const port = options.port || PORT;
  const rooms = new Map();
  const sockets = [];
  return new Promise(resolve => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      sockets.forEach(safeClose);
      resolve([...rooms.values()].sort((a, b) => b.free - a.free || a.name.localeCompare(b.name)));
    };
    const timer = setTimeout(finish, options.wait || 750);
    for (const {address, broadcast} of adapters) {
      if (!broadcast) continue;
      const socket = dgram.createSocket("udp4");
      sockets.push(socket);
      socket.on("error", () => safeClose(socket));
      socket.on("message", (buffer, sender) => {
        if (done || sender.port !== port) return;
        const r = parseRoom(buffer, sender.address, options.allow);
        if (!r || r.id === options.exclude || rooms.has(r.id)) return;
        rooms.set(r.id, r);
        if (rooms.size >= 32) {
          clearTimeout(timer);
          finish();
        }
      });
      socket.bind(0, address, () => {
        if (done) return safeClose(socket);
        try {
          socket.setBroadcast(true);
          socket.send(QUESTION, port, broadcast, () => {});
        } catch {
          safeClose(socket);
        }
      });
    }
  });
}

module.exports = {PORT, privateIP, broadcastAddress, interfaces, parseRoom, advertise, discover};
