using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Map = System.Collections.Generic.Dictionary<string, object>;

namespace FrontierTable
{
    internal sealed partial class OfflineWindow : Form
    {
        internal const string GameTitle = "游城拓荒 · 铸基者 ｜ 本地试玩";
        private const string Host = "frontier.invalid";
        private const string Index = "https://" + Host + "/index.html";
        private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 8388608 };
        private readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill };
        private readonly Label status = new Label { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter };
        private readonly Timer pulse = new Timer { Interval = 250 };
        private readonly string data;
        private readonly DesktopPipe rooms;
        private CoreWebView2 core;
        private FormWindowState priorState;
        private Rectangle priorBounds;
        private bool closing, loaded, fullscreen;
        private readonly bool testing;
        private DateTime deadline;
        private string pendingImport;

        internal OfflineWindow(System.Threading.EventWaitHandle wake, string isolatedData = null)
        {
            Text = GameTitle;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            BackColor = Color.FromArgb(41, 35, 32);
            ForeColor = Color.FromArgb(255, 232, 183);
            StartPosition = FormStartPosition.CenterScreen;
            var screen = Screen.PrimaryScreen.WorkingArea;
            MinimumSize = new Size(Math.Min(screen.Width, 800), Math.Min(screen.Height, 520));
            using (Graphics graphics = CreateGraphics())
            {
                double scale = graphics.DpiX / 96.0;
                Size = new Size((int)Math.Min(screen.Width * .92, 1366 * scale),
                    (int)Math.Min(screen.Height * .92, 820 * scale));
            }
            testing = isolatedData != null;
            data = isolatedData ?? SelectData();
            rooms = new DesktopPipe(Path.Combine(data, "host"), Path.Combine(data, "host-fallback"), isolatedData != null);
            status.Font = new Font("Microsoft YaHei UI", 15);
            status.Text = "正在打开本地牌桌…";
            view.DefaultBackgroundColor = BackColor;
            view.AllowExternalDrop = false;
            Controls.Add(view);
            Controls.Add(status);
            status.BringToFront();
            Shown += StartGame;
            pulse.Tick += delegate
            {
                if (wake.WaitOne(0))
                {
                    if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
                    Show();
                    Activate();
                    view.Focus();
                }
                if (!loaded && DateTime.UtcNow >= deadline)
                    Explain("本地界面启动较慢，请检查 WebView2 运行时，或关闭窗口后重新打开。");
            };
        }

        // A release is portable. Never silently switch away from existing
        // progress if its directory is temporarily inaccessible.
        private static string SelectData()
        {
            string fallback = Path.Combine(Program.Data, "desktop");
            if (Directory.Exists(Program.Portable)) return Program.Portable;
            if (Directory.Exists(fallback)) return fallback;
            try { return Directory.CreateDirectory(Program.Portable).FullName; }
            catch (UnauthorizedAccessException) { }
            catch (IOException) { }
            return Directory.CreateDirectory(fallback).FullName;
        }

        private void Explain(string message)
        {
            if (closing) return;
            loaded = true;
            status.Text = message;
            status.Show();
            status.BringToFront();
        }

        private async void StartGame(object sender, EventArgs args)
        {
            deadline = DateTime.UtcNow.AddSeconds(18);
            pulse.Start();
            try
            {
                string root = Path.Combine(Program.Runtime, "game");
                if (!File.Exists(Path.Combine(root, "index.html")))
                    throw new FileNotFoundException("请完整解压游戏，保留旁边的 runtime 文件夹。");
                var options = new CoreWebView2EnvironmentOptions(
                    "--disable-background-networking --disable-sync --disable-component-update --no-first-run");
                var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(data, "WebView"), options);
                if (closing) return;
                await view.EnsureCoreWebView2Async(env);
                if (closing) return;
                core = view.CoreWebView2;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.Settings.AreHostObjectsAllowed = false;
                core.Settings.IsZoomControlEnabled = false;
                core.Settings.IsSwipeNavigationEnabled = false;
                core.SetVirtualHostNameToFolderMapping(Host, root, CoreWebView2HostResourceAccessKind.Deny);
                core.WebMessageReceived += Receive;
                core.NewWindowRequested += (s, e) => e.Handled = true;
                core.DownloadStarting += (s, e) => e.Cancel = true;
                core.PermissionRequested += (s, e) => e.State = CoreWebView2PermissionState.Deny;
                core.ContainsFullScreenElementChanged += (s, e) => FullScreen(core.ContainsFullScreenElement);
                core.NavigationStarting += (s, e) =>
                {
                    if (!IsGame(e.Uri)) e.Cancel = true;
                };
                core.NavigationCompleted += Finished;
                core.ProcessFailed += (s, e) =>
                {
                    if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                        e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
                        Explain("游戏界面已停止响应。请关闭窗口，重新打开游戏并继续存档。");
                };
                await PrepareImport();
                if (!closing) core.Navigate(Index);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                Explain("本机缺少 Microsoft Edge WebView2 运行时。请安装后重新打开游戏。");
            }
            catch (Exception ex) { Explain("无法加载本地游戏。\r\n" + ex.Message); }
        }

        internal static bool IsGame(string address)
        {
            return String.Equals(address, Index, StringComparison.Ordinal);
        }

        internal static bool IsLan(string address)
        {
            Uri u;
            IPAddress ip;
            if (!Uri.TryCreate(address, UriKind.Absolute, out u) || u.Scheme != "http" ||
                u.Port < 1 || u.AbsolutePath != "/" || u.UserInfo != "" || u.Query != "" ||
                (u.Fragment != "" && !u.Fragment.StartsWith("#profile=", StringComparison.Ordinal)) ||
                u.HostNameType != UriHostNameType.IPv4 || !IPAddress.TryParse(u.Host, out ip)) return false;
            byte[] b = ip.GetAddressBytes();
            return b[0] == 10 || (b[0] == 172 && b[1] >= 16 && b[1] <= 31) ||
                (b[0] == 192 && b[1] == 168) || (b[0] == 169 && b[1] == 254);
        }

        // A one-time, opt-in data file, never part of the distribution. It
        // carries only the game's existing strings. Existing slots always win.
        private async Task PrepareImport()
        {
            string path = Path.Combine(data, "legacy-import.json");
            if (!File.Exists(path)) return;
            var file = new FileInfo(path);
            if (file.Length > 4194304 || (file.Attributes & FileAttributes.ReparsePoint) != 0) return;
            var record = json.Deserialize<Dictionary<string, string>>(File.ReadAllText(path, Encoding.UTF8));
            var selected = new Dictionary<string, string>();
            foreach (var key in new[] { "profile", "prefs", "size", "levels", "solo.0", "solo.1", "solo.2" })
            {
                string item;
                if (record.TryGetValue("nomad.v1." + key, out item) && item != null)
                    selected.Add("nomad.v1." + key, item);
            }
            if (selected.Count == 0) return;
            string payload = Convert.ToBase64String(Encoding.UTF8.GetBytes(json.Serialize(selected)));
            pendingImport = await core.AddScriptToExecuteOnDocumentCreatedAsync(
                "(()=>{if(location.href!=='" + Index + "'||top!==self)return;" +
                "const tag='nomad.v1.migrated';if(localStorage.getItem(tag))return;" +
                "const pairs=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob('" + payload + "'),c=>c.charCodeAt(0))));" +
                "for(const [k,v] of Object.entries(pairs))if(localStorage.getItem(k)===null)localStorage.setItem(k,v);" +
                "localStorage.setItem(tag,'1');})();");
        }

        private async void Finished(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (closing || e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
            if (!e.IsSuccess)
            {
                if (!IsGame(core.Source))
                {
                    MessageBox.Show(this, "未能连接到房主，请确认地址和开放状态。", Program.Title);
                    core.Navigate(Index);
                }
                else Explain("无法读取本地牌桌。请检查 runtime 文件夹是否完整。");
                return;
            }
            try
            {
                if (IsGame(core.Source))
                {
                    if (pendingImport != null)
                    {
                        core.RemoveScriptToExecuteOnDocumentCreated(pendingImport);
                        pendingImport = null;
                        string applied = await core.ExecuteScriptAsync("localStorage.getItem('nomad.v1.migrated')==='1'");
                        if (closing) return;
                        if (applied == "true")
                        {
                            string path = Path.Combine(data, "legacy-import.json");
                            try { File.Move(path, path + ".done"); }
                            catch (IOException) { }
                            catch (UnauthorizedAccessException) { }
                        }
                    }
                    string ready = await core.ExecuteScriptAsync("!!document.querySelector('#root [data-do]')");
                    if (closing) return;
                    if (ready != "true") { Explain("游戏界面未能启动。请保留全部文件并重新解压游戏。"); return; }
                }
                loaded = true;
                status.Hide();
                view.Focus();
            }
            catch (Exception ex) { Explain("本地游戏加载失败。\r\n" + ex.Message); }
        }

        // Only the packaged UI can use these operations. A guest exchanges
        // JSON with the room; it never runs the host's scripts inside WebView2.
        private const string Project = "yulw-code/Arknights-BoardGame";
        internal static Map FetchJson(string url, string post)
        {
            var request = (HttpWebRequest)WebRequest.Create(url);
            request.AllowAutoRedirect = false;
            request.Timeout = request.ReadWriteTimeout = 6000;
            request.Accept = "application/json";
            request.UserAgent = "Arknights-BoardGame/0.1.6";
            if (post != null)
            {
                request.Proxy = null;
                request.Method = "POST";
                request.ContentType = "application/json";
                request.Headers["Origin"] = request.RequestUri.GetLeftPart(UriPartial.Authority);
                request.ServicePoint.Expect100Continue = false;
                byte[] bytes = Encoding.UTF8.GetBytes(post);
                request.ContentLength = bytes.Length;
                using (var output = request.GetRequestStream()) output.Write(bytes, 0, bytes.Length);
            }
            HttpWebResponse response;
            try { response = (HttpWebResponse)request.GetResponse(); }
            catch (WebException ex)
            {
                response = ex.Response as HttpWebResponse;
                if (response == null) throw;
            }
            using (response)
            {
                int statusCode = (int)response.StatusCode;
                if ((statusCode != 200 && (post == null || statusCode < 400)) ||
                    !response.ContentType.StartsWith("application/json", StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException();
                int max = post == null ? 524288 : 4194304;
                using (var input = response.GetResponseStream())
                using (var received = new MemoryStream())
                {
                    byte[] buffer = new byte[8192];
                    int read;
                    while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        if (received.Length + read > max) throw new InvalidDataException();
                        received.Write(buffer, 0, read);
                    }
                    return new JavaScriptSerializer { MaxJsonLength = max }.Deserialize<Map>(
                        Encoding.UTF8.GetString(received.ToArray()));
                }
            }
        }

        private async Task<object> Device(string op, Map body)
        {
            try
            {
                if (op == "hasRecovery")
                {
                    foreach (string folder in new[] { "host", "host-fallback" })
                        foreach (string name in new[] { "room.json", "room.previous.json" })
                            if (File.Exists(Path.Combine(data, folder, name)))
                                return new { ok = true, available = true };
                    return new { ok = true, available = false };
                }
                if (op == "openUpdate")
                {
                    if (testing) return new { ok = false };
                    System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(
                        "https://github.com/" + Project + "/releases/latest") { UseShellExecute = true });
                    return new { ok = true };
                }
                if (op == "checkUpdate")
                {
                    if (testing) return new { ok = false };
                    var release = await Task.Run(() => FetchJson(
                        "https://api.github.com/repos/" + Project + "/releases/latest", null));
                    string version = (string)release["tag_name"];
                    if (!false.Equals(release["draft"]) || !false.Equals(release["prerelease"]) ||
                        !System.Text.RegularExpressions.Regex.IsMatch(version, @"^v[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}$"))
                        throw new InvalidDataException();
                    string notes = (string)release["body"] ?? "";
                    return new { ok = true, version = version.TrimStart('v'),
                        notes = notes.Substring(0, Math.Min(1200, notes.Length)) };
                }
                string address = body["url"] as string;
                Map payload = body["body"] as Map;
                if (op != "lanRequest" || !IsLan(address) || payload == null)
                    throw new InvalidDataException();
                var uri = new Uri(address);
                if (address != "http://" + uri.Host + ":" + uri.Port + "/") throw new InvalidDataException();
                if ((string)payload["release"] != "0.1.6") return new { ok = false, code = "VERSION" };
                string target = address + "api";
                string message = json.Serialize(payload);
                var result = await Task.Run(() => FetchJson(target, message));
                if (result == null || !result.ContainsKey("ok") || !(result["ok"] is bool) ||
                    (result.ContainsKey("local") && !false.Equals(result["local"]))) throw new InvalidDataException();
                return result;
            }
            catch (Exception)
            {
                return new { ok = false, code = "NET", error = op == "lanRequest" ?
                    "未能连接房主，请确认地址与房间开放状态。" : "暂时无法访问版本信息。" };
            }
        }

        private async void Receive(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (closing || !IsGame(e.Source) || !IsGame(core.Source)) return;
            int id = 0;
            try
            {
                string raw = e.WebMessageAsJson;
                if (raw.Length > 65536) return;
                var msg = json.Deserialize<Map>(raw);
                object command;
                if (msg.TryGetValue("command", out command))
                {
                    if ((string)command == "close") BeginInvoke((Action)Close);
                    else if ((string)command == "idle") await rooms.Idle();
                    return;
                }
                if (!(msg["id"] is int) || !(msg["body"] is Map)) return;
                id = (int)msg["id"];
                if (id <= 0) return;
                var body = (Map)msg["body"];
                string op = body["op"] as string;
                string response;
                if (op == "checkUpdate" || op == "openUpdate" || op == "lanRequest" || op == "hasRecovery")
                {
                    var result = await Device(op, body);
                    response = json.Serialize(new { id, result });
                }
                else response = await rooms.Exchange(json.Serialize(new { id, body }));

                if (!closing && IsGame(core.Source)) core.PostWebMessageAsJson(response);
            }
            catch (Exception)
            {
                if (!closing && id > 0 && IsGame(core.Source))
                    core.PostWebMessageAsJson(json.Serialize(new { id, result = new {
                        ok = false, code = "HOST", error = "联机模块不可用，请检查游戏文件和存档目录。"
                    }}));
            }
        }

        private void FullScreen(bool enable)
        {
            if (closing || fullscreen == enable) return;
            fullscreen = enable;
            if (enable)
            {
                priorState = WindowState;
                priorBounds = priorState == FormWindowState.Normal ? Bounds : RestoreBounds;
                var screen = Screen.FromControl(this);
                WindowState = FormWindowState.Normal;
                FormBorderStyle = FormBorderStyle.None;
                Bounds = screen.Bounds;
            }
            else
            {
                FormBorderStyle = FormBorderStyle.Sizable;
                Bounds = priorBounds;
                WindowState = priorState;
            }
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            closing = true;
            pulse.Dispose();
            view.Dispose();
            rooms.Dispose();
            base.OnFormClosed(e);
        }
    }
}
