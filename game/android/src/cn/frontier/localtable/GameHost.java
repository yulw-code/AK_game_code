package cn.frontier.localtable;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.wifi.WifiManager;
import android.os.Handler;
import android.os.Looper;
import android.util.AtomicFile;
import android.webkit.WebView;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;

/** A single owner for the Android room. Java owns I/O and entropy, while a
 * network-disabled, private WebView owns the exact same synchronous rules
 * and seat projection as the desktop server. No JavascriptInterface exists. */
final class GameHost implements TableServer.Backend, Room.Platform, Closeable {
    interface Started { void done(int originPort, String message); }

    private final Context app;
    private final WebView engine;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Set<String> assets = new HashSet<>();
    private final Room room = new Room(this);
    final String sessionKey = room.randomToken();
    final LocalApi api = new LocalApi(this::local);
    private final Runnable openUpdate;
    private final String release;
    private final SharedPreferences preferences;
    private final int originPort;
    private final TableServer http;
    private byte[] localPage;
    private final Lan discovery = new Lan();
    private final AtomicFile save;
    private final ExecutorService boot = Executors.newSingleThreadExecutor();
    private volatile boolean closed;
    private WifiManager.MulticastLock wifi;
    private int users;
    private boolean advertising;

    GameHost(Context context, WebView engine, Runnable openUpdate) {
        this.app = context.getApplicationContext();
        this.engine = engine;
        this.openUpdate = openUpdate;
        try {
            release = app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionName;
        } catch (android.content.pm.PackageManager.NameNotFoundException e) {
            throw new IllegalStateException(e);
        }
        // Web storage is keyed by origin. Keep the v0.1.0 origin, including
        // an old fallback port, as a name only. It is never bound or probed.
        preferences = app.getSharedPreferences("local-client", Context.MODE_PRIVATE);
        originPort = savedPort("port", Lan.PORT);
        http = new TableServer(this, savedPort("lanPort", originPort));
        save = new AtomicFile(new File(app.getNoBackupFilesDir(), "room-v1.json"));
    }

    private int savedPort(String key, int fallback) {
        int value = preferences.getInt(key, fallback);
        return value > 0 && value != 80 && value <= 65535 ? value : fallback;
    }

    private String source(String path) throws Exception {
        try (InputStream input = app.getAssets().open(path)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            for (int n; (n = input.read(buf)) != -1; ) out.write(buf, 0, n);
            return out.toString("UTF-8");
        }
    }

    @Override public InputStream asset(String path) throws IOException {
        return path != null && assets.contains(path) ? app.getAssets().open("web/" + path) : null;
    }

    InputStream localAsset(String path) throws IOException {
        if ("index.html".equals(path)) return new ByteArrayInputStream(localPage);
        if (LocalApi.SCRIPT.equals(path)) return app.getAssets().open("private/local-api.js");
        return asset(path);
    }

    void start(Started callback) {
        boot.execute(() -> {
            try {
                JSONArray index = new JSONArray(source("web-files.json"));
                for (int i = 0; i < index.length(); i++) assets.add(index.getString(i));
                localPage = LocalApi.page(source("web/index.html"), sessionKey);
                StringBuilder js = new StringBuilder();
                for (String path : new String[]{"web/core/data.js","web/core/companies.js","web/core/operators.js",
                        "web/core/enterprise-cards.js","web/core/infected.js","web/core/engine.js","private/session.js","private/engine.js"}) {
                    js.append(source(path)).append("\n;\n");
                }
                JSONObject saved = null;
                byte[] bytes = null;
                boolean corrupt = false;
                try {
                    bytes = save.readFully();
                    saved = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
                } catch (FileNotFoundException none) {
                    // First launch.
                } catch (org.json.JSONException malformed) {
                    corrupt = true;
                }
                JSONObject result = room.init(js.toString(), saved);
                String warning = null;
                if (bytes != null && (corrupt || result.optBoolean("invalidSave"))) {
                    File backup = new File(app.getNoBackupFilesDir(), "unreadable-" + System.currentTimeMillis() + ".json");
                    try (FileOutputStream out = new FileOutputStream(backup)) { out.write(bytes); out.getFD().sync(); }
                    warning = "旧存档格式无法读取，已在应用内保留备份";
                }
                if (closed) return;
                String message = warning;
                ui.post(() -> { if (!closed) callback.done(originPort, message); });
            } catch (Exception failed) {
                ui.post(() -> { if (!closed) callback.done(0, "本地房间启动失败。请更新 Android 系统 WebView 并重试。"); });
            } finally {
                boot.shutdown();
            }
        });
    }

    @Override public JSONObject evaluate(String code) throws Exception {
        if (closed) throw new IOException("Closed");
        AtomicReference<String> result = new AtomicReference<>();
        CountDownLatch ready = new CountDownLatch(1);
        ui.post(() -> {
            if (closed) { ready.countDown(); return; }
            try {
                engine.evaluateJavascript(code, raw -> {
                    result.set(raw);
                    ready.countDown();
                });
            } catch (RuntimeException gone) { ready.countDown(); }
        });
        if (!ready.await(25, TimeUnit.SECONDS) || result.get() == null || "null".equals(result.get())) {
            throw new IOException("Engine did not return a response");
        }
        return new JSONObject(result.get());
    }

    @Override public void writeSave(JSONObject data) throws IOException {
        if (data == null) {
            // AtomicFile deletes the backup too. Otherwise the next cold
            // launch could resurrect a disbanded table from its .bak file.
            save.delete();
            File path = save.getBaseFile();
            if (path.exists() || new File(path + ".bak").exists() || new File(path + ".new").exists())
                throw new IOException("Cannot remove room checkpoint");
            return;
        }
        FileOutputStream out = save.startWrite();
        try {
            out.write(data.toString().getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
            save.finishWrite(out);
        } catch (IOException | RuntimeException e) {
            save.failWrite(out);
            throw e;
        }
    }

    private synchronized void receiveBroadcasts(boolean start) {
        if (start && closed) return;
        if (start && ++users > 1) return;
        if (!start && (users == 0 || --users > 0)) return;
        try {
            if (start) {
                WifiManager manager = (WifiManager)app.getSystemService(Context.WIFI_SERVICE);
                if (manager != null) {
                    wifi = manager.createMulticastLock("frontier:localtable");
                    wifi.setReferenceCounted(false);
                    wifi.acquire();
                }
            } else if (wifi != null && wifi.isHeld()) {
                wifi.release();
            }
        } catch (RuntimeException unavailable) {
            // UDP reception is best effort. Joining by local address still works.
        }
    }

    @Override public JSONObject guest(JSONObject request) throws Exception {
        if (closed) throw new IOException("Closed");
        String op = request.optString("op");
        if ("discover".equals(op) || LocalApi.isClientAction(op))
            return Room.error("FORBIDDEN", "请在自己的设备上执行此操作。");
        return room.handle(request, false);
    }

    private JSONObject local(JSONObject request) throws Exception {
        if (closed) throw new IOException("Closed");
        String op = request.optString("op");
        if ("lanRequest".equals(op)) return ClientRequests.guest(request, release);
        if ("checkUpdate".equals(op)) return ClientRequests.checkUpdate();
        if ("openUpdate".equals(op)) {
            // FrontierActivity dispatches only this operation on the UI thread.
            try { openUpdate.run(); }
            catch (RuntimeException e) { return Room.error("UNAVAILABLE", "无法打开更新页面，请检查浏览器。"); }
            return new JSONObject().put("ok", true);
        }
        if ("hasRecovery".equals(op)) {
            JSONObject hello = room.handle(new JSONObject().put("op", "hello"), true);
            if (!hello.optBoolean("ok")) return hello;
            return new JSONObject().put("ok", true)
                .put("available", hello.isNull("room") && !hello.isNull("save"));
        }
        if ("discover".equals(op)) {
            receiveBroadcasts(true);
            try { return Lan.discover(); }
            catch (Exception unavailable) { return Room.error("NETWORK", "未能搜索房间，请手填局域网地址"); }
            finally { receiveBroadcasts(false); }
        }
        return room.handle(request, true);
    }

    @Override public List<String> links() { return http.links(); }

    @Override public boolean listen() {
        if (!http.openLan(Lan.addresses().keySet())) return false;
        // Keep guest reconnect URLs stable even if the default LAN port was
        // occupied. This separate preference never changes the solo origin.
        if (savedPort("lanPort", originPort) != http.port())
            preferences.edit().putInt("lanPort", http.port()).apply();
        return true;
    }

    @Override public synchronized void publish(JSONObject summary) {
        if (closed) return;
        if (summary == null || !"lobby".equals(summary.optString("phase")) || http.links().isEmpty()) {
            stopDiscovery();
            return;
        }
        if (!advertising) {
            receiveBroadcasts(true);
            advertising = true;
        }
        discovery.publish(summary, http.port());
    }

    private void stopDiscovery() {
        discovery.close();
        if (advertising) {
            advertising = false;
            receiveBroadcasts(false);
        }
    }

    @Override public synchronized void stopListening() {
        stopDiscovery();
        http.closeLan();
    }

    @Override public synchronized void close() {
        closed = true;
        boot.shutdownNow();
        http.close();
        discovery.close();
        users = 1;
        receiveBroadcasts(false);
    }
}
