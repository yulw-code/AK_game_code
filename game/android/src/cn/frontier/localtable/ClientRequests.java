package cn.frontier.localtable;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Only accessible from the signed home document. LAN play never navigates
 * away from it, so game assets and profile storage always belong to this APK. */
final class ClientRequests {
    private static final String REPOSITORY = "yulw-code/Arknights-BoardGame";
    private static final String CHECK = "https://api.github.com/repos/" + REPOSITORY + "/releases/latest";
    static final String DOWNLOAD = "https://github.com/" + REPOSITORY + "/releases/latest";
    static final String VERSION = "[0-9]{1,6}\\.[0-9]{1,6}\\.[0-9]{1,6}";

    static URL endpoint(String location) throws Exception {
        // No DNS names, credentials, query strings, fragments, alternate paths
        // or non-canonical IP spellings. Only the fixed guest endpoint is reachable.
        URI input = new URI(location);
        String host = input.getHost();
        int port = input.getPort();
        if (!Lan.privateLiteral(host) || port < 1 || port > 65535 ||
                !location.equals("http://" + host + ":" + port + "/"))
            throw new IOException("Invalid LAN room");
        return new URL(location + "api");
    }

    static JSONObject guest(JSONObject wrapper, String release) throws Exception {
        JSONObject body = wrapper.optJSONObject("body");
        URL target;
        try { target = endpoint(wrapper.getString("url")); }
        catch (Exception invalid) { return Room.error("ADDRESS", "请检查房主的局域网地址和端口。"); }
        if (body == null || !release.equals(body.opt("release")))
            return Room.error("VERSION", "请使用与房主相同的版本。");
        try {
            JSONObject reply = exchange(target, body);
            if (!(reply.opt("ok") instanceof Boolean) || reply.optBoolean("local"))
                throw new IOException("Invalid guest response");
            if (reply.getBoolean("ok") && !release.equals(reply.opt("release"))) {
                JSONObject mismatch = Room.error("VERSION", "请使用与房主相同的版本。");
                String other = reply.optString("release");
                if (other.matches(VERSION)) mismatch.put("release", other);
                return mismatch;
            }
            return reply;
        } catch (Exception unavailable) {
            return Room.error("NETWORK", "无法连接房主，请检查房间地址和局域网连接。");
        }
    }

    static JSONObject checkUpdate() throws Exception {
        try { return releaseInfo(exchange(new URL(CHECK), null)); }
        catch (Exception unavailable) { return Room.error("NETWORK", "暂时无法检查更新，请稍后再试。"); }
    }

    // Neither the download URL nor an executable action comes from metadata.
    static JSONObject releaseInfo(JSONObject entry) throws Exception {
        String tag = entry.optString("tag_name");
        if (entry.getBoolean("prerelease") || entry.getBoolean("draft") || !tag.matches("v" + VERSION))
            throw new IOException("Expected a stable release");
        String notes = entry.opt("body") instanceof String ? entry.getString("body") : "";
        return new JSONObject().put("ok", true).put("version", tag.substring(1))
            .put("notes", notes.substring(0, Math.min(2048, notes.length())));
    }

    // The caller fixes the destination and supplies either a guest command
    // (direct connection on the LAN) or no body (public GitHub metadata).
    static JSONObject exchange(URL url, JSONObject command) throws Exception {
        boolean lan = command != null;
        HttpURLConnection connection = (HttpURLConnection)(lan ? url.openConnection(Proxy.NO_PROXY) : url.openConnection());
        long deadline = System.nanoTime() + 6_000_000_000L;
        try {
            connection.setConnectTimeout(lan ? 2000 : 2500);
            connection.setReadTimeout(lan ? 3800 : 3200);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setRequestProperty("User-Agent", "Arknights-BoardGame-Android");
            connection.setRequestProperty("Accept", lan ? "application/json" : "application/vnd.github+json");
            connection.setRequestProperty("Accept-Encoding", "identity");
            if (lan) {
                byte[] payload = command.toString().getBytes(StandardCharsets.UTF_8);
                if (payload.length > TableServer.MAX_BODY) throw new IOException("Guest request too large");
                connection.setRequestMethod("POST");
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(payload.length);
                try (OutputStream out = connection.getOutputStream()) { out.write(payload); }
            }
            int status = connection.getResponseCode();
            if (status != 200) throw new IOException("Unexpected response");
            String type = connection.getContentType();
            if (type == null || !"application/json".equalsIgnoreCase(type.split(";", 2)[0].trim()))
                throw new IOException("Expected JSON");
            int limit = lan ? 1024 * 1024 : 256 * 1024;
            if (connection.getContentLengthLong() > limit) throw new IOException("Response too large");
            try (InputStream in = connection.getInputStream()) {
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                for (int n; (n = in.read(buf)) != -1;) {
                    if (bytes.size() + n > limit || System.nanoTime() > deadline)
                        throw new IOException("Response limit exceeded");
                    bytes.write(buf, 0, n);
                }
                return new JSONObject(bytes.toString("UTF-8"));
            }
        } finally {
            connection.disconnect();
        }
    }
}
