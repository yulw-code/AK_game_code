(function(){
  'use strict';
  const F=window.FrontierUI, C=window.FrontierCore;
  const {S,$,esc,btn,icon,ib,logo,colors,colorNames,levels,mark,face,dot,toast,get,set,clean,dialog}=F;
  const H=F.handlers;
  const botNames=['灰隼','赤沙','琥珀','青桦','暮鸦','雾港'];
  const {faceNames}=F;
  const fileMode=location.protocol==='file:';
  const version=F.version;
  // A short-lived title lets the desktop launcher find only the app window
  // it requested, even when Chrome hands the launch to a different process.
  const originalTitle=document.title;
  const windowId=location.hostname==='127.0.0.1'&&location.protocol==='http:'&&
    /(?:^\?|&)fw=([0-9a-f]{32})(?:&|$)/.exec(location.search||'')?.[1];
  let titleTimer;
  F.identifyWindow=()=>{
    if(!windowId)return false;
    clearTimeout(titleTimer);
    document.title='游城拓荒 · '+windowId;
    titleTimer=setTimeout(()=>{document.title=originalTitle},2800);
    return true;
  };
  F.identifyWindow();
  document.addEventListener('error',e=>{
    const img=e.target;
    if(img?.tagName!=='IMG'||!img.classList.contains('brand'))return;
    const alt=document.createElement('span');
    alt.className='brand wordmark';alt.textContent=img.alt;
    img.replaceWith(alt);
  },true);
  const info=(k,v)=>`<span class="kv"><small>${esc(k)}</small><b>${esc(v)}</b></span>`;
  const tabs=(cmd,values,value,cls='')=>`<div class="tabs ${cls}">${Object.entries(values).map(([k,v])=>btn(cmd,k,esc(v),k===String(value)?'active':'',false,'',k===String(value))).join('')}</div>`;
  const saves=()=>[0,1,2].map(i=>get('solo.'+i)).filter(x=>x?.state?.version===1&&x?.state?.players?.length&&Number.isInteger(x.slot)).sort((a,b)=>b.time-a.time);
  const newSeed=()=>crypto.getRandomValues(new Uint32Array(1))[0];
  function profileButton(){
    const p=S.profile;
    return btn('profile','',`${face(p.avatar)}<span><small>拓荒者档案 · ${esc(p.title||"初来乍到")}</small><b>${esc(p.name)}</b></span>${icon('edit')}`,'profile-btn',false,'拓荒者档案 · '+p.name);
  }
  function topTools(){
    return `<div class="home-tools">${profileButton()}${document.fullscreenEnabled?ib('expand','切换全屏','full'):''}${ib('gear','游戏设置','open','settings')}</div>`;
  }
  function menu(key,cmd,title,subtitle,primary=false,value=''){
    const glyph=key==='play'?F.art('phase-entry','entry-symbol'):icon(key);
    return btn(cmd,value,glyph+`<span><b>${title}</b><small>${subtitle}</small></span>`+icon('next'),'menu-btn '+(primary?'hot':''),false,title);
  }
  F.pages.home=()=>{
    const history=saves(),recent=history.find(x=>x.state.phase!=='end');
    const active=recent?.state;
    return `<section class="home scenic enter">
      ${topTools()}
      <div class="main-menu">${logo}
        <div class="menu-stack">
          ${active?menu('load','resumeSolo','继续对局',`${active.infected?'感染者 · ':active.enterprise?'企业 · ':''}${active.players.length} 人桌　·　第 ${active.round} / 8 回合`,true,recent.slot):''}
          ${menu('play','solo','单人游戏','单人开局 · 与电脑对局',!active)}
          ${menu('lan','lan','多人游戏','局域网 · 创建或加入房间')}
          <div class="mini-row">${btn('help','',icon('book')+'规则与教学','glass')}${F.practice?btn('practice','',icon('cards')+'实操练习','glass'):btn('profile','',icon('people')+'拓荒者档案','glass')}</div>
          ${history.length?btn('open','saves',icon('load')+'中断与旧版对局','glass history-link'):''}
        </div>
      </div>
      <div class="home-foot">${btn('changelog','',icon('log')+'v'+version+'　更新日志','link-light')}<span class="end-tools">${S.platform==='windows'?btn('quit','',icon('exit')+'退出游戏','link-light'):''}</span></div>
      </section>`;
  };
  F.pages.setup=()=>{
    const p=S.profile;
    const players=roster();
    const focus=players[S.levelSeat]?.bot?players[S.levelSeat]:players[1];
    const difficulty=(pl,i)=>`<div class="tabs sm ai-tabs" role="group" aria-label="${esc(pl.name)}的电脑难度">${Object.entries(F.tactics).map(([k,t])=>btn('level',i+'-'+k,F.grade(k)+levels[k],pl.difficulty===k?'active':'',false,pl.name+' · '+levels[k]+'电脑　'+t.detail,pl.difficulty===k)).join('')}</div>`;
    return `<section class="setup scenic enter">
      <div class="scene-head">${btn('home','',icon('back')+'主菜单','glass')}${topTools()}</div>
      <div class="setup-wrap">
        <section class="paper setup-card${F.plans?' with-plan':''}">
          <header class="ribbon"><span>单人开局</span><small>${F.plans?F.plans.name(S.plan):'基础版'}　·　8 回合</small></header>
          <div class="setup-body">
            ${F.plans?F.plans.panel(S.plan,'edition'):''}
            <div class="seat-editor">
            <div class="size-row"><strong>对局人数</strong>${tabs('size',{2:'2 人',3:'3 人',4:'4 人'},S.size)}</div>
            <p class="setup-help">${S.size===2?'双人规则 · 使用三人地图，加入额外部署和移除供应。':`${S.size===3?'三':'四'}人地图 · 红区从第 ${S.size===3?5:4} 回合开放。`}</p>
            <div class="seats">${players.map((pl,i)=>`<div class="seat" style="--pc:${colors[pl.color]}">
              ${face(pl.avatar)}<div class="persona">${dot({...pl,seat:i})}<span class="seat-label"><b>${esc(pl.name)}</b>${pl.bot?`<small><span>${levels[pl.difficulty]}电脑 · </span>${F.tactics[pl.difficulty].short}</small>`:''}</span></div>
              ${i===0?btn('profile','',mark('first')+'先手 · 你 '+icon('edit'),'edit-id'):difficulty(pl,i)}
            </div>`).join('')}</div>
            <div class="setup-help note" aria-live="polite">${icon('bot')} <span><b>电脑难度 · ${levels[focus.difficulty]}</b>　${F.tactics[focus.difficulty].detail}</span></div>
            <div class="setup-actions">${S.plan.infected?btn('help',5,icon('book')+'扩展规则','plain'):S.plan.enterprise?btn('help',4,icon('book')+'企业规则','plain'):F.pages.briefing?btn('briefing','',icon('book')+'首局教学','plain'):btn('help','',icon('book')+'规则','plain')}${btn('newSolo','',`开始对局 ${icon('next')}`,'gold')}</div>
            </div>
          </div>
        </section>
      </div></section>`;
  };
  if(![2,3,4].includes(S.size))S.size=2;
  S.plan=F.plans?.read()||{};
  H.edition=id=>{
    if(S.screen!=='setup'||S.modal||!F.plans?.toggle(S.plan,id))return;
    F.render();F.plans.focus('edition',id);
  };
  if(Array.isArray(get('levels'))&&get('levels').length===3&&get('levels').every(x=>['easy','normal','hard'].includes(x)))S.levels=get('levels');
  function roster(teaching=false){
    const p=S.profile, players=[{...p,bot:false,difficulty:'normal'}];
    for(let i=1;i<(teaching?2:S.size);i++){
      const color=(p.color+i)%6;
      players.push({name:botNames[color]===p.name?'巡旅者':botNames[color],color,avatar:(p.avatar+i)%6,bot:true,difficulty:teaching?'easy':S.levels[i-1]});
    }
    return players;
  }
  H.size=n=>{if(![2,3,4].includes(+n))return;S.size=+n;set('size',+n);F.render()};
  H.level=id=>{
    const [i,level]=String(id).split('-');
    if(S.screen!=='setup'||!['1','2','3'].includes(i)||+i>=S.size||!Object.keys(F.tactics).includes(level))return;
    S.levelSeat=+i;S.levels[i-1]=level;set('levels',S.levels);F.render();
  };
  H.solo=()=>{S.mode='solo';S.plan=F.plans?.read()||{};F.go('setup')};
  H.home=()=>{F.practice?.clear();F.lan?.idle?.();S.sheet='';S.focus=S.pick=null;S.local=S.v=null;S.teaching=false;S.lastReplay=null;S.mode='solo';S.tutorialGame=false;S.matchId=null;F.go('home');F.notices?.home()};
  H.lan=()=>F.lan?.open();
  F.enterRegistration=()=>{
    if(!S.firstVisit||!F.pages.register)return false;
    if(!S.registration)S.registration={...S.profile,name:''};
    const prev=!S.remote&&saves().find(x=>x.state.phase!=='end')?.state;
    S.priorSave=prev?`${prev.players.length} 人桌 · 第 ${prev.round} 回合`:'';
    F.go('register');
    return true;
  };
  F.completeRegistration=profile=>{
    if(S.screen!=='register'||!S.firstVisit)return;
    const name=clean(profile.name);
    if(!name){toast('请填写昵称');$('registerName')?.focus();return}
    S.profile={name,avatar:profile.avatar,color:profile.color};
    const stored=F.saveIdentity?F.saveIdentity(S.profile):set('profile',S.profile);
    S.firstVisit=false;S.registration=null;
    if(S.remote){F.go('lan');F.lan.open()}
    else H.briefing();
    if(!stored)toast('档案仅本次有效，浏览器未允许本地存储',5000);
  };
  H.briefing=()=>{
    S.briefingStep=0;F.go('briefing');
  };
  F.finishBriefing=mode=>{
    if(S.screen!=='briefing')return;
    if(mode==='guided')H.newSolo('guided');else H.home();
  };
  H.profile=()=>{S.addingProfile=false;S.draft={...S.profile};F.open('profile')};
  F.dialogs.profile=()=>{
    const d=S.draft;
    return dialog(S.addingProfile?'新建档案':'拓荒者档案',`<div class="pf-layout"><div class="identity-edit"><label>昵称<input id="nickname" type="text" autocomplete="off" maxlength="12" placeholder="输入昵称" value="${esc(d.name)}"></label>${F.titleField?.()||''}
      <div class="profile-field"><span>头像　<small>${faceNames[d.avatar]}</small></span><div class="face-pick">${faceNames.map((v,i)=>btn('avatar',i,face(i),d.avatar===i?'selected':'',false,v,d.avatar===i)).join('')}</div></div>
      <div class="profile-field"><span>棋子颜色　<small>${colorNames[d.color]}色</small></span><div class="swatches">${colors.map((v,i)=>btn('color',i,`<span style="background:${v}">${d.color===i?icon('tick'):''}</span>`,d.color===i?'selected':'',false,colorNames[i]+'色',d.color===i)).join('')}</div></div></div>${F.profilePanel?.()||''}</div>`,
      (F.accountButton?.()||'')+btn('dismiss','','取消','plain')+btn('saveProfile','',S.addingProfile?'创建并使用':'保存档案','gold'),'profile-editor pf-dialog'+(S.addingProfile?' pf-new':''));
  };
  H.avatar=v=>{S.draft.avatar=+v;F.overlay()};
  H.color=v=>{S.draft.color=+v;F.overlay()};
  H.saveProfile=()=>{
    if(S.modal!=='profile'||!S.draft)return;
    const name=clean($('nickname').value);
    if(!name){toast('请填写昵称');$('nickname').focus();return}
    const card={...S.draft,name};
    const ok=F.saveIdentity?F.saveIdentity(card,S.addingProfile):set('profile',card);
    if(!ok&&S.addingProfile)return toast('未能创建档案，请检查本地存储。');
    if(!F.saveIdentity)S.profile=card;
    S.firstVisit=false;S.addingProfile=false;
    S.modal=null;F.render();toast(ok?'档案已保存':'档案仅本次有效，浏览器未允许本地存储');
    if(S.room?.phase==='lobby')return F.lan?.profileChanged?.();
  };
  document.addEventListener('input',e=>{if(e.target.id==='nickname')S.draft.name=e.target.value});
  F.dialogs.settings=()=>{
    const row=(k,t,h)=>btn('toggle',k,`<span><b>${t}</b><small>${h}</small></span><i class="switch ${S.prefs[k]?'on':''}">${S.prefs[k]?'开':'关'}</i>`,'setting-row');
    return dialog('游戏设置',`<div class="settings">
      ${row('sfx','操作音效','点击按钮与落子时播放短音效')}
      ${row('motion','界面动效','菜单、卡牌与标记的过渡动画')}
      <div class="speed-setting"><b>对手行动演示</b>${tabs('playback',{normal:'正常',fast:'快速',manual:'手动',off:'关闭'},S.prefs.playback,'sm')}</div>
      ${row('confirm','地图操作确认','在地图上点选目标后先显示费用和结果')}
      ${row('updates','自动检查更新','进入主菜单时访问 GitHub，离线也可游玩')}
      </div><div class="pf-update-actions">${btn('checkUpdate','','检查更新','plain')}${btn('changelog','','更新日志','plain')}</div><div class="about">游城拓荒 · 铸基者　v${version}<br>本地试玩，使用项目内的规则书、实拍与宣传图。部分设施、事件和地图连接为试玩设计。</div>`,
      (document.fullscreenEnabled?btn('full','',icon('expand')+'切换全屏','plain'):'')+btn('dismiss','','完成','gold'),'compact');
  };
  H.toggle=k=>{S.prefs[k]=!S.prefs[k];set('prefs',S.prefs);document.body.classList.toggle('still',!S.prefs.motion);F.overlay()};
  H.playback=k=>{if(['normal','fast','manual','off'].includes(k)){S.prefs.playback=k;set('prefs',S.prefs);F.overlay()}};
  F.dialogs.saves=()=>{
    const saved=saves();
    const entries=saved.map(x=>{
      const v=x.state,t=new Date(x.time);
      const dt=`${t.getMonth()+1}/${t.getDate()} ${t.getHours()}:${String(t.getMinutes()).padStart(2,'0')}`;
      return `<div class="saved-row">${face(v.players[0].avatar)}<span><b>${esc(v.players[0].name)} · ${v.players.length} 人桌</b><small>${v.infected?'感染者':v.enterprise?'企业扩展':'基础版'} · ${v.phase==='end'?'已结束':`第 ${v.round} / 8 回合`}　${dt}</small></span>${btn('resumeSolo',x.slot,v.phase==='end'?'结算':'继续','gold')}${ib('close','删除这份存档','deleteSave',x.slot)}</div>`;
    }).join('');
    return dialog('中断与旧版对局',`${entries||'<p>暂无中断的单人对局。</p>'}<p class="about">新对局仅保留中断进度。正常散桌或结算后清除，旧版存档可在此打开。</p>`,'','compact');
  };
  H.deleteSave=id=>F.ask('删除单人存档','这份存档将从当前设备移除，无法恢复。','删除',()=>{
    set('solo.'+id,null);S.modal='saves';F.render();
  },true);
  function save(){
    if(!S.local||S.practice)return;
    if(S.local.phase==='end')return;
    const ok=set('solo.'+S.saveSlot,{time:Date.now(),slot:S.saveSlot,state:S.local,teaching:S.teaching,matchId:S.matchId,tutorial:S.tutorialGame});
    if(!ok&&!S.warn){S.warn=true;toast('本地存储不可用。请勿关闭本次对局。',5000)}
    S.saved=ok;
  }
  function begin(slot,teaching=false){
    const initial=C.create({players:roster(teaching),seed:newSeed(),...F.plans?.read(teaching?null:S.plan)});
    // 企业家从末位开始选。先把电脑的选择演示给玩家，并将进度存到真人的第一个操作。
    const replay=initial.infected?F.playback?.capture(initial):null;
    const st=initial.infected?C.advanceBots(initial,replay?.observe):initial;
    S.teaching=teaching;S.tutorialGame=teaching;S.matchId=F.newMatchId?.();S.lastReplay=null;
    S.mode='solo';S.saveSlot=slot;S.saved=false;S.local=st;S.previous=null;S.zoom=1;S.v=null;save();
    F.syncGame(C.view(st,0),replay?.finish());
  }
  H.newSolo=mode=>{
    const teaching=mode==='guided';
    const all=saves(), free=[0,1,2].find(i=>!all.some(x=>x.slot===i));
    const interrupted=all.find(x=>x.matchId&&x.state.phase!=='end');
    if(interrupted)return F.ask('已有中断的对局','开启新局将清除上一局的临时进度。也可以返回首页继续对局。','散桌并开新局',()=>begin(interrupted.slot,teaching),true);
    if(free!==undefined){begin(free,teaching);return}
    const toReplace=all.slice().reverse().find(x=>x.state.phase==='end')||all[all.length-1];
    if(toReplace.state.phase==='end'&&!teaching)begin(toReplace.slot);
    else F.ask('三份存档已满',`开始${teaching?'教学局':'新局'}将覆盖「${toReplace.state.players[0].name}」的第 ${toReplace.state.round} 回合存档。也可以去本地存档里挑选要删除的一局。`,'覆盖并开始',()=>begin(toReplace.slot,teaching),true);
  };
  H.resumeSolo=id=>{
    const saved=get('solo.'+id);
    if(!saved?.state){toast('没有找到这份存档');return}
    try{
      const st=C.advanceBots(saved.state),v=C.view(st,0);
      S.teaching=!!saved.teaching;S.tutorialGame=!!(saved.tutorial??saved.teaching);S.matchId=saved.matchId||(st.phase==='end'?null:F.newMatchId?.());S.lastReplay=null;
      S.mode='solo';S.saveSlot=+id;S.saved=false;S.local=st;S.v=null;S.previous=null;S.zoom=1;save();
      F.syncGame(v);
    }catch{toast('这份存档无法读取。已为你保留原文件。',3800)}
  };
  F.commit=async id=>{
    if(S.busy||S.replay||!S.v?.options.some(o=>o.id===id))return;
    if(S.practice)return F.practice.commit(id);
    if(S.mode==='lan'){await F.lan.act(id);return}
    S.busy=true;
    try{
      const before=S.local;
      const submitted=C.act(before,0,{id});
      const replay=F.playback?.capture(submitted);
      const after=C.advanceBots(submitted,replay?.observe);
      const view=C.view(after,0);
      S.previous=before;S.local=after;save();
      F.syncGame(view,replay?.finish());
      F.sound('piece');
    }finally{S.busy=false}
  };
  H.undo=()=>{
    if(!S.previous||S.mode!=='solo'||S.local?.phase==='end')return;
    S.local=S.previous;S.previous=null;S.v=null;S.lastReplay=null;save();F.syncGame(C.view(S.local,0));toast('已回到上一步');
  };
  H.quit=()=>{
    if(S.platform!=='windows'||S.remote&&!F.lan?.appGuest?.())return;
    const inSolo=S.mode==='solo'&&S.screen==='game'&&S.local&&!S.v?.results;
    if(inSolo&&!S.saved)save();
    if(inSolo&&!S.saved){
      F.ask('进度还未保存','这台设备没有成功写入存档。退出会丢失未保存的进度。','仍然退出',()=>F.lan.shutdown(),true);
      return;
    }
    F.ask('退出游戏',S.mode==='lan'?(S.v?.results?'退出后将离开已结算的牌桌。':S.remote?'退出后可用原档案重连。':'房间会中断，其他玩家将断开。下次启动时可恢复。'):
      (inSolo?'本局进度已保存在这台设备上，下次可以继续对局。':S.practice?'退出后可以从选关页重新练习。':'确定关闭游戏窗口吗？'),S.practice?'退出游戏':'保存并退出',()=>F.lan.shutdown());
  };
  H.teach=()=>{
    if(S.mode!=='solo'||!S.local)return;
    S.teaching=!S.teaching;save();S.modal=null;F.render();
    toast(S.teaching?'规则引导已开启。可随时在对局菜单中关闭。':'本局已关闭规则引导');
  };
  H.exitMatch=()=>{
    if(S.practice)return H.practice();
    if(S.mode==='lan')return F.lan.exit();
    if(S.v.phase==='end')return H.home();
    F.ask('确认散桌？','本局尚未结束，散桌会清除本局进度，不计入生涯。','散桌并返回',()=>{
      if(S.matchId&&get('solo.'+S.saveSlot)?.matchId===S.matchId)set('solo.'+S.saveSlot,null);
      H.home();
    },true);
  };


  H.help=(v='')=>{S.guide=+v||0;S.beforeGuide=S.modal;F.open('guide')};
  H.guide=id=>{S.guide=+id;F.overlay()};
  F.dialogs.guide=()=>{
    const block=(t,b,sym='')=>`<div class="guide-block">${sym?`<span class="seal">${mark(sym)}</span>`:''}<div><b>${esc(t)}</b><p>${esc(b)}</p></div></div>`;
    const chapters=[
      [
        ['拓荒计划','每次新开一桌，默认只玩《铸基者》。勾选「企业扩展」后，先选合作企业，入场后再从七张角色牌中保留五张。勾选「感染者」会同时开启企业扩展，增加企业家和八选五。'],
        ['选择起点','点击高亮的绿色罗盘，选择城市停靠点和事件奖励。三、四人局若从 B-01 出发，额外获得三种普通资源各 2 个。','explore'],
        ['每回合暗选一张','基础版每人起手都是雷蛇、极境、德克萨斯、坎诺特和锡人。每回合各从自己手里选 1 张盖放，允许选同一角色。头像和手牌互不影响。','first'],
        ['翻牌与回收','先手可发动策略和计谋两项效果，其他人可选一项。用完的牌进弃牌区。整回合不翻牌，收尾时收回盖牌和所有弃牌。手牌用空，下次选牌前收回弃牌。'],
        ['每人行动两轮','每轮做一次主要行动。前后都能使用角色、宣告城市样式。选中地图地点或航道可查看可用行动。','deploy'],
        ['采集和收尾','勾选要采集的地点，确认获得的资源和路费。八回合后，累计分数、区块控制和剩余资源一起计分。','rock'],
        ['双人有额外步骤','使用三人地图，起点不能选 B-01。后手可额外部署一次并获得 3 分。每回合盖牌前，双方各移除一张供应区设施。']
      ],
      [
        ['部署','将自己的一个影响力放到空位。可选航道，或没有对手城市的已探索资源点。','deploy'],
        ['调度','先选择自己的影响力，再选新的空位，可移动两次。','shift'],
        ['探索','从城市出发，按可行航道支付路费，翻开事件并放置自己的影响力。','explore'],
        ['城市移动','支付 3 源石移至相邻的可用地点，清除经过航道与终点上的对手影响力。出发点尝试留下自己的影响力。','move'],
        ['建设','选择供应区设施，支付卡牌费用，再选一个城市空格。部分设施也能只用金券购买。','build'],
        ['特殊行动','用不同设施可以重复宣告同一样式并得分。每个设施只能参与一次宣告，同一样式的特殊行动每回合只能用一次。','style'],
        ['路费结算','先决定采集哪些资源点。能花的金券以采集开始时为准，这一阶段收到的路费留到采集结束后再用。','cash']
      ],
      [
        ['区域归属','一个影响力标记计 1，停靠的城市计 2。区块内唯一领先的玩家获得对应分数，并列领先无人得分。','deploy'],
        ['资源换分','每 9 源岩、8 源石、6 异铁和每 1 至纯源石各计 1 分。各类单独结算，不足一组的部分舍去。','pure'],
        ['胜负','总分最高者获胜。同分依次比较剩余金券、至纯源石，仍相同则并列获胜。','score'],
        ['读图方法','A-01 等方牌是资源点，A1 等小牌是航道。节点旁的编号与棋子颜色对应玩家。点击标记看详情，在「区块控制」中展开计分预览。'],
        ['电脑难度','每席可以单独设定。入门多看眼前收益，标准兼顾收入和建设，困难会规划样式并争夺区块。三档按同样的规则出牌、付费和计分。'],
        ['单机提示','需要思路时点灯泡查看推荐操作，是否执行由你决定。菜单里可以查看行动记录或撤回上一步。'],
        ['鼠标和键盘','可拖动部署、调度、探索或移动到地图预览。按 M 看地图、H 看手牌、B 看供应、C 看城市、P 看玩家、L 看记录。盖牌时可在手牌页按数字选牌，再确认。']
      ],
      [
        ['开一桌','在「多人游戏」中创建房间，选好拓荒计划、真人和电脑席位。开放局域网后，同版本好友可在同一局域网内搜索、输入房间码或地址，也可扫码。','first'],
        ['开局前确认','在大厅点「拓荒计划」查看本桌规则。房主调整扩展并确认后，其他玩家需要重新准备。开局后计划锁定。'],
        ['先组桌，再开始','单机局始终独立。朋友只能在联机大厅入座。开局后不再邀请新玩家，也不能替换电脑席位。'],
        ['开始','所有真人入座并准备后，由房主开始。每个人只看自己的盖牌和手牌。房主需保持游戏运行。'],
        ['中断后','房主异常中断后可恢复原房间。主动散桌将清除本局进度。访客请用原来的设备、地址和浏览器返回。掉线的座位可交给电脑，稍后取回。'],
        ['首次连接','在 Windows 防火墙提示中只为信任的专用网络允许游戏。双方应连接同一个路由器，访客 Wi-Fi 可能会隔离设备。']
      ]
    ];
    if(F.enterprise)chapters.push(F.enterprise.guide);
    if(F.infected)chapters.push(F.infected.guide);
    const teach=F.pages.briefing&&S.screen==='home'?btn('briefing','','首局教学','plain'):
      S.mode==='solo'&&S.screen==='game'&&!S.v.results?btn('teach','',S.teaching?'关闭引导':'开启引导','plain'):'';
    return dialog('玩法指南',tabs('guide',{0:'一局流程',1:'六种行动',2:'结算与读图',3:'局域网',...(F.enterprise?{4:'企业扩展'}:{}),...(F.infected?{5:'感染者'}:{})},S.guide,'guide-tabs')+`<div class="guide-list">${(chapters[S.guide]||chapters[0]).map(x=>block(...x)).join('')}</div>`,(S.guide===5&&F.infected?btn('incBook',11,icon('cards')+'感染者原牌','plain'):btn('gallery','',icon('cards')+'原牌图鉴','plain'))+teach+btn('dismiss','','明白了','gold'),'guide');
  };
  F.dialogs.pause=()=>{
    const p=S.v;
    const item=(k,cmd,t,disabled=false,v='')=>btn(cmd,v,icon(k)+t,'plain',disabled);
    return dialog('对局菜单',`<div class="pause-meta">${info('进度',`第 ${p.round} 回合`)}${info('模式',S.practice?'实操练习':S.mode==='solo'?`${p.players.length} 人 · 单机`:'局域网')}${info('存档',S.practice?'仅记录通关':p.results?'已结算':S.mode==='lan'?'房主临时保留':S.saved?'可中断恢复':'仅本次有效')}</div><div class="pause-grid">
      ${item('book','help','玩法指南')}${item('gear','open','设置',false,'settings')}${item('log','sheet','行动记录',false,'log')}
      ${S.practice?item('load','practiceRetry','重新练习'):S.mode==='solo'?item('load','undo','撤回上一步',!S.previous||p.phase==='end'):item('lan','manage','房间管理')}
      ${S.mode==='solo'&&p.phase!=='end'?item('book','teach',S.teaching?'关闭规则引导':'开启规则引导'):''}
      ${S.lastReplay&&F.playback?item('play','replayLast','回看对手行动'):''}
      ${S.platform==='windows'&&!S.remote?item('exit','quit','退出游戏'):''}
    </div>`,btn('exitMatch','',S.practice?'返回选关':S.mode==='solo'?(p.results?'返回主菜单':'散桌并返回'):S.me===0?'解散房间':'离开房间','plain')+btn('dismiss','','继续对局','gold'),'compact');
  };
  H.manage=()=>{S.modal=null;F.overlay();return F.lan.manage()};
  const previousDismiss=H.dismiss;
  H.dismiss=()=>{
    if(S.modal==='guide'){const m=S.beforeGuide;S.beforeGuide=null;F.open(m||null);return}
    const modal=S.modal;F.notices?.skip();previousDismiss();F.notices?.dismissed(modal);
  };
  H.back=()=>{
    if(S.modal){H.dismiss();return true}
    if(S.replay){H.replaySkip();return true}
    if(S.screen==='practice'||S.practice)return F.practice.back();
    if(S.screen==='register')return false;
    if(S.screen==='briefing'){H.home();return true}
    if(S.screen==='game'){F.gameBack();return true}
    if(S.screen==='setup'){H.home();return true}
    if(S.screen!=='home'&&F.lan?.back)return F.lan.back();
    return false;
  };
  window.frontierBack=()=>!!H.back();
  let audioContext;
  F.sound=(type='tap')=>{
    if(!S.prefs.sfx)return;
    try{
      const ctx=audioContext ||= new (window.AudioContext||window.webkitAudioContext)();
      if(ctx.state==='suspended')ctx.resume().catch(()=>{});
      const osc=ctx.createOscillator(),gain=ctx.createGain(),t=ctx.currentTime;
      const piece=type==='piece';
      osc.type='sine';osc.frequency.setValueAtTime(piece?325:560,t);
      osc.frequency.exponentialRampToValueAtTime(piece?75:250,t+.04);
      gain.gain.setValueAtTime(.00001,t);gain.gain.exponentialRampToValueAtTime(piece?.11:.045,t+.004);
      gain.gain.exponentialRampToValueAtTime(.00001,t+(piece?.112:.054));
      osc.connect(gain);gain.connect(ctx.destination);osc.start(t);osc.stop(t+.12);
    }catch{/* Sound is optional on older WebViews. */}
  };
  let lastCommand='',lastTime=0;
  document.addEventListener('click',async e=>{
    const b=e.target.closest('[data-do]');
    if(!b){
      if(e.target.classList.contains('veil'))H.dismiss();
      return;
    }
    if(b.disabled||!H[b.dataset.do]||S.busy||S.replay&&!b.dataset.do.startsWith('replay'))return;
    const action=b.dataset.do,t=performance.now();
    const signature=action+'|'+(b.dataset.v||'');
    if(['commit','choose','hintGo','newSolo','exitMatch','yes'].includes(action)&&signature===lastCommand&&t-lastTime<210)return;
    lastCommand=signature;lastTime=t;
    if(action!=='toggle'||!S.prefs.sfx)F.sound();
    try {await H[action](b.dataset.v,b)}
    catch(error){console.error(error);toast(error?.message||'操作未完成，请重试',4500)}
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();H.back();return}
    if(S.replay&&F.playback?.key(e))return;
    if(e.key==='Enter'&&e.target.id==='nickname'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();H.saveProfile();return}
    if(e.key==='Tab'&&S.modal){
      const list=[...$('overlay').querySelectorAll('button:not(:disabled),input,select,[tabindex="0"]')];
      const start=list[0],end=list[list.length-1];
      if(e.shiftKey&&(document.activeElement===start||!$('overlay').contains(document.activeElement))){e.preventDefault();end?.focus()}
      else if(!e.shiftKey&&(document.activeElement===end||!$('overlay').contains(document.activeElement))){e.preventDefault();start?.focus()}
    }
  });
  window.addEventListener('error',e=>{if(e.message)toast('界面遇到问题，请重新载入并继续存档。',5000)});
  const hostPage=fileMode||F.nativeDesktop||['127.0.0.1','localhost'].includes(location.hostname);
  if(windowId||F.nativeDesktop)S.platform='windows';
  if(!hostPage||!F.enterRegistration())F.render();
  if(hostPage)F.notices?.home();
  if(F.lan?.init)Promise.resolve(F.lan.init()).catch(e=>{if(!fileMode)console.warn(e)});
})();
