(function(){
  'use strict';
  const F=window.FrontierUI,C=window.FrontierCore;
  const {S,$,esc,icon,ib,btn,colors,levels,mark,token,cost,names,face,roleArt,dot,crop,toast,dialog}=F;
  const H=F.handlers;
  const me=()=>S.v.players[S.v.seat];
  const options=()=>S.v.options;
  const byId=id=>options().find(o=>o.id===id);
  const match=k=>options().filter(o=>o.kind===k);
  const find=(list,id)=>list.find(x=>x.id===id);
  const place=id=>find(S.v.points,id)||find(S.v.routes,id);
  const role=id=>find(S.v.roles,id);
  const main=['deploy','shift','explore','move','build','special'];
  const mapActions=['deploy','shift','explore','move'];
  const short={tactic:'战术与特权',deploy:'部署',shift:'调度',explore:'探索',move:'城市移动',build:'建设',special:'特殊行动',reveal:'使用角色牌',style:'宣告样式',prune:'移除供应',cover:'盖放角色',start:'选择起点',collect:'采集'};
  const tabs={founders:['people','企业家'],map:['map','公共地图'],hand:['cards','角色牌'],supply:['market','设施供应'],city:['city','我的城市'],styles:['map','城市样式'],partners:['people','合作企业'],log:['log','记录'],status:['people','玩家']};
  const areaInk={A:'#3f78ab',B:'#bb592a',C:'#31857b',D:'#785694',E:'#908326',F:'#ac332e',G:'#317359',R:'#57595d'};
  const legend={green:'绿色',yellow:'黄色',red:'红色'};
  const tint={red:'红色',yellow:'黄色',blue:'蓝色',wild:'多彩'};
  const allow=(o,k)=>!k||o.kind===k;
  const selectable=o=>o.target&&o.kind!=='event'&&allow(o,S.group);
  const selected=()=>byId(S.pick);
  const isMain=()=>S.v.step==='action'&&S.v.phase==='action';
  const hinted=()=>byId(S.recommend);
  const no=txt=>`<div class="empty-note">${esc(txt)}</div>`;
  const labelOf=o=>o.kind==='cover'?'盖放 · '+o.label:o.kind==='start'?'从 '+o.label+' 出发':o.kind==='place'?'安放到 '+o.label:o.label;
  const titleBar=(name,note='',action='')=>`<div class="sheet-top"><h2>${esc(name)}</h2>${note?`<small>${esc(note)}</small>`:''}<div class="sheet-right">${action}${ib('close','回到地图','closeSheet')}</div></div>`;
  function nextSheet(v){
    if(v.phase==='end')return 'results';
    const inc=F.infected?.next(v);
    if(inc)return inc;
    if(!v.options.length)return '';
    const extra=F.enterprise?.next(v);
    if(extra)return extra;
    if(v.step==='event')return 'event';
    if(v.step==='cover')return 'hand';
    if(v.step==='prune'||v.options.some(o=>o.card&&o.kind==='select'&&find(v.supply,o.card)))return 'supply';
    if(v.step==='place'||v.options.some(o=>Number.isInteger(o.cell)))return 'city';
    if(v.step==='effect'&&v.options.some(o=>o.kind==='build'))return 'supply';
    return '';
  }
  function clearPick(){
    S.group='';S.focus=null;S.pick=null;S.recommend=null;S.inspected=null;S.more=false;S.mapId=null;
    S.review=null;S.compare=false;
  }
    // Only public log entries are numbered. Stable seat numbers distinguish
  // players with identical nicknames, even when a full 120-line log rolls over.
  F.deltaLog=(before,after)=>{
    const old=before.log,now=after.log;
    let n=Math.min(old.length,now.length);
    if(Number.isSafeInteger(before.logStart)&&Number.isSafeInteger(after.logStart)){
      n=Math.max(0,Math.min(n,before.logStart+old.length-after.logStart));
    }
    while(n&&!old.slice(-n).every((s,i)=>s===now[i]))--n;
    const moves=[];
    for(let i=n;i<now.length;i++){
      const plain=now[i].replace(/^第\d+回合 · /,'');
      const seat=after.logSeats?.[i];
      // Untagged saves from earlier builds only contain the display text.
      const who=seat==null
        ?after.players.slice().sort((a,b)=>b.name.length-a.name.length).find(p=>plain.startsWith(p.name+' '))
        :after.players[seat];
      if(who&&plain.startsWith(who.name+' ')){
        const round=Number(/^第(\d+)回合 · /.exec(now[i])?.[1])||before.round;
        moves.push({seat:who.seat,title:plain.slice(who.name.length+1),round});
      }
    }
    return moves;
  };
  const otherMoves=(before,after)=>F.deltaLog(before,after)
    .filter(m=>m.seat!==after.seat&&m.title!=='已盖放。'&&m.title!=='获得先手。');
  F.syncGame=(v,frames)=>{
    const was=S.v, fresh=S.screen!=='game'||!was||was.seat!==v.seat;
    const sameChoice=!fresh&&was.step===v.step&&['cover','draft'].includes(v.step)&&was.round===v.round&&v.options.length&&was.options.length&&
      v.options[0].id===was.options[0].id;
    const bothWaiting=!fresh&&!was.options.length&&!v.options.length&&v.phase!=='end';
    if(fresh){S.zoom=1;S.pan={x:0,y:0};S.modal=null;S.moves=[];S.lastReplay=null;F.playback?.clear()}
    else if(!bothWaiting||was.logStart!==v.logStart||was.log.length!==v.log.length||was.log[was.log.length-1]!==v.log[v.log.length-1]){
      S.moves=otherMoves(was,v);
    }
    if(!(sameChoice||bothWaiting)){
      S.inspect=v.seat;clearPick();S.sheet=nextSheet(v);
      if(!fresh&&S.mode==='solo')S.modal=null;
    }
    if(!fresh&&S.mode==='lan'&&was.options.length===0&&v.options.length>0)F.sound?.('piece');
    if(S.mode==='lan'&&!fresh&&!sameChoice)frames=F.playback?.remote(was,v);
    S.v=v;
    S.screen='game';
    if(v.results&&!S.practice){
      F.recordResult?.(v);
      if(S.mode==='solo'&&S.matchId){
        S.previous=null;
        const key='solo.'+S.saveSlot;
        if(F.get(key)?.matchId===S.matchId)S.saved=F.set(key,null);
      }
    }
    if(!F.playback?.offer(frames))F.render();
  };
  const update=()=>{S.modal=null;F.render()};
  F.gameBack=()=>{
    if(S.review!=null)H.showDecision();
    else if(S.pick||S.focus||S.more||S.inspected||S.mapId){S.pick=null;S.focus=null;S.recommend=null;S.more=false;S.inspected=null;S.mapId=null;update()}
    else if(S.sheet||S.group){H.closeSheet()}
    else F.open('pause');
  };
  H.closeSheet=()=>{clearPick();S.sheet='';S.inspect=S.v.seat;update()};
  H.sheet=id=>{
    clearPick();S.inspect=S.v.seat;S.sheet=(id==='map'||S.sheet===id)?'':id;
    if(S.sheet==='supply'&&isMain())S.group='build';
    update();
  };
  H.showDecision=()=>{clearPick();S.sheet=nextSheet(S.v);S.inspect=S.v.seat;update()};
  H.compare=()=>{S.compare=!S.compare;update()};
  H.player=id=>{
    clearPick();S.inspect=+id;S.sheet='status';update();
  };
  H.boardFor=id=>{clearPick();S.inspect=+id;S.sheet='city';update()};
  H.group=kind=>{
    const active=S.group===kind;
    clearPick();S.group=active?'':kind;S.inspect=S.v.seat;
    S.sheet=active?'':({build:'supply',style:'styles',special:'styles',reveal:'reveal'}[kind]||'');
    update();
  };
  H.pick=id=>{
    const o=byId(id);
    if(!o)return;
    S.pick=id;S.inspected=null;S.more=false;S.recommend=null;
    if(o.target&&o.kind!=='event'){S.focus=o.target;S.mapId=null}
    update();
  };
  H.commit=id=>F.commit(id);
  H.hintGo=()=>S.recommend&&F.commit(S.recommend);
  H.cancelPick=()=>{
    S.pick=S.focus=S.mapId=S.inspected=S.recommend=null;S.more=false;update();
  };
  H.moreActions=()=>{clearPick();S.more=true;S.sheet='';update()};
  H.inspectCard=id=>{S.inspected=S.inspected===id?null:id;S.pick=null;S.focus=null;update()};
  H.hint=()=>{
    if(S.mode!=='solo'||!S.local)return;
    const o=byId(C.suggest(S.local,S.v.seat)?.id);
    if(!o){toast('当前没有可推荐的操作');return}
    clearPick();S.pick=o.id;S.recommend=o.id;S.inspect=S.v.seat;
    S.sheet=({cover:'hand',reveal:'reveal',build:'supply',prune:'supply',place:'city',style:'styles',special:'styles',event:'event'}[o.kind]||nextSheet(S.v));
    if(o.target&&o.kind!=='event')S.focus=o.target;
    if(o.kind==='select'&&o.card&&find(S.v.supply,o.card))S.sheet='supply';
    if(mapActions.includes(o.kind))S.group=o.kind;
    S.centerPin=o.target;
    update();
  };
  H.pin=id=>{
    if(S.blockClick>Date.now())return;
    if(S.review!=null){
      const area=place(id)?.area;
      const i=S.v.areas.findIndex(a=>a.id===area);
      if(i>=0)return H.reviewArea(i);
      return;
    }
    const list=options().filter(o=>selectable(o)&&o.target===id);
    S.more=false;S.recommend=null;S.inspected=null;
    if(list.length===1){
      const o=list[0];
      if(o.kind==='collect'||(!S.prefs.confirm&&o.kind!=='start'))return F.commit(o.id);
      S.pick=o.id;S.focus=id;S.mapId=null;
    }else{
      S.focus=id;S.mapId=id;S.pick=null;
    }
    S.sheet='';
    update();
  };
  H.node=id=>{S.centerPin=id;return H.pin(id)};
  H.zoom=v=>{
    S.zoom=Math.min(2.4,Math.max(1,S.zoom+Number(v)));
    if(S.zoom===1)S.pan={x:0,y:0};
    else S.centerPin=S.focus||me().city;
    update();
  };
  const pieceColor=p=>['blue','red','yellow','green','blue','green'][p.color]||'blue';
  const paintSlots=(x,v)=>`<span class="mark-slots">${x.road?'<i class="highway">公路</i>':Array.from({length:x.slots},(_,i)=>{
    const player=v.players[x.marks[i]];
    if(!player&&i<x.marks.length+(x.security||0))return '<i class="inc-security" title="岩蹄安保">安</i>';
    if(!player)return F.art('slot-plus','open-slot');
    if(x.gang&&v.players[player.seat]?.founder==='paul'&&x.marks.slice(0,i+1).filter(a=>a===player.seat).length<=x.gang)return `<i class="influence inc-gang ink-${player.color}"><b>${player.seat+1}</b></i>`;
    return `<i class="influence ink-${player.color}">${F.art('influence-'+pieceColor(player),'printed-cube')}<b>${player.seat+1}</b></i>`;
  }).join('')}</span>`;
  const compass=(color,label=true)=>F.art('compass-'+color,'compass',label?legend[color]+'事件':'');
  const blip=x=>x.resource?token(x.resource,x.amount):compass(x.color);
  const scoreNow=(p,v)=>S.review!=null&&v.results?F.desk.breakdown(v,S.review).find(r=>r.p.seat===p.seat).total:v.results?.find(x=>x.seat===p.seat)?.total??p.score;
  function progress(v){
    const key={founder:0,decision:1,start:0,bonus:0,company:0,draft:0,upgrade:1,prune:1,cover:1,action:2,collect:3,cleanup:4,end:4}[v.phase]??2;
    return `<div class="phase-rail" aria-label="回合流程">${['入场','盖牌','行动','采集','收尾'].map((name,i)=>`<span class="${i===key?'now':i<key?'past':''}"><i></i>${name}${i===2&&key===2&&v.cycle?' '+v.cycle:''}</span>`).join('')}</div>`;
  }
  function header(v=S.v){
    const p=v.players[v.seat];
    const elapsed=['start','bonus','founder','company','draft'].includes(v.phase)?0:v.round;
    const phase=elapsed?`第 <b>${elapsed}</b><span> / ${v.rounds} 回合</span>`:'准备开局';
    const ledger=['cash','rock','ore','iron','pure','score'].map(k=>{
      const value=k==='score'?scoreNow(p,v):p[k],label=v.results&&k==='score'?'总分':names[k];
      return `<span class="stock-item" title="${label} ${value}">${mark(k)}<span><small>${label}</small><strong>${value}</strong></span></span>`;
    }).join('');
    return `<header class="gamebar"${S.replay?' inert':''}>
      ${ib('menu','对局菜单','open','pause')}
      <div class="desk-brand">${v.infected?'<img class="brand" src="assets/infected-logo.png" alt="游城拓荒 · 感染者">':F.logo}<small>${S.practice?'实操练习':v.infected?'感染者':v.enterprise?'企业扩展':'基础版'}</small></div>
      <div class="round-id"><strong>${phase}</strong><span>${esc(v.phaseLabel)}${v.cycle?` · 第 ${v.cycle} 轮`:''}</span></div>
      ${progress(v)}
      ${btn('player',v.seat,ledger,'stock',false,'查看我的资源与区块控制')}
      <div class="game-tools">${S.practice?ib('load','重新练习','practiceRetry'):S.mode==='lan'?ib('lan','房间管理','manage'):btn('undo','',icon('load'),'square',!S.previous,'撤回上一步')}${ib('book','玩法指南','help')}${document.fullscreenEnabled?ib('expand','切换全屏','full'):''}</div>
    </header>`;
  }
  function roster(v=S.v){
    const count=v.players.filter(p=>v.phase==='draft'?p.drafted:p.covered).length;
    return `<div class="map-meta"><div class="roster"><div class="roster-head"><strong>拓荒队</strong><span>${v.phase==='draft'?`${count} / ${v.players.length} 已选好`:v.phase==='cover'?`${count} / ${v.players.length} 已盖放`:v.players.length+' 人桌'}</span></div>${v.players.map(p=>{
      const active=S.replay?F.playback.current().seats.includes(p.seat):p.seat===v.actor||(v.phase==='cover'&&!p.covered)||(v.phase==='draft'&&!p.drafted);
      const mine=p.seat===v.seat;
      const offline=S.mode==='lan'&&!p.bot&&S.room?.seats?.[p.seat]?.online===false;
      const state=offline?'离线':v.phase==='end'?'已结算':v.phase==='draft'?(p.drafted?'已选好':v.infected?'八选五':'七选五'):v.phase==='cover'?(p.covered?'已盖放':'选牌中'):active?(mine?'轮到你':'行动中'):p.bot?levels[p.difficulty]+'电脑':'玩家';
      const stash=['rock','ore','iron','cash','pure'].map(k=>`<span title="${names[k]} ${p[k]}">${mark(k)}<b>${p[k]}</b></span>`).join('');
      return btn('player',p.seat,`<span class="r-id" style="--pc:${colors[p.color]}">${face(p.avatar)}${dot(p)}</span><span class="r-info"><b>${esc(p.name)}${mine?'<em>我</em>':''}</b><small>${state}${p.city?' · '+p.city:''}</small></span>${p.seat===v.first?mark('first'):''}${p.covered?'<span class="tiny-back"></span>':''}<strong>${scoreNow(p,v)}<small> 分</small></strong><span class="r-stock">${stash}</span>`,'player-pill '+(active?'current ':'')+(mine?'mine':''),false,`${p.name} · ${scoreNow(p,v)} 分${p.seat===v.first?' · 先手':''} · ${state}`);
    }).join('')}</div>${btn('sheet','status',icon('people')+'<span>区块控制</span>','meta-action',false,'区块控制与玩家')}</div>`;
  }
  function map(v=S.v,frame=null){
    const legal=new Set(frame||isMain()&&!S.group?[]:options().filter(selectable).map(o=>o.target));
    const chosen=frame?null:selected();
    const path=new Set(frame?.path||chosen?.via||v.collection?.routes||[]);
    if(chosen?.route)path.add(chosen.route);
    const checked=new Set(v.collection?.targets||[]);
    const focus=frame?null:S.focus,targets=new Set(frame?F.playback.targetsFor(frame):[]);
    const highlighted=new Set([focus,...path,...checked,...targets].filter(Boolean));
    const roads=v.routes.map(r=>{
      const [x,y]=r.xy;
      const d=r.points.map(k=>{
        const [a,b]=find(v.points,k).xy;
        const curve=roadCurve(v,r,k,a,b);
        return `M${x} ${y}${curve}${a} ${b}`;
      }).join(' ');
      return `<path data-road="${r.id}" class="${path.has(r.id)?'hot-path':focus===r.id||r.points.includes(focus)?'edge-path':r.road?'paved':''}" d="${d}"/>`;
    }).join('');
    const node=x=>{
      const pt=!x.points,hot=legal.has(x.id);
      const p=Number.isInteger(x.city)?v.players[x.city]:null;
      const cls=['pin',pt?'location':'lane',hot?'legal':'',highlighted.has(x.id)?'highlight':'',checked.has(x.id)?'checked':'',pt&&!x.open?'shut':'',p?'docked':'',x.marks.length?'claimed':'',targets.has(x.id)?'rp-target':''].join(' ');
      const title=[x.id,pt?x.resource?`${x.amount} ${names[x.resource]}`:legend[x.color]+'事件':'航道 '+x.points.join('、'),p?'城市 · '+(p.seat+1)+' 席 '+p.name:'',x.marks.length?'影响力 · '+x.marks.map(i=>(i+1)+' 席 '+v.players[i].name).join('、'):'',!pt||x.open?'':`第 ${v.redFrom} 回合开放`].filter(Boolean).join('　');
      const city=p?`<span class="town ink-${p.color}" style="--pc:${colors[p.color]}">${F.art('city-'+pieceColor(p),'printed-city')}${crop('@city-pieces.png',460,444,[120,23,213,102],'model-city')}${dot(p)}</span>`:'';
      const body=pt?`<span class="pt-body">${blip(x)}<span class="pt-side"><b>${x.id}</b>${paintSlots(x,v)}</span><span class="city-bay"></span></span>${city}`:`<b>${x.id}</b>${paintSlots(x,v)}`;
      const label=title+(x.road?'　公路 · 免路费':'')+(x.security?`　岩蹄安保 ×${x.security}`:'')+(x.gang?`　帮派 ×${x.gang}`:'');
      return `<button type="button" aria-label="${esc(label)}" title="${esc(label)}" data-do="pin" data-v="${x.id}" data-area="${x.area}" class="${cls}${x.road?' paved':''}" style="left:${x.xy[0]}%;top:${x.xy[1]}%;--ac:${areaInk[x.area]}">${body}${checked.has(x.id)?`<i class="check-badge">${icon('tick')}</i>`:''}</button>`;
    };
    return `<div class="map-window" id="map-window"><div id="atlas" class="atlas" style="--zoom:${frame?1:S.zoom}">
       <div class="terrain"></div><div class="wild-zone ${v.round>=v.redFrom?'open':''}"></div>
       <svg class="zone-edge" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${v.players.length===4?'M-1 13 Q41 7 41 32 T39 64 Q36 81 -1 73':'M-1 -1 L34 -1 Q39 14 37 40 T27 78 L-1 73'}"/></svg>
       <div class="field">
       <svg class="roads" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><g class="shadow-lines">${roads}</g><g class="lanes">${roads}</g></svg>
       ${v.routes.map(node).join('')}${v.points.map(node).join('')}${frame?F.playback.mapLayer(frame):''}
       </div>
    </div></div><div class="zoomer">${ib('minus','缩小地图','zoom',-0.35)}${btn('zoom',-9,Math.round(S.zoom*100)+'%','zoom-level',false,'复位地图')}${ib('plus','放大地图','zoom',.35)}</div><span class="zone-caption">${v.round<v.redFrom?'红区 · 第 '+v.redFrom+' 回合开放':'红区已开放'}</span><div class="pin-note" id="pin-note" hidden></div>`;
  }

  // Bend the longer roads around their neighbouring sites. Coordinates refer to
  // the junction, not the start of a separate edge between each pair of cities.
  function roadCurve(v,r,id,a,b){
    const [x,y]=r.xy;
    const outer=v.players.length===4?{
      'R2:G-01':'Q96 3 ', 'R2:B-01':'Q98 53 ', 'R7:G-03':'Q1 16 ', 'R7:C-03':'Q2 68 ',
      'G1:G-03':'Q20 3 ','G1:G-02':'Q37 4 ', 'C2:C-02':'Q48 92 '
    }:{'R2:A-01':'Q95 12 ','R2:B-01':'Q98 47 ','R7:F-03':'Q6 34 ','C2:C-02':'Q56 89 '};
    const path=outer[r.id+':'+id];
    if(path)return path;
    const offset=Math.hypot(a-x,b-y)>10?.115:.06;
    return `Q${((x+a)/2+(y-b)*offset).toFixed(2)} ${((y+b)/2+(a-x)*offset).toFixed(2)} `;
  }


  const sites={works:0,shed:1,yard:1,aux:2,turbine:2,station:3,hub:3,signal:4,vault:4,motor:5,workshop:6,extension:6,trade:7,foundry:0,kiln:2,core:8,office:8};
  function facilityArt(f){
    const detail=F.infected?.facility(f);
    if(detail)return detail;
    const id=f.id.split('-')[0];
    const orig=F.original[id];
    if(orig){
      const [,,w,h]=orig[3],rotate=orig[4];
      return `<span class="f-art original" style="--aspect:${w/h};--turn:${rotate}deg">${F.art(id,'f-print '+(rotate?'turned':''))}</span>`;
    }
    const idx=sites[id]??0;
    return `<span class="f-art"><span class="trial-art" style="background-position:${(idx%3)*50}% ${Math.floor(idx/3)*50}%"></span></span>`;
  }
  const cardTag=(f)=>`<span class="f-title ${f.color}"><b>${esc(f.name)}</b><strong>${f.points>0?'+':''}${f.points}</strong></span>`;
  const offerCards=()=>[...new Map([...S.v.supply,...options().filter(o=>o.facility?.id).map(o=>o.facility)].map(f=>[f.id,f])).values()];
  const pay=c=>cost(c)+(c?.credit?`<span class="cost-credit">异客抵 ${c.credit}</span>`:'');
  function library(){
    const v=S.v;
    const choosing=v.step==='prune'||options().some(o=>o.kind==='select'&&find(v.supply,o.card));
    const building=match('build').length>0;
    return titleBar(choosing?v.prompt:'设施供应',`牌堆余 ${v.deckCount} 张`,v.infected?F.infected.book(16):'')+
      `<div class="sheet-scroll"><div class="supply-cards">${offerCards().map(f=>{
        const opts=options().filter(o=>o.card===f.id);
        const chosen=selected()?.card===f.id||S.inspected===f.id;
        const lower=F.infected?.beneath(f)||[];
        const tag=opts[0]?.source==='stored'?'预留 · ':opts[0]?.source==='deck'?'牌堆 · ':'';
        const display=tag+(opts.length?(choosing?'选中设施':opts.length>1?'选择支付方式':'可建设'):building?'条件不足':tint[f.color]+'设施');
        return btn(opts.length===1?'pick':'inspectCard',opts.length===1?opts[0].id:f.id,
          `${cardTag(f)}${facilityArt(f)}<span class="f-cost">${cost(f.cost)}${f.price!==null?`<span class="cash-price">或 ${cost({cash:f.price})}</span>`:''}</span>
          <span class="f-text">${f.unique?'<b>唯一 </b>':''}${esc(f.detail)}${lower.length?`<b class="inc-under">下层 · ${esc(lower.join('、'))}</b>`:''}</span><span class="f-tip">${f.trial?'<small>试配</small>':f.infected?'<small>感染者</small>':f.enterprise?'<small>企业</small>':!F.original[f.id.split('-')[0]]?'<small>试配</small>':''}${display}</span>`,
          `f-card ${chosen?'chosen':''} ${opts.length?'can-buy':''}`,false,`${f.name} · ${display}`);
      }).join('')}</div>${!v.supply.length?no('没有剩余设施。'):''}</div>`;
  }
  function roleCard(r,extra=''){
    return `${roleArt(r.id)}<span class="ability"><strong>策略</strong><b>${esc(r.strategyName)}</b><span>${esc(r.strategy)}</span></span><span class="ability"><strong>计谋</strong><b>${esc(r.tacticName)}</b><span>${esc(r.tactic)}</span></span>${extra}`;
  }
  function hand(){
    const v=S.v,arming=match('cover').length>0,used=me().discard;
    const pending=me().operatorState?.morphChoice;
    const list=v.hand.map((id,index)=>{
      const r=role(id),o=match('cover').find(it=>it.card===id);
      const picked=!!o&&selected()?.card===id,cls=picked||S.inspected===id||pending===id?' chosen':'';
      const foot=pending===id?icon('tick')+' 只盖这一张':picked?icon('tick')+' 已选 · '+r.name:arming?'选择 '+r.name:r.name;
      const pos=index-(v.hand.length-1)/2;
      return btn(o?'pick':'inspectCard',o?o.id:id,roleCard(r,`<span class="role-foot">${foot}</span>`),
        'role-card'+cls,false,(arming?'选择 ':'查看 ')+r.name,arming?picked:undefined)
        .replace('<button ',`<button data-hand="${id}" style="--turn:${pos*5.5}deg;--dip:${pos*pos*2.3}%;" `);
    }).join('');
    const pile=(id,covered=false)=>{
      const canUse=covered&&match('reveal').length>0;
      const label=(canUse?'翻开 ':covered?'已盖放 ':'弃牌 ')+role(id).name;
      return btn(canUse?'group':'inspectCard',canUse?'reveal':id,roleArt(id)+`<span>${canUse?'翻开 ':''}${role(id).name}</span>`,
        'hand-chip'+(covered?' held':''),false,label);
    };
    const title=arming?`第 ${v.round} 回合 · 选牌`:'我的角色牌';
    const note=pending?'再选一张，或点原牌只盖一张':arming?`手牌 ${v.hand.length} 张 · 暗选 1 张`:`手牌 ${v.hand.length} 张`;
    return titleBar(title,note,btn('compare','',icon('cards')+(S.compare?'扇形手牌':'并排看牌'),'fan-button',false,'切换手牌排列',!!S.compare))+`<div class="sheet-scroll role-scroll">
      <div class="role-list" style="--count:${v.hand.length||1}">${list||no('手牌已用完。下次选牌前将收回所有弃牌。')}</div></div>
      <div class="hand-piles">
        <div><b>已盖放</b>${[v.cover,...(me().operatorState?.morphCovers||[])].filter(Boolean).map(id=>pile(id,true)).join('')||'<small>无</small>'}</div>
        <div><b>弃牌区 ${used.length}</b>${used.map(id=>pile(id)).join('')||'<small>暂无弃牌</small>'}</div>
      </div>${F.enterprise?.onTable(me())||''}<div class="hand-focus" id="hand-focus" hidden></div>`;
  }
  function reveal(){
    const reveals=match('reveal');
    const r=role(S.v.cover||reveals[0]?.card);
    if(!r)return hand();
    if(S.v.infected&&reveals.some(o=>o.card&&o.card!==r.id))return titleBar('使用角色牌','选择要发动的角色和顺序')+`<div class="sheet-scroll">${[...new Set(reveals.map(o=>o.card||r.id))].map(id=>{
      const current=role(id);
      return `<div class="reveal-panel"><div class="role-card">${roleCard(current)}</div><div class="sequence"><h3>${esc(current.name)}</h3>${reveals.filter(o=>(o.card||r.id)===id).map(o=>btn('pick',o.id,`<b>${esc(o.label)}</b><small>${esc(o.detail)}</small>`,'seq-item '+(S.pick===o.id?'chosen':''))).join('')}</div></div>`;
    }).join('')}</div>`;
    const agreement=o=>o.detail?.startsWith('消耗合作协议');
    const rule=S.v.seat===S.v.first?'先手可选两项效果':reveals.some(agreement)?'连用两项会消耗合作协议':reveals.some(o=>o.order?.length===2)?'可选两项效果':'选择一项效果';
    return titleBar('使用角色牌',rule)+
      `<div class="sheet-scroll"><div class="reveal-panel"><div class="role-card">${roleCard(r)}</div><div class="sequence"><h3>选择发动顺序</h3>${reveals.map(o=>btn('pick',o.id,`<b>${o.label.split(' · ')[0]}${agreement(o)?' · 消耗协议':''}</b><small>${Array.from(o.order,c=>c==='S'?r.strategyName:r.tacticName).join('　›　')}</small>`,'seq-item '+(S.pick===o.id?'chosen':''))).join('')}</div></div></div>`;
  }
  const eventPhoto=ev=>ev?.sourceId?F.art('event-'+ev.sourceId,'event-photo',ev.name+' · 原牌'):'';
  F.dialogs.eventPhoto=()=>{
    const ev=S.v?.event;
    return dialog(ev?ev.name+' · 原牌':'事件已结束',eventPhoto(ev),'','original-dialog');
  };
  function eventPanel(){
    const ev=S.v.event;
    if(!ev)return '';
    const photo=eventPhoto(ev);
    return `<div class="event-scene">${photo?btn('open','eventPhoto',photo,'event-print',false,'放大原牌'):''}<div class="event-paper ${ev.color}">
      <div class="event-stripe"><span>${compass(ev.color)} ${legend[ev.color]}事件${ev.trial?'<small>试配</small>':''}</span><b>${esc(ev.target)}</b></div>
      <h2>${esc(ev.name)}</h2>
      <div class="event-output">此处每次采集产出 ${cost({[ev.resource]:ev.amount})} ${esc(names[ev.resource])}</div>
      <div class="splitter"><span>选择一项即时奖励</span></div>
      <div class="event-picks">${match('event').map(o=>btn('commit',o.id,`<b>${o.payment?'支付 '+pay(o.payment):cost(o.reward)||'企业合作'}</b><small>${esc(o.label)}</small>`,'reward '+(selected()?.id===o.id?'chosen':''))).join('')}</div>
      <div class="event-back">${photo?btn('open','eventPhoto',icon('cards')+'查看原牌','text-btn show-print'):''}${btn('closeSheet','',icon('map')+'先看地图','text-btn')}</div>
    </div></div>`;
  }
  function city(){
    const v=S.v,p=v.players[S.inspect]||me();
    const own=p.seat===v.seat;
    const cells=p.grid.map((f,i)=>{
      const opts=own?options().filter(o=>o.cell===i):[];
      const active=selected()?.cell===i||selected()?.cells?.includes(i)||f&&S.inspected===f.id;
      const cls=`plot ${opts.length?'available':''} ${active?'chosen':''} ${f?'built':''} ${f?.used?'used':''}`;
      const layers=p.underBuilt?.filter(card=>card.underCell===i).length||0;
      const inner=f?`${facilityArt(f)}${cardTag(f)}${f.used?'<span class="used-seal">已用</span>':''}`:`<span class="empty-plot">${F.art('build-crane','empty-crane')}${opts.length?'<b>放置</b>':''}</span>`;
      return btn(opts.length?'pick':'inspectCard',opts.length?opts[0].id:f?.id||'',`<i>${i+1}${layers?' · '+(layers+1)+' 层':''}</i>`+inner,cls,!f&&!opts.length,`${Math.floor(i/3)+1} 行 ${i%3+1} 列 · ${f?.name||'空地'}${layers?' · 共 '+(layers+1)+' 层':''}`);
    }).join('');
    return titleBar(own?'我的城市':p.name+'的城市',`${p.grid.filter(Boolean).length} / 12 格 · ${p.styles.length} 种样式`,p.founder==='martin'?F.infected.book(18):'')+
      `<div class="sheet-scroll"><div class="city-view"><div class="city-grid">${cells}</div><div class="city-summary">
        <div class="city-id">${dot(p)}<b>${esc(p.name)}</b><small>${p.city||'未停靠'}</small></div><img src="assets/city.png" alt="移动城市">
        ${v.building&&own?`<div class="new-plot"><small>等待安放</small>${cardTag(v.building)}<p>${esc(v.building.detail)}</p></div>`:''}
        ${p.underBuilt?.length?`<h3>已覆盖的设施</h3>${p.underBuilt.map(f=>`<div class="my-style">${f.underCell+1} 号格 · ${esc(f.name)}<small>${f.points} 分</small></div>`).join('')}`:''}
        <h3>已宣告的样式</h3>${p.styles.map(id=>`<div class="my-style">${find(v.styles,id).name}<small>${p.usedStyles.includes(id)?'已用':''}</small></div>`).join('')||'<p>组合相邻设施，获得样式分与特殊行动。</p>'}
        ${btn('sheet','styles',mark('style')+'查看城市样式','plain')}
      </div></div></div>`;
  }
  function pattern(rows){
    return `<span class="pattern" style="--cols:${rows[0].length}">${rows.flatMap(row=>Array.from(row,c=>`<i class="pat-${c==='.'?'gap':c}"></i>`)).join('')}</span>`;
  }
  function styles(){
    const p=me();
    return titleBar('城市样式','每个设施只能参与一次',S.v.infected?F.infected.book(17):'')+
      `<div class="sheet-scroll"><div class="style-list">${S.v.styles.map(st=>{
        const acts=options().filter(o=>o.style===st.id);
        const owned=p.styles.includes(st.id);
        const note=owned?p.usedStyles.includes(st.id)?'本回合已使用':'已宣告':'尚未宣告';
        const count=p.styleCounts?.[st.id]??(owned?1:0);
        const verbs=[acts.some(o=>o.kind==='style')?'可以宣告':'',acts.some(o=>o.kind==='special')?'可以发动':''].filter(Boolean);
        const state=(verbs.join(' / ')||note)+(count?' ×'+count:'');
        return btn(acts.length===1?'pick':'inspectCard',acts.length===1?acts[0].id:st.id,
          `<span class="style-cap"><b>${st.name}${st.infected?'<small class="e-stamp">扩</small>':st.enterprise?'<small class="e-stamp">企</small>':''}</b><strong>+${st.points}</strong></span>
          <span class="patt-row"><span class="diagram" style="--pw:${st.pattern[0].length};--ph:${st.pattern.length}">${F.art(st.id,'printed-pattern',st.name+'的原版样式')||F.infected?.pattern(st)||pattern(st.pattern)}</span><small>${st.special?'特殊行动':'宣告奖励'}<b>${state}</b></small></span>
          <span class="style-detail">${st.detail}</span>`,'style-card '+(acts.length?'can-buy ':'')+(selected()?.style===st.id||S.inspected===st.id?'chosen':''),false,st.name+' · '+state);
      }).join('')}</div><p class="pattern-note">双色格任选一色，多彩设施可代替任意颜色。选中样式后查看可用组合。</p></div>`;
  }
  function scoreTable(v,rows,preview=false){
    return `<table class="ranking"><thead><tr><th>排名</th><th>玩家</th><th>拓荒</th>${v.infected?'<th>企业家</th>':''}<th>区块</th><th>资源</th><th>总分</th></tr></thead>
      <tbody>${rows.map(r=>{
        const p=v.players[r.seat];
        const identity=face(p.avatar,'rank-face')+dot(p)+' '+esc(p.name);
        const user=preview?identity:btn('player',r.seat,identity,'rank-player',false,'查看 '+p.name+' 的资源与区块');
        return `<tr class="${r.won?'champ':''}"><td>${r.rank}</td><td>${user}<small>${r.areas.length?'控制 '+r.areas.join('、'):'无控制区块'}</small></td><td>${r.score}</td>${v.infected?`<td>${r.founderBonus>0?'+':''}${r.founderBonus||0}</td>`:''}<td>+${r.control}</td><td>+${r.resources}</td><td><b>${r.total}</b></td></tr>`;
      }).join('')}</tbody></table>`;
  }
  function projection(v){
    if(v.results)return '';
    const rows=C.standings(v);
    const mine=rows.find(r=>r.seat===v.seat);
    return `<details class="projection"><summary><span>计分预览</span><b>你预计 ${mine.total} 分</b>${icon('down')}</summary>
       ${scoreTable(v,rows,true)}
       <p>按当前局面结算。拓荒分${v.infected?'计入企业家额外得分后，':''}加上区块分，再加剩余资源换得的分数。每 9 源岩、8 源石、6 异铁或 1 至纯源石可换 1 分。${v.infected?'抉择可改变资源换分和区块控制，已计入预览。':''}</p>
    </details>`;
  }
  function status(){
    const v=S.v,p=v.players[S.inspect]||me();
    return titleBar('玩家与区块','城市计 2，影响力标记计 1')+`<div class="sheet-scroll"><div class="stats-roster">${v.players.map(q=>btn('boardFor',q.seat,`${face(q.avatar)}<span class="status-name">${dot(q)}<b>${esc(q.name)}</b><small>${q.bot?levels[q.difficulty]+'电脑 · ':q.title?esc(q.title)+' · ':''}${q.city||'未停靠'} · 标记 ${q.markers}</small></span><span class="status-cash">${cost(q,true)}</span>${icon('next')}`,'status-row')).join('')}</div>
      ${projection(v)}
      <h3 class="mini-head">区块控制　<small>${v.infected?'已计入企业家和安保合约的影响':'唯一领先者获得区块分'}</small></h3>
      <div class="area-table"><table><thead><tr><th>玩家</th>${v.areas.map(a=>`<th style="--ac:${areaInk[a.id]}">${a.id} <small>${a.points}分</small></th>`).join('')}</tr></thead><tbody>
      ${v.players.map(q=>`<tr><td>${dot(q)} ${esc(q.name)}</td>${v.areas.map(a=>`<td class="${a.winner===q.seat?'lead':''}">${a.totals[q.seat]}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <h3 class="mini-head">角色牌　<small>未翻开的牌只对本人可见</small></h3>
      <div class="pile-stats">${v.players.map(x=>`<div class="discard-info ${x===p?'focused':''}">${dot(x)} <b>${esc(x.name)}</b>　手牌 ${x.handCount} 张 ${x.covered?'<span class="tiny-back"></span> 已盖放':''}　弃牌 ${x.discard.map(k=>role(k).name).join('、')||'无'}${F.enterprise?.onTable(x)||''}</div>`).join('')}</div>
      </div>`;
  }
  function tieBreak(v){
    const first=v.results[0], leaders=v.results.filter(r=>r.total===first.total);
    if(leaders.length===1)return '<p>同分先比较金券，再比较至纯源石。点选玩家可查看资源和区块。</p>';
    const cashTied=leaders.filter(r=>r.cash===first.cash);
    const winner=esc(v.players[first.seat].name);
    const reason=cashTied.length===1?winner+'剩余金券更多':cashTied.filter(r=>r.pure===first.pure).length===1?'金券并列第一，'+winner+'剩余至纯源石更多':'领先玩家的金券和至纯源石均相同，共同获胜';
    const rows=leaders.map(r=>{
      const p=v.players[r.seat];
      return `<span>${dot(p)} ${esc(p.name)}　${mark('cash')} ${r.cash} ${mark('pure')} ${r.pure}</span>`;
    }).join('');
    return `<div class="tie-break"><strong>同为 ${first.total} 分，${reason}</strong><div>${rows}</div></div>`;
  }
  function results(){
    const v=S.v,win=v.results.filter(r=>r.won);
    const headline=win.length>1?'共同获胜':win[0].seat===v.seat?'你赢了！':String(win[0].seat+1).padStart(2,'0')+' 席 · '+v.players[win[0].seat].name+' 获胜';
    return titleBar('终局计分','八回合结束')+`<div class="sheet-scroll"><div class="scorecard">
      <div class="winner">${F.art('phase-score','end-seal')}<h2>${esc(headline)}</h2></div>
      ${scoreTable(v,v.results)}
      ${tieBreak(v)}
      <div class="after-game">${F.desk?btn('reviewArea',0,icon('map')+'逐区计分','plain'):''}${btn('sheet','status','查看区块','plain')}${S.mode==='solo'?btn('solo','','再来一局','gold'):S.me===0?btn('lnRematch','','原桌再来一局','gold')+btn('exitMatch','','散桌','plain'):btn('exitMatch','','离开房间','plain')}</div>
    </div></div>`;
  }
  const replayButton=()=>S.lastReplay?.length?btn('replayLast','',icon('play')+'回看','text-btn replay-again',false,'回看对手行动'):'';
  function logs(){
    return titleBar('行动记录','由新到旧',replayButton())+`<div class="sheet-scroll"><ol class="timeline">${S.v.log.map((x,i)=>{const p=S.v.players[S.v.logSeats?.[i]];return `<li>${p?face(p.avatar,'log-face')+dot(p)+' ':''}${esc(x)}</li>`}).reverse().join('')||no('本局刚刚开始。')}</ol></div>`;
  }
  function sheet(){
    const render={hand,supply:library,styles,city,event:eventPanel,status,reveal,log:logs,results}[S.sheet];
    const body=render?render():F.infected?.sheet(titleBar)||F.enterprise?.sheet(titleBar);
    return body?`<div class="board-sheet sheet-${S.sheet}${S.compare?' compare':''}">${body}</div>`:'';
  }


  function inspect(){
    const v=S.v,id=S.inspected;
    const f=[...offerCards(),...(v.players[S.inspect]||me()).grid].find(x=>x&&x.id===id);
    const r=role(id),st=find(v.styles,id);
    const data=f||r||st;
    if(!data)return '';
    const opts=options().filter(o=>o.card===id||o.style===id);
    const built=f&&!find(offerCards(),id);
    const text=r?`策略 · ${r.strategy}　计谋 · ${r.tactic}`:data.detail;
    return `<div class="choice-box inspection"><div class="small-head"><b>${esc(data.name)}</b>${ib('close','关闭详情','cancelPick')}</div>
      ${f?`<p>${tint[f.color]}设施 · ${f.points} 分　${built?f.used?'已参与样式':'已建成':cost(f.cost)}</p>`:''}
      <p>${esc(text)}</p>
      ${opts.length?list(opts):no(r?'当前不能使用此角色。':built?'这是已经建好的设施。':st?'当前没有可用的组合或行动。':'现在无法购买此设施。')}
    </div>`;
  }
  function list(items,compact=false){
    return `<div class="opt-list ${compact?'compact-opts':''}">${items.map(o=>{
      const instant=['back','skip','end','confirm','event','collect'].includes(o.kind);
      const label=o.kind==='build'?`<span class="buy-summary">${esc(o.facility?.name||find(S.v.supply,o.card)?.name||'建设')}${pay(o.payment)}</span>`:esc(o.label);
      return btn(instant?'commit':'pick',o.id,`<span>${label}</span>${!compact&&!instant&&o.kind!=='build'?`<small>${esc(o.detail)}</small>`:''}`,'option '+(o.kind==='confirm'||o.kind==='end'?'gold':'plain'));
    }).join('')}</div>`;
  }
  function nodeInfo(id){
    const item=place(id);
    if(!item)return '';
    const opts=options().filter(o=>o.target===id&&selectable(o));
    const area=find(S.v.areas,item.area);
    const city=Number.isInteger(item.city)?S.v.players[item.city]:null;
    const info=item.points?'连接 '+item.points.join(' · '):item.resource?`每次产出 ${item.amount} ${names[item.resource]}`:legend[item.color]+'事件'+(item.open?' · 未探索':` · 第 ${S.v.redFrom} 回合开放`);
    const owners=[...new Set(item.marks)].map(i=>dot(S.v.players[i])+' '+esc(S.v.players[i].name)+' ×'+item.marks.filter(m=>m===i).length).concat(item.security?['岩蹄安保 ×'+item.security]:[],item.gang?['含帮派 ×'+item.gang]:[]).join('　');
    return `<div class="choice-box"><div class="small-head"><b>${item.points?'航道':'资源点'} ${item.id}</b>${ib('close','关闭详情','cancelPick')}</div>
      <p>${info}</p>${city?`<p>停靠城市　${dot(city)} ${esc(city.name)}</p>`:''}<p>影响力　${owners||'暂无'}</p>
      <p>${area.id} 区 · ${area.points} 分　${area.winner===null?'暂未控制':esc(S.v.players[area.winner].name)+'领先'}</p>
      ${opts.length?list(opts):no('这个位置暂时没有可执行的操作。')}
    </div>`;
  }
  function preview(o){
    const hint=hinted(),v=S.v;
    const r=role(o.card);
    const gain=o.reward&&!o.reward.effect?cost(o.reward):'';
    const payment=o.payment?pay(o.payment):o.cost?cost({cash:o.cost}):'';
    const title=labelOf(o);
    const committed={founder:'选定企业家',decision:'确认抉择',tactic:'执行行动',cover:'确认盖放',prune:'移除并补牌',start:'确认停靠',build:'支付并建设',place:'安放设施',style:'宣告样式',reveal:'发动角色',explore:'出发探索',deploy:'部署影响力',move:'移动城市',shift:'确认调度',end:'结束本轮',event:o.reward?.effect?'确认事件':'领取奖励',draft:o.selected?'取消移出':'选为移出',company:o.selected?'取消选择':'选择合作',confirm:'确认',collect:o.selected?'取消勾选':'选中地点'};
    return `<div class="choice-box chosen-option">
      <div class="small-head"><b>${hint?icon('hint')+'电脑建议':'确认行动'}</b>${ib('close','取消选择','cancelPick')}</div>
      <h3>${esc(title)}</h3>
      ${r&&['cover','draft','select'].includes(o.kind)?`<div class="cover-review">${roleArt(r.id)}</div>`:''}
      ${payment?`<div class="cost-line">支付 ${payment}</div>`:''}
      ${gain?`<div class="cost-line">获得 ${gain}</div>`:''}
      ${o.kind==='place'&&v.building?`<p>${esc(v.building.detail)}</p>`:''}
      ${o.cells?`<div class="shape-preview" title="高亮格子将用于此样式">${me().grid.map((f,i)=>`<span class="${o.cells.includes(i)?'include':''} ${f?.color||'vacant'}">${i+1}</span>`).join('')}</div>`:''}
      ${r&&o.kind==='cover'?`<div class="ability-review"><b>策略　${esc(r.strategyName)}</b><p>${esc(r.strategy)}</p><b>计谋　${esc(r.tacticName)}</b><p>${esc(r.tactic)}</p></div>`:`<p>${esc(o.detail)}</p>`}
      ${o.kind==='cover'?'<small>确认后只有你能看见。两轮行动中都可以翻开，也可以保留到收尾。</small>':''}
      </div>
      <div class="commit-row">${btn('cancelPick','','重选','plain')}${btn('commit',o.id,(committed[o.kind]||'确认选择')+icon('tick'),'gold')}</div>`;
  }
  function quickControl(){
    const v=S.v;
    const end=match('end')[0];
    const actCards=match('reveal'),style=match('style');
    const hints={deploy:'放置 1 个标记',shift:'移动最多 2 次',explore:'开辟资源点',move:'消耗 3 源石',build:'购买设施',special:'发动城市样式'};
    const quick=actCards.length||style.length?`<h4 class="division">快速行动</h4><div class="quick-list">${actCards.length?btn('group','reveal',`${roleArt(v.cover||actCards[0].card)}<span><b>使用角色牌</b><small>${esc(role(v.cover||actCards[0].card)?.name||'选择角色')}${v.seat===v.first?' · 先手':''}</small></span>`+icon('next'),'quick-ability'):''}${style.length?btn('group','style',mark('style')+'宣告样式'+icon('next'),'quick-ability'):''}</div>`:'';
    const matrix=!end?`<div class="major-grid">${main.map(k=>{
      const available=match(k).length;
      return btn('group',k,`${mark(k)}<span><b>${short[k]}</b><small>${hints[k]}</small></span>`,'major '+(S.group===k?'selected':''),!available,short[k]+' · '+hints[k]);
    }).join('')}</div>`:'';
    return `${matrix}${v.infected?F.infected.tactics(v):''}${quick}${end?`<div class="end-turn">${btn('commit',end.id,'结束本轮'+icon('next'),'gold')}${v.cycle===2&&v.cover?`<p>${esc(end.detail)}</p>`:''}</div>`:''}`;
  }
  function mapControls(opts){
    const all=opts.filter(o=>o.target&&o.kind!=='event');
    const extra=opts.filter(o=>!o.target);
    const ids=[...new Set(all.map(o=>o.target))];
    const shortList=ids.length<=7;
    return `<div class="target-panel"><div class="small-head"><b>${S.group?short[S.group]+' · ':''}${ids.length} 处可选</b>${S.group?ib('close','取消行动类别','closeSheet'):''}</div>
      ${shortList?`<div class="target-grid">${ids.map(id=>btn('node',id,(S.v.step==='start'?compass('green',false):'')+esc(id),'plain')).join('')}</div>`:
      `<p>点选地图上的高亮位置</p><div class="target-tags">${ids.map(id=>btn('node',id,id,'tag')).join('')}</div>`}
      ${extra.length?list(extra,true):''}</div>`;
  }
  function collect(){
    const c=S.v.collection;
    if(!c)return list(options());
    const targets=match('collect'),ok=match('confirm')[0];
    return `<div class="collect"><div class="cost-line">产出 ${cost(c.gain)||'无'}</div><div class="cost-line">路费 ${mark('cash')} <b>${c.cost}</b>　可用 ${c.budget??me().cash}</div>
      ${c.budget<me().cash?`<p>本阶段已收 ${me().cash-c.budget} 金券，采集结束后可用。</p>`:''}
      <div class="collect-list">${targets.map(o=>btn('commit',o.id,`<i>${o.selected?icon('tick'):''}</i><b>${o.target}</b><span>${esc(o.detail)}</span>`,'collect-item '+(o.selected?'chosen':''))).join('')||no('当前没有可采集的资源点。')}</div>
      ${btn('commit',ok?.id,ok?ok.label:'请减少采集点','gold',!ok)}</div>`;
  }
  function choices(){
    const v=S.v,o=selected();
    if(v.phase==='end')return `<div class="end-turn">${btn('showDecision','','终局计分','gold')}${btn('exitMatch','',S.mode==='solo'?'返回主菜单':S.me===0?'散桌':'离开房间','plain')}</div>`;
    if(S.more)return `<div class="small-head"><b>全部可用操作</b>${ib('close','返回当前步骤','showDecision')}</div>${list(options())}`;
    if(o)return preview(o);
    if(S.inspected)return inspect();
    if(S.mapId)return nodeInfo(S.mapId);
    if(!v.options.length){
      const reserved=S.room?.seats?.[v.seat]?.reserved;
      const p=v.players[v.actor];
      return `<div class="waiting">${p?face(p.avatar)+dot(p):icon('people')}<p>${reserved?'当前座位由电脑代管。':'你可以查看地图、设施和行动记录。'}</p>${S.mode==='lan'?btn('manage','',icon('lan')+'房间管理','plain'):''}</div>`;
    }
    if(v.step==='collect')return collect();
    const special=v.enterprise?(F.infected?.choices(v)||F.enterprise?.choices(v,list)):null;
    if(special)return special;
    if(isMain()&&!S.group)return quickControl();
    if(S.group&&isMain()){
      const opts=match(S.group);
      if(mapActions.includes(S.group))return mapControls(opts);
      return `<div class="small-head"><b>${short[S.group]}</b>${ib('close','取消行动类别','closeSheet')}</div>${opts.length?list(opts,S.group==='reveal'||opts.length>6):no('当前没有满足条件的操作。')}`;
    }
    const automatic=nextSheet(v),others=options().filter(o=>['skip','back','confirm'].includes(o.kind));
    if(automatic&&S.sheet!==automatic)return `<div class="end-turn">${btn('showDecision','',v.prompt+icon('next'),'gold')}</div>${list(others,true)}`;
    if(v.step==='event')return `<div class="event-tip">${blip(v.event)}<span>选择事件卡上的奖励后立即生效。</span></div>`;
    if(v.step==='place')return `<div class="move-help">${mark('build')}选一个空格放置新设施。</div>${btn('sheet','styles','查看样式布局','plain')}`;
    if(v.step==='cover'&&S.practice)return '';
    if(v.step==='cover'&&me().operatorState?.morphChoice)return `<div class="cover-notice">${roleArt(me().operatorState.morphChoice)}<span>已选流形牌<br><small>再选一张手牌可同时盖放。再次点选这张流形牌，便只盖这一张。</small></span></div>`;
    if(v.step==='cover'&&match('cover').some(o=>o.label.startsWith('先盖 · ')))return `<div class="cover-notice"><img src="assets/back.png" alt=""><span>可先选流形牌<br><small>先选流形牌可以加盖一张角色牌。先选其他角色则只盖一张。</small></span></div>`;
    if(v.step==='cover')return `<div class="cover-notice"><img src="assets/back.png" alt="角色牌背"><span>从 ${v.hand.length} 张手牌中选 1 张<br><small>${v.round===1&&!v.enterprise?'基础版每人起手都是这 5 张，可选同一角色。':'每人从自己的手牌中选择，弃牌暂时不能选。'}</small></span></div>
      <p class="hand-help">点选角色，再点「确认盖放」。翻开并用完的牌进入弃牌区。手牌用空，下次选牌前自动收回。</p>`;
    if(automatic==='supply')return `<div class="move-help">${mark('build')}${match('build').length?'在供应区选择可建设的设施。':'点击选择一张供应牌。'}</div>${list(others,true)}`;
    if(options().some(x=>x.target))return mapControls(options());
    return list(options());
  }
  function teachingTip(v,hint){
    if(!S.teaching||S.mode!=='solo'||!v.options.length)return '';
    const intro=v.round===1;
    let stage='结算效果',tip=hint;
    if(v.step==='start'){
      stage='入场';tip='选一个绿色罗盘停靠。城市所在的资源点可以采集，附近的航道会影响探索路费。';
    }else if(v.step==='event'){
      stage='事件';tip='上方是这个资源点以后的产出。下方奖励只发一次，点击后立即领取。';
    }else if(v.step==='prune'){
      stage='双人规则';tip='双方依次移除一张设施并翻新牌。可以移走暂时用不上或不想留给对手的设施。';
    }else if(v.step==='cover'){
      stage='暗选角色';
      tip=(v.seat===v.first?'你是先手，翻牌时可任选一项或按顺序发动两项。':'你是后手，翻牌时选策略或计谋中的一项。')+
        (intro?'想多占地，可试试雷蛇的策略。':me().discard.length?'本回合不翻牌，收尾时可以拿回所有弃牌。':'只盖不翻，收尾时牌会回到手里。');
    }else if(v.step==='collect'){
      stage='采集';tip='已勾选的地点才会采集。看一眼路费和产出，按需取消地点后再确认。';
    }else if(v.step==='place'){
      stage='建设';tip='设施可以按颜色组合成样式。可先打开「城市样式」看图案，再回来选空格。';
    }else if(v.step==='shift'){
      stage='调度';tip=v.options.some(o=>o.from)?'点亮的空位是目的地。确认后原来的标记会移走。':'先选自己的一枚影响力，再选目的地。调度最多移动两次。';
    }else if(v.phase==='cleanup'){
      stage='收尾';
    }else if(v.step==='action'){
      stage='第 '+v.cycle+' 轮';
      if(S.group==='reveal')tip=v.first===v.seat?'先手可以选一项或两项。连用两项时按箭头顺序结算。':'策略和计谋只能选一项，翻开后对手也会看到。';
      else if(match('end').length)tip=v.cover&&v.cycle===2?'这是最后一次翻牌机会。直接结束本轮，收尾时就能收回盖牌和弃牌。':'主要行动已完成。可以再做快速行动，或结束本轮交给下一位。';
      else if(!S.group)tip=intro?'先试试部署到航道或高亮地点。使用角色是快速行动，不占主要行动次数。':'本轮要做一次主要行动。可先翻牌，也可以等主要行动之后再用。';
    }
    return `<div class="teach-tip"><b>${icon('book')}教学 · ${esc(stage)}</b><p>${esc(tip||v.prompt)}</p></div>`;
  }
  function consolePanel(){
    const v=S.v;
    if(S.review!=null&&v.results)return F.desk.review(v);
    const showHint=S.mode==='solo'&&v.options.length;
    const active=S.group&&mapActions.includes(S.group);
    const title=active?'选择'+short[S.group]+'目标':v.step==='cover'&&v.options.length?'选择本回合的角色牌':v.prompt;
    const hint=active?({deploy:'选择空余航道，或没有对手城市的已探索资源点。',shift:'先选择要移走的标记。调度可移动最多两次。',explore:'选择高亮处，预览会经过的航道、路费和事件颜色。',move:'选择新的停靠点，移动城市需消耗 3 源石。'})[S.group]:v.hint;
    const last=v.log[v.log.length-1];
    return `<aside class="console">
      <div class="console-head"><div class="prompt"><small>${v.phase==='end'?'对局结束':v.options.length?'你的行动':'等待操作'}</small><h2>${esc(title)}</h2></div>
      ${showHint?btn('hint','',icon('hint')+'提示','hint',false,'查看电脑建议'):''}</div>
      <div class="console-scroll">
        ${F.practice?.panel()||''}
        ${S.practice||S.pick||S.mapId||S.inspected||S.more?'':teachingTip(v,hint)||`<p class="brief">${esc(hint)}</p>`}
        ${S.practice?.done?'':choices()}
      </div>
      <div class="console-tail">
        ${S.moves?.length&&!v.results?btn('sheet','log',`<b>对手行动 <small>共 ${S.moves.length} 条 ${icon('next')}</small></b>${S.moves.slice(-2).map(m=>`<span>${dot(v.players[m.seat])}<span>${esc(m.title)}</span></span>`).join('')}`,'latest',false,'查看行动记录'):last?btn('sheet','log',icon('log')+`<span>${esc(last)}</span>`,'mini-log',false,'查看行动记录'):''}
        <div class="tail-row">${btn('sheet','log',icon('log')+'记录'+(S.moves?.length?`<i class="move-count">${S.moves.length}</i>`:''),'text-btn',false,'记录')}${replayButton()}${S.mode==='lan'?btn('manage','',icon('lan')+'房间','text-btn'):''}${v.options.length?btn('moreActions','',icon('menu')+'全部操作','text-btn'):''}</div>
      </div>
    </aside>`;
  }
  function dock(){
    const v=S.v,p=me();
    const help={map:v.points.filter(x=>x.resource).length+'/'+v.points.length+' 已探索',hand:v.cover?'已盖放 · '+role(v.cover).name:`手牌 ${v.hand.length} · 弃牌 ${p.discard.length}`,supply:v.supply.length+' 张可见',city:p.grid.filter(Boolean).length+' / 12 格',styles:p.styles.length+' / 6 已完成'};
    const co=v.enterprise?.companies;
    if(v.infected)help.founders=v.founders?.find(f=>f.id===p.founder)?.name||'等待选择';
    if(co)help.partners=co.length?`${co.length} 家 · 公路余 ${v.enterprise.roads}`:'选择初始合作';
    return `<nav class="board-dock">${['map','hand','supply','city','styles',...(co?['partners']:[]),...(v.infected?['founders']:[])].map(k=>{
      const [key,title]=tabs[k],selected=S.sheet===k||(!S.sheet&&k==='map')||(S.sheet==='reveal'&&k==='hand');
      const art=k==='hand'?'<img class="hand-back" src="assets/back.png" alt="">':k==='styles'?mark('style'):k==='city'?mark('build'):k==='partners'&&co.length?F.enterprise.brand(co[0].id):k==='founders'&&p.founder?F.infected.face(p.founder):icon(key);
      const print=k==='hand'?`<i class="ribbon-mini">${[v.cover,...v.hand].filter(Boolean).slice(0,3).map(roleArt).join('')}</i>`:
        k==='city'?F.art('city-'+pieceColor(p),'mini-town ink-'+p.color):k==='supply'?`<i class="ribbon-mini">${v.supply.slice(0,3).map(facilityArt).join('')}</i>`:'';
      return btn('sheet',k,`${art}${print}<span class="dock-label"><b>${title}</b><small>${help[k]}</small></span>${nextSheet(v)===k&&!selected?'<i class="needed"></i>':''}`,'dock-tab '+(selected?'on':''),false,title);
    }).join('')}</nav>`;
  }
  F.pages.game=()=>{
    if(S.replay){
      const f=F.playback.current(),view=F.playback.view();
      return `<section class="play replaying ${view.players.length===4?'four':'three'} rp-${f.kind} ${S.replay.fast?'rp-fast':''}" style="--rp:${colors[f.p.color]}">
        ${header(view)}
        <div class="tablezone" inert>${roster(view)}<div class="mapframe">${map(view,f)}</div>${F.playback.caption()}</div>
        ${F.playback.panel(facilityArt)}</section>`;
    }
    const v=S.v;
    return `<section class="play ${v.players.length===4?'four':'three'} ${S.pick?'choosing':''} ${S.review!=null&&v.areas[S.review]?'tallying':''} ${v.enterprise?'enterprise':''} ${v.infected?'infected':''}">
      ${header()}
      <div class="tablezone">${roster()}<div class="mapframe">${map()}${sheet()}</div>${dock()}</div>
      ${consolePanel()}</section>`;
  };
  let drag=null;
  document.addEventListener('pointerdown',e=>{
    const wrap=e.target.closest('#map-window');
    if(!wrap||e.pointerType==='touch'||e.button!==0)return;
    drag={wrap,x:e.clientX,y:e.clientY,left:wrap.scrollLeft,top:wrap.scrollTop};
  });
  document.addEventListener('pointermove',e=>{
    if(!drag)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(Math.hypot(dx,dy)>6){
      drag.wrap.scrollLeft=drag.left-dx;drag.wrap.scrollTop=drag.top-dy;
      S.blockClick=Date.now()+150;
    }
  });
  document.addEventListener('pointerup',()=>{drag=null});
  document.addEventListener('pointercancel',()=>{drag=null});
  F.afterRender=()=>{
    if(S.screen!=='game')return;
    F.desk?.after();
    if(S.practice&&!S.replay)F.practice?.highlight();
    const w=$('map-window'),a=$('atlas'),pan=S.pan||{x:0,y:0};
    if(!w||!a)return;
    if(S.replay){F.playback.animate(w,a);return}
    w.scrollTo(pan.x,pan.y);
    if(S.centerPin){
      const pin=Array.from(w.querySelectorAll('.pin')).find(x=>x.dataset.v===S.centerPin);
      if(pin)w.scrollTo(pin.offsetLeft+a.offsetWidth*.035-w.clientWidth/2,pin.offsetTop-w.clientHeight/2);
      S.centerPin=null;
    }
    w.addEventListener('scroll',()=>{S.pan={x:w.scrollLeft,y:w.scrollTop}},{passive:true});
    const selectedCard=document.querySelector('.sheet-scroll .chosen');
    if(selectedCard)selectedCard.scrollIntoView({block:'nearest',inline:'nearest'});
  };
})();
