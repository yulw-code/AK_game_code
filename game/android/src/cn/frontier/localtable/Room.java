package cn.frontier.localtable;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.List;

/** Serializes the private JS runtime with network and disk changes. The Java
 * adapter and the actual JavaScript can also run together in a JVM test. */
final class Room {
    interface Platform {
        JSONObject evaluate(String code) throws Exception;
        List<String> links();
        boolean listen();
        void stopListening();
        // null ends public discovery while keeping existing seats connected.
        void publish(JSONObject summary);
        // null explicitly discards the temporary checkpoint after a final
        // score or disband. Missing/malformed engine output must never clear it.
        void writeSave(JSONObject data) throws IOException;
    }

    private final Platform platform;
    private final SecureRandom rng = new SecureRandom();
    private static final int INPUT_CHARS = 48 * 1024;
    private static final int MAX_RESPONSE_CHARS = 8 * 1024 * 1024;
    private boolean hosting;
    private long nextInterfaceCheck;
    private long serial;

    Room(Platform platform) { this.platform = platform; }

    String randomToken() {
        byte[] bytes = new byte[16];
        rng.nextBytes(bytes);
        char[] digits = "0123456789abcdef".toCharArray(), out = new char[32];
        for (int i = 0; i < bytes.length; i++) {
            out[2*i] = digits[(bytes[i] >> 4) & 15];
            out[2*i+1] = digits[bytes[i] & 15];
        }
        return new String(out);
    }

    // No player text is interpolated into the script. The private engine
    // decodes the base64 alphabet into a JSON object in its own context.
    private JSONObject invoke(String prefix, JSONObject message) throws Exception {
        String payload = Base64.getEncoder().encodeToString(message.toString().getBytes(StandardCharsets.UTF_8));
        // A private disk save can exceed a single WebView message during
        // startup or persistence. Keep both directions bounded.
        JSONObject reply = null;
        for (int at = 0; at < payload.length(); at += INPUT_CHARS) {
            int end = Math.min(payload.length(), at + INPUT_CHARS);
            String piece = payload.substring(at, end);
            String code = (at == 0 ? prefix : "") + "globalThis.frontierSend('" + piece +
                "'," + (at == 0) + "," + (end == payload.length()) + ");";
            reply = platform.evaluate(code);
            if (end < payload.length() && reply.optInt("received") != end)
                throw new IOException("Incomplete engine input");
        }
        if (reply == null) throw new IOException("No engine reply");
        if (!reply.has("part")) return reply;
        StringBuilder output = new StringBuilder();
        while (true) {
            String part = reply.getString("part");
            if (part.isEmpty() || output.length() + part.length() > MAX_RESPONSE_CHARS)
                throw new IOException("Invalid engine reply size");
            output.append(part);
            if (!reply.getBoolean("more")) return new JSONObject(output.toString());
            reply = platform.evaluate("globalThis.frontierRead();");
        }
    }

    synchronized JSONObject init(String prefix, JSONObject saved) throws Exception {
        JSONObject result = invoke(prefix, new JSONObject().put("mode", "init").put("saved", saved));
        if (!result.optBoolean("ready")) throw new IOException("Engine not ready");
        return result;
    }

    static JSONObject error(String code, String message) throws Exception {
        return new JSONObject().put("ok", false).put("code", code).put("error", message);
    }

    synchronized JSONObject handle(JSONObject request, boolean local) throws Exception {
        if (!local && !hosting) return error("CLOSED", "房主尚未开放局域网");
        JSONObject command = new JSONObject().put("mode", "request").put("serial", ++serial)
            .put("request", request).put("local", local).put("links", new JSONArray(platform.links()))
            .put("tokens", new JSONArray().put(randomToken()).put(randomToken()))
            .put("seed", rng.nextInt() & 0xffff_ffffL);
        boolean opening = false, accepted = false;
        try {
            JSONObject result = invoke("", command);
            JSONObject response = result.getJSONObject("response");
            if (!response.optBoolean("ok")) {
                accepted = true; // The session restores its own checkpoint on rejected moves.
                return response;
            }
            if (local) response.put("platform", "android");
            boolean open = result.getBoolean("open");
            // An authenticated table can stay online after its lobby closes.
            // Its existing players keep polling, without invitations or UDP.
            JSONObject summary = open ? result.optJSONObject("advert") : null;
            if (summary != null && !"lobby".equals(summary.optString("phase"))) summary = null;
            opening = open && !hosting;
            long now = System.nanoTime();
            // Only bind after authenticated intent. Refresh changed Wi-Fi
            // addresses even when the game is already underway.
            if (open && (opening || now > nextInterfaceCheck || "lan".equals(request.optString("op")))) {
                nextInterfaceCheck = now + 3_000_000_000L;
                if (!platform.listen() && opening)
                    return error("NETWORK", "局域网暂时不可用，请连接可互访的 Wi-Fi 后重试。");
            }
            if (local) response.put("links", summary == null ? new JSONArray() : new JSONArray(platform.links()));
            if (result.optBoolean("changed")) {
                try {
                    Object snapshot = result.get("save");
                    platform.writeSave(snapshot == JSONObject.NULL ? null : result.getJSONObject("save"));
                }
                catch (IOException | RuntimeException failed) {
                    return error("SAVE", "保存失败。已撤销这一步，请检查可用空间。");
                }
            }
            accepted = true;
            if (open) platform.publish(summary);
            else if (hosting) platform.stopListening();
            hosting = open;
            return response;
        } finally {
            // A failed evaluation may already be in the WebView queue. Only
            // restore *this* call, never an earlier, persisted transaction.
            if (!accepted) {
                if (opening) platform.stopListening();
                invoke("", new JSONObject().put("mode", "rollback").put("serial", serial));
            }
        }
    }
}
