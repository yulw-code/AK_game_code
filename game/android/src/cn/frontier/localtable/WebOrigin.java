package cn.frontier.localtable;

import java.util.Map;

/** The UI's two origins and their distinct privileges, independent of Android
 * classes so the production routing rules can be checked offline. */
enum WebOrigin {
    HOME, GUEST, BLOCKED;

    static WebOrigin classify(String scheme, String name, int port, String authority, int homePort) {
        if (!"http".equals(scheme) || name == null || port < 1 || port > 65535 ||
                !(name + ":" + port).equals(authority)) return BLOCKED;
        if ("127.0.0.1".equals(name) && port == homePort) return HOME;
        return Lan.privateLiteral(name) ? GUEST : BLOCKED;
    }

    boolean network(String method, String path, String query, boolean mainFrame) {
        return this == GUEST && !mainFrame && "POST".equals(method) &&
            "/api".equals(path) && query == null;
    }

    String asset(String method, String rawPath, boolean mainFrame) {
        if (this == BLOCKED || !"GET".equals(method)) return null;
        String path = TableServer.path(rawPath);
        if (mainFrame != "index.html".equals(path)) return null;
        if (this != HOME && LocalApi.SCRIPT.equals(path)) return null;
        return path;
    }

    Map<String,String> headers(String mime) {
        Map<String,String> headers = TableServer.headers(mime);
        if (this == HOME) headers.put("Content-Security-Policy", TableServer.CSP
            .replace("connect-src 'self'", "connect-src 'none'"));
        return headers;
    }
}
