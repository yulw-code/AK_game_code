package cn.frontier.localtable;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.TimeUnit;

/** Actual private owner codec and guest-only HTTP + native Room + real JS.
 * Fake storage, loopback-only binds and no real LAN traffic. */
public final class RuntimeTest implements Room.Platform, Closeable {
    private static int checks;
    private static final String LINK = "http://192.168.2.3:37682/";
    private final Process node;
    private final BufferedReader results;
    private final BufferedWriter scripts;
    private final Room room = new Room(this);
    private enum Peer { OWNER, GUEST }
    private static final Peer host = Peer.OWNER, guest = Peer.GUEST;
    private final LocalApi ownerApi = new LocalApi(req -> room.handle(req, true));
    private final TableServer guestServer = new TableServer(new TableServer.Backend() {
        @Override public JSONObject guest(JSONObject request) throws Exception { return room.handle(request, false); }
        @Override public InputStream asset(String path) { return null; }
    }, 0, InetAddress::isLoopbackAddress);
    private final InetAddress loopback;
    private int listenCalls, ownerCalls;
    private boolean wifi, listening, noSpace, lostResult, interruptedBeforeCall;
    private boolean interruptedRead;
    private int inputParts, outputParts;
    private int writes;
    private JSONObject saved, advert;
    private String guestToken;

    private RuntimeTest(String executable, Path game) throws Exception {
        loopback = InetAddress.getByName("127.0.0.1");
        node = new ProcessBuilder(executable, game.resolve("android/tests/engine-stdio.cjs").toString())
            .redirectError(ProcessBuilder.Redirect.INHERIT).start();
        results = new BufferedReader(new InputStreamReader(node.getInputStream(), StandardCharsets.UTF_8));
        scripts = new BufferedWriter(new OutputStreamWriter(node.getOutputStream(), StandardCharsets.US_ASCII));
    }

    private void boot(Path game, JSONObject from) throws Exception {
        StringBuilder source = new StringBuilder();
        for (String path : new String[]{"core/data.js", "core/engine.js", "host/session.js", "android/engine.js"}) {
            source.append(new String(Files.readAllBytes(game.resolve(path)), StandardCharsets.UTF_8)).append("\n;\n");
        }
        room.init(source.toString(), from);
        check(listenCalls == 0 && guestServer.links().isEmpty() && guestServer.port() == 0 && advert == null,
            "Cold boot, including a saved online room, opens no socket");
    }

    @Override public JSONObject evaluate(String code) throws IOException {
        if (code.startsWith("globalThis.frontierSend(")) {
            if (code.length() > 48 * 1024 + 64) throw new AssertionError("Unbounded engine input");
            if (code.endsWith(",false);")) inputParts++;
        }
        if (code.equals("globalThis.frontierRead();")) {
            outputParts++;
            if (interruptedRead) {
                interruptedRead = false;
                throw new IOException("Interrupted multipart reply");
            }
        }
        if (interruptedBeforeCall) {
            interruptedBeforeCall = false;
            throw new IOException("Test evaluation unavailable");
        }
        scripts.write(Base64.getEncoder().encodeToString(code.getBytes(StandardCharsets.UTF_8)));
        scripts.newLine();
        scripts.flush();
        String line = results.readLine();
        if (line == null) throw new EOFException("JS runtime stopped");
        if (lostResult) {
            lostResult = false;
            throw new IOException("Test reply interrupted");
        }
        return new JSONObject(line);
    }

    @Override public boolean listen() {
        listenCalls++;
        listening = wifi && guestServer.openLan(Collections.singleton(loopback));
        return listening;
    }
    @Override public List<String> links() { return listening ? Collections.singletonList(LINK) : Collections.emptyList(); }
    @Override public void stopListening() {
        guestServer.closeLan();
        advert = null;
        listening = false;
    }
    @Override public void publish(JSONObject summary) { advert = summary; }
    @Override public void writeSave(JSONObject data) throws IOException {
        if (noSpace) throw new IOException("Test storage full");
        saved = new JSONObject(data.toString());
        writes++;
    }

    private JSONObject request(Peer from, JSONObject req) throws Exception {
        if (from == host) {
            String prefix = (++ownerCalls) + "\n";
            String reply = ownerApi.reply(prefix + req);
            if (!reply.startsWith(prefix)) throw new AssertionError("Owner correlation failed");
            return new JSONObject(reply.substring(prefix.length()));
        }
        if (!listening) {
            if (!guestServer.links().isEmpty()) throw new AssertionError("Unexpected bound socket");
            // A closing connection already queued in the HTTP workers must
            // still be refused by the room after the socket was released.
            return room.handle(req, false);
        }
        int p = guestServer.port();
        String response = TransportTest.request(p, "/api", req.toString(), null, "http://127.0.0.1:" + p);
        return new JSONObject(response.split("\r\n\r\n", 2)[1]);
    }

    private static JSONObject op(String operation) { return new JSONObject().put("op", operation); }
    private static JSONObject profile(String name) {
        return new JSONObject().put("name", name).put("avatar", 2).put("color", 3);
    }
    private static void check(boolean value, String note) {
        if (!value) throw new AssertionError(note);
        checks++;
    }

    private void denied(Peer peer, JSONObject command, String expected) throws Exception {
        int count = writes;
        JSONObject response = request(peer, command);
        check(!response.getBoolean("ok") && expected.equals(response.optString("code")) && count == writes,
            command.getString("op") + " should return " + expected + " without saving");
    }

    private void offline() throws Exception {
        wifi = true;
        JSONObject hello = request(host, op("hello"));
        check(hello.getBoolean("local") && hello.getBoolean("ok") && "android".equals(hello.getString("platform")),
            "Startup hello is private");
        JSONObject table = request(host, op("create").put("size", 2).put("profile", profile("单机"))
            .put("open", false).put("levels", new JSONArray().put("normal")));
        String owner = table.getString("token");
        check(table.getJSONArray("links").length() == 0 && !table.getJSONObject("room").getBoolean("open"),
            "Private lobby has no public endpoint");
        denied(guest, op("hello"), "CLOSED");
        check(request(host, op("start").put("token", owner)).getBoolean("ok"), "Private start");
        check(request(host, op("poll").put("token", owner)).getBoolean("ok"), "Private poll");
        check(request(host, op("close").put("token", owner)).getBoolean("ok"), "Private suspend");
        check(request(host, op("resume")).getBoolean("ok"), "Private resume");
        check(listenCalls == 0 && guestServer.port() == 0 && guestServer.links().isEmpty() &&
            !listening && advert == null, "No listen call through startup, private play and resume");
    }

    // An all-bot lobby may be opened, but once play starts there is no
    // human guest to reconnect. A previous-version invite is never inherited.
    private JSONObject botTable() throws Exception {
        wifi = true;
        JSONObject create = op("create").put("size", 2).put("profile", profile("房主"))
            .put("levels", new JSONArray().put("normal")).put("open", true);
        denied(host, new JSONObject(create.toString()).put("snapshot", new JSONObject()), "FORBIDDEN");
        denied(host, new JSONObject(create.toString()).put("invites", new JSONArray().put(1)), "FORBIDDEN");
        for (String operation : new String[]{"import", "snapshot", "invite", "share"})
            denied(host, op(operation), "FORBIDDEN");
        check(!listening && advert == null && writes == 0, "Rejected sharing cannot open a room");
        JSONObject room = request(host, create);
        String owner = room.getString("token");
        check(listening && advert != null, "Lobby is discoverable before starting");
        JSONObject start = request(host, op("start").put("token", owner));
        check(!listening && advert == null && start.getJSONArray("links").length() == 0,
            "No TCP or UDP left open after a bot-only start");
        denied(host, op("lan").put("token", owner).put("open", true), "PHASE");
        JSONObject closed = request(host, op("close").put("token", owner));
        check(!closed.getJSONObject("save").getBoolean("canReconnect"), "No guest to reconnect");
        denied(host, op("resume").put("open", true), "PHASE");

        // Simulate an older private save with an invitation and a large log.
        // This goes through disk restore only, never the public HTTP endpoint.
        JSONObject legacy = new JSONObject(saved.toString());
        JSONObject table = legacy.getJSONObject("room");
        table.getJSONArray("seats").getJSONObject(1).put("invitable", true);
        JSONArray log = table.getJSONObject("game").getJSONArray("log");
        char[] line = new char[1400];
        Arrays.fill(line, '城');
        while (log.length() < 90) log.put(new String(line));
        return legacy;
    }

    private void restoreLegacy(JSONObject previous) throws Exception {
        check(inputParts > 1 && !listening && advert == null, "Read private save in pieces");
        denied(host, op("resume").put("open", true), "PHASE");
        interruptedRead = true;
        denied(host, op("resume"), "UNAVAILABLE");
        check(request(host, op("hello")).isNull("room") && writes == 0, "Interrupted restore rolled back");
        JSONObject response = request(host, op("resume"));
        JSONObject table = response.getJSONObject("room");
        check(!table.getBoolean("open") && table.getInt("free") == 0 &&
            !table.getJSONArray("seats").getJSONObject(1).has("invitable"), "No legacy invitations remain");
        check(saved.getJSONObject("room").getJSONObject("game").similar(previous.getJSONObject("room").getJSONObject("game"))
            && !saved.getJSONObject("room").getJSONArray("seats").getJSONObject(1).has("invitable"),
            "Preserved the original game and cleared obsolete flags on disk");
        check(outputParts > 1 && !listening && advert == null, "Restored long save without sharing");
        denied(host, op("invite").put("token", response.getString("token")).put("seat", 1), "FORBIDDEN");
        denied(guest, op("join").put("profile", profile("访客")), "CLOSED");
    }

    private void discovery(String executable, Path game) throws Exception {
        byte[] packet = Lan.announcement(advert, Lan.PORT);
        Process peer = new ProcessBuilder(executable, game.resolve("android/tests/udp-peer.cjs").toString(),
            Base64.getEncoder().encodeToString(packet)).redirectError(ProcessBuilder.Redirect.INHERIT).start();
        InetAddress loopback = InetAddress.getByName("127.0.0.1");
        try (DatagramSocket socket = new DatagramSocket(0, loopback);
             BufferedReader in = new BufferedReader(new InputStreamReader(peer.getInputStream(),
                 StandardCharsets.US_ASCII))) {
            int port = Integer.parseInt(in.readLine());
            socket.setSoTimeout(3000);
            socket.send(new DatagramPacket(Lan.PROBE, Lan.PROBE.length, loopback, port));
            DatagramPacket reply = new DatagramPacket(new byte[1025], 1025);
            socket.receive(reply);
            check(reply.getPort() == port && loopback.equals(reply.getAddress()), "Desktop UDP loopback reply");
            JSONObject data = new JSONObject(new String(reply.getData(), 0, reply.getLength(), StandardCharsets.UTF_8));
            // Emulate receipt at the peer's private IP for the production parser.
            JSONObject parsed = Lan.publicRoom(data, InetAddress.getByName("192.168.2.3"));
            check(parsed != null && parsed.getString("url").equals(LINK), "Desktop room address");
            check(parsed.getString("id").equals(advert.getString("id")) &&
                  parsed.getString("name").equals(advert.getString("name")), "Desktop room identity");
        } finally {
            peer.getOutputStream().close();
            if (!peer.waitFor(2, TimeUnit.SECONDS)) peer.destroyForcibly();
        }
    }

    private JSONObject play(String executable, Path game) throws Exception {
        JSONObject create = op("create").put("size", 2).put("profile", profile("房东🌇"))
            .put("levels", new JSONArray().put("open")).put("open", true);
        check(request(host, create).getString("code").equals("NETWORK"), "No Wi-Fi, no LAN room");
        check(request(host, op("hello")).isNull("room") && writes == 0, "Opening rolled back");
        wifi = true;
        noSpace = true;
        check(request(host, create).getString("code").equals("SAVE") && !listening, "Storage error unbinds");
        noSpace = false;
        JSONObject home = request(host, create);
        String owner = home.getString("token");
        check(home.getString("platform").equals("android") && home.getBoolean("local"), "Owner endpoint");
        check(home.getJSONArray("links").getString(0).equals(LINK) && advert != null, "Bound link");
        check(!advert.has("seats") && !advert.toString().contains(owner), "Private host token stays local");
        discovery(executable, game);
        JSONObject off = request(host, op("lan").put("token", owner).put("open", false));
        check(off.getBoolean("ok") && off.getJSONArray("links").length() == 0 && !listening && advert == null,
            "Lobby may be closed");
        JSONObject on = request(host, op("lan").put("token", owner).put("open", true));
        check(on.getBoolean("ok") && on.getJSONArray("links").length() == 1 && listening && advert != null,
            "Lobby may be reopened");
        interruptedBeforeCall = true;
        check(request(host, op("poll").put("token", owner)).getString("code").equals("UNAVAILABLE"), "Blocked evaluation");
        check(request(host, op("poll").put("token", owner)).getBoolean("ok"), "Previous turn stays committed");
        JSONObject join = op("join").put("profile", profile("访客🎲")).put("id", room.randomToken());
        lostResult = true;
        check(request(guest, join).getString("code").equals("UNAVAILABLE"), "Lost evaluation result");
        check(request(host, op("hello")).getJSONObject("room").getInt("free") == 1, "Lost turn restored");
        JSONObject seat = request(guest, join);
        String player = guestToken = seat.getString("token");
        check(!seat.has("platform") && !seat.getBoolean("local") && seat.isNull("save"), "Guest projection");
        check(seat.getJSONArray("links").length() == 0 && !seat.toString().contains(owner), "No owner credentials");
        check(request(guest, join).getString("token").equals(player), "Join retry");
        check(!request(guest, op("poll").put("token", owner)).getBoolean("ok"), "Owner remains local");
        check(request(guest, op("ready").put("token", player).put("ready", true)).getBoolean("ok"), "Ready");
        noSpace = true;
        denied(host, op("start").put("token", owner), "SAVE");
        check(advert != null && "lobby".equals(advert.getString("phase")), "Failed start keeps the lobby discoverable");
        noSpace = false;
        JSONObject start = request(host, op("start").put("token", owner));
        check(start.getBoolean("ok") && !start.isNull("game"), "Start real core");
        check(listening && advert == null && start.getJSONArray("links").length() == 0 &&
            start.getJSONObject("room").getBoolean("open"), "Start keeps TCP without public links or UDP");
        denied(guest, join, "PHASE");
        denied(guest, op("join").put("profile", profile("新玩家")), "PHASE");
        denied(host, op("invite").put("token", owner).put("seat", 1), "FORBIDDEN");
        denied(host, op("import").put("token", owner), "FORBIDDEN");
        denied(host, op("lan").put("token", owner).put("open", false), "PHASE");
        check(advert == null && listening, "Forbidden share commands do not disturb existing connections");
        JSONObject assigned = request(host, op("seat").put("token", owner).put("seat", 1)
            .put("force", true).put("level", "normal"));
        check(assigned.getJSONObject("room").getJSONArray("seats").getJSONObject(1).getBoolean("reserved"),
            "Bot appointed for an existing guest retains that guest's credential");
        denied(guest, op("join").put("profile", profile("新玩家")), "PHASE");
        check(request(guest, op("reclaim").put("token", player)).getInt("me") == 1,
            "Only the previous guest recovers their seat");
        int count = writes;
        JSONObject poll = request(guest, op("poll").put("token", player));
        check(poll.getBoolean("ok") && poll.getInt("me") == 1 && writes == count, "Poll without writing");
        noSpace = true;
        check(request(host, op("close").put("token", owner)).getString("code").equals("SAVE"), "Close rolled back");
        check(listening && request(guest, op("poll").put("token", player)).getBoolean("ok"), "Previous LAN still playable");
        noSpace = false;
        check(request(host, op("close").put("token", owner)).getBoolean("ok") && advert == null && !listening,
            "Hang up releases local listeners");
        check(!request(guest, op("poll").put("token", player)).getBoolean("ok"), "Closed to guests");
        return saved;
    }

    private void resume(JSONObject from, String player) throws Exception {
        JSONObject hello = request(host, op("hello"));
        check(!listening && hello.isNull("room") && hello.getJSONObject("save").getBoolean("canReconnect"),
            "Restart suspended privately with original guest credentials");
        JSONObject local = request(host, op("resume"));
        String owner = local.getString("token");
        check(!local.getJSONObject("room").getBoolean("open") && !local.isNull("game") && !listening,
            "Default resume stays local");
        check(local.getJSONObject("room").getString("id").equals(from.getJSONObject("room").getString("id")),
            "Restored room identity");
        denied(host, op("resume").put("open", true), "PHASE");
        denied(host, op("lan").put("open", true).put("token", owner), "PHASE");
        denied(guest, op("poll").put("token", player), "CLOSED");
        check(request(host, op("close").put("token", owner)).getJSONObject("save").getBoolean("canReconnect"),
            "Suspending allows another resume choice");
        JSONObject reconnect = op("resume").put("roomId", local.getJSONObject("room").getString("id")).put("open", true);
        denied(host, reconnect, "NETWORK");
        wifi = true;
        noSpace = true;
        denied(host, reconnect, "SAVE");
        check(!listening && advert == null && request(host, op("hello")).isNull("room"),
            "Failed reconnect restores suspension and releases TCP");
        noSpace = false;
        JSONObject restored = request(host, reconnect);
        check(restored.getBoolean("ok") && listening && advert == null && restored.getJSONArray("links").length() == 0,
            "Reopened only for previously authenticated players");
        check(request(guest, op("poll").put("token", player)).getInt("me") == 1, "Original guest reconnects");
        denied(guest, op("join").put("profile", profile("新访客")), "PHASE");
        denied(host, op("resume").put("open", false), "PHASE");
        finish(restored, player);
    }

    // Play only from each seat's public view, without consulting the save or
    // internal state. Each seat uses its real owner or guest transport.
    private void finish(JSONObject state, String player) throws Exception {
        String owner = state.getString("token");
        Peer[] peers = {host, guest};
        String[] tokens = {owner, player};
        Set<Integer> rounds = new HashSet<>();
        int i = 0, actions = 0;
        while (!"end".equals(state.getJSONObject("game").getString("phase"))) {
            JSONObject game = state.getJSONObject("game");
            rounds.add(game.getInt("round"));
            JSONArray options = game.getJSONArray("options");
            if (options.length() == 0) {
                i = 1 - i;
                state = request(peers[i], op("poll").put("token", tokens[i]));
                options = state.getJSONObject("game").getJSONArray("options");
            }
            if (options.length() == 0 || ++actions > 350) throw new AssertionError("No available next move " +
                actions + " round " + game.getInt("round") + " phase " + game.getString("phase") +
                " step " + game.optString("step") + " options " + options.toString().substring(0,
                    Math.min(360, options.toString().length())));
            JSONObject choice = options.getJSONObject(0);
            for (int n = 0; n < options.length(); n++) {
                JSONObject candidate = options.getJSONObject(n);
                String kind = candidate.optString("kind");
                if ("end".equals(kind) || "skip".equals(kind) || "confirm".equals(kind)) {
                    choice = candidate;
                    break;
                }
            }
            JSONObject act = op("act").put("token", tokens[i]).put("id", room.randomToken())
                .put("rev", state.getJSONObject("room").getInt("rev"))
                .put("action", new JSONObject().put("id", choice.get("id")));
            state = request(peers[i], act);
            if (!state.getBoolean("ok")) throw new AssertionError("Rejected legal action: " + state.optString("code"));
            if (!listening || advert != null || state.getJSONArray("links").length() != 0)
                throw new AssertionError("Gameplay must stay connected without advertising");
            if (actions == 1) {
                int count = writes;
                JSONObject retry = request(peers[i], act);
                check(retry.getBoolean("ok") && count == writes, "Replayed move did not write twice");
            }
        }
        JSONObject a = request(host, op("poll").put("token", owner)).getJSONObject("game");
        JSONObject b = request(guest, op("poll").put("token", player)).getJSONObject("game");
        check(rounds.size() == 8 && "end".equals(a.getString("phase")), "Eight rounds");
        check(a.getJSONArray("results").length() == 2 && a.getJSONArray("results").similar(b.getJSONArray("results")),
            "Both peers agree on final scores");
        denied(guest, op("join").put("profile", profile("新玩家")), "PHASE");
        denied(host, op("lan").put("token", owner).put("open", true), "PHASE");
        check(request(host, op("close").put("token", owner)).getJSONObject("save").getBoolean("canReconnect"),
            "Previous players can reopen results");
        check(request(host, op("resume").put("open", true)).getBoolean("ok") && advert == null,
            "Results remain unlisted");
        check(request(guest, op("poll").put("token", player)).getJSONObject("game").getJSONArray("results")
            .similar(a.getJSONArray("results")), "Reconnected guest sees the same result");
        System.out.println("Reopened two-seat game finished 8 rounds via private API + guest HTTP (" + actions + " actions).");
    }

    @Override public void close() throws IOException {
        guestServer.close();
        scripts.close();
        results.close();
        try {
            if (!node.waitFor(2, TimeUnit.SECONDS)) node.destroyForcibly();
        } catch (InterruptedException e) {
            node.destroyForcibly();
            Thread.currentThread().interrupt();
        }
    }

    public static void main(String[] args) throws Exception {
        Path game = Paths.get(args[1]);
        JSONObject save;
        String guest;
        try (RuntimeTest offline = new RuntimeTest(args[0], game)) {
            offline.boot(game, null);
            offline.offline();
        }
        try (RuntimeTest play = new RuntimeTest(args[0], game)) {
            play.boot(game, null);
            save = play.play(args[0], game);
            guest = play.guestToken;
        }
        try (RuntimeTest resumed = new RuntimeTest(args[0], game)) {
            resumed.boot(game, save);
            resumed.resume(save, guest);
        }
        try (RuntimeTest bots = new RuntimeTest(args[0], game)) {
            bots.boot(game, null);
            save = bots.botTable();
        }
        try (RuntimeTest upgraded = new RuntimeTest(args[0], game)) {
            upgraded.boot(game, save);
            upgraded.restoreLegacy(save);
        }
        System.out.println("Android private API + guest HTTP + Java room + JS runtime passed " + checks + " checks.");
    }
}
