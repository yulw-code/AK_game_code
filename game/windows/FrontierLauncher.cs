using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("游城拓荒 · 本地试玩")]
[assembly: AssemblyDescription("离线桌游与可选局域网联机")]
[assembly: AssemblyProduct("游城拓荒 · 本地试玩")]
[assembly: AssemblyVersion("0.1.2.0")]
[assembly: AssemblyFileVersion("0.1.2.0")]

namespace FrontierTable
{
    internal static class Program
    {
        public const string Title = "游城拓荒 · 本地试玩";
        public static readonly string Runtime = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "runtime");
        public static readonly string Portable = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "userdata");
        public static readonly string Data = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "FrontierTable");

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [STAThread]
        private static int Main(string[] args)
        {
            if (args.Length >= 1 && args[0] == "--smoke")
                return Smoke.Run(args.Length >= 2 ? args[1] : null);

            try
            {
                SetProcessDPIAware();
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                string sid = WindowsIdentity.GetCurrent().User.Value;
                using (var instance = new SingleInstance(@"Local\FrontierTable.v1." + sid))
                {
                    if (!instance.Owner) return 0;
                    using (var ui = new OfflineWindow(instance.Wake))
                    {
                        Application.Run(ui);
                    }
                    return 0;
                }
            }
            catch (Exception error)
            {
                MessageBox.Show(error.Message + "\r\n\r\n请确认已完整解压安装包，并且没有其他版本正在运行。",
                    Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
        }
    }

    internal sealed class SingleInstance : IDisposable
    {
        private readonly Mutex mutex;
        public readonly EventWaitHandle Wake;
        public readonly bool Owner;

        public SingleInstance(string key)
        {
            // Create the event first so that a double-click during startup
            // never races a second process against a not-yet-ready window.
            Wake = new EventWaitHandle(false, EventResetMode.AutoReset, key + ".Show");
            mutex = new Mutex(false, key);
            try { Owner = mutex.WaitOne(0); }
            catch (AbandonedMutexException) { Owner = true; }
            if (!Owner) Wake.Set();
        }

        public void Dispose()
        {
            if (Owner) mutex.ReleaseMutex();
            mutex.Dispose();
            Wake.Dispose();
        }
    }

    // Only used by the isolated --smoke HTTP compatibility tests.
    internal sealed class LocalHost : IDisposable
    {
        private readonly Process child;
        private readonly ManualResetEvent ready = new ManualResetEvent(false);
        private volatile int port;
        private int pageStarts;
        private readonly HashSet<string> opened = new HashSet<string>();
        private volatile bool otherPage;
        private volatile bool stopping;
        public int PageStarts { get { return Volatile.Read(ref pageStarts); } }
        public bool OtherPage { get { return otherPage; } }
        public bool Stopping { get { return stopping; } }
        public bool PageReady(string id) { lock (opened) return opened.Contains(id); }
        public bool HasOtherPage(string id)
        {
            lock (opened) return otherPage || opened.Count > 1 ||
                (opened.Count == 1 && !opened.Contains(id));
        }
        private volatile int preferredPort;
        private volatile bool portable;
        private volatile string error;
        private volatile bool disposed;
        public int Port { get { return port; } }
        public string Url { get { return "http://127.0.0.1:" + port + "/"; } }
        public bool HasExited { get { return child.HasExited; } }
        public int ExitCode { get { return child.ExitCode; } }
        public string Error { get { return error; } }
        public int? PreviousPort { get { return preferredPort != 0 && preferredPort != port ? (int?)preferredPort : null; } }
        public bool Portable { get { return portable; } }
        public readonly string DataDir;
        public string DataRoot { get { return Path.GetDirectoryName(DataDir); } }

        private void SignalReady()
        {
            try { if (!disposed) ready.Set(); }
            catch (ObjectDisposedException) { }
        }

        public LocalHost(string dataDir, string fallbackDir, int testPort)
        {
            string binary = Path.Combine(Program.Runtime, "node.exe");
            if (!File.Exists(binary) || !File.Exists(Path.Combine(Program.Runtime, "desktop.cjs")))
                throw new FileNotFoundException("找不到随附的运行环境。请保留 runtime 文件夹。");
            var info = new ProcessStartInfo(binary, "desktop.cjs --smoke")
            {
                WorkingDirectory = Program.Runtime,
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8
            };
            info.EnvironmentVariables.Remove("NODE_OPTIONS");
            info.EnvironmentVariables.Remove("NODE_PATH");
            info.EnvironmentVariables["FRONTIER_HOST_DATA"] = dataDir;
            info.EnvironmentVariables["FRONTIER_FALLBACK_DATA"] = fallbackDir;
            info.EnvironmentVariables["FRONTIER_HOST_PORT"] = testPort.ToString();
            child = new Process { StartInfo = info };
            child.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e)
            {
                int number, original;
                if (e.Data == null) { SignalReady(); return; }
                if (e.Data == "STOPPING") { stopping = true; return; }
                if (e.Data == "UI_READY" || e.Data.StartsWith("UI_READY ", StringComparison.Ordinal))
                {
                    if (e.Data == "UI_READY OTHER") otherPage = true;
                    else if (e.Data.Length == 41)
                    {
                        lock (opened) opened.Add(e.Data.Substring(9));
                    }
                    Interlocked.Increment(ref pageStarts);
                    return;
                }
                var parts = e.Data.Split(' ');
                if (parts.Length == 4 && parts[0] == "READY" && (parts[2] == "0" || parts[2] == "1") &&
                    Int32.TryParse(parts[1], out number) && number > 0 && number <= 65535 &&
                    Int32.TryParse(parts[3], out original) && original >= 0 && original <= 65535)
                {
                    port = number;
                    preferredPort = original;
                    portable = parts[2] == "1";
                    SignalReady();
                }
            };
            child.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e)
            {
                if (!String.IsNullOrWhiteSpace(e.Data) && error == null)
                    error = e.Data.Substring(0, Math.Min(320, e.Data.Length));
            };
            if (!child.Start()) throw new InvalidOperationException("无法启动本地主机。");
            try
            {
                child.BeginOutputReadLine();
                child.BeginErrorReadLine();
                if (!ready.WaitOne(12000)) throw new TimeoutException("本地主机启动超时。");
                if (port == 0 || child.HasExited)
                {
                    child.WaitForExit(1000);
                    throw new InvalidOperationException(error ?? "本地主机意外退出。");
                }
                DataDir = portable ? fallbackDir : dataDir;
            }
            catch { Dispose(); throw; }
        }

        public bool Wait(int timeout) { return child.WaitForExit(timeout); }
        public void EndInput() { child.StandardInput.Close(); }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            try
            {
                if (!child.HasExited)
                {
                    try
                    {
                        child.StandardInput.WriteLine("QUIT");
                        child.StandardInput.Flush();
                        child.StandardInput.Close();
                    }
                    catch (IOException) { }
                    catch (InvalidOperationException) { }
                    // Closing the private pipe asks our own server to flush
                    // the room file and release the port. No process is killed.
                    child.WaitForExit(5000);
                }
                if (!child.HasExited) child.WaitForExit(1000);
            }
            finally
            {
                child.Dispose();
                ready.Dispose();
            }
        }
    }

}
