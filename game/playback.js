(function(F,C){
  'use strict';
  const {S,handlers:H,esc,colors,btn,icon,mark,roleArt,face,art,dot,names}=F;
  const resources=['cash','rock','ore','iron','pure','score'];
  const by=(list,id)=>list?.find(x=>x.id===id);
  const node=(v,id)=>by(v.points,id)||by(v.routes,id);
  const uniq=list=>Array.from(new Set(list.filter(Boolean)));
  const coord=val=>typeof val==='string'&&/^[A-GR](?:-\d{2}|\d{1,2})$/.test(val);
  const reduced=()=>!S.prefs.motion||!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const delta=(p,q)=>resources.filter(k=>p[k]!==q[k]).map(k=>[k,q[k]-p[k]]);
  const compact=(v,step)=>({...v,round:step.round,cycle:step.cycle,phase:step.phase,
    phaseLabel:'对手行动',actor:step.seat,options:[],collection:null,results:null});
  function collectFrame(list,step,old,now){
    const p=old.players[step.seat],q=now.players[step.seat];
    if(!p||!q||p.seat===now.seat)return;
    const prev=list[list.length-1];
    const same=prev&&prev.seat===p.seat&&step.round===prev.round&&step.cycle===prev.cycle;
    let kind=step.kind;
    // Do not hold up play to show the computer opening a selector or ticking
    // an individual box. Only the submitted move and its public results matter.
    if(kind==='end'||kind==='back'||kind==='collect'||kind==='draft'||kind==='company'||(kind==='shift'&&!step.from))return;
    const own=F.deltaLog(old,now).filter(m=>m.seat===p.seat).map(m=>m.title);
    const changed=delta(p,q);
    if(kind==='confirm'&&step.phase==='draft')kind='keep';
    if(kind==='confirm'&&step.phase==='company')kind='alliance';
    // An unlabelled selection is a private candidate choice. In that case
    // only the eventual public effect belongs in the replay.
    if(kind==='select'&&!step.label&&!own.length&&!changed.length)return;
    if((kind==='skip'||kind==='confirm'&&step.phase!=='collect')&&!own.length&&!changed.length)return;
    if(['cover','keep','alliance'].includes(kind)&&prev?.kind===kind&&step.round===prev.round){
      prev.seats.push(p.seat);prev.after=now;return;
    }
    if(same&&(
        (kind==='place'&&prev.kind==='build'&&prev.card===step.card)||
        (kind==='event'&&['start','move','explore'].includes(prev.kind)&&prev.target===step.target)||
        (kind==='select'&&prev.kind==='reveal'&&step.reward&&!step.target&&!prev.reward)
    )){
      prev.after=now;prev.extras.push(...own);prev.cell=step.cell??prev.cell;
      if(kind==='event')prev.event=old.event;
      if(step.reward)prev.reward=step.reward;
      if(step.phase==='start'&&!['start','bonus'].includes(now.phase))prev.funding=true;
      return;
    }
    const moved=p.city&&q.city&&p.city!==q.city;
    const frame={...step,after:now,before:old,extras:own,seats:[p.seat],kind:moved?'move':kind,
      from:step.from||(moved||kind==='explore'?p.city:null),
      target:step.target||(moved?q.city:null),event:kind==='event'?old.event:null,
      funding:['start','bonus'].includes(step.phase)&&!['start','bonus'].includes(now.phase)};
    if(kind==='skip'&&frame.funding)frame.kind='bonus';
    if(kind==='confirm'&&(step.phase==='collect'||step.targets))frame.kind='harvest';
    list.push(frame);
  }
  // Each view is filtered for the local seat by the rules engine. No reference
  // to the mutable game, random seed or hidden deck is retained by the player.
  function capture(submitted){
    const frames=[];
    let old=null;
    return {
      observe(step,now){
        if(!old)old=C.view(submitted,0);
        collectFrame(frames,step,old,now);
        old=now;
      },
      finish(){return frames}
    };
  }
  function annotate(f){
    const a=f.after,p=a.players[f.seat],b=f.before,q=b.players[f.seat];
    const name=f.seats.map(i=>{
      const n=a.players[i].name;
      return a.players.some(x=>x.seat!==i&&x.name===n)?`${i+1} 号 · ${n}`:n;
    }).join('、');
    const role=f.kind==='reveal'?by(a.roles,f.card):null;
    const facility=f.card&&(by(b.supply,f.card)||by(p.grid.filter(Boolean),f.card)||b.building);
    const style=by(a.styles,f.style);
    const dest=f.target||'';
    const slot=Number.isInteger(f.cell)?`第 ${Math.floor(f.cell/3)+1} 行 · 第 ${f.cell%3+1} 列`:'';
    const extra=f.extras.filter(t=>!t.includes('获得先手')&&!t.includes('保留了盖牌'));
    const path=uniq([...(f.via||[]),f.route]).filter(v=>by(a.routes,v));
    const changed=delta(q,p);
    const gained=f.reward?Object.entries(f.reward).filter(([k,v])=>resources.includes(k)&&Number.isFinite(v)&&v!==0):[];
    const company=a.enterprise?.companies.find(c=>(p.levels?.[c.id]||0)>(q.levels?.[c.id]||0));
    const level=company?p.levels[company.id]:0;
    const details=[];
    let title='';
    switch(f.kind){
      case 'start':title='停靠 '+dest;break;
      case 'bonus':title='放弃额外部署';break;
      case 'prune':title='移除「'+(facility?.name||'设施')+'」';details.push('供应区已移除这张设施牌。'+(a.supply.length===b.supply.length?'从牌堆补充了新牌。':''));break;
      case 'cover':title=f.seats.length>1?f.seats.length+' 名对手已盖放':'盖放角色牌';details.push('对手已选好本回合的角色。翻开前，其他玩家只能看到牌背。');break;
      case 'keep':title='已保留五张角色牌';details.push('每人私下移出'+(a.infected?'三':'两')+'张角色牌，开局选择不会公开。');break;
      case 'founder':{
        const person=by(a.founders,p.founder);
        title='选择企业家「'+(person?.name||f.label)+'」';details.push(person?.detail);break;
      }
      case 'decision':{
        const choice=p.decisions?.find(d=>d.round===f.round);
        title=choice?choice.side+' 面 · '+choice.name:f.label;details.push(choice?.detail);break;
      }
      case 'tactic':title=f.label||'发动企业家能力';break;
      case 'alliance':title='确定初始企业';details.push(a.enterprise?.companies.length?'本局合作企业　'+a.enterprise.companies.map(c=>c.name).join('、'):'所有玩家选定后公开本局的四家企业。');break;
      case 'reveal':{
        title='翻开「'+(role?.name||'角色')+'」';
        const order=(f.order||'').split('').map(key=>key==='S'?'策略 · '+role?.strategyName:'计谋 · '+role?.tacticName);
        if(order.length)details.push(order.join(' → '));
        if(role)details.push((f.order||'').split('').map(k=>k==='S'?role.strategy:role.tactic).join(' '));
        break;
      }
      case 'move':title='城市移至 '+dest;details.push(extra.find(t=>t.includes('城市从'))||[f.from,...path,dest].join(' → '));break;
      case 'deploy':title='部署到 '+dest;details.push(f.phase==='bonus'?'双人局后手补偿，额外放置 1 个影响力。':(f.prompt&&f.prompt!=='选择主要行动'?f.prompt+' · ':'')+'在'+(dest.includes('-')?'资源点':'航道')+'上放置 1 个影响力。');break;
      case 'shift':title=`调度 ${f.from} → ${dest}`;details.push('把自己的影响力移至新位置。');break;
      case 'explore':title='探索 '+dest;details.push(`${path.join(' → ')}${path.length?' · ':''}路费 ${f.cost||0} 金券`);break;
      case 'build':case 'place':title=(slot?'建成':'购入')+'「'+(facility?.name||'设施')+'」';
        details.push([slot,facility?`${facility.points} 分`:''].filter(Boolean).join('　'));
        if(facility)details.push(facility.detail);
        break;
      case 'style':title='宣告「'+(style?.name||f.label)+'」';details.push(style?.detail);break;
      case 'special':title='发动「'+(style?.name||f.label)+'」';details.push(style?.detail);break;
      case 'harvest':title=f.targets?.length?`采集 ${f.targets.length} 处`:'放弃采集';
        if(f.targets?.length)details.push(f.targets.join('、')+` · 路费 ${f.cost||0} 金券`);break;
      case 'event':title='选择事件奖励';break;
      case 'remote':title=f.label;break;
      default:title=f.label||extra[0]||'结算行动';if(f.prompt&&f.prompt!==title)details.push(f.prompt);
    }
    if(company&&!f.publicOnly&&f.kind!=='alliance'){
      const reward=company.levels[level-1];
      details.push(`${company.name}　${level} 级${reward?' · '+(reward.trigger?'解锁特效　':'')+reward.detail:''}`);
    }
    if(f.event)details.push(`「${f.event.name}」· 每次产出 ${f.event.amount} ${names[f.event.resource]}`);
    if(f.kind==='start'&&dest==='B-01')details.push('起点额外奖励，源岩、源石和异铁各 2 个。');
    if(f.funding)details.push('按座次发放起始金券'+(a.players.length===2?'，后手另得 3 分。':'。'));
    const impact=delta(b.players[a.seat],a.players[a.seat]);
    const areas=a.areas.filter((x,i)=>x.winner!==b.areas[i]?.winner&&x.winner===f.seat);
    const gainedAreas=areas.map(x=>x.id).join('、');
    return {...f,p,name,role,facility,style,path,title,partner:company,details:uniq(details),
      deltas:f.funding?gained:changed,impact:f.funding?[]:impact,gainedAreas};
  }
  function targetsFor(f){
    return uniq([f.target,...(f.targets||[])]).filter(id=>coord(id)&&node(f.after,id));
  }
  function travel(f){
    if(!f.from||!node(f.after,f.from)||!node(f.after,f.target))return [];
    const ids=[f.from];
    if(f.kind!=='shift')for(let i=0;i<f.path.length;i++){
      const r=by(f.after.routes,f.path[i]),prev=by(f.after.routes,f.path[i-1]);
      const common=prev?.points.find(k=>r.points.includes(k)&&k!==f.target&&k!==f.from);
      if(common)ids.push(common);
      ids.push(r.id);
    }
    ids.push(f.target);
    return ids.map(id=>node(f.after,id).xy);
  }
  const marker=p=>['blue','red','yellow','green','blue','green'][p.color]||'blue';
  function mapLayer(f){
    const ids=targetsFor(f),points=travel(f);
    const moving=points.length>1;
    const trail=moving?`<svg class="rp-trail" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${points.map(x=>x.join(',')).join(' ')}" pathLength="100"/></svg>`:'';
    const ink=' rp-ink-'+f.p.color;
    const content=f.kind==='move'?art('city-'+marker(f.p),'rp-mini-city'+ink):f.kind==='shift'?art('influence-'+marker(f.p),'rp-mini-cube'+ink):mark('explore');
    const fly=moving&&!reduced()?`<div class="rp-traveler ${f.kind}" aria-hidden="true">${content}</div>`:'';
    const rings=ids.map(id=>{
      const pos=node(f.after,id);
      return `<i class="rp-ping" aria-hidden="true" style="left:${pos.xy[0]}%;top:${pos.xy[1]}%"></i>`;
    }).join('');
    return trail+fly+rings;
  }
// A network client gets a public snapshot, not the intermediate decisions.
  // Keep simultaneous effects together and never infer a face-down identity.
  function remote(before,after){
    const frames=[];
    for(const {seat,title,round} of F.deltaLog(before,after)){
      const p=after.players[seat];
      if(!p||seat===after.seat)continue;
      const label=title.replace(/。$/,'');
      if(!label||label==='获得先手'||label==='已盖放'&&after.phase==='cover')continue;
      const prev=frames[frames.length-1];
      const targets=(label.match(/[A-GR](?:-\d{2}|\d{1,2})/g)||[]).filter(id=>node(after,id));
      if(prev&&prev.round===round&&prev.seat===p.seat&&prev.kind==='remote'&&label!=='已盖放'&&prev.extras.length<3){
        prev.extras.push(label);prev.targets.push(...targets);continue;
      }
      const kind=label==='已盖放'?'cover':'remote';
      frames.push({kind,seat:p.seat,seats:[p.seat],round,cycle:before.cycle,phase:before.phase,
        before,after,targets,extras:[],label,publicOnly:true});
    }
    return frames;
  }
  const current=()=>S.replay?.frames[S.replay.index];
  function caption(){
    const f=current();
    return `<div class="rp-band">${f.seats.map(i=>face(f.after.players[i].avatar)).join('')}
      <div><small>${esc(f.name)}</small><b>${esc(f.title)}</b></div>
      ${f.gainedAreas&&!f.publicOnly?`<span>${esc(f.gainedAreas)} 区领先</span>`:''}</div>`;
  }
  function artwork(f,facilityArt){
    if(f.kind==='cover'||f.kind==='keep')return `<div class="rp-backs">${f.seats.map((seat,i)=>`<img src="assets/back.png" alt="${f.kind==='cover'?'已盖放':'已选好五张手牌'}" style="--i:${i}">`).join('')}</div>`;
    if(f.kind==='alliance'&&F.enterprise&&f.after.enterprise?.companies.length)return `<div class="rp-firms">${f.after.enterprise.companies.map(c=>F.enterprise.brand(c.id)).join('')}</div>`;
    if(f.role)return `<div class="rp-flip"><img src="assets/back.png" alt="">${roleArt(f.role.id)}</div>`;
    if(f.partner&&F.enterprise)return `<div class="rp-firms">${F.enterprise.brand(f.partner.id)}</div>`;
    if(f.facility)return `<div class="rp-facility">${facilityArt(f.facility)}</div>`;
    if(f.style&&F.original[f.style.id])return art(f.style.id,'rp-style');
    if(f.kind==='start'||f.kind==='move')return art('city-'+marker(f.p),'rp-city rp-ink-'+f.p.color);
    const symbol=['deploy','shift','explore','build','style','special'].includes(f.kind)?mark(f.kind):
      f.kind==='harvest'?['rock','ore','iron'].map(t=>mark(t)).join(''):f.kind==='event'?mark('explore'):icon(f.publicOnly?'people':'cards');
    return `<div class="rp-symbol">${symbol}</div>`;
  }
  function changes(title,list){
    return list.length?`<div class="rp-changes"><small>${title}</small>${list.map(([k,v])=>`<b class="${v<0?'paid':'earned'}">${mark(k)}${v>0?'+':''}${v}</b>`).join('')}</div>`:'';
  }
  function panel(facilityArt){
    const r=S.replay,f=current(),last=r.index===r.frames.length-1;
    const name=f.publicOnly?'联机动态':'对手行动';
    const detail=f.publicOnly&&f.kind==='remote'?f.extras:f.details;
    const meter=r.frames.map((_,i)=>`<i class="${i<r.index?'past':i===r.index?'here':''}"></i>`).join('');
    return `<aside class="console rp-panel" aria-label="${name}">
      <header class="rp-head"><b>${icon('play')}${name}</b><span>${r.index+1} / ${r.frames.length}</span></header>
      <div class="rp-meter">${meter}</div>
      <div class="rp-content" aria-live="polite" aria-atomic="true">
        <div class="rp-picture">${artwork(f,facilityArt)}</div>
        <div class="rp-text">
          <div class="rp-actor">${f.seats.map(i=>dot(f.after.players[i])).join('')} ${esc(f.name)}</div>
          <h2>${esc(f.title)}</h2>
          ${detail.map(s=>`<p>${esc(s)}</p>`).join('')}
          ${f.publicOnly?'':changes('对手',f.deltas)+changes('你',f.impact)}
        </div>
      </div>
      <footer class="rp-actions">
        <div>${btn('replayPrev','',icon('back'),'plain',!r.index,'上一步')}
        ${btn('replayPause','',r.paused?icon('play')+'继续':'暂停','plain pause',false,r.paused?'继续播放':'暂停播放')}
        ${btn('replayNext','',last?'完成':`下一步${icon('next')}`,'gold',false,last?'完成回放':'下一步')}</div>
        <div>${btn('replaySpeed','',r.fast?'2× 倍速':'1× 倍速','rp-link',false,'切换倍速')}
        ${btn('replaySkip','',r.review?'结束回看':'跳过演示','rp-link')}</div>
      </footer></aside>`;
  }
  function animate(w,a){
    const f=current(),dest=targetsFor(f)[0],focus=dest||f.p.city;
    const xy=node(f.after,focus)?.xy;
    if(xy)w.scrollTo(a.offsetWidth*xy[0]/100-w.clientWidth/2,a.offsetHeight*xy[1]/100-w.clientHeight/2);
    const chip=a.querySelector?.('.rp-traveler');
    if(!chip?.animate||reduced())return;
    const frames=travel(f).map(([x,y])=>({left:x+'%',top:y+'%'}));
    chip.animate(frames,{duration:S.replay.fast?475:960,easing:'ease-in-out',fill:'both'});
  }
  let timer;
  function clear(){
    clearTimeout(timer);timer=undefined;S.replay=null;
  }
  function present(){
    clearTimeout(timer);
    const r=S.replay,f=current();
    if(!f||S.screen!=='game')return clear();
    F.render();
    if(r.paused)return;
    const duration=f.kind==='cover'?1350:f.kind==='reveal'||f.facility||f.publicOnly&&f.extras.length?2850:2050;
    timer=setTimeout(()=>{
      if(S.replay===r&&S.screen==='game'&&!r.paused)forward();
    },r.fast?Math.round(duration/2):duration);
  }
  function start(frames,review=false){
    clear();
    S.replay={frames,index:0,review,paused:S.prefs.playback==='manual',fast:S.prefs.playback==='fast'};
    present();
    return true;
  }
  function offer(frames){
    if(!frames?.length){
      if(S.replay&&S.mode==='lan'&&!S.modal)return true;
      if(S.replay)clear();
      return false;
    }
    const steps=frames.map(annotate);
    S.lastReplay=steps;
    if(S.modal||S.prefs.playback==='off'||S.mode==='lan'&&(S.pick||S.inspected||S.more||S.sheet==='log')){
      clear();return false;
    }
    if(S.mode==='lan'&&S.replay&&!S.replay.review){
      const r=S.replay;
      if(r.frames.length+steps.length<=30){
        r.frames=r.frames.concat(steps);
        S.lastReplay=r.frames;
        F.render();
        return true;
      }
    }
    return start(steps);
  }
  function forward(){
    const r=S.replay;
    if(!r)return;
    if(r.index===r.frames.length-1)return H.replaySkip();
    r.index++;present();
  }
  H.replaySkip=()=>{if(S.replay){clear();F.render()}};
  H.replayNext=()=>{if(S.replay){S.replay.paused=true;forward()}};
  H.replayPrev=()=>{if(S.replay?.index){S.replay.paused=true;S.replay.index--;present()}};
  H.replayPause=()=>{if(S.replay){S.replay.paused=!S.replay.paused;present()}};
  H.replaySpeed=()=>{if(S.replay){S.replay.fast=!S.replay.fast;present()}};
  H.replayLast=()=>{
    if(!S.lastReplay?.length||S.busy||S.screen!=='game'||S.replay)return;
    S.modal=null;start(S.lastReplay,true);
  };
  function key(e){
    if(!S.replay||S.modal||e.isComposing||e.ctrlKey||e.altKey||e.metaKey)return false;
    if(e.key===' '&&e.target?.closest?.('button'))return false;
    const fn={' ':H.replayPause,ArrowLeft:H.replayPrev,ArrowRight:H.replayNext}[e.key];
    if(!fn)return false;
    e.preventDefault();if(!e.repeat)fn();return true;
  }
  F.playback={capture,remote,offer,current,clear,mapLayer,targetsFor,caption,panel,animate,key,
    view(){const f=current();return compact(f.after,f)}};
})(window.FrontierUI,window.FrontierCore);
