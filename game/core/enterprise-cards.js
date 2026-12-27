// Printed enterprise additions. The base deck is built separately in data.js.
(function(root,factory){
  'use strict';
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.FrontierEnterpriseCards=factory();
})(globalThis,function(){
  'use strict';
  const styles=[
    ['commerce','核心商业区',3,1,['BBR'],'选取 4 金券或 1 个普通资源，再执行一次非特殊主要行动。'],
    ['outpost','拓荒者据点',2,1,['.Y','B.'],'在城市所在地放置 2 个影响力。每宣告过一次本样式，再移动 1 个影响力。'],
    ['development','城建开拓区',5,1,['.Y.','BBR'],'失去 1 分，从设施牌堆选择一张照常付费建设，随后洗牌。'],
    ['park','大型企业园',3,1,['B.','RB'],'选择一家企业，将合作等级提升两次。'],
    ['command','拓荒指挥中枢',7,2,['Y..','RY.','BBR'],'本轮可追加一次非特殊主要行动。使用角色牌时，策略与计谋可以连续发动。'],
    ['guard','警备队辖区',6,2,['B..','RB.','YYR'],'本轮不能使用角色牌。依次选两次，支付 2 源岩和 1 异铁替换 1 个影响力、部署并获 1 源石，或移除并获 2 异铁。']
  ].map(([id,name,points,level,pattern,detail])=>({id,name,points,level,pattern,detail,special:true,enterprise:true}));
  const infectedStyles=styles.concat([
    ['districtOffice','城区管理中心',3,1,['B.','YR'],'宣告后，将自己在一个Ⅱ级样式上的 1 个标记放回供应区，获得 1 至纯源石。'],
    ['newBuildings','新兴建筑群',4,1,['.X.','YYR'],'宣告后立即建设 1 次。只能在空位建设非多彩设施，费用照付。'],
    ['corporateOffice','综合企业办公区',6,2,['Y..','RY.','BBR'],'本轮不能使用角色牌。选择一家企业，连续提升两级，再触发其一项企业特效。']
  ].map(([id,name,points,level,pattern,detail])=>({id,name,points,level,pattern,detail,
    special:level===2,enterprise:true,infected:true})));
  const stylesFor=(infected=false)=>infected===true?infectedStyles:styles;
  const facility=(id,name,color,points,[rock,ore,iron],price,effect,detail,unique=true)=>({
    id,name,color,points,cost:{rock,ore,iron,cash:0,pure:0},price,detail,unique,used:false,
    effect,gain:null,enterprise:true,infected:true
  });
  function facilities(infected=false){
    const colors=['red','yellow','blue'];
    const cards=colors.map(color=>({
      id:'bureau-'+color,name:'企业办事处',color,points:1,cost:{rock:3,ore:1,iron:3,cash:0,pure:0},
      price:23,detail:'选择一家企业，触发一项已解锁的企业特效。',unique:false,used:false,
      effect:'bureau',gain:null,enterprise:true
    }));
    if(infected!==true)return cards;
    for(let i=1;i<=3;i++)cards.push(facility('settlement-'+i,'临时聚居点','wild',0,[0,1,2],11,
      'settlement','用本设施宣告城市样式后，可将它放回游戏盒，获得 12 金券。'));
    // P1_06 shows all three names and scores but only the yellow card's cost.
    for(const color of colors){
      const card=facility('rhodesOffice-'+color,'罗德岛办事处',color,0,[1,1,2],14,
        'rhodesOffice','进行一次干员特派，或选择两家不同企业，各提升 1 级合作等级。');
      if(color!=='yellow'){
        card.trial=true;
        card.detail+='试玩费用沿用同名黄色牌。';
      }
      cards.push(card);
    }
    return cards;
  }
  // Martin's cards are a separate reserve, never shuffled into the initial deck.
  function martinFacilities(){
    return [
      ['red',0,[2,1,1],13,'放置 1 个影响力'],
      ['blue',1,[2,2,2],20,'获得 12 金券'],
      ['yellow',1,[1,2,4],24,'获得 1 至纯源石']
    ].flatMap(([color,points,cost,price,bonus])=>Array.from({length:3},(_,i)=>({
      ...facility('urban-'+color+'-'+(i+1),'城市化区域',color,points,cost,price,'urban',
        '每有一个核心指挥塔，'+bonus+'。',false),martin:true
    })));
  }
  function coreTower(){
    return facility('coreTower','核心指挥塔','wild',0,[0,0,0],null,'coreTower','放置在马丁的起始位置，可作为任意一种颜色。');
  }
  function events(decks){
    // The infected expansion retains these enterprise events unchanged.
    // Replace the two named faces in place to retain player-count filtering,
    // shuffled order and production. The additional option is first on red.
    for(const card of decks.yellow){
      if(card.sourceId!=='cave')continue;
      card.sourceId='cave-e';
      card.rewards.push({effect:'expansionCave',cost:{iron:1},label:'支付 1 异铁，提升一家企业的合作等级'});
    }
    for(const card of decks.red){
      if(card.sourceId!=='platform')continue;
      card.sourceId='platform-e';
      card.rewards.unshift({effect:'expansionPlatform',cost:{score:1},label:'失去 1 分，提升并触发同一家企业'});
    }
    return decks;
  }
  function urbanBonus(s,p,color,ctx){
    const n=p.grid.concat(p.underBuilt||[]).filter(f=>f?.name==='核心指挥塔').length;
    if(!n)return;
    if(color==='red')ctx.addEffects(s,...Array.from({length:n},(_,i)=>({
      type:'deploy',reason:'城市化区域 · 第 '+(i+1)+' 个核心指挥塔'
    })));
    else ctx.gain(s,p,color==='blue'?{cash:12*n}:{pure:n});
  }
  function onEntry(s,p,facility,cell,ctx,copied=false){
    if(s.infected===true){
      if(facility.effect==='settlement'||facility.effect==='coreTower')return true;
      if(facility.effect==='rhodesOffice'){
        ctx.addEffects(s,{type:'expansionOffice',reason:facility.name});
        return true;
      }
      if(facility.effect==='urban'){
        if(p.founder==='martin'&&!copied)ctx.addEffects(s,{
          type:'expansionMartin',reason:facility.name,color:facility.color
        });
        else urbanBonus(s,p,facility.color,ctx);
        return true;
      }
    }
    if(facility.effect!=='bureau')return false;
    ctx.addEffects(s,{type:'chooseCompany',mode:'trigger',reason:facility.name});
    return true;
  }
  // Removing a facility reveals only the last layer in this particular cell.
  // The old card keeps its used flag. Its entry bonus is not repeated.
  function removeFacility(s,p,cell,ctx){
    const card=p.grid[cell];
    if(!card)return null;
    let top=null;
    for(let i=(p.underBuilt?.length||0)-1;i>=0;i--){
      if(p.underBuilt[i].underCell!==cell)continue;
      [top]=p.underBuilt.splice(i,1);
      delete top.underCell;
      break;
    }
    p.grid[cell]=top;
    ctx.Operators.onDemolished(s,p,card,ctx);
    return card;
  }
  function declared(s,p,style,ctx,cells){
    if(s.infected!==true)return;
    const effects=[];
    for(const cell of cells){
      const f=p.grid[cell];
      if(f?.effect==='settlement')effects.push({type:'expansionSettlement',cell,id:f.id,reason:f.name});
    }
    if(style.id==='districtOffice')effects.push({type:'expansionDistrict',reason:style.name});
    if(style.id==='newBuildings')effects.push({type:'construct',reason:style.name,nonWild:true,emptyOnly:true});
    if(effects.length)ctx.addEffects(s,...effects);
  }
  function styleMoves(s,p,style,add,ctx){
    const {id,name:reason,detail}=style;
    const offer=fn=>add('special',reason,detail,{style:id},fn);
    const queue=(...effects)=>ctx.addEffects(s,...effects);
    switch(id){
      case 'corporateOffice':
        if(s.infected!==true)return false;
        offer(()=>{s.forbidCard=true;queue({type:'expansionCorporate',reason});});
        break;
      case 'commerce':
        offer(()=>queue({type:'expansionCommerce',reason},{type:'extraMain',reason}));
        break;
      case 'outpost':
        offer(()=>{
          const city=ctx.itemAt(s,p.city);
          let placed=0;
          for(let i=0;i<2;i++)if(ctx.mark(s,p.seat,city))placed++;
          ctx.note(s,p.name+' 在 '+p.city+' 放置 '+placed+' 个影响力。',p.seat);
          const count=ctx.declared(p,id);
          queue(...Array.from({length:count},(_,i)=>({type:'shift',reason:reason+' · 第 '+(i+1)+' 次'})));
        });
        break;
      case 'development':
        offer(()=>{
          p.score--;
          ctx.note(s,p.name+' 失去 1 分，查看设施牌堆。',p.seat);
          queue({type:'construct',deck:true,private:true,reason});
        });
        break;
      case 'park':
        offer(()=>queue({type:'chooseCompany',mode:'doubleLevel',reason}));
        break;
      case 'command':
        offer(()=>{s.command=true;queue({type:'extraMain',reason,optional:true})});
        break;
      case 'guard':
        offer(()=>{
          s.forbidCard=true;
          queue({type:'expansionGuard',reason,index:1},{type:'expansionGuard',reason,index:2});
        });
        break;
      default:return false;
    }
    return true;
  }
  function resolveAuto(s,p,e,ctx){
    if(s.infected===true&&e.type==='expansionUrban'){
      urbanBonus(s,p,e.color,ctx);
      return true;
    }
    switch(e.type){
      case 'expansionCave':
        ctx.addEffects(s,{type:'chooseCompany',mode:'level',reason:'洞穴和遗迹'});
        return true;
      case 'expansionPlatform':
        ctx.addEffects(s,{type:'chooseCompany',mode:'levelTrigger',reason:'采集平台残骸'});
        return true;
      case 'expansionGain':
        ctx.gain(s,p,e.reward);
        return true;
      default:return false;
    }
  }
  function partners(s,p,e,add,prompt,ctx){
    const corporate=e.type==='expansionCorporate';
    const hint=corporate?'同一家企业提升 2 级，再触发一项特效。':
      e.except?'选择另一家企业，再提升 1 级。':'选择第一家企业提升 1 级。';
    prompt(e.reason,hint);
    for(const company of s.enterprise.companies){
      const level=p.levels[company];
      if(company===e.except||(!corporate&&level>=5))continue;
      if(corporate&&level>=5&&!ctx.Companies.canTrigger(s,p,company,ctx))continue;
      const name=ctx.Companies.companyOf(company,true).name;
      const next=Math.min(5,level+(corporate?2:1));
      const priority=ctx.Companies.evaluate(s,p,company,corporate?'levelTrigger':'level',ctx);
      add('select',name+' · '+level+' → '+next+' 级',hint,{company,level:next,_ai:priority},()=>{
        const up={type:'companyLevel',company};
        if(corporate)ctx.addEffects(s,up,{...up},{type:'companyTrigger',company});
        else ctx.addEffects(s,up,e.except?null:{...e,except:company});
      });
    }
  }
  function queueChoices(s,p,e,add,prompt,ctx){
    if(s.infected===true)switch(e.type){
      case 'expansionMartin':
        prompt(e.reason,'马丁建设城市化区域时，指定一名对手。你先结算，随后对手按自己的核心指挥塔数量结算。');
        for(const q of s.players)if(q!==p){
          const info={red:'放置 1 个影响力',blue:'获得 12 金券',yellow:'获得 1 至纯源石'}[e.color];
          add('select','选择 '+q.name,'每有一个核心指挥塔，'+info+'。',
            {owner:q.seat,_ai:Math.max(1,8-q.score/5)},()=>{
              ctx.note(s,p.name+' 选择与 '+q.name+' 依次结算城市化区域的入场效果。',p.seat);
              const bonus={type:'expansionUrban',color:e.color};
              ctx.addEffects(s,{...bonus,seat:p.seat},{...bonus,seat:q.seat},{type:'resume',seat:p.seat});
            });
        }
        return true;
      case 'expansionOffice':
        prompt(e.reason,'干员特派不要求罗德岛在场。升级时两家企业必须不同。');
        add('select','干员特派','查看最多 3 张干员牌，可选 1 张换入或全部洗回获得 1 分。',
          {mode:'dispatch',_ai:s.round>=7?5:8},()=>ctx.addEffects(s,{type:'companyDispatch',private:true,level:0}));
        if(s.enterprise.companies.some(id=>p.levels[id]<5)){
          add('select','提升两家企业','分别选择两家企业，各提升 1 级。',{mode:'partners',_ai:9},
            ()=>ctx.addEffects(s,{type:'expansionOfficePartners',reason:e.reason}));
        }
        return true;
      case 'expansionOfficePartners':
      case 'expansionCorporate':
        partners(s,p,e,add,prompt,ctx);
        return true;
      case 'expansionSettlement': {
        const f=p.grid[e.cell];
        if(f?.id!==e.id||f.effect!=='settlement')return true;
        prompt(e.reason,'刚刚使用了第 '+(e.cell+1)+' 格的临时聚居点。移出设施不会失去样式分数。');
        const underneath=p.underBuilt?.some(x=>x.underCell===e.cell);
        add('select','移出聚居点，获得 12 金券',underneath?'放回游戏盒，露出下层设施。':'将该牌放回游戏盒，设施格重新可用。',
          {cell:e.cell,reward:{cash:12},_ai:10},()=>{
            removeFacility(s,p,e.cell,ctx);
            ctx.note(s,p.name+' 将第 '+(e.cell+1)+' 格的临时聚居点放回游戏盒。',p.seat);
            ctx.gain(s,p,{cash:12});
          });
        add('skip','保留临时聚居点','设施维持已使用状态。',{_ai:0},()=>{});
        return true;
      }
      case 'expansionDistrict':
        prompt(e.reason,'收回一个Ⅱ级样式的标记换取 1 至纯源石。保留已经获得的分数。');
        for(const key of p.styles){
          const style=ctx.styleOf(key);
          if(style?.level!==2)continue;
          const n=ctx.declared(p,key);
          add('select','收回「'+style.name+'」标记','移除后该样式剩余 '+(n-1)+' 个标记。',
            {style:key,reward:{pure:1},_ai:n>1||!p.charges[key]?10:4},()=>{
              if(n>1)p.styleCounts[key]=n-1;
              else {
                p.styles.splice(p.styles.indexOf(key),1);
                delete p.styleCounts[key];
                delete p.charges[key];
              }
              ctx.note(s,p.name+' 收回「'+style.name+'」的 1 个标记。',p.seat);
              ctx.gain(s,p,{pure:1});
            });
        }
        add('skip','保留已有的样式','不收回标记，放弃本次奖励。',{_ai:0},()=>{});
        return true;
    }
    if(e.type==='expansionCommerce'){
      prompt(e.reason,'选择一项收益，再执行一次特殊行动以外的主要行动。');
      for(const reward of [{cash:4},{rock:1},{ore:1},{iron:1}]){
        add('select','获得 '+ctx.describe(reward),'随后再行动一次。',{reward},()=>ctx.gain(s,p,reward));
      }
      return true;
    }
    if(e.type!=='expansionGuard')return false;
    const reason=e.reason+' · 第 '+e.index+' 次';
    prompt(reason,'依次执行两项操作。每次都可以从三种效果中选择。');
    for(const payment of ctx.paymentOptions(p,{rock:2,iron:1})){
      add('select','支付 '+ctx.describe(payment),'替换 1 个影响力。',{payment},()=>{
        ctx.transfer(p,payment,-1);
        ctx.note(s,p.name+' 支付 '+ctx.describe(payment)+'，准备替换影响力。',p.seat);
        ctx.addEffects(s,{type:'replace',reason,cost:0});
      });
    }
    // A blocked placement or removal does not cancel the following gain (P13).
    const effect=(label,type,reward)=>add('select',label,'随后获得 '+ctx.describe(reward)+'。',{reward},()=>{
      ctx.addEffects(s,{type,reason},{type:'expansionGain',reward});
    });
    effect('放置 1 个影响力','deploy',{ore:1});
    effect('移除 1 个影响力','removeOnly',{iron:2});
    return true;
  }
  return {facilities,events,styles,stylesFor,martinFacilities,coreTower,onEntry,declared,removeFacility,
    styleMoves,resolveAuto,queueChoices};
});
