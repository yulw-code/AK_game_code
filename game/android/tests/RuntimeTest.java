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
        for (String path : new String[]{"core/data.js", "core/companies.js", "core/operators.js", "core/enterprise-cards.js",
                "core/infected.js", "core/engine.js", "host/session.js", "android/engine.js"}) {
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
        saved = data == null ? null : new JSONObject(data.toString());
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
        if (!lostResult) return ClientRequests.exchange(new URL("http://127.0.0.1:" + p + "/api"), req);
        String response = TransportTest.request(p, "/api", req.toString(), null, "http://127.0.0.1:" + p);
        return new JSONObject(response.split("\r\n\r\n", 2)[1]);
    }

    private static JSONObject op(String operation) { return new JSONObject().put("op", operation).put("release", "0.1.6"); }
    private static JSONObject profile(String name) {
        return new JSONObject().put("name", name).put("avatar", 2).put("color", 3).put("title", "旅人")
            .put("career", new JSONObject().put("games", 42)).put("profileId", "private-only");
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
            check(parsed.getString("release").equals("0.1.6") && parsed.getString("code").matches("[0-9]{6}") &&
                parsed.getString("code").equals(advert.getString("code")) && parsed.getInt("gameNo") == 1,
                "The desktop UDP roundtrip preserves the Android version and room code");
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
        denied(guest, new JSONObject().put("op", "hello"), "VERSION");
        denied(guest, op("join").put("profile", profile("异版")).put("release", "0.1.5"), "VERSION");
        check(request(guest, op("hello")).getString("release").equals("0.1.6"), "Exact release match");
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
        check("旅人".equals(seat.getJSONObject("room").getJSONArray("seats").getJSONObject(1).getString("title")) &&
              !seat.toString().contains("private-only") && !seat.toString().contains("career"),
              "Only the public title crosses the guest boundary");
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
        int seats = state.getJSONObject("room").getInt("size");
        boolean enterprise = state.getJSONObject("room").optBoolean("enterprise", false);
        boolean infected = state.getJSONObject("room").optBoolean("infected", false);
        int[] decisions = {0,0};
        Peer[] peers = {host, guest};
        String[] tokens = {owner, player};
        Set<Integer> rounds = new HashSet<>();
        int[] draft = {0,0};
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
            if (options.length() == 0 || ++actions > 500) throw new AssertionError("No available next move " +
                actions + " round " + game.getInt("round") + " phase " + game.getString("phase") +
                " step " + game.optString("step") + " options " + options.toString().substring(0,
                    Math.min(360, options.toString().length())));
            JSONObject choice = options.getJSONObject(0);
            boolean found = false;
            for (int n = 0; n < options.length(); n++) {
                JSONObject candidate = options.getJSONObject(n);
                String kind = candidate.optString("kind");
                if ("end".equals(kind) || "skip".equals(kind) || "confirm".equals(kind)) {
                    choice = candidate;
                    break;
                }
                // On a second company or role pick the first option may undo
                // the earlier selection. Choose a new card instead.
                if (!found && !candidate.optBoolean("selected", false) && !"back".equals(kind)) {
                    choice = candidate;
                    found = true;
                }
            }
            if ("draft".equals(choice.optString("kind"))) draft[i]++;
            if ("decision".equals(choice.optString("kind"))) {
                check(options.length() == 2 && state.getJSONObject("game").getInt("round") == 2 * decisions[i] + 1,
                    "A and B choices before covering on each odd round");
                decisions[i]++;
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
        check(a.getJSONArray("results").length() == seats && a.getJSONArray("results").similar(b.getJSONArray("results")),
            "Both peers agree on final scores");
        if (enterprise) {
            check(draft[0] == (infected ? 3 : 2) && draft[1] == draft[0], "Both humans selected five cards to keep");
            if (infected) {
                check(decisions[0] == 4 && decisions[1] == 4, "Both human seats made four decisions");
                check(a.getJSONArray("results").getJSONObject(0).has("founderBonus"), "Founder column in results");
            }
            check(a.getJSONArray("logSeats").length() == a.getJSONArray("log").length()
                && a.getJSONArray("logSeats").similar(b.getJSONArray("logSeats")), "Seat-tagged public logs agree");
            check(a.getJSONObject("enterprise").getJSONArray("companies").length() == 4, "Four chosen companies");
        }
        denied(guest, op("join").put("profile", profile("新玩家")), "PHASE");
        denied(host, op("lan").put("token", owner).put("open", true), "PHASE");
        check(saved == null && request(host, op("hello")).isNull("save"), "Scores are live only");
        denied(guest, op("rematch").put("token", player), "FORBIDDEN");
        JSONObject retry = op("rematch").put("token", owner).put("id", room.randomToken());
        JSONObject next = request(host, retry).getJSONObject("room");
        check(saved != null && listening && advert != null && next.getInt("gameNo") == 2 &&
            next.getString("id").equals(state.getJSONObject("room").getString("id")) &&
            "lobby".equals(next.getString("phase")), "Rematch without a second room or socket");
        int count = writes;
        check(request(host, retry).getBoolean("ok") && writes == count, "Rematch retry cannot start a third game");
        JSONObject peer = request(guest, op("poll").put("token", player));
        check(peer.getInt("me") == 1 && peer.isNull("game") &&
            !peer.getJSONObject("room").getJSONArray("seats").getJSONObject(1).getBoolean("ready"),
            "Guest token retained, previous readiness reset");
        denied(guest, op("disband").put("token", player), "FORBIDDEN");
        noSpace = true;
        denied(host, op("disband").put("token", owner), "SAVE");
        check(saved != null && listening && advert != null, "Failed clear leaves rematch usable");
        noSpace = false;
        JSONObject closed = request(host, op("disband").put("token", owner));
        check(closed.getBoolean("ok") && closed.isNull("save") && saved == null && !listening && advert == null,
            "Disband clears disk, discovery and listener");
        denied(guest, op("poll").put("token", player), "CLOSED");
        System.out.println((infected ? "Infected mixed table" : enterprise ? "Enterprise mixed table" : "Reopened two-seat game") +
            " finished 8 rounds via private API + guest HTTP (" + actions + " actions).");
    }

    private int toggleInfected(String owner, String player, int previousRev, boolean enabled) throws Exception {
        JSONObject plan = op("plan").put("token", owner).put("id", room.randomToken())
            .put("enterprise", true).put("infected", enabled).put("planRev", previousRev);
        JSONObject changed = request(host, plan).getJSONObject("room");
        int rev = changed.getInt("planRev");
        check(rev > previousRev && rev == changed.getInt("rev") && changed.getBoolean("enterprise") &&
            (enabled ? changed.getBoolean("infected") : !changed.has("infected")),
            "Changing Infected revises the enterprise lobby");
        JSONObject beacon = new JSONObject(new String(Lan.announcement(advert, Lan.PORT), StandardCharsets.UTF_8));
        check(listening && beacon.getInt("planRev") == rev && beacon.getBoolean("enterprise") &&
            (enabled ? beacon.getBoolean("infected") : !beacon.has("infected")) && !beacon.has("seats") &&
            !beacon.toString().contains(owner) && !beacon.toString().contains(player),
            "Infected switch updates the public beacon without leaking credentials");
        JSONObject current = request(guest, op("poll").put("token", player)).getJSONObject("room");
        JSONArray seats = current.getJSONArray("seats");
        check(current.getInt("planRev") == rev && current.getBoolean("enterprise") &&
            (enabled ? current.getBoolean("infected") : !current.has("infected")) &&
            !seats.getJSONObject(1).getBoolean("ready") && seats.getJSONObject(2).getBoolean("ready") &&
            seats.getJSONObject(3).getBoolean("ready"), "Guest sees the switch and must renew consent, bots stay ready");
        denied(guest, op("ready").put("token", player).put("ready", true).put("planRev", previousRev), "STALE");
        denied(host, op("plan").put("token", owner).put("id", room.randomToken())
            .put("enterprise", true).put("infected", !enabled).put("planRev", previousRev), "STALE");
        check(request(guest, op("ready").put("token", player).put("ready", true).put("planRev", rev))
            .getJSONObject("room").getJSONArray("seats").getJSONObject(1).getBoolean("ready"),
            "Guest accepted the current Infected setting");
        return rev;
    }

    private void enterpriseTable() throws Exception {
        wifi = true;  // Simulated by the loopback-only test platform.
        JSONObject opened = request(host, op("create").put("size", 4).put("profile", profile("同行者"))
            .put("enterprise", true).put("levels", new JSONArray().put("open").put("easy").put("hard")).put("open", true));
        String owner = opened.getString("token");
        check(advert != null && advert.getBoolean("enterprise") && !advert.has("seats") && !advert.has("planRev"),
            "Unchanged enterprise lobby advert");
        JSONObject joined = request(guest, op("join").put("profile", profile("同行者")).put("id", room.randomToken()));
        String player = joined.getString("token");
        check(joined.getInt("me") == 1 && !joined.toString().contains(owner), "Same-name guest has a separate seat");
        check(request(guest, op("ready").put("token", player).put("ready", true)).getBoolean("ok"), "Guest ready");
        JSONObject base = op("plan").put("token", owner).put("id", room.randomToken())
            .put("enterprise", false).put("planRev", 0);
        denied(guest, op("plan").put("token", player).put("id", room.randomToken())
            .put("enterprise", false).put("planRev", 0), "FORBIDDEN");
        noSpace = true;
        try { denied(host, base, "SAVE"); } finally { noSpace = false; }
        check(advert.getBoolean("enterprise") && !advert.has("planRev") &&
            request(guest, op("poll").put("token", player)).getJSONObject("room")
                .getJSONArray("seats").getJSONObject(1).getBoolean("ready"),
            "Failed plan save preserves both the advert and guest consent");
        JSONObject basic = request(host, base).getJSONObject("room");
        int basicRev = basic.getInt("planRev");
        JSONObject basicBeacon = new JSONObject(new String(Lan.announcement(advert, Lan.PORT), StandardCharsets.UTF_8));
        check(listening && basicRev == basic.getInt("rev") && !basic.has("enterprise") &&
            !basicBeacon.has("enterprise") && basicBeacon.getInt("planRev") == basicRev && !basicBeacon.has("seats"),
            "Base plan replaces the enterprise advertisement without closing the lobby");
        check(!basic.getJSONArray("seats").getJSONObject(1).getBoolean("ready"), "Base plan clears guest consent");
        denied(guest, op("ready").put("token", player).put("ready", true), "STALE");
        check(request(guest, op("ready").put("token", player).put("ready", true).put("planRev", basicRev))
            .getBoolean("ok"), "Guest accepted the base plan");
        JSONObject enable = op("plan").put("token", owner).put("id", room.randomToken())
            .put("enterprise", true).put("planRev", basicRev);
        JSONObject updated = request(host, enable).getJSONObject("room");
        int planRev = updated.getInt("planRev");
        JSONObject beacon = new JSONObject(new String(Lan.announcement(advert, Lan.PORT), StandardCharsets.UTF_8));
        check(planRev > basicRev && planRev == updated.getInt("rev") && beacon.getBoolean("enterprise") &&
            beacon.getInt("planRev") == planRev && !beacon.has("seats") && !beacon.toString().contains(player),
            "Re-enabled enterprise plan is advertised with a new revision and no guest credentials");
        JSONObject current = request(guest, op("poll").put("token", player)).getJSONObject("room");
        check(current.getBoolean("enterprise") && current.getInt("planRev") == planRev &&
            !current.getJSONArray("seats").getJSONObject(1).getBoolean("ready"), "Guest sees the revised plan");
        denied(guest, op("ready").put("token", player).put("ready", true).put("planRev", basicRev), "STALE");
        denied(host, op("start").put("token", owner).put("planRev", planRev), "NOT_READY");
        check(request(guest, op("ready").put("token", player).put("ready", true).put("planRev", planRev))
            .getBoolean("ok"), "Guest accepted the revised enterprise plan");
        int count = writes;
        check(request(host, enable).getJSONObject("room").getJSONArray("seats").getJSONObject(1).getBoolean("ready")
            && writes == count, "Retry of the plan change preserves the new consent");
        denied(host, op("start").put("token", owner).put("planRev", basicRev), "STALE");
        int infectedRev = toggleInfected(owner, player, planRev, true);
        int enterpriseRev = toggleInfected(owner, player, infectedRev, false);
        denied(host, op("start").put("token", owner).put("planRev", infectedRev), "STALE");
        JSONObject started = request(host, op("start").put("token", owner).put("planRev", enterpriseRev));
        check(started.getJSONObject("room").getBoolean("enterprise") && !started.getJSONObject("room").has("infected"),
            "Only enterprise is enabled when the game starts");
        denied(host, enable, "PHASE");
        JSONObject view = started.getJSONObject("game");
        JSONArray seats = view.getJSONArray("players");
        check("company".equals(view.getString("phase")) && !view.isNull("draft"), "Private company selection");
        check("easy".equals(seats.getJSONObject(2).getString("difficulty"))
            && "hard".equals(seats.getJSONObject(3).getString("difficulty")), "Bot difficulties persisted");
        JSONObject other = request(guest, op("poll").put("token", player)).getJSONObject("game");
        check(other.isNull("draft") && other.getJSONArray("options").length() == 0, "No host offer to the guest");
        check(!seats.getJSONObject(1).has("hand") && !other.getJSONArray("players").getJSONObject(0).has("hand"),
            "No other private hand in view");
        check(listening && advert == null && started.getJSONArray("links").length()==0, "No invitation after start");
        finish(started, player);
    }

    private void infectedTable() throws Exception {
        wifi = true;  // Only simulated interfaces, no phone or WLAN access.
        JSONObject opened = request(host, op("create").put("size", 4).put("profile", profile("开拓者"))
            .put("enterprise", true).put("infected", true).put("open", true)
            .put("levels", new JSONArray().put("open").put("normal").put("hard")));
        String owner = opened.getString("token");
        check(advert.getBoolean("infected") && advert.getBoolean("enterprise"), "Infected discovery");
        String player = request(guest, op("join").put("profile", profile("同伴")).put("id", room.randomToken()))
            .getString("token");
        check(request(guest, op("ready").put("token", player).put("ready", true)).getBoolean("ok"), "Guest ready");
        JSONObject started = request(host, op("start").put("token", owner));
        JSONObject a = started.getJSONObject("game");
        JSONObject b = request(guest, op("poll").put("token", player)).getJSONObject("game");
        check(a.getBoolean("infected") && "founder".equals(a.getString("step")) && a.getInt("actor") == 1,
            "Reverse pick after two bots");
        check(a.getJSONArray("options").length() == 0 && b.getJSONArray("options").length() == 3,
            "Only active guest can pick a founder");
        check(!b.getJSONArray("players").getJSONObject(0).has("hand") && b.getJSONArray("hand").length()==8,
            "Private hand of eight");
        finish(started, player);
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

    private static void desktopHost(String executable, Path game, Path temporary) throws Exception {
        Process peer = new ProcessBuilder(executable, game.resolve("android/tests/desktop-peer.cjs").toString(),
            temporary.toString()).redirectError(ProcessBuilder.Redirect.INHERIT).start();
        try (BufferedReader in = new BufferedReader(new InputStreamReader(peer.getInputStream(),
                StandardCharsets.US_ASCII))) {
            int port = Integer.parseInt(in.readLine());
            URL desktop = new URL("http://127.0.0.1:" + port + "/api");
            URL visitor = new URL("http://127.0.0.2:" + port + "/api");
            JSONObject created = ClientRequests.exchange(desktop, op("create").put("size", 2)
                .put("open", true).put("profile", profile("桌面房主")));
            String owner = created.getString("token");
            JSONObject hello = ClientRequests.exchange(visitor, op("hello"));
            check(!hello.getBoolean("local") && hello.getString("release").equals("0.1.6") &&
                hello.getJSONObject("room").getString("code").equals(created.getJSONObject("room").getString("code")),
                "Android guest checks actual desktop host version and code");
            check("VERSION".equals(ClientRequests.exchange(visitor, op("join").put("release", "0.1.5")
                .put("profile", profile("旧版本"))).getString("code")), "Desktop refused mismatched Android guest");
            JSONObject joined = ClientRequests.exchange(visitor, op("join").put("profile", profile("安卓访客")));
            String token = joined.getString("token");
            check(joined.getInt("me") == 1 && !joined.toString().contains(owner)
                && !joined.toString().contains("private-only"), "Guest receives only its own identity and token");
            check(ClientRequests.exchange(visitor, op("ready").put("ready", true).put("token", token))
                .getBoolean("ok"), "Android guest ready");
            check(ClientRequests.exchange(desktop, op("start").put("token", owner)).getBoolean("ok"),
                "Desktop owner starts the table");
            JSONObject view = ClientRequests.exchange(visitor, op("poll").put("token", token));
            check(view.getJSONObject("game").getJSONArray("hand").length() == 5 &&
                !view.getJSONObject("game").getJSONArray("players").getJSONObject(0).has("hand"),
                "Android visitor sees only its own opening hand");
            check(ClientRequests.exchange(desktop, op("disband").put("token", owner)).getBoolean("ok"),
                "Desktop owner clears the test table");
        } finally {
            peer.getOutputStream().close();
            if (!peer.waitFor(3, TimeUnit.SECONDS)) peer.destroyForcibly();
        }
        System.out.println("Native Android guest connected to the desktop Node host on loopback.");
    }

    public static void main(String[] args) throws Exception {
        Path game = Paths.get(args[1]);
        desktopHost(args[0], game, Paths.get(args[2]));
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
        try (RuntimeTest enterprise = new RuntimeTest(args[0], game)) {
            enterprise.boot(game, null);
            enterprise.enterpriseTable();
        }
        try (RuntimeTest infected = new RuntimeTest(args[0], game)) {
            infected.boot(game, null);
            infected.infectedTable();
        }
        System.out.println("Android private API + guest HTTP + Java room + JS runtime passed " + checks + " checks.");
    }
}
