(function(F){
  'use strict';
  const {S,get,set,btn,esc,dialog,icon,handlers:H,toast,version}=F;
  const desktop=location.origin==='https://frontier.invalid'&&window.chrome?.webview;
  const android=['localhost','127.0.0.1'].includes(location.hostname)&&typeof window.frontierAndroidApi==='function';
  const url='https://github.com/yulw-code/Arknights-BoardGame/releases/latest';
  let serial=1000000000;
  // Use an independent channel so checking a release or a recovery marker
  // never starts a room worker. Only native code knows the fixed update URL.
  function device(op){
    if(android)return Promise.resolve(window.frontierAndroidApi({op}));
    if(!desktop)return Promise.resolve({ok:false});
    return new Promise(resolve=>{
      const id=++serial;
      function done(data){
        clearTimeout(timer);
        desktop.removeEventListener?.('message',receive);
        resolve(data);
      }
      const receive=e=>{if(e.data?.id===id)done(e.data.result)};
      const timer=setTimeout(()=>done({ok:false}),9000);
      desktop.addEventListener('message',receive);
      desktop.postMessage({id,body:{op}});
    });
  }
  const label=value=>String(value||'').replace(/^v/,'').slice(0,48);
  const valid=v=>/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(v);
  function newer(v){
    if(!valid(v))return false;
    const here=version.split('.').map(Number),there=v.split('.').map(Number);
    for(let i=0;i<3;i++)if(here[i]!==there[i])return here[i]<there[i];
    return false;
  }
  const homeFree=()=>S.screen==='home'&&!S.modal&&!S.firstVisit&&!S.remote&&!S.busy&&!S.room;
  const notes='<ul class="change-list"><li><b>多人游戏</b>　同一局域网内，搜索附近房间或输入房间码。所有玩家需使用相同版本。</li><li><b>临时牌桌</b>　异常中断可恢复，结算后可原桌再来一局。散桌后清除本局进度。</li><li><b>拓荒者档案</b>　同一台设备可切换档案，设置称号，查看单人和多人对局成绩。</li></ul>';
  let recovery=false, latest=null, checked=false, pending, ignored=false;
  const changelog=()=>{set('seenRelease',version);F.open('changelog')};
  H.changelog=changelog;
  F.dialogs.changelog=()=>dialog('多人游戏与玩家档案',notes,(S.room?'':btn('checkUpdate','','检查更新','plain'))+btn('dismiss','','知道了','gold'),'compact update-panel','更新日志　/　v'+version);
  F.dialogs.releaseNotice=()=>dialog('发现新版本',`<div class="update-versions">v${version} ${icon('next')} <b>v${esc(latest.version)}</b></div><p class="release-notes">${esc(latest.notes||'请前往 GitHub 查看发行说明与安装包。')}</p><label class="skip-release"><input type="checkbox" id="skipRelease">此版本不再提醒</label>`,
    btn('dismiss','','稍后提醒','plain')+btn('openUpdate','','前往更新','gold'),'compact update-panel','可选更新　/　好友版本相同即可联机');
  F.versionMismatch=v=>{
    S.otherVersion=label(v);
    F.open('mismatch');
  };
  F.dialogs.mismatch=()=>dialog('房间版本不同',`<p>房主版本　<b>${S.otherVersion?'v'+esc(S.otherVersion):'未提供'}</b><br>当前版本　<b>v${version}</b></p><p>请使用完全相同的游戏版本再加入。无需强制更新至最新版。</p>`,btn('dismiss','','返回','plain')+btn('checkUpdate','','检查更新','gold'),'compact');
  F.dialogs.releaseInfo=()=>dialog('检查更新',`<p>当前版本　v${version}</p><p>${esc(S.updateMessage)}</p>`,btn('dismiss','','返回','plain')+btn('openUpdate','','查看发行页','gold'),'compact');
  function skip(){
    if(S.modal!=='releaseNotice')return;
    ignored=true;
    if(F.$('skipRelease')?.checked)set('skipRelease',latest.version);
  }
  H.openUpdate=async()=>{
    skip();F.open(null);
    if(!android&&!desktop){window.open(url,'_blank','noopener,noreferrer');return}
    try{if((await device('openUpdate')).ok)return}catch{}
    toast('未能打开浏览器，请从 GitHub 发行页下载。');
  };
  async function check(manual){
    if(S.screen==='game'||S.room)return toast('请在对局结束后检查更新。');
    if(!manual&&(checked||!android&&!desktop||S.prefs.updates===false))return;
    checked=true;
    const screen=S.screen,previous=S.modal;
    if(manual)toast('正在检查更新…',1300);
    pending ||= device('checkUpdate').catch(()=>null);
    const result=await pending;
    pending=null;
    const next=label(result?.version);
    latest=result?.ok&&newer(next)?{version:next,notes:String(result.notes||'').slice(0,1200)}:null;
    if(!manual){show();return}
    if(screen!==S.screen||previous!==S.modal||S.room)return;
    if(latest)F.open('releaseNotice');
    else{
      S.updateMessage=result?.ok&&valid(next)?'没有更新的正式版本。':'暂时无法获取版本信息。离线状态下仍可正常游戏。';
      F.open('releaseInfo');
    }
  }
  H.checkUpdate=()=>check(true);
  F.dialogs.recovery=()=>dialog('发现中断的牌桌','<p>上次托管的房间没有正常散桌。恢复后，仅原来的玩家可重连已开局的牌桌。</p>',
    btn('clearRecovery','','散桌','plain')+btn('dismiss','','稍后','plain')+btn('recoverTable','','恢复房间','gold'),'compact','多人游戏　/　临时恢复');
  H.recoverTable=()=>{F.open(null);return F.lan.recover(true)};
  H.clearRecovery=()=>F.ask('确认散桌？','将删除上次房间的临时进度。档案和生涯成绩不受影响。','确认散桌',()=>F.lan.discard(),true);
  function show(){
    if(!homeFree())return;
    if(recovery&&F.ownsRecovery()){recovery=false;F.open('recovery');return}
    if(get('seenRelease')!==version){changelog();return}
    if(latest&&!ignored&&latest.version!==get('skipRelease')&&S.prefs.updates!==false)F.open('releaseNotice');
  }
  let initialized=false;
  F.notices={
    skip, newer,
    async home(){
      if(S.screen!=='home'||S.firstVisit||S.remote||!desktop&&!android)return;
      if(!initialized){
        initialized=true;
        if(desktop||android){
          try {const r=await device('hasRecovery');recovery=!!(r.ok&&r.available)}catch{}
        }
      }
      show();
      if(!S.modal)check(false);
    },
    dismissed(modal){
      if(modal==='changelog'||modal==='recovery')this.home();
    }
  };
})(window.FrontierUI);
