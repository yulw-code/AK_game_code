package cn.frontier.localtable;

import org.json.JSONObject;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Predicate;

/** Small, single-request HTTP/1.1 server for our bundled web assets and API.
 * Every HTTP client is a guest. There is no owner socket, including on
 * loopback. Bind one socket per private IP only during an open LAN room.
 */
final class TableServer implements Closeable {
    static final int MAX_BODY = 16 * 1024;
    static final String CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob: data:; " +
        "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; connect-src 'self'";

    interface Backend {
        JSONObject guest(JSONObject request) throws Exception;
        InputStream asset(String path) throws IOException;
    }

    private final Backend backend;
    private final Predicate<InetAddress> allowed;
    private final ThreadPoolExecutor workers = new ThreadPoolExecutor(
        6, 6, 30, TimeUnit.SECONDS, new ArrayBlockingQueue<>(18),
        runnable -> {
            Thread t = new Thread(runnable, "frontier-client");
            t.setDaemon(true);
            return t;
        }
    );
    private final Map<InetAddress, ServerSocket> external = new LinkedHashMap<>();
    private volatile boolean stopped;
    private int port;

    TableServer(Backend backend, int preferredPort) {
        this(backend, preferredPort, Lan::allowed);
    }

    // The offline fixture supplies a loopback-only filter for simulated guests.
    TableServer(Backend backend, int preferredPort, Predicate<InetAddress> allowed) {
        this.backend = backend;
        this.port = preferredPort;
        this.allowed = allowed;
        workers.allowCoreThreadTimeOut(true);
    }

    synchronized int port() { return port; }

    private static ServerSocket bind(InetAddress address, int port) throws IOException {
        ServerSocket socket = new ServerSocket();
        try {
            socket.setReuseAddress(true);
            socket.bind(new InetSocketAddress(address, port), 18);
            return socket;
        } catch (IOException | RuntimeException e) {
            quietly(socket);
            throw e;
        }
    }

    synchronized List<String> links() {
        ArrayList<String> out = new ArrayList<>();
        for (InetAddress a : external.keySet()) out.add(Lan.url(a, port));
        return out;
    }

    synchronized boolean openLan(Set<InetAddress> addresses) {
        if (stopped) return false;
        Iterator<Map.Entry<InetAddress, ServerSocket>> iter = external.entrySet().iterator();
        while (iter.hasNext()) {
            Map.Entry<InetAddress, ServerSocket> e = iter.next();
            if (!addresses.contains(e.getKey()) || e.getValue().isClosed()) {
                quietly(e.getValue());
                iter.remove();
            }
        }
        for (InetAddress address : addresses) {
            if (!allowed.test(address) || external.containsKey(address)) continue;
            try {
                ServerSocket socket;
                try { socket = bind(address, port); }
                catch (BindException occupied) {
                    if (!external.isEmpty() || port == 0) continue;
                    socket = bind(address, 0);
                }
                port = socket.getLocalPort();
                external.put(address, socket);
                listen(socket);
            } catch (IOException | SecurityException ignored) { }
        }
        return !external.isEmpty();
    }

    synchronized void closeLan() {
        for (ServerSocket socket : external.values()) quietly(socket);
        external.clear();
    }

    private void listen(ServerSocket server) {
        Thread listener = new Thread(() -> {
            while (!server.isClosed() && !stopped) {
                Socket client = null;
                try {
                    client = server.accept();
                    Socket socket = client;
                    if (!allowed.test(socket.getInetAddress())) {
                        quietly(socket);
                        continue;
                    }
                    workers.execute(() -> serve(socket, server));
                } catch (RejectedExecutionException full) {
                    quietly(client);
                } catch (IOException e) {
                    quietly(client);
                    break;
                }
            }
            quietly(server);
        }, "frontier-lan");
        listener.setDaemon(true);
        listener.start();
    }

    // Match only exact manifest paths. Android's AssetManager also accepts
    // hierarchical names, so never pass arbitrary URL path fragments to it.
    static String path(String raw) {
        if (raw == null || !raw.startsWith("/") || raw.startsWith("//")) return null;
        String p = raw.split("\\?", 2)[0];
        try { p = URLDecoder.decode(p.substring(1).replace("+", "%2B"), "UTF-8"); }
        catch (IllegalArgumentException | UnsupportedEncodingException e) { return null; }
        if (p.isEmpty()) return "index.html";
        for (String part : p.split("/", -1)) {
            if (part.isEmpty() || part.startsWith(".") || part.indexOf('\\') >= 0 ||
                part.indexOf('\0') >= 0 || part.indexOf(':') >= 0) return null;
        }
        return p;
    }

    static String mime(String path) {
        String p = path.toLowerCase(Locale.ROOT);
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".gif")) return "image/gif";
        if (p.endsWith(".avif")) return "image/avif";
        if (p.endsWith(".webmanifest")) return "application/manifest+json";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        if (p.endsWith(".ttf")) return "font/ttf";
        if (p.endsWith(".otf")) return "font/otf";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        if (p.endsWith(".ogg")) return "audio/ogg";
        if (p.endsWith(".wav")) return "audio/wav";
        return "application/octet-stream";
    }

    static Map<String,String> headers(String mime) {
        Map<String,String> h = new LinkedHashMap<>();
        // A redraw reuses several large sprite sheets. Keep only those image
        // bytes cacheable and never store code, seat data or API replies.
        h.put("Cache-Control", mime.startsWith("image/") ? "private, max-age=300" : "no-store");
        h.put("X-Content-Type-Options", "nosniff");
        h.put("Referrer-Policy", "same-origin");
        h.put("Content-Security-Policy", CSP);
        h.put("X-Frame-Options", "DENY");
        h.put("Cross-Origin-Resource-Policy", "same-origin");
        return h;
    }

    private static String head(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream(512);
        int end = 0;
        while (buf.size() < 12288) {
            int c = in.read();
            if (c < 0) throw new EOFException();
            if (c == 0 || c > 127) throw new IOException("Invalid request header");
            buf.write(c);
            end = (end << 8) | c;
            if (end == 0x0d0a0d0a) return buf.toString("US-ASCII");
        }
        throw new IOException("Request header too large");
    }

    private static void send(OutputStream out, int status, String type, int length) throws IOException {
        String charset = type.startsWith("text/") || type.equals("application/json") ? "; charset=utf-8" : "";
        StringBuilder h = new StringBuilder("HTTP/1.1 ").append(status)
            .append(status == 200 ? " OK" : " Error").append("\r\nConnection: close\r\n")
            .append("Content-Type: ").append(type).append(charset).append("\r\n");
        if (length >= 0) h.append("Content-Length: ").append(length).append("\r\n");
        for (Map.Entry<String, String> item : headers(type).entrySet())
            h.append(item.getKey()).append(": ").append(item.getValue()).append("\r\n");
        out.write(h.append("\r\n").toString().getBytes(StandardCharsets.US_ASCII));
    }

    private static void json(OutputStream out, int status, String payload) throws IOException {
        byte[] body = payload.getBytes(StandardCharsets.UTF_8);
        send(out, status, "application/json", body.length);
        out.write(body);
    }

    private static void reject(OutputStream out, int status) throws IOException {
        json(out, status, "{\"ok\":false,\"code\":\"BAD_REQUEST\",\"error\":\"请求无效，请返回房间重试\"}");
    }

    private void serve(Socket client, ServerSocket server) {
        try (Socket socket = client) {
            socket.setSoTimeout(5000);
            socket.setTcpNoDelay(true);
            BufferedInputStream in = new BufferedInputStream(socket.getInputStream());
            OutputStream out = socket.getOutputStream();
            String[] lines = head(in).split("\r\n");
            if (lines.length < 2 || lines.length > 70) { reject(out, 400); return; }
            String[] request = lines[0].split(" ", 3);
            if (request.length != 3 || !("HTTP/1.1".equals(request[2]) || "HTTP/1.0".equals(request[2]))) {
                reject(out, 400); return;
            }
            Map<String,String> h = new HashMap<>();
            for (int i=1; i<lines.length; i++) {
                int colon = lines[i].indexOf(':');
                if (colon <= 0) { reject(out, 400); return; }
                String key = lines[i].substring(0, colon).trim().toLowerCase(Locale.ROOT);
                if (h.put(key, lines[i].substring(colon + 1).trim()) != null) { reject(out, 400); return; }
            }
            String authority = socket.getLocalAddress().getHostAddress() + ":" + socket.getLocalPort();
            if (!authority.equals(h.get("host")) || h.containsKey("transfer-encoding") || server.isClosed()) {
                reject(out, 403); return;
            }
            if ("POST".equals(request[0]) && "/api".equals(request[1])) {
                String origin = h.get("origin"), site = h.get("sec-fetch-site");
                if ((origin != null && !("http://" + authority).equals(origin)) ||
                    (site != null && !site.equals("same-origin") && !site.equals("none"))) {
                    reject(out, 403); return;
                }
                String type = h.getOrDefault("content-type", "").split(";", 2)[0].trim();
                String size = h.getOrDefault("content-length", "0");
                if (!"application/json".equalsIgnoreCase(type) || !size.matches("[0-9]{1,6}") ||
                    h.containsKey("content-encoding")) {
                    reject(out, 400); return;
                }
                int n = Integer.parseInt(size);
                if (n <= 0 || n > MAX_BODY) { reject(out, 413); return; }
                byte[] body = new byte[n];
                new DataInputStream(in).readFully(body);
                if (server.isClosed()) { reject(out, 403); return; }
                JSONObject result;
                try {
                    JSONObject message = new JSONObject(new String(body, StandardCharsets.UTF_8));
                    result = backend.guest(message);
                } catch (org.json.JSONException malformed) {
                    reject(out, 400); return;
                } catch (Exception e) {
                    json(out, 503, "{\"ok\":false,\"code\":\"UNAVAILABLE\",\"error\":\"房主暂时无法响应，请稍后再试\"}");
                    return;
                }
                json(out, 200, result.toString());
                return;
            }
            if (!"GET".equals(request[0]) && !"HEAD".equals(request[0])) { reject(out, 405); return; }
            String path = path(request[1]);
            try (InputStream data = path == null ? null : backend.asset(path)) {
                if (data == null) { reject(out, 404); return; }
                // No Content-Length for assets; HTTP/1.1 connection close delimits them.
                send(out, 200, mime(path), -1);
                if ("GET".equals(request[0])) {
                    byte[] buf = new byte[32768];
                    for (int n; (n = data.read(buf)) != -1; ) out.write(buf, 0, n);
                }
            }
        } catch (IOException | RuntimeException ignored) {
            // An abandoned mobile navigation should not close the room.
        }
    }

    private static void quietly(Closeable target) {
        try { if (target != null) target.close(); } catch (IOException ignored) {}
    }

    @Override public synchronized void close() {
        stopped = true;
        closeLan();
        workers.shutdownNow();
    }
}
