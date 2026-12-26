using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace FrontierTable
{
    // Created on the first explicit visit to the multiplayer lobby. All local
    // room commands use private stdin/stdout, including when sharing is enabled.
    internal sealed class DesktopPipe : IDisposable
    {
        private readonly string root, fallback;
        private readonly bool smoke;
        private readonly SemaphoreSlim order = new SemaphoreSlim(1, 1);
        private Process process;
        private StreamWriter requests;
        private bool disposed;
        internal bool Started { get { return process != null; } }

        internal DesktopPipe(string primary, string alternate, bool test)
        {
            root = primary;
            fallback = alternate;
            smoke = test;
        }

        private async Task<string> Read()
        {
            Task<string> line = process.StandardOutput.ReadLineAsync();
            if (await Task.WhenAny(line, Task.Delay(7500)).ConfigureAwait(false) != line)
                throw new TimeoutException("联机模块响应超时。");
            var result = await line.ConfigureAwait(false);
            if (result == null) throw new EndOfStreamException("联机模块已经停止。");
            return result;
        }

        private async Task Start()
        {
            var info = new ProcessStartInfo(Path.Combine(Program.Runtime, "node.exe"),
                "desktop.cjs --ipc" + (smoke ? " --smoke" : ""))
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
            info.EnvironmentVariables["FRONTIER_HOST_DATA"] = root;
            info.EnvironmentVariables["FRONTIER_FALLBACK_DATA"] = fallback;
            info.EnvironmentVariables["FRONTIER_HOST_PORT"] = "37682";
            process = Process.Start(info);
            process.BeginErrorReadLine();
            requests = new StreamWriter(process.StandardInput.BaseStream, new UTF8Encoding(false)) { AutoFlush = true };
            if (!(await Read().ConfigureAwait(false)).StartsWith("READY ", StringComparison.Ordinal))
                throw new InvalidDataException("联机模块未就绪。");
        }

        internal async Task<string> Exchange(string json)
        {
            if (String.IsNullOrEmpty(json) || json.IndexOfAny(new[] { '\r', '\n' }) >= 0 ||
                Encoding.UTF8.GetByteCount(json) > 65536)
                throw new InvalidDataException("无效的联机消息。");
            await order.WaitAsync().ConfigureAwait(false);
            try
            {
                if (disposed) throw new ObjectDisposedException("DesktopPipe");
                if (process == null) await Start().ConfigureAwait(false);
                await requests.WriteLineAsync(json).ConfigureAwait(false);
                return await Read().ConfigureAwait(false);
            }
            catch
            {
                Release();
                throw;
            }
            finally { order.Release(); }
        }

        // EOF lets the child suspend its room, close all listeners and release
        // its private lock. Never terminate an unrelated Node or browser process.
        private void Release()
        {
            if (process == null) return;
            try
            {
                try { if (requests != null) requests.Dispose(); else process.StandardInput.Close(); }
                catch (IOException) { }
                catch (InvalidOperationException) { }
                process.WaitForExit(5000);
            }
            finally
            {
                process.Dispose();
                process = null;
                requests = null;
            }
        }

        internal async Task Idle()
        {
            await order.WaitAsync().ConfigureAwait(false);
            try { if (!disposed && process != null) await Task.Run((Action)Release).ConfigureAwait(false); }
            finally { order.Release(); }
        }

        public void Dispose()
        {
            order.Wait();
            try { disposed = true; Release(); }
            finally { order.Release(); }
        }
    }
}
