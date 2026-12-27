(function(F){
  'use strict';
  const {S,btn,esc,icon,dot,handlers:H}=F;
  const path='reference/infected/';
  const rounds=[1,3,5,7];
  // The order of A/B sides differs between the photographed sheets.
  const founders={
    pioneer:{short:'拓荒企业家',field:'积蓄源石',hint:'从召回的标记中攒下至纯源石，或把影响力放回地图。',color:'#79664e',plates:[19,21],sides:'AAAA'},
    agnes:{short:'艾格尼丝',field:'机动部署',hint:'积攒指令，把战术行动穿插在常规行动之间，争夺关键区块。',color:'#903d35',plates:[22,23],sides:'ABBA'},
    tiago:{short:'蒂亚戈',field:'基金投资',hint:'预留资源和金券，在收尾阶段投资掷骰，争取更多收益。',color:'#4a693d',plates:[28,29],sides:'AAAA'},
    paul:{short:'保罗',field:'帮派势力',hint:'调配帮派标记，利用影响力的变化为城市补给。',color:'#355477',plates:[24,25],sides:'ABBB'},
    martin:{short:'马丁',field:'叠放建设',hint:'在已有设施上继续建设，规划城市布局与样式。',color:'#85631a',plates:[26,27],sides:'AAAA'}
  };
  const rolePlates={
    amiya:14,gavialAlter:13,jessicaAlter:13,silenceAlter:13,muelsyse:13,
    hellagur:12,swire:12,ceobe:12,lin:12,morphA:14,morphB:14,morphC:14
  };
  const roleArt=id=>{
    if(!Object.hasOwn(rolePlates,id))return '';
    const asset=/^morph/.test(id)?'muelsyse':id;
    const label=S.v?.roles?.find(r=>r.id===id)?.name||'感染者角色牌';
    return `<span class="sprite role-art inc-role" role="img" aria-label="${esc(label)}" style="background-image:url(${path}${asset}.png)"></span>`;
  };
  // Reuse the visible illustration of an identical building when the other
  // colours are behind it. The price, points and colour come from the game.
  const buildings={
    settlement:[16,382,399,316,257],rhodesOffice:[16,890,368,304,261],
    'urban-red':[18,331,203,208,177],'urban-blue':[18,650,189,208,172],
    'urban-yellow':[18,974,186,202,175],coreTower:[18,590,637,282,203]
  };
  const diagrams={districtOffice:[124,631,106,106],newBuildings:[772,621,147,98],corporateOffice:[138,216,113,113]};
  function pattern(st){
    if(!Object.hasOwn(diagrams,st.id))return '';
    return F.crop('@infected/cards17.jpg',1365,1024,diagrams[st.id],'printed-pattern inc-diagram',st.name+'的原版样式');
  }
  function beneath(f){
    return (f?.beneath||[]).flatMap(item=>[item.name,...beneath(item)]);
  }
  function facility(f){
    const key=f.effect==='urban'?'urban-'+f.color:f.effect;
    if(!Object.hasOwn(buildings,key))return '';
    const [plate,x,y,w,h]=buildings[key];
    const sprite=F.crop('@infected/cards'+plate+'.jpg',1365,1024,[x,y,w,h],'f-print',f.name,true);
    return '<span class="f-art original" style="--aspect:'+w/h+';--turn:0deg">'+sprite+'</span>';
  }
  const face=id=>Object.hasOwn(founders,id)?`<img class="inc-face" src="${path}${id}.png" alt="">`:'';
  const byId=(v,id)=>v.founders?.find(f=>f.id===id);
  const findPhoto=(id,round,side)=>{
    const item=founders[id];
    if(!item)return 11;
    return item.plates[round&&side&&item.sides[rounds.indexOf(round)]!==side?1:0];
  };
  const plates=[
    [11,'合作企业','罗德岛制药、岩蹄安保、梅兰德基金会'],
    [12,'干员特派 Ⅰ','赫拉格、林、诗怀雅、刻俄柏'],
    [13,'干员特派 Ⅱ','百炼嘉维尔、淬羽赫默、涤火杰西卡、缪尔赛思'],
    [14,'阿米娅与流形','阿米娅，缪尔赛思的三张流形角色牌'],
    [15,'授勋牌','梅兰德基金会的四份授勋'],
    [16,'设施供应','临时聚居点、罗德岛办事处'],
    [17,'城市样式','新增的Ⅰ级与Ⅱ级样式'],
    [18,'城市化区域','马丁的专属设施和核心指挥塔']
  ];
  for(const f of Object.values(founders))f.plates.forEach((photo,i)=>{
    const front=f.sides.split('').map(x=>i?(x==='A'?'B':'A'):x);
    plates.push([photo,f.short+' '+(i?'Ⅱ':'Ⅰ'),rounds.map((r,k)=>'第 '+r+' 回合 '+front[k]).join('　')]);
  });
  plates.sort((a,b)=>a[0]-b[0]);
  const book=(page=11,label='原牌')=>btn('incBook',page,icon('book')+label,'inc-book',false,'查阅感染者实拍原牌');
  let page=11,back=null,zoom=false;
  const index=()=>plates.findIndex(a=>a[0]===page);
  H.incBook=n=>{
    if(!plates.some(a=>a[0]===+n))return;
    if(S.modal!=='incBook')back=S.modal;
    page=+n;zoom=false;F.open('incBook');
    const chosen=document.querySelector('.inc-photos .active');
    chosen?.scrollIntoView?.({block:'nearest',inline:'nearest'});
  };
  H.incZoom=()=>{zoom=!zoom;F.overlay()};
  H.incPage=n=>H.incBook(plates[(index()+(+n)+plates.length)%plates.length][0]);
  const close=H.dismiss;
  H.dismiss=()=>{
    if(S.modal!=='incBook')return close();
    const prev=back;back=null;F.open(prev||null);
  };
  document.addEventListener('keydown',e=>{
    if(S.modal!=='incBook'||e.altKey||e.metaKey||e.ctrlKey)return;
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();H.incPage(e.key==='ArrowLeft'?-1:1)}
  });
  F.dialogs.incBook=()=>{
    const [n,title,note]=plates[index()];
    const menu=plates.map(([id,s])=>btn('incBook',id,esc(s),page===id?'active':'',false,s,page===id)).join('');
    return F.dialog('感染者 · 原牌查阅',`<div class="inc-book-layout${zoom?' zoom':''}">
      <nav class="inc-photos">${menu}</nav>
      <section class="inc-page"><div class="inc-caption"><b>${esc(title)}</b><span>${esc(note)}</span></div>
      <div class="inc-photo-wrap">${btn('incZoom','',`<img src="${path}cards${n}.jpg" alt="${esc(title)}">`,'inc-photo',false,zoom?'适应窗口':'查看大图')}</div></section>
    </div>`,btn('dismiss','',icon('back')+'返回','plain')+btn('incZoom','',zoom?'适应窗口':'放大','plain')+
      `<div class="inc-step">${btn('incPage',-1,icon('back'),'plain',false,'上一张实拍')}<b>${index()+1} / ${plates.length}</b>${btn('incPage',1,icon('next'),'plain',false,'下一张实拍')}</div>`,'inc-manual');
  };
  const guide=[
    ['从末位开始选','《感染者》与企业扩展一起玩。先从末位玩家起，逆着行动顺序每人选一位企业家。同一位企业家整桌只能选一次。之后再选合作企业。'],
    ['八选五','阿米娅加入起始角色。决定起点和入场事件后，暗选三张移出本局，保留五张。普通干员特派看三张，罗德岛 4 级特效能查看整副干员牌。可以换入一张，或全部放回并获得 1 分。','first'],
    ['角色联动','阿米娅的合作协议可让后手连用策略与计谋。缪尔赛思在场时先选流形牌，还可以再盖一张角色牌。想只盖流形牌就再次选它。'],
    ['四次抉择','第 1、3、5、7 回合盖牌前，按行动顺序选择自己的 A 面或 B 面。每次只选一面。点「企业家」能回看已经生效的抉择和特殊行动。'],
    ['供应区','两人桌保持双方各移除一张设施。三人桌每回合由先手移除一张。先补满供应区，再做企业家抉择，最后盖牌。','build'],
    ['新企业','岩蹄安保的标记不属于任何玩家。持有终身安保合约，能采集安保所在的资源点，每区每两枚安保标记还会加 1 点影响力。梅兰德基金会的授勋可带来额外奖励。'],
    ['叠放设施','马丁可以用高分设施覆盖低分设施。点「我的城市」查看每一层。下层仍影响唯一性，只有顶层参与样式。供应区叠放时也只能购买顶层。'],
    ['试玩说明','本版按现有规则书、勘误和实拍制作。标有「试配」的效果仍待实桌核对。点击「感染者原牌」可对照照片。']
  ];
  function next(v){
    if(!v.infected)return '';
    if(v.options.some(o=>o.kind==='decision'))return 'decision';
    if(v.options.some(o=>o.kind==='founder')||v.phase==='founder'&&!v.options.length)return 'founders';
    return '';
  }
  function timeline(p,now){
    return `<div class="inc-rail">${rounds.map(r=>{
      const d=p.decisions?.find(x=>x.round===r);
      return `<span class="${d?'recorded':r===now?'today':''}"><small>第 ${r} 回合</small><b>${d?esc(d.side)+' · '+esc(d.name):r===now?'本轮抉择':'待抉择'}</b></span>`;
    }).join('')}</div>`;
  }
  function recruit(v,titleBar){
    const opts=v.options.filter(o=>o.kind==='founder');
    const chosen=opts.find(o=>o.id===S.pick)?.founder;
    const id=chosen||v.players[v.seat].founder||opts.find(o=>o.founder==='pioneer')?.founder||opts[0]?.founder||'pioneer';
    const profile=founders[id],person=byId(v,id);
    const current=v.players[v.actor];
    const cards=(v.founders||[]).map(f=>{
      const art=founders[f.id],owner=v.players.find(p=>p.founder===f.id),o=opts.find(x=>x.founder===f.id);
      const mark=owner?`${dot(owner)} ${esc(owner.name)}`:chosen===f.id?icon('tick')+' 已选':art.field;
      return btn('pick',o?.id||'',`${face(f.id)}<span class="inc-rank">${'★'.repeat(Math.min(4,+f.difficulty||1))}</span>
        <b>${esc(art.short)}</b><small>${mark}</small>`,
        `inc-candidate${owner?' taken':''}${chosen===f.id?' picked':''}`,!o,owner?f.name+' 已被 '+owner.name+' 选用':'选择 '+f.name,chosen===f.id)
        .replace('<button ',`<button style="--inc:${art.color}" `);
    }).join('');
    const seats=[...v.players].sort((a,b)=>(v.first+v.players.length-1-a.seat)%v.players.length-(v.first+v.players.length-1-b.seat)%v.players.length);
    return titleBar('选择企业家','从末位开始，逆序挑选',book(findPhoto(id)))+`<div class="sheet-scroll inc-scroll">
      <div class="inc-recruit">
        <div class="inc-order"><b>挑选顺序</b>${seats.map(p=>`<span class="${p===current?'now':''}">${dot(p)} ${p.seat===v.seat?'你':esc(p.name)}${p.founder?icon('tick'):''}</span>`).join('<i>›</i>')}</div>
        <div class="inc-lineup">${cards}</div>
        <article class="inc-bio" style="--inc:${profile.color}">
          <header><small>${chosen?'当前选择':opts.length?'能力预览':'企业家档案'}</small><h3>${esc(person?.name||profile.short)}</h3><b>${profile.field}</b></header>
          <p>${esc(person?.detail||profile.hint)}</p>
          <footer>${book(findPhoto(id),'对照实拍')}${person?.trial?'<small>部分效果试配</small>':''}</footer>
        </article>
        <div class="inc-follow"><b>接下来</b>选择合作企业　›　选择起点　›　从八张角色中保留五张</div>
      </div></div>`;
  }
  function decision(v,titleBar){
    const p=v.players[v.seat],f=byId(v,p.founder),art=founders[p.founder];
    const items=v.options.filter(o=>o.kind==='decision').map(o=>{
      const picked=S.pick===o.id,photo=findPhoto(p.founder,v.round,o.side);
      return `<article class="inc-option ${picked?'picked':''} side-${o.side}">
        ${btn('pick',o.id,`<span class="inc-side"><i>${esc(o.side)}</i><span><small>第 ${v.round} 回合</small><b>${esc(o.name||o.label)}</b></span></span>
          <span class="inc-effect">${esc(o.detail)}</span><span class="inc-select">${picked?icon('tick')+'已选择':'选择 '+esc(o.side)+' 面 '+icon('next')}</span>`,
          'inc-choose',false,'选择 '+o.side+' 面 '+(o.name||o.label),picked)}
        ${book(photo,'查看原牌')}${o.trial?'<small>试配</small>':''}
      </article>`;
    }).join('');
    return titleBar('企业家的抉择','确认后一面生效',btn('sheet','founders','往期抉择','inc-book'))+`<div class="sheet-scroll inc-scroll">
      <div class="inc-decision" style="--inc:${art?.color||'#755635'}">
        <header>${face(p.founder)}<div><b>${esc(f?.name)}</b><small>${esc(p.founderState?.summary||art?.field)}</small></div></header>
        ${timeline(p,v.round)}<div class="inc-options">${items}</div>
      </div></div>`;
  }
  function record(v,p){
    const f=byId(v,p.founder),art=founders[p.founder],st=p.founderState||{};
    if(!f)return '';
    const log=(p.decisions||[]).map(d=>`<div class="inc-log-line"><b>${d.round} · ${esc(d.side)}</b>
      <div><strong>${esc(d.name)}${d.trial?' · 试配':''}</strong><p>${esc(d.detail)}</p></div>${book(findPhoto(f.id,d.round,d.side))}</div>`).join('');
    const badges=(st.actions||[]).map(a=>`<li><b>${esc(a.name)}</b> ${esc(a.detail)} <em>${a.used?'本回合已用':'未使用'}</em></li>`).join('');
    const tags=[p.contract?'终身安保合约':'',p.medal?'授勋 '+p.medal+(p.medalUsed?' · 已用':''):''].filter(Boolean);
    return `<article class="inc-record" style="--inc:${art.color}">
      <header>${face(f.id)}<div><small>${dot(p)} ${esc(p.name)}　${art.field}</small><h3>${esc(f.name)}</h3></div>${book(findPhoto(f.id),'能力牌')}</header>
      <p>${esc(f.detail)}${f.trial?'（部分效果试配）':''}</p>${st.summary?`<strong>${esc(st.summary)}</strong>`:''}
      ${tags.length?`<div class="inc-titles">${tags.map(t=>`<span>${esc(t)}</span>`).join('')}</div>`:''}
      ${badges?`<ul>${badges}</ul>`:''}
      ${log||'<p>尚未作出抉择。</p>'}
    </article>`;
  }
  function sheet(titleBar){
    const v=S.v;
    if(!v?.infected)return '';
    if(S.sheet==='decision'&&next(v)==='decision')return decision(v,titleBar);
    if(S.sheet!=='founders')return '';
    if(v.phase==='founder')return recruit(v,titleBar);
    const people=[v.players[v.seat],...v.players.filter(p=>p.seat!==v.seat)];
    return titleBar('企业家档案','能力与已选抉择',book(19))+`<div class="sheet-scroll inc-log">
      ${next(v)==='decision'?btn('showDecision','',icon('back')+'回到本轮抉择','gold'):''}
      ${people.map(p=>record(v,p)).join('')}</div>`;
  }
  function choices(v){
    const key=next(v);
    if(!key||key!==S.sheet)return '';
    if(key==='founders')return `<div class="inc-advice"><b>${icon('people')} 选择你的发展方向</b>
      <p>第一次玩可试试拓荒企业家，想多建设施可以选马丁。已经被选走的企业家会标上玩家名。</p>
      <small>选中一张牌，在这里核对能力后确认。</small></div>`;
    if(key==='decision')return `<div class="inc-advice"><b>${icon('cards')} 只选一面</b><p>先比较 A、B 两面的即时奖励和后续效果，再确认选择。</p><small>本回合选择会公开。之后可在「企业家」回看。</small></div>`;
    return '';
  }
  function tactics(v){
    const actions=v.options.filter(o=>o.kind==='tactic');
    if(!actions.length)return '';
    return `<div class="inc-tactics">${btn('group','tactic',`${face(v.players[v.seat].founder)}<span><b>战术与特权</b><small>${actions.length} 项可用</small></span>${icon('next')}`,'quick-ability')}</div>`;
  }
  function partners(v){
    const {security,medals}=v.enterprise;
    const tags=[];
    if(security)tags.push(`岩蹄安保　剩余 ${security.remaining} 枚　合约 ${security.contracts} 份`);
    if(medals)tags.push('可选授勋　'+(medals.available?.join('、')||'无'));
    return tags.length?`<div class="inc-firms">${tags.map(t=>`<span>${esc(t)}</span>`).join('')}${book(medals?15:11)}</div>`:'';
  }
  F.infected=Object.freeze({guide,sheet,choices,next,roleArt,face,tactics,book,findPhoto,partners,rolePlates,facility,pattern,beneath});
})(window.FrontierUI);
