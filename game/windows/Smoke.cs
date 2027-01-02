using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Map = System.Collections.Generic.Dictionary<string, object>;

namespace FrontierTable
{
    // Exercises the distributed binaries without opening a window, touching the
    // player's saves, broadcasting discovery packets or binding a real LAN IP.
    internal static class Smoke
    {
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 8388608 };
        private static readonly StringBuilder Report = new StringBuilder();

        private static void Require(bool result, string message)
        {
            if (!result) throw new InvalidOperationException(message);
            Report.AppendLine("PASS  " + message);
        }

        private static HttpWebRequest Request(string url)
        {
            var req = (HttpWebRequest)WebRequest.Create(url);
            req.Proxy = null;
            req.KeepAlive = false;
            req.Timeout = 10000;
            req.ReadWriteTimeout = 10000;
            req.AllowAutoRedirect = false;
            return req;
        }

        private static Map Post(string url, object data, string error = null, string referer = null)
        {
            var req = Request(url + "api");
            req.Method = "POST";
            req.Headers.Add("Origin", url.TrimEnd('/'));
            req.Headers.Add("Sec-Fetch-Site", "same-origin");
            req.ServicePoint.Expect100Continue = false;
            req.KeepAlive = true;
            req.Referer = referer ?? url;
            req.ContentType = "application/json";
            var request = Json.Deserialize<Map>(Json.Serialize(data));
            if (new Uri(url).Host == "127.0.0.2") request["release"] = "0.1.6";
            byte[] bytes = Encoding.UTF8.GetBytes(Json.Serialize(request));
            req.ContentLength = bytes.Length;
            using (var output = req.GetRequestStream()) output.Write(bytes, 0, bytes.Length);
            using (var res = req.GetResponse())
            using (var reader = new StreamReader(res.GetResponseStream(), Encoding.UTF8))
            {
                var value = Json.Deserialize<Map>(reader.ReadToEnd());
                if (error != null)
                {
                    if ((bool)value["ok"] || (string)value["code"] != error)
                        throw new InvalidOperationException("Expected API response " + error);
                }
                else if (!(bool)value["ok"]) throw new InvalidOperationException("API " + value["error"]);
                return value;
            }
        }

        private static void CheckFiles(string url)
        {
            string root = Path.Combine(Program.Runtime, "game");
            var files = Json.Deserialize<string[]>(File.ReadAllText(Path.Combine(root, "web-files.json")));
            if (File.Exists(Path.Combine(root, "core", "data.js")))
                Require(File.ReadAllText(Path.Combine(root, "index.html")).Contains(
                    "<title>" + OfflineWindow.GameTitle + "</title>"), "Game caption matches the desktop launcher");
            foreach (var name in files)
            {
                string relative = name == "index.html" ? "" : name;
                using (var res = (HttpWebResponse)Request(url + relative).GetResponse())
                using (var stream = res.GetResponseStream())
                {
                    long bytes = new FileInfo(Path.Combine(root, name)).Length;
                    if (res.StatusCode != HttpStatusCode.OK || res.ContentLength != bytes || bytes == 0)
                        throw new InvalidOperationException(name);
                    if (name == "assets/logo.png")
                    {
                        using (var memory = new MemoryStream())
                        {
                            stream.CopyTo(memory);
                            memory.Position = 0;
                            using (var picture = System.Drawing.Image.FromStream(memory, false, true))
                                Require(res.ContentType == "image/png" && picture.Width >= 32 && picture.Height >= 32,
                                    "Game logo loads and decodes over HTTP");
                        }
                    }
                    else stream.CopyTo(Stream.Null);
                }
            }
            Require(files.Length > 0, "Loaded all " + files.Length + " public files");
        }

        private static Map Exchange(NetworkStream stream, int port, string id, object payload, bool closing)
        {
            var authority = "127.0.0.1:" + port;
            byte[] body = Encoding.UTF8.GetBytes(Json.Serialize(payload));
            byte[] head = Encoding.ASCII.GetBytes("POST /api HTTP/1.1\r\nHost: " + authority +
                "\r\nOrigin: http://" + authority + "\r\nReferer: http://" + authority + "/?fw=" + id +
                "\r\nSec-Fetch-Site: same-origin\r\nContent-Type: application/json\r\n" +
                "Connection: keep-alive\r\nContent-Length: " + body.Length + "\r\n\r\n");
            stream.Write(head, 0, head.Length);
            stream.Write(body, 0, body.Length);
            var header = new StringBuilder();
            uint suffix = 0;
            while (suffix != 0x0d0a0d0a && header.Length < 16384)
            {
                int b = stream.ReadByte();
                if (b < 0) throw new EndOfStreamException("HTTP headers incomplete");
                header.Append((char)b);
                suffix = (suffix << 8) | (uint)b;
            }
            string headers = header.ToString();
            if (!headers.StartsWith("HTTP/1.1 200 ") ||
                headers.IndexOf(closing ? "\r\nConnection: close" : "\r\nConnection: keep-alive",
                    StringComparison.OrdinalIgnoreCase) < 0)
                throw new InvalidDataException("Unexpected HTTP connection policy");
            int length = -1;
            foreach (var line in headers.Split('\n'))
                if (line.StartsWith("Content-Length:", StringComparison.OrdinalIgnoreCase))
                    length = Int32.Parse(line.Substring("Content-Length:".Length).Trim());
            if (length <= 0 || length > 1024 * 1024) throw new InvalidDataException("HTTP body length");
            byte[] bytes = new byte[length];
            for (int read = 0; read < length;)
            {
                int n = stream.Read(bytes, read, Math.Min(31, length - read));
                if (n == 0) throw new EndOfStreamException("HTTP body truncated");
                read += n;
            }
            var reply = Json.Deserialize<Map>(new UTF8Encoding(false, true).GetString(bytes));
            if (!(bool)reply["ok"]) throw new InvalidOperationException("Loopback " + reply["error"]);
            return reply;
        }

        private static void CheckShutdown(LocalHost host, string token, string label)
        {
            var id = Guid.NewGuid().ToString("N");
            using (var socket = new TcpClient(AddressFamily.InterNetwork))
            {
                socket.ReceiveTimeout = 7000;
                socket.SendTimeout = 5000;
                socket.NoDelay = true;
                socket.Connect(IPAddress.Loopback, host.Port);
                using (NetworkStream stream = socket.GetStream())
                {
                    var hello = Exchange(stream, host.Port, id, new { op = "hello" }, false);
                    Require((hello["room"] == null) == (token == null) &&
                        SpinWait.SpinUntil(delegate { return host.PageReady(id); }, 2000),
                        label + " hello confirms the correct launch id");
                    var ack = Exchange(stream, host.Port, id, new { op = "shutdown", token }, true);
                    Require(ack["room"] == null && (bool)ack["local"] && stream.ReadByte() == -1,
                        label + " shutdown acknowledged in full before clean HTTP close");
                }
            }
            Require(host.Wait(10000) && host.ExitCode == 0 &&
                SpinWait.SpinUntil(delegate { return host.Stopping; }, 1000),
                label + " launcher receives host shutdown notification");
        }

        private static void FinishGame(LocalHost host, Map turn)
        {
            string owner = (string)turn["token"];
            var priorities = new[] { "confirm", "end", "skip", "deploy" };
            for (int n = 0; n < 300; n++)
            {
                var view = (Map)turn["game"];
                if ((string)view["phase"] == "end")
                {
                    Require(n > 0, "Finished a full game over the loopback API (" + n + " actions)");
                    return;
                }
                var choices = (IList)view["options"];
                Map selected = null;
                int best = Int32.MaxValue;
                foreach (Map option in choices)
                {
                    string kind = (string)option["kind"];
                    int rank = Array.IndexOf(priorities, kind);
                    if (rank < 0) rank = kind == "back" ? 30 : 10;
                    if (rank < best) { best = rank; selected = option; }
                }
                if (selected == null) throw new InvalidOperationException("No available host decision");
                turn = Post(host.Url, new {
                    op = "act", token = owner, rev = ((Map)turn["room"])["rev"],
                    id = Guid.NewGuid().ToString("N"), action = new { id = selected["id"] }
                });
            }
            throw new InvalidOperationException("Game did not finish in 300 actions");
        }

        private static void CheckDesktopPipe(string primary, string fallback)
        {
            Require(OfflineWindow.IsGame("https://frontier.invalid/index.html") &&
                !OfflineWindow.IsGame("https://frontier.invalid/index.html?test=1") &&
                !OfflineWindow.IsGame("http://192.168.1.12:37682/") &&
                OfflineWindow.IsLan("http://192.168.1.12:37682/#profile=test") &&
                !OfflineWindow.IsLan("https://example.org/") && !OfflineWindow.IsLan("http://127.0.0.1:37682/"),
                "Only the local game can request native commands");
            Require(!String.IsNullOrEmpty(Microsoft.Web.WebView2.Core.CoreWebView2Environment.GetAvailableBrowserVersionString()),
                "WebView2 runtime and native loader available");
            using (var pipe = new DesktopPipe(primary, fallback, true))
            {
                Require(!pipe.Started, "Offline startup creates no server or worker");
                var hello = Json.Deserialize<Map>(pipe.Exchange(Json.Serialize(new {
                    id = 1, body = new { op = "hello" }
                })).GetAwaiter().GetResult());
                var result = (Map)hello["result"];
                Require((int)hello["id"] == 1 && (bool)result["ok"] && (bool)result["local"] &&
                    (string)result["platform"] == "windows" && result["room"] == null,
                    "Multiplayer lobby uses a private pipe");
                var shutdown = Json.Deserialize<Map>(pipe.Exchange(Json.Serialize(new {
                    id = 2, body = new { op = "shutdown" }
                })).GetAwaiter().GetResult());
                Require((int)shutdown["id"] == 2 && (bool)((Map)shutdown["result"])["ok"],
                    "Pipe acknowledges shutdown");
                pipe.Idle().GetAwaiter().GetResult();
                Require(!pipe.Started && !File.Exists(Path.Combine(primary, "room.lock")) &&
                    !File.Exists(Path.Combine(fallback, "room.lock")), "Returning home releases room worker and lock");
            }
        }

        private static void Test(string primary, string fallback)
        {
            CheckDesktopPipe(primary, fallback);
            using (var icon = System.Drawing.Icon.ExtractAssociatedIcon(System.Windows.Forms.Application.ExecutablePath))
                Require(icon != null && icon.Width >= 16, "Embedded window icon available");
            string key = @"Local\FrontierSmoke." + Guid.NewGuid().ToString("N");
            using (var owner = new SingleInstance(key))
            {
                bool duplicate = false;
                var second = new Thread(delegate()
                {
                    using (var instance = new SingleInstance(key)) duplicate = !instance.Owner;
                });
                second.Start();
                Require(second.Join(3000) && owner.Owner && duplicate && owner.Wake.WaitOne(500),
                    "Second instance signals first");
            }
            using (var reopened = new SingleInstance(key))
                Require(reopened.Owner, "Single-instance lock released");
            string room, dir, originalGuest;
            int chosenPort;
            var occupied = new TcpListener(IPAddress.Loopback, 0);
            occupied.ExclusiveAddressUse = true;
            occupied.Start();
            int port = ((IPEndPoint)occupied.LocalEndpoint).Port;
            try
            {
                using (var host = new LocalHost(primary, fallback, port))
                {
                    Require(host.Port != port && host.Port > 0, "Fallback port when occupied");
                    chosenPort = host.Port;
                    dir = host.DataDir;
                    Report.AppendLine(host.Portable ? "INFO  Application-local fallback" : "INFO  User temporary profile");
                    Require(File.ReadAllText(Path.Combine(dir, "port.txt")).Trim() == host.Port.ToString(),
                        "First working port kept");
                    string local = host.Url;
                    string remote = "http://127.0.0.2:" + host.Port + "/";
                    CheckFiles(local);
                    Require(host.PageStarts == 0, "File requests alone do not confirm menu startup");
                    string fw = Guid.NewGuid().ToString("N");
                    var hello = Post(local, new { op = "hello" }, null, local + "?fw=" + fw);
                    Require(SpinWait.SpinUntil(delegate { return host.PageStarts == 1 && host.PageReady(fw); }, 2000)
                        && !host.HasOtherPage(fw) && host.HasOtherPage(Guid.NewGuid().ToString("N")),
                        "Local menu handshake identifies only the launched window");
                    Require((string)hello["platform"] == "windows" && (bool)hello["local"] &&
                        hello["room"] == null && hello["save"] == null, "Fresh private host");
                    Require(host.Portable == hello.ContainsKey("warning"), "Storage selection matches launcher");
                    Post(local, new { op = "create", snapshot = new { phase = "action" }, open = true }, "FORBIDDEN");
                    Post(local, new { op = "create", invites = new[] { 1 } }, "FORBIDDEN");
                    foreach (var op in new[] { "snapshot", "import", "invite", "invites", "share" })
                        Post(local, new { op }, "FORBIDDEN");
                    Require(Post(local, new { op = "hello" }, null, local + "?fw=" + fw)["room"] == null,
                        "Rejected solo imports, sharing and invitations leave the host idle");
                    var lobby = Post(local, new {
                        op = "create", profile = new { name = "本机", avatar = 0, color = 0 },
                        name = "测试大厅", size = 2, open = false, levels = new[] { "open" }
                    });
                    string owner = (string)lobby["token"];
                    room = (string)((Map)lobby["room"])["id"];
                    Require(!((bool)((Map)lobby["room"])["open"]) && ((IList)lobby["links"]).Count == 0,
                        "New private lobby has no guest links");
                    lobby = Post(local, new { op = "lan", token = owner, open = true });
                    var links = (IList)lobby["links"];
                    Require(links.Count == 1 && (string)links[0] == remote, "Only loopback guest exposed");
                    var guestInfo = OfflineWindow.FetchJson(remote + "api", Json.Serialize(new { op = "hello", release = "0.1.6" }));
                    Require((bool)guestInfo["ok"] && !(bool)guestInfo["local"] && (string)guestInfo["release"] == "0.1.6",
                        "Packaged guest transport reads a versioned LAN response");
                    Post(local, new { op = "hello" });
                    Require(SpinWait.SpinUntil(delegate { return host.PageStarts >= 3; }, 2000) &&
                        host.OtherPage && host.PageStarts == 3, "An external local page is distinct from a LAN guest");
                    var join = new {
                        op = "join", roomId = room, id = Guid.NewGuid().ToString("N"),
                        profile = new { name = "访客", avatar = 1, color = 1 }
                    };
                    var guest = Post(remote, join);
                    string token = (string)guest["token"];
                    originalGuest = token;
                    Require(!(bool)guest["local"] && (int)guest["me"] == 1 &&
                        owner != token && !guest.ContainsKey("platform"), "Guest seat isolated");
                    Post(remote, new { op = "ready", token, ready = true });
                    var game = Post(local, new { op = "start", token = owner });
                    Post(local, new { op = "lan", token = owner, open = true }, "PHASE");
                    Post(local, new { op = "lan", token = owner, open = false }, "PHASE");
                    Post(local, new { op = "invite", token = owner, seat = 1, open = true }, "FORBIDDEN");
                    Post(remote, join, "PHASE");
                    Post(remote, new { op = "join", roomId = room }, "PHASE");
                    Post(remote, new { op = "shutdown", token }, "FORBIDDEN");
                    Require((int)((Map)game["room"])["free"] == 0 && ((IList)game["links"]).Count == 0 &&
                        !((Map)game["game"]).ContainsKey("deck"),
                        "Started game blocks fresh joins, old tickets, LAN switching and guest shutdown");
                    var choices = (IList)((Map)game["game"])["options"];
                    var act = new {
                        op = "act", token = owner, rev = ((Map)game["room"])["rev"],
                        id = Guid.NewGuid().ToString("N"), action = new { id = ((Map)choices[0])["id"] }
                    };
                    var after = Post(local, act);
                    var replay = Post(local, act);
                    var other = Post(remote, new { op = "poll", token });
                    object rev = ((Map)after["room"])["rev"];
                    Require(!rev.Equals(act.rev) && rev.Equals(((Map)replay["room"])["rev"]) &&
                        rev.Equals(((Map)other["room"])["rev"]), "Ready, start, act, retry, guest sync");
                    Post(remote, new { op = "leave", token });
                    CheckShutdown(host, owner, "In-game");
                }
            }
            finally { occupied.Stop(); }
            using (var host = new LocalHost(primary, fallback, port))
            {
                Require(host.Port == chosenPort && host.DataDir == dir, "Stable directory and first working port");
                var hello = Post(host.Url, new { op = "hello" });
                Require(hello["room"] == null && (string)((Map)hello["save"])["id"] == room &&
                    (bool)((Map)hello["save"])["canReconnect"], "Suspended game can reconnect original players");
                var resumed = Post(host.Url, new { op = "resume" });
                string owner = (string)resumed["token"];
                Require(!(bool)((Map)resumed["room"])["open"] && resumed["game"] != null &&
                    !(bool)((Map)resumed["save"])["canReconnect"],
                    "Manual resume keeps LAN closed");
                Post(host.Url, new { op = "lan", token = owner, open = true }, "PHASE");
                Post(host.Url, new { op = "resume", roomId = room, open = true }, "PHASE");
                Post(host.Url, new { op = "close", token = owner });
                var opened = Post(host.Url, new { op = "resume", roomId = room, open = true });
                string remote = "http://127.0.0.2:" + host.Port + "/";
                Require((bool)((Map)opened["room"])["open"] && (int)((Map)opened["room"])["free"] == 0 &&
                    ((IList)opened["links"]).Count == 0, "Resumed game publishes no invitation or open seat");
                Post(remote, new { op = "join", roomId = room }, "PHASE");
                Post(remote, new { op = "poll", token = owner }, "AUTH");
                Post(remote, new { op = "reclaim", token = Guid.NewGuid().ToString("N") }, "AUTH");
                var spectator = Post(remote, new { op = "poll", token = originalGuest });
                var reclaimed = Post(remote, new { op = "reclaim", token = originalGuest });
                var seat = (Map)((IList)((Map)reclaimed["room"])["seats"])[1];
                Require(((IList)((Map)spectator["game"])["options"]).Count == 0 &&
                    (int)reclaimed["me"] == 1 && (string)seat["kind"] == "guest",
                    "Only the original guest token recovers its seat after a restart");
                Post(remote, new { op = "leave", token = originalGuest });
                if (File.Exists(Path.Combine(Program.Runtime, "game", "core", "data.js")))
                    FinishGame(host, Post(host.Url, new { op = "poll", token = owner }));
                CheckShutdown(host, owner, "After play");
            }
            using (var host = new LocalHost(primary, fallback, port))
            {
                CheckShutdown(host, null, "Main menu");
            }
            using (var host = new LocalHost(primary, fallback, port))
            {
                var lobby = Post(host.Url, new { op = "create", size = 2, open = false,
                    profile = new { name = "本机" }, levels = new[] { "normal" } });
                var match = Post(host.Url, new { op = "start", token = lobby["token"] });
                Post(host.Url, new { op = "lan", token = match["token"], open = true }, "PHASE");
                var closed = Post(host.Url, new { op = "close", token = match["token"] });
                Post(host.Url, new { op = "resume", roomId = ((Map)match["room"])["id"], open = true }, "PHASE");
                Require(!(bool)((Map)closed["save"])["canReconnect"], "Bot-only opponents cannot enable reconnect");
                host.EndInput();
                Require(host.Wait(10000) && host.ExitCode == 0, "Launcher pipe loss exits child");
            }
            // Re-open the known-good test directory as the primary location to
            // verify the normal path even on machines that denied the OS temp.
            using (var host = new LocalHost(dir, Path.Combine(dir, "other"), port))
            {
                Require(!host.Portable && host.DataDir == dir && host.Port == chosenPort,
                    "Existing writable profile takes priority");
            }
            Require(!File.Exists(Path.Combine(dir, "room.lock")), "Host quit releases save lock");
            // Existing files cannot be used as directories. This tests failure
            // and exit on every platform without changing permissions or ACLs.
            var timer = System.Diagnostics.Stopwatch.StartNew();
            bool rejected = false;
            try
            {
                using (var host = new LocalHost(Path.Combine(Program.Runtime, "desktop.cjs"),
                    Path.Combine(Program.Runtime, "node.exe"), port)) { }
            }
            catch (InvalidOperationException) { rejected = true; }
            Require(rejected && timer.ElapsedMilliseconds < 8000, "Two unwritable paths fail promptly");
        }

        private static void Clean(string root)
        {
            string dir = Path.Combine(root, "host");
            if (Directory.Exists(dir))
            {
                foreach (string file in new[] { "room.json", "room.previous.json", "port.txt" })
                    File.Delete(Path.Combine(dir, file));
                Directory.Delete(dir, false);
            }
            if (Directory.Exists(root)) Directory.Delete(root, false);
        }

        internal static int Run(string reportPath)
        {
            string label = "FrontierSmoke-" + Guid.NewGuid().ToString("N");
            string primary = Path.Combine(Path.GetTempPath(), label);
            string fallback = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, label);
            int status = 0;
            try
            {
                Test(Path.Combine(primary, "host"), Path.Combine(fallback, "host"));
            }
            catch (Exception e)
            {
                Report.AppendLine("FAIL  " + e);
                status = 1;
            }
            foreach (var root in new[] { primary, fallback })
            {
                try { Clean(root); }
                catch (Exception e)
                {
                    Report.AppendLine("FAIL  Temporary directory cleanup " + root + " " + e.Message);
                    status = 1;
                }
            }
            foreach (var file in new[] {
                reportPath ?? Path.Combine(Path.GetTempPath(), "FrontierSmoke.log"),
                Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "FrontierSmoke.log")
            })
            {
                try
                {
                    File.WriteAllText(file, Report.ToString(), new UTF8Encoding(true));
                    return status;
                }
                catch (UnauthorizedAccessException) { }
                catch (IOException) { }
                catch (ArgumentException) { }
                catch (System.Security.SecurityException) { }
            }
            return 2;
        }
    }
}
