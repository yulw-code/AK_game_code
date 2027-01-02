package cn.frontier.localtable;

import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import static cn.frontier.localtable.BackNavigation.Action.*;

/** Real Java HTTP listener with a deterministic backend; never opens a LAN port. */
public final class TransportTest {
    private static int checked;
    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
        checked++;
    }

    static String request(int port, String path, String body, String cookie, String origin) throws Exception {
        try (Socket socket = new Socket(InetAddress.getByName("127.0.0.1"), port)) {
            socket.setSoTimeout(8500);
            ByteArrayOutputStream response = new ByteArrayOutputStream();
            String hdr = (body == null ? "GET " : "POST ") + path + " HTTP/1.1\r\nHost: 127.0.0.1:" + port + "\r\n";
            if (cookie != null) hdr += "Cookie: frontier_app=" + cookie + "\r\n";
            if (origin != null) hdr += "Origin: " + origin + "\r\n";
            if (body != null) hdr += "Content-Type: application/json; charset=utf-8\r\nContent-Length: " +
                body.getBytes(StandardCharsets.UTF_8).length + "\r\n";
            socket.getOutputStream().write((hdr + "\r\n" + (body == null ? "" : body)).getBytes(StandardCharsets.UTF_8));
            InputStream input = socket.getInputStream();
            byte[] buf = new byte[1024];
            for (int size; (size = input.read(buf)) >= 0;) response.write(buf, 0, size);
            return response.toString("UTF-8");
        }
    }

    private static void routing() {
        WebOrigin home = WebOrigin.classify("http", "127.0.0.1", 49159, "127.0.0.1:49159", 49159);
        WebOrigin guest = WebOrigin.classify("http", "192.168.1.7", 37682, "192.168.1.7:37682", 49159);
        check(home == WebOrigin.HOME && guest == WebOrigin.GUEST, "Old fallback origin and private guest origin");
        check(WebOrigin.classify("http", "127.0.0.1", 37682, "127.0.0.1:37682", 49159) == WebOrigin.BLOCKED,
            "No other local origin allowed");
        check(WebOrigin.classify("http", "127.0.0.1", 49159, "bad@127.0.0.1:49159", 49159) == WebOrigin.BLOCKED,
            "No origin with embedded credentials");
        check(WebOrigin.classify("https", "127.0.0.1", 49159, "127.0.0.1:49159", 49159) == WebOrigin.BLOCKED,
            "Wrong scheme");
        check(WebOrigin.classify("http", "192.0.2.3", 37682, "192.0.2.3:37682", 49159) == WebOrigin.BLOCKED,
            "No non-private address");
        for (WebOrigin origin : WebOrigin.values()) {
            check(!origin.network("GET", "/", null, true) && !origin.network("GET", "/lan.js", null, false),
                "UI and scripts never go to the network");
            check(!origin.network("POST", "/api", "op=hello", false) &&
                !origin.network("POST", "/api", null, true), "No query or navigation to API");
            check(origin.network("POST", "/api", null, false) == (origin == WebOrigin.GUEST),
                "Only LAN guests may issue network API requests");
            check((origin.asset("GET", "/" + LocalApi.SCRIPT, false) != null) == (origin == WebOrigin.HOME),
                "Owner script restricted to home");
            check(origin.asset("GET", "/", false) == null &&
                origin.asset("GET", "/" + LocalApi.SCRIPT, true) == null, "Only load UI as top document");
        }
        check("index.html".equals(home.asset("GET", "/", true)) &&
            "lan.js".equals(guest.asset("GET", "/lan.js", false)), "Allow signed UI");
        check(home.headers("text/html").get("Content-Security-Policy").contains("connect-src 'none'"),
            "Home CSP blocks fetch even during bootstrap failure");
        check(guest.headers("text/html").get("Content-Security-Policy").contains("connect-src 'self'"),
            "Guest CSP permits only own origin");
    }

    private static void nativeRequests() throws Exception {
        String root = "http://192.168.1.7:37682/";
        check(ClientRequests.endpoint(root).toString().equals(root + "api"), "Fixed endpoint");
        for (String invalid : new String[]{"https://192.168.1.7:37682/", "http://localhost:37682/",
                "http://127.0.0.1:37682/", "http://10.1.2.3:0/", "http://192.168.1.7:90000/",
                "http://10.1.2.3:081/", "http://192.168.1.7:37682@other.invalid:37682/", "http://1.1.1.1:80/",
                "http://pi:pass@192.168.1.7:37682/", "http://10.1.2.3:37682//", root + "?id=1",
                root + "#guest", root + "api", root + "../", root + "%2F", "http://192.168.1.7/"}) {
            boolean refused = false;
            try { ClientRequests.endpoint(invalid); }
            catch (Exception malformed) { refused = true; }
            check(refused, "Invalid destination: " + invalid);
        }
        JSONObject obsolete = new JSONObject().put("url", root)
            .put("body", new JSONObject().put("op", "hello").put("release", "0.1.5"));
        check(ClientRequests.guest(obsolete, "0.1.6").getString("code").equals("VERSION"),
            "Mismatched local requests stay offline");
        JSONObject fakeRelease = new JSONObject().put("tag_name", "v0.1.7").put("draft", false)
            .put("prerelease", false).put("body", "多人游戏").put("html_url", "http://other.invalid/");
        JSONObject info = ClientRequests.releaseInfo(fakeRelease);
        check(info.getBoolean("ok") && "0.1.7".equals(info.getString("version")) &&
            "多人游戏".equals(info.getString("notes")) && !info.has("html_url") &&
            "https://github.com/yulw-code/Arknights-BoardGame/releases/latest".equals(ClientRequests.DOWNLOAD),
            "No navigation targets from release metadata");
        for (JSONObject invalid : new JSONObject[]{new JSONObject(fakeRelease.toString()).put("draft", true),
                new JSONObject(fakeRelease.toString()).put("prerelease", true),
                new JSONObject(fakeRelease.toString()).put("tag_name", "v0.1.6-rc1")}) {
            try { ClientRequests.releaseInfo(invalid); throw new AssertionError("Non-stable release"); }
            catch (IOException expected) { checked++; }
        }
        for (String op : new String[]{"checkUpdate", "openUpdate", "lanRequest", "hasRecovery"}) {
            String wire = "42\n" + new JSONObject().put("op", op);
            check(LocalApi.isClientAction(LocalApi.parse(wire).op()), "Private client action " + op);
        }
        check(!LocalApi.isClientAction("poll"), "Room commands stay on the owner executor");
    }

    // No radio or internet access. The native client must not follow an
    // address supplied by another device or consume unbounded response data.
    private static void responseLimits(InetAddress loopback) throws Exception {
        com.sun.net.httpserver.HttpServer fake = com.sun.net.httpserver.HttpServer.create(
            new InetSocketAddress(loopback, 0), 0);
        java.util.concurrent.atomic.AtomicBoolean followed = new java.util.concurrent.atomic.AtomicBoolean();
        fake.createContext("/", request -> {
            try {
                String path = request.getRequestURI().getPath();
                request.getResponseHeaders().set("Content-Type", "application/json");
                if (path.equals("/redirect")) {
                    request.getResponseHeaders().set("Location", "/unexpected");
                    request.sendResponseHeaders(302, -1);
                } else if (path.equals("/large")) {
                    request.sendResponseHeaders(200, 0);
                    byte[] block = new byte[8192];
                    for (int i = 0; i < 36; i++) request.getResponseBody().write(block);
                } else {
                    followed.set(true);
                    request.sendResponseHeaders(200, 2);
                    request.getResponseBody().write("{}".getBytes(StandardCharsets.US_ASCII));
                }
            } finally { request.close(); }
        });
        fake.start();
        try {
            String root = "http://127.0.0.1:" + fake.getAddress().getPort();
            for (String path : new String[]{"/redirect", "/large"}) {
                try {
                    ClientRequests.exchange(new URL(root + path), null);
                    throw new AssertionError("Accepted " + path);
                } catch (IOException expected) { checked++; }
            }
            check(!followed.get(), "Did not fetch a redirected URL");
        } finally { fake.stop(0); }
    }

    public static void main(String[] args) throws Exception {
        nativeRequests();
        routing();
        BackNavigation back = new BackNavigation();
        check(back.next(false, true, 100) == PROMPT, "First local return prompts");
        check(back.next(true, true, 200) == HANDLED, "Onboarding or dialog owns return");
        check(back.next(false, true, 300) == PROMPT, "Closing a dialog clears the double-press timer");
        check(back.next(false, true, 500) == BACKGROUND, "Second local return backgrounds the app");
        check(back.next(false, true, 700) == PROMPT, "A new pair starts cleanly");
        check(back.next(true, false, 800) == HANDLED, "Remote game consumes back before native navigation");
        check(back.next(false, false, 900) == HOME, "Unhandled remote return goes to local menu");
        check(back.next(false, true, 1000) == PROMPT, "Remote return cannot minimize the app");
        back.reset();
        check(back.next(false, true, 1200) == PROMPT, "Pause resets the double-press timer");
        check(back.next(false, true, 3200) == PROMPT, "An expired press never backgrounds the app");
        String account = "测试市长🌆";
        TableServer.Backend backend = new TableServer.Backend() {
            @Override public JSONObject guest(JSONObject req) throws Exception {
                return new JSONObject().put("ok", true).put("local", false).put("name", req.getString("name"));
            }
            @Override public InputStream asset(String path) {
                if (path.equals("assets/tile.png")) return new ByteArrayInputStream(new byte[]{1,2,3});
                if (!path.equals("index.html")) return null;
                return new ByteArrayInputStream("<h1>桌面</h1>".getBytes(StandardCharsets.UTF_8));
            }
        };
        InetAddress loopback = InetAddress.getByName("127.0.0.1");
        responseLimits(loopback);
        try (TableServer product = new TableServer(backend, Lan.PORT)) {
            check(product.links().isEmpty() && !product.openLan(Collections.singleton(loopback)),
                "Production cannot open a loopback listener");
        }

        String key = "0123456789abcdef0123456789abcdef";
        String source = "<head><script defer src=\"lan.js\"></script></head>";
        String page = new String(LocalApi.page(source, key), StandardCharsets.UTF_8);
        check(page.contains("data-key=\"" + key + "\"") && page.contains("/" + LocalApi.SCRIPT)
                && page.indexOf(LocalApi.SCRIPT) < page.indexOf("lan.js"), "Private script runs before LAN initialization");
        try {
            LocalApi.page(source, "<bad>");
            throw new AssertionError("Invalid bootstrap key accepted");
        } catch (IOException invalid) { checked++; }
        LocalApi api = new LocalApi(req -> new JSONObject().put("ok", true).put("name", req.getString("name")));
        String req = new JSONObject().put("name", account).put("local", true).toString();
        check(api.reply("1\n" + req).startsWith("1\n") && api.reply("1\n" + req).contains(account),
            "Owner wire preserves id and Unicode");
        check(api.reply("01\n{}") == null && api.reply("hi\n{}") == null &&
            api.reply("1") == null && api.reply(null) == null, "Malformed correlation id");
        check(api.reply("2\n{").contains("BAD_REQUEST") && api.reply("3\n[]").contains("BAD_REQUEST"),
            "Malformed request");
        check(api.reply("4\n{}").contains("UNAVAILABLE"), "Backend failure");
        try (TableServer listener = new TableServer(backend, 0, InetAddress::isLoopbackAddress)) {
            check(listener.links().isEmpty() && listener.port() == 0, "No listener before explicit opening");
            check(listener.openLan(Collections.singleton(loopback)), "Open explicit guest fixture");
            int port = listener.port();
            String local = "http://127.0.0.1:" + port;
            JSONObject viaProxy = ClientRequests.exchange(new URL(local + "/api"), new JSONObject(req));
            check(!viaProxy.getBoolean("local") && viaProxy.getString("name").equals(account),
                "Real native POST against the guest-only HTTP handler");
            String html = request(port, "/?test=1", null, null, null);
            check(html.startsWith("HTTP/1.1 200") && html.endsWith("<h1>桌面</h1>"), "home");
            check(html.contains("Content-Security-Policy:") && html.contains("nosniff"), "policy headers");
            check(html.contains("Cache-Control: no-store"), "uncached game UI");
            check(request(port, "/assets/tile.png", null, null, null)
                    .contains("Cache-Control: private, max-age=300"), "private image cache");
            check(request(port, "/private/engine.js", null, null, null).startsWith("HTTP/1.1 404"), "private asset");
            check(request(port, "/" + LocalApi.SCRIPT, null, null, null).startsWith("HTTP/1.1 404"), "No owner script");
            check(request(port, "/api", req, null, local).startsWith("HTTP/1.1 200"), "Guest API");
            check(request(port, "/api", req, "private-test", "http://192.168.2.1:37682")
                    .startsWith("HTTP/1.1 403"), "unexpected origin");
            String reply = request(port, "/api", req, "private-test", local);
            check(reply.startsWith("HTTP/1.1 200"), "API response code");
            check(reply.contains("Cache-Control: no-store"), "uncached seat data");
            JSONObject result = new JSONObject(reply.split("\r\n\r\n", 2)[1]);
            check(!result.getBoolean("local") && result.getString("name").equals(account),
                "No HTTP owner access via old cookie or local field");
            check(TableServer.MAX_BODY == 16 * 1024, "Owner and guests have the same request limit");
            String header = "{\"name\":\"boundary\",\"payload\":\"";
            char[] fill = new char[16 * 1024 - header.length() - 2];
            java.util.Arrays.fill(fill, 'x');
            String body = header + new String(fill) + "\"}";
            check(api.reply("5\n" + body).contains("boundary"), "16 KiB private command");
            check(api.reply("6\n" + body.replace("boundary", "边界边界边界边界")).contains("BAD_REQUEST"),
                "Private limit counts UTF-8 bytes");
            check(request(port, "/api", body, "private-test", local)
                    .startsWith("HTTP/1.1 200"), "16 KiB command");
            check(request(port, "/api", body + " ", "private-test", local)
                    .startsWith("HTTP/1.1 413"), "Larger-than-16 KiB guest command");
            check(request(port, "/api", "not-json", "private-test", local)
                    .startsWith("HTTP/1.1 400"), "invalid body");
            check("assets/城市.webp".equals(TableServer.path("/assets/%E5%9F%8E%E5%B8%82.webp")), "asset path");
            check("image/webp".equals(TableServer.mime("assets/map.webp")), "image type");
            try (TableServer second = new TableServer(backend, port, InetAddress::isLoopbackAddress)) {
                check(second.openLan(Collections.singleton(loopback)) && second.port() != port,
                    "Occupied guest port fallback");
            }
            listener.closeLan();
            check(listener.links().isEmpty(), "Closing releases every guest binding");
            try (ServerSocket reclaimed = new ServerSocket()) {
                reclaimed.setReuseAddress(true);
                reclaimed.bind(new InetSocketAddress(loopback, port));
                check(reclaimed.getLocalPort() == port, "Previously open socket can be rebound");
            }
        }
        for (String good : new String[]{"10.0.2.2", "172.16.1.2", "172.31.255.1", "192.168.1.222", "169.254.1.1"}) {
            check(Lan.privateLiteral(good), "private address " + good);
        }
        for (String bad : new String[]{"localhost", "127.0.0.1", "192.0.2.10", "172.32.0.1", "10.1.2.300", "010.1.2.3"}) {
            check(!Lan.privateLiteral(bad), "not a LAN peer " + bad);
        }
        JSONObject advert = new JSONObject().put("port", 37682).put("size", 3).put("free", 1)
            .put("id", "12345678abcdefff").put("type", Lan.TYPE).put("version", 1)
            .put("name", "移动城市").put("phase", "lobby").put("ignored", "not exposed");
        JSONObject room = Lan.publicRoom(advert, InetAddress.getByName("192.168.1.50"));
        check(room != null && "http://192.168.1.50:37682/".equals(room.getString("url")), "source address");
        check(!room.has("ignored"), "only public summary fields");
        check(!room.has("release") && !room.has("code"), "Legacy room remains visible without invented metadata");
        advert.put("release", "0.1.6").put("code", "001234").put("gameNo", 2);
        room = Lan.publicRoom(advert, InetAddress.getByName("192.168.1.50"));
        check("0.1.6".equals(room.getString("release")) && "001234".equals(room.getString("code"))
            && 2 == room.getInt("gameNo"), "Six-digit room code retains initial zeroes");
        advert.put("release", "0.1.6<script>").put("code", 123456).put("gameNo", -2);
        room = Lan.publicRoom(advert, InetAddress.getByName("192.168.1.50"));
        check(!room.has("release") && !room.has("code") && !room.has("gameNo"), "Untrusted fields dropped");
        check(Lan.publicRoom(advert, InetAddress.getByName("192.0.2.50")) == null, "non-LAN advertisement");
        for (String phase : new String[]{"playing", "end"}) {
            advert.put("phase", phase);
            check(Lan.publicRoom(advert, InetAddress.getByName("192.168.1.50")) == null,
                "Ignore legacy " + phase + " discovery responses");
            try {
                Lan.announcement(advert, Lan.PORT);
                throw new AssertionError("Only a lobby may be advertised");
            } catch (IllegalArgumentException expected) { checked++; }
        }
        System.out.println("Android Java transport and back navigation passed " + checked + " checks.");
    }
}
