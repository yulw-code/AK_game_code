package cn.frontier.localtable;

import android.app.Activity;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

/** Only our virtual home page receives an origin-bound WebMessagePort.
 * Guests exchange JSON with a remote host, with scripts from the signed APK. */
@SuppressWarnings("deprecation")
public final class FrontierActivity extends Activity {
    private static final int DARK = Color.rgb(31, 34, 31);
    private WebView player, engine;
    private GameHost host;
    private FrameLayout root;
    private TextView splash;
    private String home;
    private volatile int originPort;
    private volatile WebMessagePort ownerChannel;
    private final ExecutorService ownerWorker = new ThreadPoolExecutor(
        1, 1, 0L, TimeUnit.MILLISECONDS, new ArrayBlockingQueue<>(32));
    // Waiting on the network must not stall local play or the owner channel.
    private final ExecutorService networkWorker = new ThreadPoolExecutor(
        2, 2, 0L, TimeUnit.MILLISECONDS, new ArrayBlockingQueue<>(8));
    private boolean starting, recreating;
    private final BackNavigation back = new BackNavigation();

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        window.setStatusBarColor(DARK);
        window.setNavigationBarColor(DARK);
        if (Build.VERSION.SDK_INT >= 30) window.setDecorFitsSystemWindows(false);
        root = new FrameLayout(this);
        root.setBackgroundColor(DARK);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets safe = insets.getInsets(WindowInsets.Type.displayCutout() |
                    WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            }
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        setContentView(root);
        splash = new TextView(this);
        splash.setText("游城拓荒　·　正在准备桌面");
        splash.setTextColor(Color.rgb(255, 218, 144));
        splash.setBackgroundColor(DARK);
        splash.setTextSize(18);
        splash.setGravity(Gravity.CENTER);
        try {
            engine = createView(true);
            player = createView(false);
            root.addView(engine, new FrameLayout.LayoutParams(1, 1));
            root.addView(player, new FrameLayout.LayoutParams(-1, -1));
            root.addView(splash, new FrameLayout.LayoutParams(-1, -1));
            host = new GameHost(this, engine, () -> {
                if (!atHome() || !hasWindowFocus()) throw new IllegalStateException("Not in foreground");
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(ClientRequests.DOWNLOAD))
                    .addCategory(Intent.CATEGORY_BROWSABLE));
            });
            engine.setWebViewClient(new WebViewClient() {
                @Override public void onPageFinished(WebView view, String url) {
                    if (starting || isFinishing() || isDestroyed()) return;
                    starting = true;
                    host.start(FrontierActivity.this::onStarted);
                }
                @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    return true;
                }
                @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    return recoverRenderer();
                }
            });
            player.setWebViewClient(new PlayerClient());
            engine.loadDataWithBaseURL("https://engine.localtable.invalid/",
                "<!doctype html><meta charset=utf-8><title>Local rules</title>",
                "text/html", "UTF-8", null);
        } catch (RuntimeException unavailable) {
            if (splash.getParent() == null) root.addView(splash, new FrameLayout.LayoutParams(-1, -1));
            problem("无法启动游戏。请启用或更新 Android 系统 WebView 后重试。");
        }
        immersive();
    }

    private WebView createView(boolean privateEngine) {
        WebView view = new WebView(this);
        view.setBackgroundColor(DARK);
        WebSettings s = view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(!privateEngine);
        s.setBlockNetworkLoads(privateEngine);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSupportMultipleWindows(false);
        s.setGeolocationEnabled(false);
        s.setCacheMode(privateEngine ? WebSettings.LOAD_NO_CACHE : WebSettings.LOAD_DEFAULT);
        s.setUseWideViewPort(true);
        s.setTextZoom(100);
        s.setBuiltInZoomControls(false);
        if (privateEngine) {
            view.setFocusable(false);
            view.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        }
        return view;
    }

    private void onStarted(int assigned, String warning) {
        if (assigned == 0) { problem(warning); return; }
        originPort = assigned;
        home = "http://127.0.0.1:" + originPort + "/";
        if (warning != null) Toast.makeText(this, warning, Toast.LENGTH_LONG).show();
        CookieManager.getInstance().setAcceptThirdPartyCookies(player, false);
        player.loadUrl(home);
    }

    private void problem(String message) {
        splash.setText(message + "\n\n点击重试");
        splash.setOnClickListener(v -> recreate());
        splash.setVisibility(View.VISIBLE);
    }

    private WebOrigin origin(Uri uri) {
        if (uri == null || uri.getUserInfo() != null) return WebOrigin.BLOCKED;
        return WebOrigin.classify(uri.getScheme(), uri.getHost(), uri.getPort(), uri.getEncodedAuthority(), originPort);
    }

    private boolean atHome() {
        if (isDestroyed() || isFinishing() || recreating) return false;
        String url = player.getUrl();
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        return origin(uri) == WebOrigin.HOME &&
            "index.html".equals(TableServer.path(uri.getEncodedPath()));
    }

    private void disconnectOwner() {
        WebMessagePort previous = ownerChannel;
        ownerChannel = null;
        if (previous != null) try { previous.close(); } catch (RuntimeException ignored) { }
    }

    private void connectOwner() {
        if (ownerChannel != null || !atHome()) return;
        WebMessagePort[] pair = player.createWebMessageChannel();
        final WebMessagePort channel = pair[0];
        ownerChannel = channel;
        channel.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort port, WebMessage message) {
                if (channel != ownerChannel || !atHome() || message == null ||
                    (message.getPorts() != null && message.getPorts().length != 0)) return;
                String data = message.getData();
                if (data == null || data.length() > TableServer.MAX_BODY + 11) return;
                try {
                    LocalApi.Call call = LocalApi.parse(data);
                    if (call == null) return;
                    Runnable task = () -> {
                        if (channel != ownerChannel) return;
                        String reply = host.api.respond(call);
                        if (reply == null) return;
                        runOnUiThread(() -> {
                            if (channel != ownerChannel || !atHome()) return;
                            try { channel.postMessage(new WebMessage(reply)); }
                            catch (RuntimeException gone) { disconnectOwner(); }
                        });
                    };
                    String op = call.op();
                    if ("openUpdate".equals(op)) task.run();
                    else if ("checkUpdate".equals(op) || "lanRequest".equals(op)) networkWorker.execute(task);
                    else ownerWorker.execute(task);
                } catch (RejectedExecutionException busy) { /* Caller times out. */ }
            }
        });
        // A navigation racing with this call cannot receive the port on a
        // different origin. No wildcard target and no JavascriptInterface.
        player.postWebMessage(new WebMessage(LocalApi.PREFIX + host.sessionKey, new WebMessagePort[]{pair[1]}),
            Uri.parse("http://127.0.0.1:" + originPort));
    }

    private class PlayerClient extends WebViewClient {
        private int navigation;

        @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
            navigation++;
            disconnectOwner();
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            return !request.isForMainFrame() ||
                origin(uri).asset(request.getMethod(), uri.getEncodedPath(), true) == null;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            WebOrigin target = origin(uri);
            String raw = uri.getEncodedPath();
            // Local POSTs never escape, even if the bootstrap fails to load.
            if (target.network(request.getMethod(), raw, uri.getQuery(), request.isForMainFrame())) return null;
            String path = target.asset(request.getMethod(), raw, request.isForMainFrame());
            if (path != null) {
                try {
                    InputStream data = target == WebOrigin.HOME ? host.localAsset(path) : host.asset(path);
                    if (data != null) {
                        String mime = TableServer.mime(path);
                        String encoding = mime.startsWith("text/") || mime.equals("application/json") ? "UTF-8" : null;
                        return new WebResourceResponse(mime, encoding, 200, "OK", target.headers(mime), data);
                    }
                } catch (IOException ignored) { }
            }
            return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden",
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }

        @Override public void onPageFinished(WebView view, String url) {
            Uri finished = Uri.parse(url);
            WebOrigin target = origin(finished);
            if (target == WebOrigin.BLOCKED) return;
            int currentNavigation = navigation;
            boolean local = target == WebOrigin.HOME;
            String check = "typeof window.frontierBack==='function'" +
                (local ? " && typeof window.frontierAndroidApi==='function'" : "");
            view.evaluateJavascript(check, ready -> {
                if (isDestroyed() || isFinishing() || currentNavigation != navigation) return;
                // The app discards a public profile fragment on arrival.
                // Compare origins so removing that fragment is still valid.
                String current = view.getUrl();
                if (current == null) return;
                Uri active = Uri.parse(current);
                if (target != origin(active) || !finished.getEncodedAuthority().equals(active.getEncodedAuthority())) return;
                if ("true".equals(ready)) {
                    try {
                        if (local) connectOwner();
                        splash.setVisibility(View.GONE);
                        return;
                    } catch (RuntimeException failed) { disconnectOwner(); }
                }
                problem("游戏界面加载失败。请更新 Android 系统 WebView 后重试。");
            });
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            return recoverRenderer();
        }
    }

    private boolean recoverRenderer() {
        if (!recreating && !isFinishing() && !isDestroyed()) {
            recreating = true;
            disconnectOwner();
            root.post(this::recreate);
        }
        return true;
    }

    private void immersive() {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controller.hide(WindowInsets.Type.systemBars());
                return;
            }
        }
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN |
            View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) immersive();
    }

    @Override public void onConfigurationChanged(Configuration state) {
        super.onConfigurationChanged(state);
        root.requestApplyInsets();
        immersive();
    }

    @Override protected void onPause() {
        back.reset();
        if (player != null) player.onPause();
        // Do not call WebView.pauseTimers(): it pauses every WebView, including
        // the private rules engine, and would block other seats in a LAN game.
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        if (player != null) player.onResume();
    }

    @Override public void onBackPressed() {
        if (player == null || home == null) { super.onBackPressed(); return; }
        player.evaluateJavascript("typeof window.frontierBack==='function' && window.frontierBack()===true", handled -> {
            if (isDestroyed() || isFinishing()) return;
            String url = player.getUrl();
            switch (back.next("true".equals(handled), url != null && url.startsWith(home), SystemClock.elapsedRealtime())) {
                case HANDLED: return;
                case HOME: player.loadUrl(home); return;
                case BACKGROUND: moveTaskToBack(true); return;
                case PROMPT:
                    Toast.makeText(this, "再次返回可将游戏置于后台。联机房主请保持前台。", Toast.LENGTH_SHORT).show();
            }
        });
    }

    @Override public void onDestroy() {
        disconnectOwner();
        ownerWorker.shutdownNow();
        networkWorker.shutdownNow();
        if (host != null) host.close();
        if (root != null) root.removeAllViews();
        if (player != null) player.destroy();
        if (engine != null) engine.destroy();
        super.onDestroy();
    }
}
