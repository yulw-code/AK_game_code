(function(F){
  'use strict';
  const {S,esc,btn,ib,icon,dot,roleArt,crop,mark,cost,handlers:H}=F;
  const regions={
    blacksteel:[17,13],hyde:[790,13],raythean:[17,451],rim:[790,451],bank:[17,982],john:[789,982],
    rhine:[11,17],rhodes:[779,17]
  };
  const guide=[
    ['选择合作企业','双人局各从四家里选两家，三、四人局各从两家里选一家。三人局再随机加入一家。全桌共用四家企业，每人在自己所选企业从 1 级起步。'],
    ['七选五','完成入场事件后，点击两张本局不用的牌，确认保留其余五张。别人只能看见你是否已经选好。开局移出的牌不会在收尾回来。','first'],
    ['升级与触发','合作等级最高 5 级。标为「即时」的效果在升级时结算，标为「特效」的格子要先解锁，之后获得触发机会时再使用。红区开放回合，盖放前每人还有一次升级。'],
    ['山与玛恩纳','山可以修建公路，移除沿线标记。公路上不能放标记，经过时免路费。玛恩纳可以让所有玩家升级企业，或提升自己的合作等级并获得资源。','move'],
    ['干员特派','罗德岛制药在场时可通过特派抽干员。双人看三张，三、四人看两张。留下其中一张要从手牌或弃牌中公开移出一张，也可以全洗回并得 1 分。'],
    ['持续效果与一次性效果','黄色持续效果留场，详情见「角色牌」。红色一次性效果会使该牌结算后移出本局。只结算蓝牌的普通效果时照常弃牌。'],
    ['设施与样式','三张企业办事处加入设施堆。同盒两组样式混合后抽四张Ⅰ级和两张Ⅱ级。企业事件替换对应的同名基础事件。','build']
  ];
  const role=(v,id)=>v.roles.find(x=>x.id===id);
  function brand(id){
    const box=regions[id];
    if(!Array.isArray(box))return '';
    const second=id==='rhine'||id==='rhodes';
    return crop(second?'@brands-2.png':'@brands-1.png',second?949:964,second?184:1153,[...box,152,152],'firm-logo');
  }
  function picker(){
    const card=(id,title,note,pic,on)=>btn('edition',id,`${pic}<span><b>${title}</b><small>${note}</small></span>${on?icon('tick'):''}`,'edition-card',false,title,on);
    return `<div class="edition-picker" role="group" aria-label="对局玩法">
      ${card('base','基础版','固定 5 张起手',F.art('phase-entry','edition-mark'),!S.enterprise)}
      ${card('enterprise','企业扩展','合作企业 · 七选五',brand('rhodes'),S.enterprise)}
    </div>`;
  }
  function next(v){
    if(!v.enterprise||!v.options.length)return '';
    if(v.draft)return v.draft.kind==='roles'?'draft':'partners';
    if(v.options.some(o=>o.kind==='select'&&o.card&&role(v,o.card)))return 'dispatch';
    if(v.options.some(o=>o.lab))return 'labs';
    if(v.options.some(o=>o.company&&!o.target&&!o.card&&!o.style))return 'partners';
    return '';
  }
  const badge=r=>r.tacticType==='once'?'<i class="type-once">一次性</i>':r.tacticType==='persistent'?'<i class="type-stay">持续</i>':'';
  function summary(r){
    return `<span class="e-ability"><b>策略　${esc(r.strategyName)}</b><span>${esc(r.strategy)}</span></span><span class="e-ability"><b>计谋　${esc(r.tacticName)}${badge(r)}</b><span>${esc(r.tactic)}</span></span>`;
  }
  function draftBar(v){
    const d=v.draft,taking=d.kind==='company',selected=d.selected;
    const done=v.options.find(o=>o.kind==='confirm');
    const title=taking?'本局合作企业':'本局移出';
    const label=id=>taking?d.boards.find(b=>b.id===id).name:role(v,id).name;
    const picks=Array.from({length:d.required},(_,i)=>{
      const id=selected[i],o=id&&v.options.find(o=>o.selected&&(taking?o.company:o.card)===id);
      return o?btn('commit',o.id,esc(label(id))+icon('close'),'chosen-tag',false,'撤销选择 '+label(id)):'<span class="blank-tag">待选</span>';
    }).join('');
    const keep=d.choices.filter(id=>!selected.includes(id));
    return `<div class="e-decision"><div class="e-count"><b>${title}</b><span>${selected.length} / ${d.required}</span></div>
      <div class="e-tags">${picks}</div>
      ${taking?'<p>所有人确认后公开四家企业，你选的企业从 1 级开始。</p>':
        `<p>${done?'将保留':'尚未移出'} ${keep.length} 张</p><div class="e-kept">${keep.map(id=>`<span>${esc(label(id))}</span>`).join('')}</div>`}
      <div class="e-confirm">${btn('commit',done?.id||'',(done?esc(done.label):'还需选 '+(d.required-selected.length)+(taking?' 家':' 张'))+icon('tick'),'gold',!done)}</div>
    </div>`;
  }
  function roleOffer(v,r,o,initial){
    const selected=!!o?.selected;
    const verb=initial?selected?'撤销移出':o?'移出本局':'已保留':o.label;
    const label=initial?(selected?'取消移出 ':o?'移出 ':'保留 ')+r.name:verb;
    const picked=o&&S.pick===o.id;
    const image=`${roleArt(r.id)}<span class="draft-name">${esc(r.name)}${selected?icon('close'):picked?icon('tick'):''}</span>`;
    return `<article class="e-role ${selected?'set-aside':''} ${picked?'proposed':''} ${r.operator?'blue-card':''}">
      ${btn(initial?'commit':'pick',o?.id||'',image+`<span class="draft-names"><span>策　${esc(r.strategyName)}</span><span>计　${esc(r.tacticName)}</span></span><span class="e-verb">${esc(verb)}</span>`,'take-role',!o,label,selected||!!picked)}
      ${btn('roleDetail',r.id,icon('book')+'牌面详情','read-role',false,'查看 '+r.name+' 的两项效果')}
    </article>`;
  }
  H.roleDetail=id=>{
    if(!S.v?.enterprise||!role(S.v,id))return;
    S.detailRole=id;F.open('roleDetail');
  };
  F.dialogs.roleDetail=()=>{
    const v=S.v,r=role(v,S.detailRole);
    const option=v.options.find(o=>o.card===r?.id&&['draft','select','cover'].includes(o.kind));
    const action=option?btn('entrust',option.id,esc(option.kind==='cover'?'选择 '+r.name:option.label),'gold'):'';
    return F.dialog(r?.name||'角色详情',r?`<div class="role-detail">${roleArt(r.id)}${summary(r)}</div>`:'',btn('dismiss','','关闭','plain')+action,'compact');
  };
  H.entrust=id=>{
    if(S.modal!=='roleDetail')return;
    const o=S.v.options.find(x=>x.id===id&&x.card===S.detailRole);
    H.dismiss();if(o)return o.kind==='draft'?F.commit(id):H.pick(id);
  };
  function roleSheet(v,titleBar){
    const initial=S.sheet==='draft'&&v.draft?.kind==='roles';
    const cards=initial?v.draft.choices:v.options.filter(o=>o.kind==='select'&&role(v,o.card)).map(o=>o.card);
    const heading=initial?'七选五 · 暗置两张':v.prompt;
    return titleBar(heading,initial?'点击本局不用的两张牌':'仅自己可见')+
      `<div class="sheet-scroll draft-scroll"><div class="e-roles ${initial?'seven':''}" style="--offers:${cards.length}">
       ${cards.map(id=>roleOffer(v,role(v,id),v.options.find(o=>o.card===id),initial)).join('')}
       </div></div>`;
  }
  function rewards(rows,level=0){
    return `<span class="firm-steps">${rows.map((x,i)=>{
      const n=x.level??i+1;
      return `<span class="${level>=n?'unlocked':''}"><b>${n}</b><i class="${x.trigger?'later':''}">${x.trigger?'特效':'即时'}</i><span>${esc(x.detail)}</span></span>`;
    }).join('')}</span>`;
  }
  function firm(v,co,initial){
    const opts=v.options.filter(o=>o.company===co.id&&!o.card&&!o.target&&!o.lab);
    const o=opts[0],selected=!!(initial?o?.selected:opts.find(a=>a.id===S.pick));
    const level=v.players[v.seat].levels[co.id]||0;
    const title=co.name+(co.id==='rhine'&&v.enterprise.lab?' · '+(v.enterprise.labs?.find(l=>l.id===v.enterprise.lab)?.name||''):'');
    const seats=v.players.map(p=>`<span>${dot(p)}<b>${p.levels?.[co.id]||0}</b> 级</span>`).join('');
    const actions=initial?btn('commit',o?.id||'',selected?icon('tick')+'已选择 · 点此撤销':o?'选择 '+esc(co.name):'已选满','firm-choose',!o,(selected?'取消 ':'选择 ')+co.name,selected):
      opts.map(opt=>btn('pick',opt.id,esc(opt.label)+icon('next'),'firm-choose',false,'选择 '+opt.label,opt.id===S.pick)).join('');
    return `<article class="partner ${selected?'picked':''}" style="--co:${/^[#][a-f\d]{6}$/i.test(co.color)?co.color:'#806142'}">
      <header>${brand(co.id)}<div><h3>${esc(title)}</h3><small>${initial?'初始合作　1 级':`我的合作　${level} / 5 级`}</small></div></header>
      ${!initial?`<div class="firm-seats">${seats}</div>`:''}
      ${rewards(co.levels,level)}
      ${actions?`<div class="firm-actions">${actions}</div>`:''}</article>`;
  }
  function partners(v,titleBar){
    const init=v.draft?.kind==='company',rows=init?v.draft.boards:v.enterprise.companies;
    const title=init?'选择初始合作企业':'合作企业';
    const hint=init?`${rows.length} 选 ${v.draft.required}　·　私下选择`:`公路余 ${v.enterprise.roads} 条${rows.some(c=>c.id==='rhodes')?'　·　干员余 '+v.enterprise.operatorCount+' 张':''}`;
    return titleBar(title,hint)+`<div class="sheet-scroll firm-scroll">
      <div class="firm-grid">${rows.map(co=>firm(v,co,init)).join('')}</div>
      ${!rows.length?'<p class="empty-note">所有玩家完成选择后，本局四家企业会在这里公开。</p>':''}
      <div class="firm-key">即时奖励在到达对应等级时结算。特效解锁后，还需要获得触发机会。</div>
    </div>`;
  }
  function labs(v,titleBar){
    return titleBar('莱茵生命 · 选择科室','科室决定合作等级 2 至 5 的效果')+`<div class="sheet-scroll firm-scroll">
      <div class="firm-grid lab-grid">${(v.enterprise.labs||[]).map(l=>{
        const o=v.options.find(c=>c.lab===l.id);
        return `<article class="partner ${o&&S.pick===o.id?'picked':''}"><header>${brand('rhine')}<h3>${esc(l.name)}</h3></header>
          ${rewards(l.levels)}<div class="firm-actions">${btn('pick',o?.id||'',o?'选择 '+esc(l.name):'当前科室','firm-choose',!o)}</div></article>`;
      }).join('')}</div></div>`;
  }
  function sheet(titleBar){
    const v=S.v;
    if(!v?.enterprise)return '';
    if(S.sheet==='partners')return partners(v,titleBar);
    if(S.sheet==='labs')return labs(v,titleBar);
    if(['draft','dispatch'].includes(S.sheet))return roleSheet(v,titleBar);
    return '';
  }
  function choices(v,list){
    const key=next(v);
    if(!key||key!==S.sheet)return '';
    if(v.draft)return draftBar(v);
    const title=key==='dispatch'?'先选一张牌，在这里确认。':key==='labs'?'选择一个科室，查看本次结算。':'选择企业或对应等级，可在此确认。';
    const relevant=v.options.filter(o=>o.card||o.company||o.lab);
    const rest=v.options.filter(o=>!relevant.includes(o));
    return `<div class="e-decision"><p>${title}</p>${list(relevant,true)}${list(rest,true)}</div>`;
  }
  function onTable(p){
    const field=p.operatorState?.persistent;
    if(!field?.length&&!p.removedRoles?.length)return '';
    return `<div class="persistent">
       ${(field||[]).map(x=>{
         const r=role(S.v,x.id);
         const tally=x.facilities?.length?'预留 '+x.facilities.map(f=>f.name).join('、'):Number.isInteger(x.markers)?'标记 '+x.markers:'';
         return btn('roleDetail',x.id,roleArt(x.id)+`<span><b>${esc(r?.name)} · 持续</b> ${esc(tally)}</span>`,'open-operator');
       }).join('')}
       ${p.removedRoles?.length?`<small>公开移出　${p.removedRoles.map(id=>esc(role(S.v,id)?.name)).join('、')}</small>`:''}
      </div>`;
  }
  F.enterprise={guide,brand,picker,next,sheet,choices,onTable,summary};
})(window.FrontierUI);
