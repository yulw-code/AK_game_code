package cn.frontier.localtable;

import org.json.JSONObject;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/** Wire format for our private WebMessagePort. This endpoint is never
 * registered with the HTTP server, even when a LAN room is open. */
final class LocalApi {
    static final String SCRIPT = "__frontier-local.js";
    static final String PREFIX = "frontier-private:";
    interface Backend { JSONObject local(JSONObject request) throws Exception; }
    private final Backend backend;

    LocalApi(Backend backend) { this.backend = backend; }

    static byte[] page(String html, String key) throws IOException {
        int first = html.indexOf("<script");
        if (first < 0 || !key.matches("[a-f0-9]{32}")) throw new IOException("Missing app bootstrap");
        String script = "<script src=\"/" + SCRIPT + "\" data-key=\"" + key + "\"></script>\n";
        return (html.substring(0, first) + script + html.substring(first)).getBytes(StandardCharsets.UTF_8);
    }

    static boolean isClientAction(String op) {
        return "lanRequest".equals(op) || "checkUpdate".equals(op) ||
            "openUpdate".equals(op) || "hasRecovery".equals(op);
    }

    static final class Call {
        private final String prefix;
        private final JSONObject body;
        Call(String prefix, JSONObject body) { this.prefix = prefix; this.body = body; }
        String op() { return body == null ? "" : body.optString("op"); }
    }

    static Call parse(String data) {
        if (data == null) return null;
        int pos = data.indexOf('\n');
        if (pos < 1 || pos > 10 || !data.substring(0, pos).matches("[1-9][0-9]{0,9}")) return null;
        String prefix = data.substring(0, pos + 1);
        Call invalid = new Call(prefix, null);
        if (data.length() - pos - 1 > TableServer.MAX_BODY) return invalid;
        String json = data.substring(pos + 1);
        if (!json.startsWith("{") || json.getBytes(StandardCharsets.UTF_8).length > TableServer.MAX_BODY)
            return invalid;
        JSONObject body;
        try { body = new JSONObject(json); }
        catch (org.json.JSONException malformed) { return invalid; }
        return new Call(prefix, body);
    }

    String reply(String data) { return respond(parse(data)); }

    String respond(Call call) {
        if (call == null) return null;
        String prefix = call.prefix;
        if (call.body == null)
            return prefix + "{\"ok\":false,\"code\":\"BAD_REQUEST\",\"error\":\"本机请求无效\"}";
        try { return prefix + backend.local(call.body).toString(); }
        catch (Exception unavailable) {
            return prefix + "{\"ok\":false,\"code\":\"UNAVAILABLE\",\"error\":\"本机房间暂时无法响应\"}";
        }
    }
}
