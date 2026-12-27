(function(F){
  'use strict';
  const {S,$,handlers:H,colors,cost,face,names,dot,mark,esc,icon,btn}=F;
  const moves=['deploy','shift','explore','move'];
  const live=()=>S.screen==='game'&&S.v&&!S.modal&&!S.replay&&!S.busy&&!S.practice?.done;
  const findSite=id=>S.v.points.find(q=>q.id===id)||S.v.routes.find(q=>q.id===id);
  function breakdown(v,i){
    const region=v.areas[i]||null;
    return v.players.map(p=>{
      const row=v.results.find(r=>r.seat===p.seat);
      const prev=row.score+v.areas.slice(0,i).reduce((sum,a)=>sum+(a.winner===p.seat?a.points:0),0)
        +(i>v.areas.length?row.founderBonus||0:0);
      const gain=region?(region.winner===p.seat?region.points:0):v.infected&&i===v.areas.length?row.founderBonus:row.resources;
      return {p,prev,gain,total:prev+gain,influence:region?.totals[p.seat]||0};
    }).sort((a,b)=>b.total-a.total||a.p.seat-b.p.seat);
  }
  H.reviewArea=id=>{
    const i=Number(id),v=S.v;
    if(!v?.results||S.replay||!Number.isInteger(i)||i<0||i>v.areas.length+(v.infected?1:0))return;
    S.modal=null;S.group='';S.mapId=S.pick=S.focus=S.inspected=S.recommend=null;
    S.sheet='';S.more=false;S.zoom=1;S.pan={x:0,y:0};S.review=i;
    F.render();
  };
  function review(v){
    const index=S.review,area=v.areas[index];
    const rows=breakdown(v,index),leader=area&&v.players[area.winner];
    const jumps=[...v.areas.map(a=>a.id),...(v.infected?['企业家']:[]),'资源'];
    const founder=v.infected&&index===v.areas.length;
    const head=area?area.id+' 区　'+area.points+' 分':founder?'企业家计分':'资源换分';
    const tie=leader&&area.totals.filter(n=>n===area.totals[area.winner]).length>1;
    const detail=area?(leader?(tie?`${esc(leader.name)} 按抉择效果赢得平局，区块分已扣减。`:`${esc(leader.name)} 以 ${area.totals[area.winner]} 点影响力独占第一。`):
      area.totals.some(Boolean)?'最高影响力并列，无人得分。':'本区没有影响力，无人得分。'):founder?
      '各位企业家的独立终局加减分。影响区块和资源的效果已归入对应步骤。':'每 9 源岩、8 源石、6 异铁和每 1 至纯源石各得 1 分。';
    const rowsHtml=rows.map(({p,prev,gain,total,influence})=>{
      const cities=area&&v.points.some(x=>x.area===area.id&&x.city===p.seat)?1:0;
      const marks=area?[...v.routes,...v.points].filter(x=>x.area===area.id).reduce((n,x)=>n+x.marks.filter(s=>s===p.seat).length,0):0;
      const extra=influence-marks-2*cities;
      const parts=(cities?'城市 2 + ':'')+`标记 ${marks}`+(extra?` + 加成 ${extra}`:'');
      const who=v.founders?.find(f=>f.id===p.founder);
      const paul=v.infected&&p.founder==='paul'&&p.decisions?.some(d=>d.round===7&&d.side==='A');
      const label=founder?esc(who?.name||'企业家'):paul?
        cost({rock:p.rock,cash:p.cash,iron:p.iron,pure:p.pure})+' · 按抉择换分':cost({rock:p.rock,ore:p.ore,iron:p.iron,pure:p.pure})||'无剩余资源';
      return `<div class="desk-tally ${gain?'adds':''}" style="--pc:${colors[p.color]}">
        ${face(p.avatar)}<div><strong>${dot(p)} ${esc(p.name)}</strong>
          <small>${area?parts:label}</small></div>
        <div class="tally-amount"><b>${total}</b><small>${prev} ${gain<0?'−':'+'} ${Math.abs(gain)}</small></div></div>`;
    }).join('');
    return `<aside class="console ledger-panel">
      <div class="console-head"><div class="prompt"><small>终局回顾　${index+1} / ${jumps.length}</small><h2>${head}</h2></div>
      ${btn('showDecision','','总分表','hint')}</div>
      <div class="console-scroll">
        <div class="score-jump">${jumps.map((id,i)=>btn('reviewArea',i,id,'plain',false,'查看'+id+'计分',i===index)).join('')}</div>
        <p class="brief">${detail}</p>
        ${rowsHtml}
        <p class="review-help">${area?'地图高亮显示本区的资源点与航道。城市计 2，标记各计 1。':founder?'打开「企业家」可复查每人的抉择。':v.infected?'若抉择改变换分方式，以牌面效果为准。余数不计。':'各类分别计分，余数不计。金券用于同分时比较。'}</p>
      </div>
      <div class="score-keys">${btn('reviewArea',index-1,icon('back')+'上一步','plain',index===0)}
        ${area||founder?btn('reviewArea',index+1,(v.areas[index+1]?v.areas[index+1].id+' 区':jumps[index+1]==='企业家'?'企业家计分':'资源换分')+icon('next'),'gold'):btn('showDecision','','查看排名'+icon('next'),'gold')}</div>
    </aside>`;
  }

  function showHand(card){
    const field=$('hand-focus');
    if(!field||S.compare)return;
    const r=S.v?.roles.find(x=>x.id===card?.dataset.hand);
    field.hidden=!r;
    if(!r)return;
    field.innerHTML=`<span><b>策略　${esc(r.strategyName)}</b>${esc(r.strategy)}</span><span><b>计谋　${esc(r.tacticName)}</b>${esc(r.tactic)}</span>`;
  }
  function notePin(pin){
    const note=$('pin-note');
    if(!note||!S.v)return;
    const key=pin?.dataset.v,x=key&&findSite(key);
    note.hidden=!x||S.review!=null;
    const edges=x&&(x.points?[key]:S.v.routes.filter(r=>r.points.includes(key)).map(r=>r.id));
    for(const p of document.querySelectorAll('.lanes [data-road]'))p.classList.toggle('nearby',!!edges?.includes(p.dataset.road));
    if(note.hidden)return;
    const opts=S.v.options.filter(o=>o.target===key&&(!S.group||S.group===o.kind));
    const tariff=opts.find(o=>o.kind==='explore');
    const line=tariff?`探索路费 ${tariff.cost||0} 金券`:opts.length>1?opts.length+' 种操作':opts[0]?.label;
    note.textContent=pin.getAttribute('aria-label')+(line?'　·　'+line:'');
    note.classList.toggle('low',x.xy[1]<18);
  }
  function over(e){
    if(!live()||e.pointerType==='touch')return;
    const el=e.target.closest('[data-hand],.pin');
    if(!el||(e.relatedTarget?.nodeType&&el.contains(e.relatedTarget)))return;
    if(el.dataset.hand)showHand(el);else notePin(el);
  }
  function leave(e){
    if(!live())return;
    const el=e.target.closest('[data-hand],.pin');
    if(!el||(e.relatedTarget?.nodeType&&el.contains(e.relatedTarget)))return;
    if(el.dataset.hand)showHand(null);else notePin(null);
  }
  document.addEventListener('pointerover',over);
  document.addEventListener('pointerout',leave);
  document.addEventListener('focusin',over);
  document.addEventListener('focusout',leave);

  // Dragging is strictly a selection shortcut. The same public option IDs and
  // cost preview serve clicks, touch, keyboard and a drop onto the board.
  let pull=null;
  const currentTarget=(x,y)=>document.elementFromPoint(x,y)?.closest('.pin');
  function stop(){
    const q=pull;
    pull=null;
    if(!q)return;
    q.ghost?.remove();
    q.button?.classList.remove('pulling');
    for(const pin of q.pins)pin.classList.remove('drop-ok','drop-here');
  }
  document.addEventListener('pointerdown',e=>{
    if(!live()||e.button!==0||!e.isPrimary||e.pointerType==='touch'||S.sheet||S.review!=null)return;
    const button=e.target.closest('.major[data-do="group"]:enabled');
    if(!button||!moves.includes(button.dataset.v))return;
    const kind=button.dataset.v;
    const targets=new Set(S.v.options.filter(o=>o.kind===kind&&o.target).map(o=>o.target));
    const pins=Array.from(document.querySelectorAll('.pin')).filter(p=>targets.has(p.dataset.v));
    if(!pins.length)return;
    pull={view:S.v,x:e.clientX,y:e.clientY,pointer:e.pointerId,button,pins,kind};
  });
  document.addEventListener('pointermove',e=>{
    if(!pull||e.pointerId!==pull.pointer)return;
    if(!live()||S.v!==pull.view||!pull.button.isConnected){stop();return}
    if(!pull.ghost){
      if(Math.hypot(e.clientX-pull.x,e.clientY-pull.y)<8)return;
      const ghost=pull.ghost=document.createElement('div');
      ghost.className='desk-ghost';ghost.innerHTML=mark(pull.kind);
      ghost.style.setProperty('--pc',colors[S.v.players[S.v.seat].color]);
      document.body.appendChild(ghost);pull.button.classList.add('pulling');
      for(const pin of pull.pins)pin.classList.add('drop-ok');
    }
    const landing=currentTarget(e.clientX,e.clientY);
    pull.ghost.style.transform=`translate(${e.clientX}px,${e.clientY}px)`;
    for(const pin of pull.pins)pin.classList.toggle('drop-here',pin===landing);
    pull.ghost.classList.toggle('valid',pull.pins.includes(landing));
  });
  document.addEventListener('pointerup',e=>{
    if(!pull||e.pointerId!==pull.pointer)return;
    const q=pull;stop();
    if(!q.ghost||!live()||S.v!==q.view)return;
    const landing=currentTarget(e.clientX,e.clientY);
    if(!q.pins.includes(landing))return;
    const target=landing.dataset.v;
    const opts=S.v.options.filter(o=>o.kind===q.kind&&o.target===target);
    if(!opts.length)return;
    S.group=q.kind;S.blockClick=0;
    if(opts.length===1)H.pick(opts[0].id);
    else H.pin(target);
  });
  document.addEventListener('pointercancel',stop);
  document.addEventListener('dragstart',e=>{if(pull)e.preventDefault()});
  window.addEventListener('blur',stop);
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape')stop();
    if(!live()||e.defaultPrevented||e.repeat||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||
       /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(e.target?.tagName))return;
    const key=String(e.key).toLowerCase();
    if(S.review!=null){
      if(key==='arrowleft'||key==='arrowright'){
        e.preventDefault();H.reviewArea(S.review+(key==='arrowright'?1:-1));
      }
      return;
    }
    const sheet={h:'hand',m:'map',b:'supply',c:'city',l:'log',p:'status'}[key];
    if(sheet){e.preventDefault();H.sheet(sheet);return}
    if(S.sheet==='hand'&&/^[1-7]$/.test(key)){
      const opt=S.v.options.find(o=>o.kind==='cover'&&o.card===S.v.hand[+key-1]);
      if(opt){e.preventDefault();H.pick(opt.id)}
    }
  });
  function after(){
    if(pull)stop();
    const view=S.v;
    if(S.review!=null&&view?.results){
      const at=view.areas[S.review];
      const wrap=$('map-window');
      if(!at||!wrap)return;
      for(const el of wrap.querySelectorAll('.pin'))el.classList.toggle('in-area',el.dataset.area===at.id);
      for(const el of wrap.querySelectorAll('[data-road]'))el.classList.toggle('in-area',findSite(el.dataset.road)?.area===at.id);
    }
  }
  F.desk={breakdown,review,after};
})(window.FrontierUI);
