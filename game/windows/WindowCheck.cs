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

        // A DOM click starts a private IPC request. Wait for the corresponding
        // rendered state instead of relying on WebView to await a JS Promise.
        private async Task WaitForLobby(Stopwatch time, string condition, string stage)
        {
            string script = "(()=>{const S=window.FrontierUI.S;return !S.busy&&!!(" + condition + ");})()";
            while (!closing && time.ElapsedMilliseconds < 24000)
            {
                if (await core.ExecuteScriptAsync(script) == "true") return;
                await Task.Delay(60);
            }
            throw new Exception("Private lobby timed out at " + stage);
        }

        private async Task LobbyClick(string prelude, string actions, string stage)
        {
            var result = await core.ExecuteScriptAsync(prelude + "try{" + actions +
                "return 'ok'}catch(e){return String(e.message)}})()");
            if (result != "\"ok\"") throw new Exception("Private lobby " + stage + " failed. " + result);
        }

        internal async Task Verify(string scenario)
        {
            var time = Stopwatch.StartNew();
            while (!loaded && !closing && time.ElapsedMilliseconds < 20000) await Task.Delay(40);
            if (closing || !loaded || status.Visible || rooms.Started || !IsGame(core.Source))
                throw new Exception("Offline initialization failed. " + status.Text);
            TestBrowser = Process.GetProcessById((int)core.BrowserProcessId);
            var prelude = "(()=>{const F=window.FrontierUI,H=F.handlers,S=F.S;" +
                "if(!F.nativeDesktop||S.platform!=='windows'||S.remote)return 'origin';";
            const string controls =
                "const press=(act,v='')=>{const b=[...document.querySelectorAll('button[data-do]:enabled')]" +
                ".find(e=>e.dataset.do===act&&e.dataset.v===String(v));if(!b)throw Error('missing '+act+' '+v);b.click()};" +
                "const plan=(act,enterprise,infected=false,focused='')=>{" +
                "if(act==='edition'&&(S.plan.enterprise!==enterprise||S.plan.infected!==infected))return false;" +
                "const checked={base:true,enterprise,infected};" +
                "const cards=[...document.querySelectorAll('button[role=checkbox]')].filter(b=>b.dataset.do===act);" +
                "return cards.length===3&&Object.keys(checked).every(id=>{" +
                "const b=cards.find(x=>x.dataset.v===id);" +
                "return b&&b.disabled===(id==='base')&&b.getAttribute('aria-checked')===String(checked[id])" +
                "&&(id!==focused||document.activeElement===b)})};" +
                "const byKind=k=>S.v.options.find(o=>o.kind===k);" +
                "S.prefs.sfx=false;S.prefs.playback='off';";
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
                const string saves = "['solo.0','solo.1','solo.2','size','levels'].map(k=>localStorage.getItem('nomad.v1.'+k))";
                var before = await core.ExecuteScriptAsync(saves);
                var lobby = prelude + controls;
                await core.ExecuteScriptAsync("window.FrontierUI.handlers.lan();");
                await WaitForLobby(time, "document.querySelector('[data-do=lnNew]:enabled')", "hub");
                if (!rooms.Started) throw new Exception("Room did not respond through private IPC.");
                await LobbyClick(lobby,
                    "press('lnNew');if(!plan('lnEdition',false))return 'initial plan';" +
                    "if(document.querySelector('[data-do=lnToggleDraft]')?.getAttribute('aria-pressed')!=='false')return 'sharing enabled';" +
                    "press('lnCreate');", "create");
                await WaitForLobby(time, "S.room?.phase==='lobby'&&document.querySelector('[data-do=lnPlan]')", "create");
                await LobbyClick(lobby,
                    "if(S.room.open!==false||S.room.enterprise)return 'expected closed base room';" +
                    "press('lnPlan');if(!plan('lnPlanToggle',false))return 'edit plan';" +
                    "press('lnPlanToggle','enterprise');" +
                    "if(!plan('lnPlanToggle',true,false,'enterprise')||S.room.enterprise)return 'unconfirmed plan';" +
                    "press('lnPlanSave');", "edit");
                await WaitForLobby(time, "S.room?.enterprise===true&&S.room.planRev>0&&!S.modal", "confirm");
                await LobbyClick(lobby,
                    "if(S.room.open!==false||!document.querySelector('[data-do=lnPlan]').textContent.includes('企业扩展'))return 'saved plan';" +
                    "press('lnLeave');if(S.modal!=='confirm')return 'disband confirmation';press('yes');", "disband");
                await WaitForLobby(time, "S.screen==='home'&&!S.room&&!S.modal", "disband");
                while (rooms.Started && time.ElapsedMilliseconds < 26000) await Task.Delay(60);
                if (before != await core.ExecuteScriptAsync(saves)) throw new Exception("Lobby changed solo data.");
                test = "if(S.screen!=='home')return 'did not return from lobby';";
            }
            else if (scenario == "import")
                test = "if(S.screen!=='home'||S.profile.name!=='试运行'||F.get('size')!==3" +
                    "||localStorage.getItem('nomad.v1.secret')!==null)return 'import';";
            else if (scenario == "enterprise" || scenario == "draft-resume")
            {
                // Use real controls and real WebView storage in the disposable copy.
                if (scenario == "enterprise")
                    test = controls +
                        "press('solo');if(!plan('edition',false))return 'default plan';" +
                        "press('edition','infected');if(!plan('edition',true,true,'infected'))return 'infected requires enterprise';" +
                        "press('edition','infected');if(!plan('edition',true,false,'infected'))return 'disable infected only';" +
                        "press('edition','infected');if(!plan('edition',true,true,'infected'))return 're-enable infected';" +
                        "press('edition','enterprise');if(!plan('edition',false,false,'enterprise'))return 'enterprise clears infected';" +
                        "press('edition','enterprise');if(!plan('edition',true,false,'enterprise'))return 'enable enterprise';" +
                        "press('size',4);" +
                        "press('level','1-hard');press('level','2-easy');press('level','3-normal');" +
                        "if(!plan('edition',true))return 'plan lost on seat change';" +
                        "press('edition','enterprise');if(!plan('edition',false,false,'enterprise'))return 'disable enterprise';" +
                        "press('edition','enterprise');if(!plan('edition',true,false,'enterprise'))return 're-enable enterprise';" +
                        "if(S.size!==4||S.levels.join(',')!=='hard,easy,normal'||" +
                        "[...document.querySelectorAll('.ai-tabs .active')].map(b=>b.dataset.v).join(',')!=='1-hard,2-easy,3-normal')return 'bot settings';" +
                        "press('size',2);if(!plan('edition',true))return 'plan lost on resize';press('newSolo');" +
                        "if(S.modal!=='confirm')return 'expected interruption guard';press('yes');" +
                        "if(!S.v.enterprise||S.local.infected||S.v.players.length!==2||S.v.players[1].difficulty!=='hard')return 'enterprise settings';" +
                        "if(S.v.step!=='company'||document.querySelectorAll('.partner').length!==4)return 'company setup';" +
                        "for(let i=0;i<2;i++)press('commit',S.v.options.find(o=>o.kind==='company'&&!o.selected).id);" +
                        "press('commit',byKind('confirm').id);" +
                        "for(let n=0;n<45&&S.v.step!=='draft';n++) F.commit(FrontierCore.suggest(S.local,0).id);" +
                        "if(S.v.step!=='draft'||document.querySelectorAll('.take-role').length!==7)return 'seven cards';" +
                        "press('commit',byKind('draft').id);" +
                        "if(!S.saved||S.v.draft.selected.length!==1)return 'private selection';" +
                        "localStorage.setItem('qa.draft',JSON.stringify([S.saveSlot,S.v.draft.selected[0]]));";
                else test = controls +
                    "const [slot,discard]=JSON.parse(localStorage.getItem('qa.draft'));press('resumeSolo',slot);" +
                    "if(S.v.players[1].difficulty!=='hard'||S.levels.join(',')!=='hard,easy,normal')return 'resume bot levels';" +
                    "if(S.sheet!=='draft'||S.v.draft.selected[0]!==discard)return 'resume draft';" +
                    "press('commit',S.v.options.find(o=>o.kind==='draft'&&!o.selected).id);" +
                    "press('commit',byKind('confirm').id);" +
                    "if(S.v.hand.length!==5||S.v.hand.includes(discard))return 'five kept';" +
                    "for(let n=0;n<5&&S.v.step!=='cover';n++)F.commit(FrontierCore.suggest(S.local,0).id);" +
                    "if(S.sheet!=='hand'||document.querySelectorAll('[data-hand]').length!==5)return 'fan';" +
                    "const id=byKind('cover').id;press('pick',id);press('commit',id);" +
                    "if(!S.saved||S.v.step!=='action'||!S.v.cover)return 'action';";
            }
            else if (scenario == "infected")
                test = controls +
                    "press('solo');press('edition','infected');press('size',2);press('newSolo');" +
                    "if(S.modal==='confirm')H.yes();" +
                    "if(!S.v.infected||S.v.step!=='founder'||S.v.actor!==0||!S.saved)return 'first human choice';" +
                    "if(document.querySelectorAll('.inc-candidate').length!==5||document.querySelectorAll('.inc-candidate:disabled').length!==1)return 'founders';" +
                    "const id=byKind('founder').id;press('pick',id);press('commit',id);" +
                    "for(let n=0;n<45&&S.v.step!=='draft';n++)F.commit(FrontierCore.suggest(S.local,0).id);" +
                    "if(S.v.step!=='draft'||document.querySelectorAll('.take-role').length!==8)return 'eight cards';" +
                    "for(let i=0;i<3;i++)press('commit',S.v.options.find(o=>o.kind==='draft'&&!o.selected).id);" +
                    "press('commit',byKind('confirm').id);" +
                    "for(let n=0;n<45&&S.v.step!=='decision';n++)F.commit(FrontierCore.suggest(S.local,0).id);" +
                    "if(S.v.hand.length!==5||document.querySelectorAll('.inc-option').length!==2)return 'first decision';" +
                    "const choice=byKind('decision').id;press('pick',choice);press('commit',choice);" +
                    "if(!S.saved||S.v.players[0].decisions.length!==1)return 'decision result';";
            else if (scenario == "practice")
                test = "const prev=localStorage.getItem('nomad.v1.solo.0');" +
                    "H.practice();H.practiceStart('departure');" +
                    "if(!S.practice||!document.querySelector('.pc-highlight'))return 'lesson';" +
                    "H.exitMatch();H.home();" +
                    "if(S.practice||S.screen!=='home'||prev!==localStorage.getItem('nomad.v1.solo.0'))return 'save isolation';";
            else throw new Exception("Invalid check");
            var outcome = await core.ExecuteScriptAsync(prelude + "try{" + test +
                "H.quit();if(S.modal!=='confirm')return 'no quit prompt';" +
                "H.dismiss();if(S.modal)return 'cancel';H.quit();" +
                "return S.modal==='confirm'&&S.question.yes==='保存并退出'?'ok':'no confirmation';}catch(e){return String(e.message)}})()");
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
