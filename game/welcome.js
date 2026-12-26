(function(F){
  'use strict';
  const {S,$,btn,esc,clean,icon,face,faceNames,colors,colorNames,mark,handlers:H}=F;
  const portraits=['liskarm','elysium','texas','cannot','tin'];
  const composing=new WeakSet();
  const registerActive=()=>S.screen==='register' && !S.modal && !S.busy && S.registration;
  const steps=done=>`<header class="welcome-head">
    ${F.logo}
    <div class="welcome-route" aria-hidden="true">
      <span class="${done?'done':'current'}"><b>${done?icon('tick'):'01'}</b>拓荒登记</span>
      <i></i><span class="${done?'current':''}"><b>02</b>首局指南</span>
    </div>
    <div>${S.platform==='windows'&&!S.remote?btn('quit','',icon('exit')+'退出游戏','link-light'):''}</div>
  </header>`;

  function pass(d){
    const portrait=d.avatar===5?face(5):F.roleArt(portraits[d.avatar]);
    return `<div class="welcome-pass" style="--pc:${colors[d.color]}" aria-hidden="true">
      <div class="wp-banner">${mark('first')}<b>拓荒者通行证</b></div>
      <div class="wp-picture">${portrait}</div>
      <div class="wp-identity"><span id="registerPreview">${esc(clean(d.name)||'待填写昵称')}</span></div>
      <div class="wp-foot"><i></i>${colorNames[d.color]}色棋子<span></span>${faceNames[d.avatar]}</div>
    </div>`;
  }
  F.pages.register=()=>{
    const d=S.registration;
    const avatars=faceNames.map((name,i)=>btn('registerAvatar',i,
      face(i)+`<i>${icon('tick')}</i>`,'wr-avatar',false,name,i===d.avatar)).join('');
    const pieces=colors.map((color,i)=>btn('registerColor',i,
      `<span style="--pc:${color}">${icon('tick')}</span>`,'wr-piece',false,colorNames[i]+'色',d.color===i)).join('');
    return `<section class="welcome-view" id="welcomeView" aria-labelledby="welcomeTitle">
      ${steps(false)}
      <div class="welcome-wrap">
        <div class="wr-preview" id="registerPass">${pass(d)}</div>
        <section class="welcome-sheet paper wr-sheet">
          <div class="welcome-title"><h1 id="welcomeTitle">创建角色</h1><span>本地档案</span></div>
          <p class="wr-note">${S.priorSave?'已找到存档「'+esc(S.priorSave)+'」。创建后可在主菜单继续。':'昵称和头像可以随时修改。选头像不会改变你的角色牌。'}</p>
          <div class="wr-field">
            <div class="wr-label"><label for="registerName">昵称</label><small id="registerCount">${Array.from(d.name).length} / 12</small></div>
            <div class="wr-name">
              <input type="text" id="registerName" placeholder="输入昵称" value="${esc(d.name)}" autocomplete="off" spellcheck="false" enterkeyhint="done" required aria-describedby="registerCount registerError">
              ${btn('registerRandom','',icon('load')+'随机','plain',false,'随机昵称')}
            </div>
            <span id="registerError" role="alert"></span>
          </div>
          <div class="wr-field" role="group" aria-label="头像">
            <div class="wr-label">头像<small id="registerAvatarName">${faceNames[d.avatar]}</small></div>
            <div class="wr-choices">${avatars}</div>
          </div>
          <div class="wr-field" role="group" aria-label="棋子颜色">
            <div class="wr-label">棋子颜色<small id="registerColorName">${colorNames[d.color]}色</small></div>
            <div class="wr-choices">${pieces}</div>
          </div>
          <footer class="welcome-actions">${btn('registerConfirm','','创建角色'+icon('next'),'gold')}</footer>
        </section>
      </div>
    </section>`;
  };

  function choose(kind,value){
    const d=registerActive(), n=Number(value);
    if(!d||!Number.isInteger(n)||n<0||n>=colors.length)return;
    d[kind]=n;
    // Keep the active text input, scroll position and keyboard focus intact.
    const card=$('registerPass');
    if(!card){F.render();return}
    card.innerHTML=pass(d);
    const isFace=kind==='avatar';
    $(isFace?'registerAvatarName':'registerColorName').textContent=isFace?faceNames[n]:colorNames[n]+'色';
    const action=isFace?'registerAvatar':'registerColor';
    for(const el of $('welcomeView').querySelectorAll(`[data-do="${action}"]`))
      el.setAttribute('aria-pressed',String(+el.dataset.v===n));
  }
  H.registerAvatar=v=>choose('avatar',v);
  H.registerColor=v=>choose('color',v);

  function syncName(input){
    const d=registerActive();
    if(!d||!input||input.id!=='registerName'||composing.has(input))return;
    const raw=Array.from(input.value);
    // Limit Unicode code points after IME commit, not keystrokes or UTF-16 units.
    if(raw.length>12)input.value=raw.slice(0,12).join('');
    d.name=input.value;
    input.removeAttribute?.('aria-invalid');
    const preview=$('registerPreview'), counter=$('registerCount'), error=$('registerError');
    if(preview)preview.textContent=clean(d.name)||'待填写昵称';
    if(counter)counter.textContent=Math.min(raw.length,12)+' / 12';
    if(error)error.textContent='';
  }
  H.registerRandom=()=>{
    const d=registerActive(),input=$('registerName');
    if(!d||!input||composing.has(input))return;
    const names=['沙海来客','逐星者','风铃','远山来信','拾荒旅人','橙灯','暮色领航员','云间信使','山麓','寻路人'];
    const pool=names.filter(n=>n!==d.name);
    d.name=input.value=pool[Math.floor(Math.random()*pool.length)];
    syncName(input);
  };
  H.registerConfirm=()=>{
    const d=registerActive(),input=$('registerName');
    if(!d||composing.has(input))return;
    const name=clean(input?.value??d.name);
    if(!name){
      const error=$('registerError');
      if(error)error.textContent='请填写昵称';
      else F.toast('请填写昵称');
      input?.setAttribute?.('aria-invalid','true');
      input?.focus?.();
      return;
    }
    return F.completeRegistration({name,avatar:d.avatar,color:d.color});
  };
  document.addEventListener('compositionstart',e=>{
    if(e.target?.id==='registerName')composing.add(e.target);
  });
  document.addEventListener('compositionend',e=>{
    if(e.target?.id!=='registerName')return;
    composing.delete(e.target);
    syncName(e.target);
  });
  document.addEventListener('input',e=>{
    if(e.target?.id==='registerName'&&!e.isComposing)syncName(e.target);
  });
  document.addEventListener('keydown',e=>{
    if(e.target?.id!=='registerName'||e.key!=='Enter'||e.isComposing||e.keyCode===229||
       composing.has(e.target)||e.repeat||!registerActive())return;
    e.preventDefault();
    H.registerConfirm();
  });

  F.pages.briefing=()=>{
    const p=S.profile;
    const row=(symbol,title,body)=>`<li><span aria-hidden="true">${symbol}</span><div><h3>${title}</h3><p>${body}</p></div></li>`;
    return `<section class="welcome-view wb-view" aria-labelledby="welcomeTitle">
      ${steps(true)}
      <div class="welcome-wrap">
        <section class="wb-goal">
          <div class="wb-player" style="--pc:${colors[p.color]}">${face(p.avatar)}<b>${esc(p.name)}</b></div>
          <h1 id="welcomeTitle">如何赢下第一局</h1>
          <p>驾驶你的移动城市，争夺资源和航道。<br><strong>第 8 回合</strong>结束时，总分最高者获胜。</p>
          <div class="wb-score">
            <span>${mark('score')}拓荒分</span><b>+</b><span>${mark('deploy')}区块控制</span><b>+</b><span>${mark('rock')}剩余资源</span>
          </div>
          <p class="wb-tip">城市算 2 点影响力，每枚标记算 1 点。<br>只有独自领先，才能拿到这个区块的分数。</p>
        </section>
        <section class="welcome-sheet paper wb-sheet">
          <div class="welcome-title"><h2>第一回合</h2><span>双人局</span></div>
          <ol class="wb-turn">
            ${row(F.art('compass-green','wb-compass'),'选择起点','点击高亮的绿色罗盘，确认城市停靠，再选一项事件奖励。')}
            ${row(icon('cards'),'移除设施，再选牌盖放','每人起手相同的 5 张牌。双人局每回合先各移除一张供应区设施，再从自己手中暗选一张角色牌。')}
            ${row(mark('build'),'轮流行动两轮','每轮做一次主要行动，前后可以翻牌。若还有可选操作，可点「结束本轮」交给下一位。')}
            ${row(mark('ore'),'采集和收尾','勾选资源点，先付路费再拿资源。整回合没翻牌，就收回盖牌和角色弃牌。')}
          </ol>
          <footer class="welcome-actions">
            ${btn('briefFinish','home','返回主菜单','plain')}
            ${btn('briefFinish','guided','开始教学局'+icon('next'),'gold')}
          </footer>
        </section>
      </div>
    </section>`;
  };
  H.briefFinish=where=>{
    if(S.screen==='briefing'&&!S.modal&&!S.busy&&(where==='home'||where==='guided'))return F.finishBriefing(where);
  };
})(window.FrontierUI);
