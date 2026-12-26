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
  function facilities(){
    return ['red','yellow','blue'].map(color=>({
      id:'bureau-'+color,name:'企业办事处',color,points:1,cost:{rock:3,ore:1,iron:3,cash:0,pure:0},
      price:23,detail:'选择一家企业，触发一项已解锁的企业特效。',unique:false,used:false,
      effect:'bureau',gain:null,enterprise:true
    }));
  }
  function events(decks){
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
  function onEntry(s,p,facility,cell,ctx){
    if(facility.effect!=='bureau')return false;
    ctx.addEffects(s,{type:'chooseCompany',mode:'trigger',reason:facility.name});
    return true;
  }
  function styleMoves(s,p,style,add,ctx){
    const {id,name:reason,detail}=style;
    const offer=fn=>add('special',reason,detail,{style:id},fn);
    const queue=(...effects)=>ctx.addEffects(s,...effects);
    switch(id){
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
  function queueChoices(s,p,e,add,prompt,ctx){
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
  return {facilities,events,styles,onEntry,styleMoves,resolveAuto,queueChoices};
});
