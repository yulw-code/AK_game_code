(function(F){
  'use strict';
  const {S,get,set,btn,face,esc,colors,icon,dialog,handlers:H,toast}=F;
  const titles=['初来乍到','荒原开拓者','城市规划师','远行商人','边境领航员','移动城主'];
  // Keep identifiers and statistics out of the public profile entirely.
  const key='localProfiles';
  const uid=()=>Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join('');
  const validId=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
  const clean=p=>({
    name:F.clean(p.name)||'拓荒者',
    avatar:Number.isInteger(p.avatar)&&F.faceNames[p.avatar]?p.avatar:0,
    color:Number.isInteger(p.color)&&colors[p.color]?p.color:0,
    title:titles.includes(p.title)?p.title:titles[0]
  });
  const stored=get(key);
  let list=Array.isArray(stored?.list)?stored.list.filter(x=>validId(x?.id)&&x.profile?.name).slice(0,8):[];
  let active=list.find(x=>x.id===stored?.active)||list[0];
  function activate(account){
    active=account;
    S.profile=clean(account.profile);
    S.firstVisit=false;
    // The original profile retains its pre-0.1.6 keys, including old saves.
    F.setScope(account===list[0]?'':account.id);
  }
  if(active)activate(active);
  else if(!S.firstVisit){
    const account={id:uid(),profile:clean(get('profile')),created:Date.now()};
    list=[account];activate(account);
    set(key,{active:account.id,list});
  }
  F.profileId=()=>active?.id||'';
  F.rememberHost=on=>set('hostOwner',on?F.profileId():null);
  F.ownsRecovery=()=>!get('hostOwner')||get('hostOwner')===F.profileId();
  const canSwitch=()=>!S.room&&!S.remote&&['home','setup'].includes(S.screen);
  function persist(profile,create=false){
    const card=clean(profile);
    const next=active&&!create?{...active,profile:card}:{id:uid(),profile:card,created:Date.now()};
    const records=active&&!create?list.map(a=>a===active?next:a):list.concat(next);
    if(records.length>8)return false;
    const ok=set(key,{active:next.id,list:records});
    if(!ok&&create)return false;
    list=records;activate(next);
    // Backwards-compatible public cache, used for explicit browser hand-offs.
    return set('profile',card)&&ok;
  }
  F.saveIdentity=(profile,create)=>persist(profile,create);
  H.accounts=()=>{if(canSwitch())F.open('accounts')};
  H.switchAccount=id=>{
    if(!canSwitch())return;
    const target=list.find(a=>a.id===id);
    if(!target||!set(key,{active:id,list}))return toast('无法切换，请检查本地存储。');
    activate(target);set('profile',S.profile);S.modal=null;F.render();
    toast('已切换至 '+S.profile.name);
    F.notices?.home();
  };
  H.createAccount=()=>{
    if(!canSwitch()||list.length>=8)return;
    S.addingProfile=true;
    S.draft={name:'',color:list.length%6,avatar:list.length%6,title:titles[0]};
    F.open('profile');
  };
  H.profileTitle=value=>{
    if(titles.includes(value)&&S.modal==='profile')S.draft.title=value;
  };
  document.addEventListener('change',event=>{
    if(event.target?.id==='profileTitle')H.profileTitle(event.target.value);
  });
  const career=()=>get('career.'+F.profileId(),{});
  const number=n=>Number.isSafeInteger(n)?n:0;
  function totals(){
    const x=career(),count=number(x.count);
    return [['总对局',count],['获得第一',number(x.wins)],['最高分',count?number(x.best):'—'],['平均分',count?(number(x.sum)/count).toFixed(1):'—'],
      ['单人',count-number(x.lan)],['多人',number(x.lan)]];
  }
  F.dialogs.accounts=()=>dialog('切换拓荒者',`<p class="pf-hint">每份档案独立记录成绩、练习进度和临时对局。</p><div class="pf-list">${list.map((a,i)=>{
    const p=clean(a.profile);
    return btn('switchAccount',a.id,face(p.avatar)+`<span><b><i style="background:${colors[p.color]}"></i>${esc(p.name)}</b><small>档案 ${String(i+1).padStart(2,'0')}　·　${esc(p.title)}</small></span>`+(active===a?'使用中':icon('next')),'plain',active===a);
  }).join('')}</div>`,btn('profile','','返回','plain')+btn('createAccount','',icon('plus')+'新建档案','gold',list.length>=8),'compact','本机档案　'+list.length+' / 8');
  F.titleField=()=>`<label>称号<select id="profileTitle">${titles.map(t=>`<option${S.draft.title===t?' selected':''}>${t}</option>`).join('')}</select></label>`;
  F.profilePanel=()=>{
    if(S.addingProfile)return '';
    const last=career().recent;
    return `<aside class="pf-records"><h3>生涯统计 <small>仅自己可见</small></h3>
      <div class="pf-totals">${totals().map(([l,v])=>`<div><small>${l}</small><strong>${v}</strong></div>`).join('')}</div>
      <h3>最近对局</h3>${Array.isArray(last)&&last.length?last.slice(0,4).map(r=>`<div class="pf-game"><span>${r.lan?'多人':'单人'} · ${esc(r.mode)}</span><span>第 ${number(r.rank)} 名</span><b>${number(r.score)} 分</b></div>`).join(''):'<p>完整打完一局后，这里会显示成绩。教学与练习不计入统计。</p>'}</aside>`;
  };
  F.accountButton=()=>canSwitch()&&!S.addingProfile?btn('accounts','',icon('people')+'切换档案','plain'):'';
  F.newMatchId=uid;
  F.previousResult=r=>{
    if(S.mode!=='lan'||!r||!Number.isSafeInteger(r.gameNo)||r.gameNo!==S.room?.gameNo-1)return;
    F.recordResult({results:[{...r,seat:S.me}],seat:S.me,enterprise:r.enterprise,infected:r.infected},r.gameNo);
  };
  F.recordResult=(v,gameNo=S.room?.gameNo)=>{
    if(!active||S.practice||S.mode==='solo'&&S.tutorialGame||!v?.results)return;
    const lan=S.mode==='lan';
    const id=lan&&S.room?.id?'lan.'+S.room.id+'.'+gameNo:lan?null:S.matchId;
    const row=v.results.find(r=>r.seat===v.seat);
    if(!id||!row||!Number.isSafeInteger(row.total))return;
    const old=career(),seen=Array.isArray(old.seen)?old.seen:[];
    if(seen.includes(id))return;
    const record={lan,score:row.total,rank:row.rank,mode:v.infected?'感染者':v.enterprise?'企业扩展':'基础版'};
    const result={count:number(old.count)+1,wins:number(old.wins)+(row.won?1:0),
      lan:number(old.lan)+(lan?1:0),best:old.count?Math.max(number(old.best),row.total):row.total,
      sum:number(old.sum)+row.total,seen:[id,...seen].slice(0,128),
      recent:[record,...(Array.isArray(old.recent)?old.recent:[])].slice(0,4)};
    if(!set('career.'+active.id,result))toast('本地存储不足，未能记录本局成绩。');
  };
})(window.FrontierUI);
