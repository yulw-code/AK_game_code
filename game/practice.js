(function(){
  'use strict';
  const F=window.FrontierUI,C=window.FrontierCore;
  const {S,btn,icon,esc,mark,art,face,dialog,toast}=F,H=F.handlers;

  // Each lesson starts by replaying legal decisions at the same two-seat table.
  // Never store an engine option id across steps, even when the seed is fixed.
  const action=(kind,match,title,note)=>({kind,match,title,note});
  const at=id=>o=>o.target===id;
  const card=id=>o=>o.card===id;
  const facility=id=>o=>o.card?.startsWith(id+'-');
  const opening=[
    action('start',at('A-01'),'在右上方的 A-01 停靠','从绿色罗盘出发。双人局不能从 B-01 出发。'),
    action('event',o=>o.reward.cash===7,'领取 7 金券','即时奖励只领一次。之后在这里采集，每次得 1 异铁。'),
    action('prune',facility('aux'),'移除「附属能源设施」','双人局每回合盖牌前，双方各移除一张设施，随即补牌。'),
    action('cover',card('liskarm'),'选择「雷蛇」并盖放','每人从自己手里暗选一张。对手只能看到牌背。')
  ];
  const end=action('end',null,'结束本轮','看完对手的行动，再做第二轮的主要行动。');
  const explore=[
    action('explore',at('D-01'),'探索 D-01','从 A-01 走 R1 航道。这里没有你的影响力，路费为 2 金券。'),
    action('event',o=>o.reward.rock===5,'领取 5 源岩','结算事件后，你会在 D-01 留下一枚影响力。')
  ];
  const build=[
    action('build',o=>facility('refinery')(o)&&o.payment.cash===10,'花 10 金券建设「源石精炼厂」','普通资源还不够。这座设施也接受金券付款。'),
    action('place',o=>o.cell===6,'放到第 7 格（第 3 行左侧）','与核心指挥塔相邻，下一步就能组合成城市样式。')
  ];
  const outpost=action('deploy',at('D1'));
  const harvest=action('confirm',null,'确认采集','先付路费，再领取已选地点的资源。');
  const anytime=action('prune');
  const baseChapters=[
    {
      id:'departure',name:'起点与盖牌',brief:'选择城市起点，暗选本回合角色',image:()=>art('compass-green'),
      setup:[],steps:opening,
      result:'城市已停靠 A-01，「雷蛇」已盖好。基础版每人起手相同，独立选牌，可以选到同一个角色。'
    },{
      id:'shift',name:'部署与调度',brief:'把影响力移到另一条航道',image:()=>mark('deploy'),
      setup:opening,steps:[
        action('deploy',at('R2'),'在 R2 航道部署','这里连接 A-01 和 B-01。放上自己的影响力，以后通过可免路费。'),
        end,
        action('shift',at('R2'),'调度 R2 上的影响力','先选要移动的标记。调度会占用本轮的主要行动。'),
        action('shift',at('R1'),'移到 R1 航道','标记从 R2 移到 R1，连通你的城市与 D-01。'),
        action('skip',null,'选择「结束调度」','调度最多移动两次。只移一次也可以结束。')
      ],
      result:'这枚影响力现在位于 R1。部署会用掉一枚新标记，调度可以把已放下的标记移到更有用的位置。'
    },{
      id:'explore',name:'探索新地点',brief:'支付航道路费，翻开事件牌',image:()=>mark('explore'),
      setup:opening,steps:explore,
      result:'城市仍在 A-01。D-01 已有你的影响力，采集时可以再来取源岩。'
    },{
      id:'reveal',name:'翻开角色牌',brief:'先手连用策略与计谋',image:()=>face(0),
      setup:opening,steps:[
        action('reveal',o=>o.order==='ST','使用「雷蛇」的策略 → 计谋','先手可以连续发动两项效果，其他玩家只能选其中一项。'),
        action('deploy',at('R1'),'在 R1 放第一枚影响力','「安保协议」可以连续放置两枚影响力。'),
        action('deploy',at('R2'),'在 R2 放第二枚影响力','这张牌要求你在回合收尾时撤回一枚影响力。'),
        action('select',at('A1'),'替换 A1 上的对手标记','「控制阵地」需要 3 金券。注意 A1 是航道，A-01 是城市所在的地点。')
      ],
      result:'「雷蛇」已进弃牌区。本轮仍有一次主要行动，因为使用角色牌属于快速行动。'
    },{
      id:'build',name:'建设设施',brief:'购买并安放源石精炼厂',image:()=>art('build-crane'),
      setup:opening,steps:build,
      result:'精炼厂已在第 7 格建成。你获得了 6 源石，足够支付两次普通城市移动的费用。'
    },{
      id:'style',name:'样式与特殊行动',brief:'宣告并发动军工化区域',image:()=>mark('style'),
      setup:opening.concat(build),steps:[
        action('style',o=>o.style==='military','宣告「军工化区域」','第 7 格是蓝色精炼厂，第 8 格多彩指挥塔可当红色。'),
        end,
        action('special',o=>o.style==='military','发动「军工化区域」','打开特殊行动。你已宣告过一次这个样式，可部署一枚影响力。'),
        action('deploy',at('R1'),'将影响力放到 R1','在空航道格完成部署，结算特殊行动。')
      ],
      result:'宣告样式获得 2 分。参与的设施已标记为用过。发动样式的特殊行动花掉了本轮的主要行动。'
    },{
      id:'move',name:'移动城市',brief:'从 A-01 驶向相邻地点',image:()=>art('city-blue'),
      setup:opening.concat(build,end),steps:[
        action('move',at('B-01'),'移动城市至 B-01','沿 R2 驶向相邻地点。普通城市移动消耗 3 源石。'),
        action('event',o=>o.reward.rock===4,'领取 4 源岩','新地点先结算事件，原停靠点有空位就会留下影响力。')
      ],
      result:'城市已抵达 B-01，A-01 仍有你的影响力。城市移动也会清除经过的航道与终点上的对手标记。'
    },{
      id:'collect',name:'采集与路费',brief:'对比两处产出，确认费用',image:()=>mark('rock'),
      setup:opening.concat(explore,end,outpost,end),steps:[
        action('collect',o=>o.target==='D-01'&&o.selected,'取消勾选 D-01','目前两处都已选。试着只采集城市所在地，观察路费变化。'),
        action('collect',o=>o.target==='D-01'&&!o.selected,'重新勾选 D-01','只采 A-01 不用付路费。加上 D-01，就能多取 1 源岩。'),
        harvest
      ],
      result:'这次从两处采到 1 异铁和 1 源岩，路费共 2 金券。多个地点共用同一条航道时只付一次路费。'
    },{
      id:'recover',name:'收回弃牌',brief:'保留盖牌，让雷蛇重新回手',image:()=>face(1),
      // Use just the tactic in round one. The engine ends the turn as soon as
      // there are no actions left, so no synthetic "end" command is needed.
      setup:opening.concat(explore,end,outpost,action('reveal',o=>o.order==='T'),action('select',at('A1')),harvest,anytime),
      steps:[
        action('cover',card('elysium'),'从 4 张手牌中盖放「极境」','上回合用过的「雷蛇」还在弃牌区。这回合先保留盖牌。'),
        action('deploy',at('D2'),'在 D2 部署','先完成主要行动，本回合不使用「极境」。'),
        action('end',null,'保留盖牌，结束第一轮','还有第二轮行动。两轮都不翻牌，收尾时才能回收弃牌。'),
        action('deploy',at('B2'),'在 B2 部署','第二轮也保留「极境」。'),
        action('end',null,'直接结束第二轮','本回合的翻牌机会到此结束。'),
        action('confirm',null,'确认采集，进入收尾','「极境」和弃牌区的「雷蛇」都会回到手里。'),
        action('prune',facility('office'),'移除「联邦理事处」','新回合先更新双人局的公共供应。'),
        action('cover',card('liskarm'),'再次盖放「雷蛇」','查看手牌。现在 5 张角色牌都已回到手里。')
      ],
      result:'「雷蛇」已能再次使用。每人各自管理手牌和弃牌。从第二回合开始，大家能选的角色就可能不同。'
    }
  ];
  // A ring suggests a pair while the learner can toggle any two offers.
  // Replaying the suggested pair gives later lessons an independent start.
  const suggestCompany=o=>!o.selected&&['raythean','rhodes'].includes(o.company);
  const suggestRole=o=>!o.selected&&['elysium','texas'].includes(o.card);
  const initialPartners=[
    action('company',suggestCompany,'选第一家企业','双人局每人从四家里选两家。光圈是建议，你也可以自由选择。'),
    action('company',suggestCompany,'再选一家企业','看一眼 1 级奖励。「特效」要等触发时才生效。点击已选企业可撤销。'),
    action('confirm',null,'确认初始企业','核对选中的两家。双方确认后，四家企业都会公开。')
  ];
  const keepFive=[
    action('draft',suggestRole,'暗置第一张牌','点击本局不用的牌。光圈只作建议，七张里任选两张移出。'),
    action('draft',suggestRole,'再暗置一张牌','可以查看牌面详情，点已选的牌可撤销。建议留下「山」体验公路。'),
    action('confirm',null,'确认保留五张','核对保留名单。移出的两张牌不会进弃牌区，对手也看不到它们。')
  ];
  const entered=initialPartners.concat(action('start',at('A-01')),action('event',o=>o.reward.iron===3));
  const enterpriseChapters=[
    {
      id:'partners',name:'选择合作企业',brief:'从四家企业里选两家起步',image:()=>F.enterprise.brand('raythean'),
      selection:'company',setup:[],steps:initialPartners,
      result:v=>{
        const picked=v.enterprise.companies.filter(co=>v.players[0].levels[co.id]===1);
        return '你与'+picked.map(co=>'「'+co.name+'」').join('和')+'的合作从 1 级起步。其余两家从 0 级起步，后续也能升级。';
      }
    },{
      id:'keepFive',name:'七选五',brief:'暗置两张，保留自己的五张起手牌',image:()=>face(2),
      selection:'draft',setup:entered,steps:keepFive,
      result:v=>'你保留了'+v.hand.map(id=>v.roles.find(r=>r.id===id).name).join('、')+'。对手也会独立选牌。收尾时无法取回开局移出的两张。'
    },{
      id:'network',name:'公路与企业特效',brief:'用「山」修建公路，升级并触发特效',image:()=>F.roleArt('mountain'),
      setup:entered.concat(keepFive,anytime),steps:[
        action('cover',card('mountain'),'盖放「山」','本关从固定开局开始。你已保留「山」，并与雷神工业达成 1 级合作。'),
        action('reveal',o=>o.order==='ST','使用「山」的策略 → 计谋','你是先手。先用「开辟商路」修公路，再用「商业网络」升级企业。'),
        action('select',at('R1'),'将 R1 航道改为公路','R1 连接 A-01 和 D-01。修路得 1 分，以后所有人免费通过，不能再放标记。'),
        action('select',o=>o.company==='raythean'&&o.mode==='levelTrigger','支付 2 金券，选择雷神工业','升到 2 级，立刻得 1 分。接下来还能触发这家企业的特效。'),
        action('select',o=>o.company==='raythean'&&o.level===1,'触发雷神工业 1 级特效','选择「获得 3 源石」。这项特效在 1 级时就已解锁，现在触发才拿到资源。')
      ],
      result:'修建公路与升到 2 级各得 1 分。触发 1 级特效后又获得 3 源石。角色牌是快速行动，本轮仍可执行主要行动。'
    }
  ];
  const groupsByMode={base:baseChapters,enterprise:enterpriseChapters};
  let mode='base';
  const modeOf=c=>enterpriseChapters.includes(c)?'enterprise':'base';
  const byId=id=>baseChapters.find(c=>c.id===id)||enterpriseChapters.find(c=>c.id===id);
  const numberOf=c=>(modeOf(c)==='enterprise'?'E':'')+String(groupsByMode[modeOf(c)].indexOf(c)+1).padStart(2,'0');
  const current=()=>byId(S.practice?.id);
  const find=(v,step)=>step&&v.options.find(o=>o.kind===step.kind&&(!step.match||step.match(o)));
  const target=()=>S.practice&&!S.practice.done&&S.v?find(S.v,current().steps[S.practice.index])||null:null;
  const progressKey='practice.completed.v1';
  const completed=new Set();
  let lastProfile;
  function progress(){
    const id=F.profileId?.();
    if(lastProfile!==id){completed.clear();lastProfile=id}
    const ids=F.get(progressKey);
    if(Array.isArray(ids))for(const id of ids)if(byId(id))completed.add(id);
    return completed;
  }
  function prepare(c){
    const player=S.profile;
    const players=[
      {...player,bot:false,difficulty:'normal'},
      {name:player.name==='灰隼'?'青桦':'灰隼',avatar:(player.avatar+1)%6,color:(player.color+1)%6,bot:true,difficulty:'easy'}
    ];
    const enterprise=modeOf(c)==='enterprise';
    let state=C.create({seed:enterprise?190:3,players,enterprise});
    for(const step of c.setup){
      const option=find(C.view(state,0),step);
      if(!option)return null;
      state=C.advanceBots(C.act(state,0,{id:option.id}));
    }
    return state;
  }
  function clear(){
    if(!S.practice)return;
    F.playback?.clear();
    Object.assign(S,{practice:null,mode:'solo',teaching:false,local:null,v:null,previous:null,lastReplay:null,
      modal:null,sheet:'',group:'',pick:null,focus:null,centerPin:null,inspected:null,more:false,mapId:null,recommend:null});
  }
  H.practice=()=>{
    if(S.remote||S.mode==='lan'||S.screen==='game'&&!S.practice)return;
    clear();
    F.go('practice');
  };
  H.practiceGroup=key=>{
    if(S.screen!=='practice'||(key!=='base'&&key!=='enterprise'))return;
    mode=key;
    F.render();
  };
  H.practiceStart=id=>{
    const c=byId(id);
    if(!c||S.remote||S.mode==='lan'||S.screen!=='practice'&&!S.practice)return;
    const state=prepare(c),v=state&&C.view(state,0);
    if(!v||!find(v,c.steps[0])){toast('练习场景未能载入，请返回选关。');return}
    clear();
    mode=modeOf(c);
    Object.assign(S,{practice:{id,index:0,done:false},mode:'practice',local:state,v:null,previous:null,teaching:false,lastReplay:null});
    F.syncGame(v);
  };
  H.practiceRetry=()=>S.practice&&H.practiceStart(S.practice.id);
  const groups=['deploy','shift','explore','move','build','style','special','reveal'];
  const sheetFor=o=>F.enterprise?.next(S.v)||({cover:'hand',prune:'supply',build:'supply',event:'event',place:'city',reveal:'reveal',style:'styles',special:'styles'}[o.kind]||'');
  const groupFor=o=>S.v.step==='action'&&groups.includes(o.kind)?o.kind:'';
  H.practiceLocate=()=>{
    const o=target();
    if(!o||S.replay)return;
    Object.assign(S,{sheet:sheetFor(o),group:groupFor(o),inspect:S.v.seat,pick:null,focus:null,centerPin:o.kind==='event'?null:o.target,
      modal:null,mapId:null,inspected:null,recommend:null,more:false,review:null,compare:false});
    F.render();
  };
  function commit(id){
    const p=S.practice,c=current(),o=target();
    if(!p||S.mode!=='practice'||S.busy||S.replay||S.modal||S.screen!=='game'||!o)return;
    const toggle=c.selection&&S.v.options.some(x=>x.id===id&&x.kind===c.selection);
    if(id!==o.id&&!toggle){
      H.practiceLocate();
      toast('这一步请'+c.steps[p.index].title+'。');
      return;
    }
    S.busy=true;
    try{
      const submitted=C.act(S.local,0,{id});
      const replay=F.playback?.capture(submitted);
      const state=C.advanceBots(submitted,replay?.observe);
      const v=C.view(state,0),index=toggle?v.draft.selected.length:p.index+1,next=c.steps[index];
      if(next&&!find(v,next)){toast('当前场景无法继续，请重练本关。');return}
      S.local=state;
      p.index=index;
      if(!next){
        p.done=true;
        p.pending=true;
        progress().add(p.id);
        p.temporary=!F.set(progressKey,[...completed]);
      }
      F.syncGame(v,replay?.finish());
      F.sound?.('piece');
    }finally{S.busy=false}
  }
  function back(){
    if(S.screen==='practice')H.home();
    else if(S.pick||S.focus||S.more||S.inspected||S.mapId||S.sheet||S.group)F.gameBack();
    else H.practice();
    return true;
  }

  F.pages.practice=()=>{
    const done=progress(),chapters=groupsByMode[mode],passed=chapters.filter(c=>done.has(c.id)).length;
    const list=chapters.map(c=>{
      const passed=done.has(c.id);
      const label=numberOf(c)+' '+c.name+'，'+c.steps.length+' 步'+(passed?'，已完成':'');
      return btn('practiceStart',c.id,
        `<span class="pc-index">${numberOf(c)}</span><span class="pc-art">${c.image()}</span>
        <span class="pc-copy"><b>${c.name}</b><small>${c.brief}</small></span>
        <span class="pc-status">${passed?icon('tick')+'完成':c.steps.length+' 步'}</span>`,
        'pc-card'+(passed?' pc-passed':''),false,label);
    }).join('');
    const tab=(id,name)=>btn('practiceGroup',id,name,'pc-tab',false,name+'练习',mode===id);
    return `<section class="scenic practice-room enter">
      <header>${btn('home','',icon('back')+'主菜单','glass')}<span>双人桌　/　单机练习</span></header>
      <section class="pc-book">
        <header><h1>实操练习</h1>
          <nav aria-label="练习分组">${tab('base','基础版')}${tab('enterprise','企业扩展')}</nav>
          <span class="pc-tally"><span>已完成 </span><b>${passed}</b> / ${chapters.length}</span>
        </header>
        <div class="pc-grid">${list}</div>
        <footer>${icon('hint')} ${mode==='enterprise'?'三关可以独立试玩。选企业、选手牌时可以自由选择。':'任选一关，跟随金色光圈操作。'}只记录完成标记，不占用对局存档。</footer>
      </section>
    </section>`;
  };
  function panel(){
    const p=S.practice,c=current();
    if(!p||!c||S.replay)return '';
    const step=c.steps[p.index],index=Math.min(p.index+1,c.steps.length);
    const suggested=c.selection&&target();
    const offer=suggested&&suggested.kind===c.selection?
      (suggested.company?S.v.draft.boards.find(b=>b.id===suggested.company):S.v.roles.find(r=>r.id===suggested.card)):null;
    return `<section class="pc-tip" aria-label="实操练习">
      <header><b>${numberOf(c)}　${c.name}</b><span>${p.done?'已完成':index+' / '+c.steps.length+' 步'}</span></header>
      <div aria-live="polite" aria-atomic="true"><strong>${p.done?'本关完成':esc(step.title)}</strong>
        ${p.done?'':`<p>${offer?'建议'+(suggested.company?'选择':'暗置')+'「'+esc(offer.name)+'」。':''}${esc(step.note)}</p>`}</div>
      <footer>${p.done?btn('open','practiceDone',icon('tick')+'小结'):btn('practiceLocate','',icon('map')+'定位', '',false,'定位本步目标')}
        ${btn('practiceRetry','',icon('load')+'重练')}${btn('practice','',icon('book')+'选关')}</footer>
    </section>`;
  }
  F.dialogs.practiceDone=()=>{
    const c=current(),chapters=groupsByMode[modeOf(c)],next=chapters[chapters.indexOf(c)+1];
    const result=typeof c.result==='function'?c.result(S.v):c.result;
    const foot=btn('practiceRetry','','再练一次','plain')+btn('practice','','返回选关',next?'plain':'gold')+
      (next?btn('practiceStart',next.id,'下一关'+icon('next'),'gold',false,'下一关 · '+next.name):'');
    return dialog(c.name+' · 完成',
      `<div class="pc-finish"><span>${icon('tick')}</span><p>${esc(result)}</p></div>
       ${S.practice.temporary?'<p class="pc-temp">本机存储不可用，完成标记仅本次有效。</p>':''}`,
      foot,'compact pc-complete','实操练习　/　'+numberOf(c));
  };

  // The normal table owns all controls. Mark only the step the player can
  // perform now, including the confirmation after a map or card selection.
  function highlight(){
    const p=S.practice;
    if(!p||S.screen!=='game'||S.replay||S.modal)return;
    if(p.pending){p.pending=false;F.open('practiceDone');return}
    const o=target();
    if(!o)return;
    const controls=Array.from(F.$('root').querySelectorAll('button[data-do]:not([disabled])'));
    const button=(cmd,value='')=>controls.find(b=>b.dataset.do===cmd&&b.dataset.v===value);
    const direct=button('commit',o.id)||button('pick',o.id);
    const group=groupFor(o),sheet=sheetFor(o);
    let hit;
    if(S.pick===o.id||S.more||S.inspected||S.mapId)hit=direct;
    else if(!S.pick){
      if(group&&group!==S.group&&!direct)hit=button('group',group);
      else if(o.target&&o.kind!=='event'&&!S.sheet)hit=button('pin',o.target)||direct;
      else if(!sheet||sheet===S.sheet)hit=direct||button('inspectCard',o.card||o.style);
      else hit=button('showDecision');
    }
    if(!hit)hit=button('practiceLocate');
    if(!hit)return;
    hit.classList.add('pc-highlight');
    if(hit.dataset.do==='pin')S.centerPin=o.target;
    // Role art is clipped to the card's rounded edge. Draw its ring outside
    // that clipping boundary so it remains visible on the smaller board.
    hit.closest('.e-role')?.classList.add('pc-highlight-role');
    hit.scrollIntoView?.({block:'nearest',inline:'nearest'});
  }
  F.practice={clear,commit,back,panel,target,highlight};
})();
