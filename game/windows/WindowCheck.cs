using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace FrontierTable
{
    // Compiled into a test-only program next to an extracted temporary build.
    // Exercises the actual JS handlers, WebView message bridge and form lifetime.
    // No OS input, user profile, real network or external application is involved.
    internal sealed partial class OfflineWindow
    {
        protected override bool ShowWithoutActivation { get { return true; } }
        internal Process TestBrowser;

        internal async Task Verify(string scenario)
        {
            var time = Stopwatch.StartNew();
            while (!loaded && !closing && time.ElapsedMilliseconds < 20000) await Task.Delay(40);
            if (closing || !loaded || status.Visible || rooms.Started || !IsGame(core.Source))
                throw new Exception("Offline initialization failed. " + status.Text);
            TestBrowser = Process.GetProcessById((int)core.BrowserProcessId);
            var prelude = "(()=>{const F=window.FrontierUI,H=F.handlers,S=F.S;" +
                "if(!F.nativeDesktop||S.platform!=='windows'||S.remote)return 'origin';";
            string test;
            if (scenario == "solo")
                test = "if(S.screen!=='register')return 'register';" +
                    "F.completeRegistration({name:'试运行',avatar:1,color:2});" +
                    "if(S.screen!=='briefing')return 'guide';F.finishBriefing('guided');" +
                    "if(!S.saved||S.local.players.length!==2||!S.local.players[1].bot)return 'bots';" +
                    "const first=S.v.options[0].id;F.commit(first);" +
                    "if(S.screen!=='game'||!S.saved||!S.local.players[0].city||S.v.options[0]?.kind!=='event')return 'turn';" +
                    "localStorage.setItem('qa.before',localStorage.getItem('nomad.v1.solo.0'));";
            else if (scenario == "resume")
                test = "if(S.screen!=='home'||S.profile.name!=='试运行')return 'profile';" +
                    "if(localStorage.getItem('nomad.v1.solo.0')!==localStorage.getItem('qa.before'))return 'save';" +
                    "H.resumeSolo('0');if(S.screen!=='game'||!S.teaching||!S.local.players[0].city||S.v.options[0]?.kind!=='event')return 'resume';";
            else if (scenario == "lobby")
            {
                await core.ExecuteScriptAsync("window.FrontierUI.handlers.lan();");
                while (time.ElapsedMilliseconds < 20000)
                {
                    if (await core.ExecuteScriptAsync("!!document.querySelector('[data-do=lnNew]')") == "true") break;
                    await Task.Delay(70);
                }
                if (!rooms.Started || await core.ExecuteScriptAsync("!!document.querySelector('[data-do=lnNew]')") != "true")
                    throw new Exception("Room did not respond through private IPC.");
                await core.ExecuteScriptAsync("window.FrontierUI.handlers.lnBack();");
                while (rooms.Started && time.ElapsedMilliseconds < 23000) await Task.Delay(60);
                test = "if(S.screen!=='home')return 'did not return from lobby';";
            }
            else if (scenario == "import")
                test = "if(S.screen!=='home'||S.profile.name!=='试运行'||F.get('size')!==3" +
                    "||localStorage.getItem('nomad.v1.secret')!==null)return 'import';";
            else throw new Exception("Invalid check");
            var outcome = await core.ExecuteScriptAsync(prelude + test +
                "H.quit();if(S.modal!=='confirm')return 'no quit prompt';" +
                "H.dismiss();if(S.modal)return 'cancel';H.quit();" +
                "return S.modal==='confirm'&&S.question.yes==='保存并退出'?'ok':'no confirmation';})()");
            if (outcome != "\"ok\"" || rooms.Started || File.Exists(Path.Combine(data, "host", "room.lock")))
                throw new Exception("Unexpected state before " + scenario + " exit. " + outcome);
        }

        internal Task<string> Confirm()
        {
            return core.ExecuteScriptAsync("window.FrontierUI.handlers.yes();");
        }
    }

    internal static class WindowCheck
    {
        [STAThread]
        private static int Main(string[] args)
        {
            if (args.Length != 1) return 2;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            string root = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "qa-window");
            string log = Path.Combine(root, "check.log");
            Directory.CreateDirectory(root);
            if (args[0] == "import")
                File.WriteAllText(Path.Combine(root, "legacy-import.json"),
                    "{\"nomad.v1.profile\":\"{\\\"name\\\":\\\"不可覆盖\\\"}\",\"nomad.v1.size\":\"3\",\"nomad.v1.secret\":\"true\"}",
                    new UTF8Encoding(false));
            using (var wake = new EventWaitHandle(false, EventResetMode.AutoReset))
            using (var window = new OfflineWindow(wake, root))
            using (var limit = new System.Windows.Forms.Timer { Interval = 30000 })
            {
                bool requested = false;
                string error = null;
                window.ShowInTaskbar = false;
                window.Opacity = 0;
                window.Shown += async delegate
                {
                    try
                    {
                        await window.Verify(args[0]);
                        requested = true;
                        await window.Confirm();
                    }
                    catch (Exception ex)
                    {
                        if (requested && window.IsDisposed) return;
                        error = ex.ToString();
                        if (!window.IsDisposed) window.Close();
                    }
                };
                limit.Tick += delegate { error = "Timed out waiting for normal exit"; window.Close(); };
                limit.Start();
                Application.Run(window);
                using (var browser = window.TestBrowser)
                {
                    if (browser != null && !browser.WaitForExit(9000)) error = "WebView runtime did not exit.";
                }
                bool ok = requested && error == null && !File.Exists(Path.Combine(root, "host", "room.lock"));
                File.AppendAllText(log, (ok ? "PASS  " : "FAIL  ") + args[0] +
                    " window exit " + (error ?? "") + Environment.NewLine);
                return ok ? 0 : 1;
            }
        }
    }
}
