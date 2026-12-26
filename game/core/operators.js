// The eight blue cards shipped with the enterprise rules in the original box.
// A role is only one physical card, even when both effects are used in sequence.
(function(root,factory){
  'use strict';
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.FrontierOperators=factory();
})(globalThis,function(){
  'use strict';
  const roles=[
    ['passenger','异客','沁礁黑市','从一名对手处取至多 4 个同种普通资源，双方各得 1 分。',
      '隐藏仓库','持续。存放至多 5 枚标记。每次支付普通资源可用至多 2 枚代替，用尽后弃牌。','persistent'],
    ['kaltsit','凯尔希','派遣特使','选择一家企业，连续提升两级，获得 1 分。',
      '掌控全局','一次性。选择一家企业，按自选顺序触发其每项已解锁的特效，随后移出游戏。','once'],
    ['dorothy','多萝西','拓荒人脉','移除自己的 2 个影响力，然后放置 3 个影响力。',
      '为了大家…','持续。可存放至多 4 枚标记，被移除或替换的标记也可放在此处。每次收尾可花 2 枚部署一次。','persistent'],
    ['silverash','银灰','商业手腕','指定一名玩家以每个 4 金券卖光一种普通资源。你得 1 分。',
      '制衡战略','一次性。移除每位玩家各 1 个影响力，再放置 2 个自己的影响力，随后移出游戏。','once'],
    ['eunectes','森蚺','我寻思能行','免费移动城市。由你为沿途和终点的对手影响力选择新位置。',
      '“暴躁铁皮”','从供应区移出至多 2 张不同名的设施牌，获得 3 异铁。','normal'],
    ['w','W','伺机出动','放置 3 个影响力，本回合收尾时移除自己的 2 个影响力。',
      '致命攻势','一次性。可支付 4 金券，各替换两名不同对手的 1 个影响力，随后移出游戏。','once'],
    ['mudrock','泥岩','源岩-D.I.Y','可支付 1 源岩追加一次建设。设施费用另付。',
      '泥岩小队','持续。每次收尾可支付 2 源岩，放置 1 个影响力。','persistent'],
    ['closure','可露希尔','采购协议','获得源岩、源石、异铁各 1 个，再选择一家企业触发一项已解锁的特效。',
      '工程订单','持续。预留至多 2 张不同名的供应设施，建设时可选这些设施。全部建成后弃牌。','persistent']
  ].map(([id,name,strategyName,strategy,tacticName,tactic,tacticType])=>({
    id,name,strategyName,strategy,tacticName,tactic,tacticType,operator:true
  }));
  const role=id=>roles.find(r=>r.id===id);
  const ordinary=['rock','ore','iron'];
  const active=(p,id)=>p.persistent?.find(x=>x.id===id);
  const reserved=p=>(p.persistent||[]).reduce((n,x)=>n+(x.markers||0),0);
  const canReceive=p=>(active(p,'dorothy')?.markers??4)<4;
  const credit=p=>Math.min(2,active(p,'passenger')?.markers||0);
  const stored=p=>active(p,'closure')?.facilities||[];
  function activate(p,id){
    const current=active(p,id);
    if(current)return current;
    const record={id,markers:0,facilities:[]};
    (p.persistent??=[]).push(record);
    return record;
  }
  function release(p,id){
    p.persistent=p.persistent.filter(x=>x.id!==id);
    p.discard.push(id);
  }
  function spend(p,n){
    if(!Number.isInteger(n)||n<0||n>credit(p))throw new Error('隐藏仓库的可用标记不足');
    if(n&&(active(p,'passenger').markers-=n)===0)release(p,'passenger');
  }
  function takeStored(p,id){
    const record=active(p,'closure');
    const index=record?.facilities.findIndex(f=>f.id===id)??-1;
    if(index<0)throw new Error('这张设施不在工程订单中');
    const [facility]=record.facilities.splice(index,1);
    if(!record.facilities.length)record.buildingId=id;
    return facility;
  }
  function onBuilt(p,facility){
    if(active(p,'closure')?.buildingId===facility.id)release(p,'closure');
  }
  function view(s,p,seat){
    return {persistent:(p.persistent||[]).map(({id,markers,facilities})=>({id,markers,facilities}))};
  }
  function cleanup(p){
    const effects=[];
    if(active(p,'mudrock'))effects.push({type:'operatorMudrock',reason:'泥岩小队',seat:p.seat});
    if(active(p,'dorothy'))effects.push({type:'operatorDorothy',reason:'为了大家…',seat:p.seat});
    return effects;
  }
  const deploy=(reason,n)=>Array.from({length:n},(_,i)=>({type:'deploy',reason:reason+' · 第 '+(i+1)+' 次'}));
  const choose=(mode,reason)=>({type:'chooseCompany',mode,reason});
  const gain=reward=>({type:'operatorGain',reward});
  function steps(id,tactic,reason){
    switch(id){
      case 'passenger':return tactic?[{type:'operatorReserve',id,reason}]:[{type:'operatorTrade',reason}];
      case 'kaltsit':return tactic?[choose('all',reason)]:[choose('doubleLevel',reason),gain({score:1})];
      case 'dorothy':return tactic?[{type:'operatorReserve',id,reason}]:[{type:'operatorRelease',reason}];
      case 'silverash':return tactic?[{type:'operatorBalance',reason,handled:[]},...deploy(reason,2)]:[{type:'operatorSale',reason}];
      case 'eunectes':return tactic?[{type:'operatorSupply',id,reason},gain({iron:3})]:[{type:'operatorMove',reason}];
      case 'w':return tactic?[{type:'operatorStrike',reason}]:[{type:'debt',count:2,reason},...deploy(reason,3)];
      case 'mudrock':return tactic?[{type:'operatorTeam'}]:[{type:'operatorBuild',reason}];
      case 'closure':return tactic?[{type:'operatorSupply',id,reason}]:[gain({rock:1,ore:1,iron:1}),choose('trigger',reason)];
    }
  }
  function roleEffects(id,order){
    const r=role(id);
    if(!r)return null;
    const list=[];
    for(const letter of order)list.push(...steps(id,letter==='T',letter==='T'?r.tacticName:r.strategyName));
    if(order.includes('T')&&r.tacticType!=='normal')list.push({type:'operatorFinish',id});
    else list.push({type:'discard',card:id});
    return list;
  }
  function resolveAuto(s,p,e,ctx){
    switch(e.type){
      case 'operatorGain':ctx.gain(s,p,e.reward);return true;
      case 'operatorTeam':activate(p,'mudrock');return true;
      case 'operatorRelocate':{
        const from=ctx.itemAt(s,e.from);
        if(from.city!==p.seat||ctx.places(s).some(x=>x!==from&&ctx.canMark(s,e.owner,x)))return false;
        // With a completely full board there may be no legal relocation. A
        // rival token cannot remain under the city that just moved here.
        ctx.removeInfluence(s,from,e.owner);
        ctx.note(s,p.name+' 驶入 '+from.id+'，没有合法空位，移除 '+s.players[e.owner].name+' 的影响力。',p.seat);
        return true;
      }
      case 'operatorFinish':{
        const r=role(e.id);
        if(r.tacticType==='once'){
          (p.removedRoles??=[]).push(e.id);
          ctx.note(s,p.name+' 将「'+r.name+'」移出游戏。',p.seat);
        }else if(active(p,e.id)){
          ctx.note(s,p.name+' 的「'+r.name+'」持续生效。',p.seat);
        }else if(!p.discard.includes(e.id)&&!p.hand.includes(e.id)&&!p.removedRoles?.includes(e.id)){
          // Zero reserved markers/facilities means there is nothing to retain.
          p.discard.push(e.id);
        }
        return true;
      }
      default:return false;
    }
  }

  function queueChoices(s,p,e,add,prompt,ctx){
    const {addEffects,note,places,itemAt,available,removeInfluence,mark,canMark,transfer,describe,paymentOptions,D}=ctx;
    const select=(label,detail,data,fn)=>add('select',label,detail,data,fn);
    const skip=label=>add('skip',label,'不支付或不再选择。',{},()=>{});
    const targets=()=>places(s).flatMap(x=>Array.from(new Set(x.marks),owner=>({x,owner})));
    const seat=p.seat;
    switch(e.type){
      case 'operatorTrade':{
        prompt(e.reason,'从一名对手处取至多 4 个同种资源。你与对手各得 1 分。');
        for(const q of s.players)if(q!==p)for(const key of ordinary){
          for(let n=Math.min(q[key],4);n>=0;n--){
            if(!n&&key!==ordinary[0])continue;
            select(q.name+' · '+(n?'取 '+n+' '+D.names[key]:'不取资源'),'双方各得 1 分。',{owner:q.seat,key,count:n,_ai:n*2},()=>{
              q[key]-=n;p[key]+=n;p.score++;q.score++;
              note(s,p.name+' 从 '+q.name+' 取走 '+n+' '+D.names[key]+'，双方各得 1 分。',p.seat);
            });
          }
        }
        break;
      }
      case 'operatorReserve':
      case 'operatorReceive':{
        const receive=e.type==='operatorReceive',id=receive?'dorothy':e.id;
        const stock=active(p,id);
        if(receive&&!stock)break;
        const room=(id==='passenger'?5:4)-(stock?.markers||0);
        const max=Math.min(room,available(s,seat),receive?e.count:room);
        prompt(role(id).tacticName,receive?'可将刚移除的标记留在此牌上。':'从个人备用区放置标记。牌上的标记暂时不能用于地图或宣告样式。');
        for(let n=max;n>=0;n--)select(n?'存放 '+n+' 枚标记':'不存放标记','可用标记将剩余 '+(available(s,seat)-n)+' 枚。',{count:n,_ai:n*2},()=>{
          if(n||id==='dorothy')activate(p,id).markers+=n;
          if(n)note(s,p.name+' 在「'+role(id).name+'」上放置 '+n+' 枚标记。',p.seat);
        });
        break;
      }
      case 'operatorRelease':{
        const enough=places(s).reduce((n,x)=>n+x.marks.filter(i=>i===seat).length,0)>=(e.second?1:2);
        prompt(e.reason,e.second?'再移除一个自己的影响力，之后可放置 3 个。':'移除两个自己的影响力才能放置 3 个。');
        if(enough)for(const x of places(s))if(x.marks.includes(seat)){
          select('移除 '+x.id,'移除自己的影响力。',{target:x.id},()=>{
            removeInfluence(s,x,seat);
            note(s,p.name+' 从 '+x.id+' 移除自己的影响力。',p.seat);
            if(e.second)addEffects(s,...deploy(e.reason,3));
            else addEffects(s,{...e,second:true});
          });
        }
        if(!e.second)skip('不移除影响力');
        break;
      }
      case 'operatorDorothy':{
        const d=active(p,'dorothy');
        prompt(e.reason,'本次收尾可花费 2 枚牌上标记，部署 1 个影响力。');
        if(d?.markers>=2&&places(s).some(x=>canMark(s,seat,x))){
          select('花费 2 枚标记','随后放置 1 个影响力。',{count:2},()=>{
            d.markers-=2;
            note(s,p.name+' 从「多萝西」上取下 2 枚标记。',p.seat);
            addEffects(s,{type:'deploy',reason:e.reason});
          });
        }
        skip('保留标记');
        break;
      }
      case 'operatorSale':{
        prompt(e.reason,'可选自己。指定玩家必须卖光所选资源，你获得 1 分。');
        for(const q of s.players)for(const key of ordinary){
          const n=q[key],cash=4*n;
          select(q.name+' · 售出 '+n+' '+D.names[key],q.name+' 获得 '+cash+' 金券，你获得 1 分。',
            {owner:q.seat,key,count:n,cash,_ai:q===p?Math.min(12,cash/2):1},()=>{
              q[key]=0;q.cash+=cash;p.score++;
              note(s,p.name+' 让 '+q.name+' 出售 '+n+' '+D.names[key]+'，换得 '+cash+' 金券。发动者得 1 分。',p.seat);
            });
        }
        break;
      }
      case 'operatorBalance':{
        prompt(e.reason,'每名玩家各移除 1 个影响力，包含你自己。随后放置 2 个。');
        for(const {x,owner} of targets())if(!e.handled.includes(owner)){
          const q=s.players[owner];
          select('移除 '+x.id+' · '+q.name,'该玩家只会被移除一次。',{owner,target:x.id},()=>{
            removeInfluence(s,x,owner);
            note(s,p.name+' 移除 '+q.name+' 在 '+x.id+' 的影响力。',p.seat);
            const handled=e.handled.concat(owner);
            if(targets().some(t=>!handled.includes(t.owner)))addEffects(s,{...e,handled});
          });
        }
        break;
      }
      case 'operatorMove':{
        prompt(e.reason,'免费移动城市。对手影响力改由你选择新位置。');
        for(const m of ctx.moveChoices(s,p)){
          select('移至 '+m.target+' · '+m.route,'不支付源石。',m,()=>{
            const shifts=[];
            for(const from of [m.route,m.target])for(const owner of itemAt(s,from).marks){
              if(owner!==seat)shifts.push({type:'operatorRelocate',reason:e.reason,from,owner});
            }
            ctx.move(s,p,m.target,m.route,false,true);
            addEffects(s,...shifts);
          });
        }
        break;
      }
      case 'operatorRelocate':{
        const from=itemAt(s,e.from),q=s.players[e.owner];
        prompt(e.reason,'为 '+q.name+' 在 '+e.from+' 的影响力选择合法空位。');
        for(const x of places(s))if(x!==from&&canMark(s,e.owner,x)){
          select('移至 '+x.id,'归属仍是 '+q.name+'。',{owner:e.owner,from:e.from,target:x.id},()=>{
            ctx.unmark(from,e.owner);
            mark(s,e.owner,x);
            note(s,p.name+' 将 '+q.name+' 的影响力从 '+e.from+' 移到 '+x.id+'。',p.seat);
          });
        }
        break;
      }
      case 'operatorSupply':{
        const reserve=e.id==='closure',verb=reserve?'预留':'移除';
        prompt(e.reason,verb+'至多两张不同名设施。每次选择后立即补牌。');
        for(const f of s.supply)if(f.name!==e.first){
          select(verb+'「'+f.name+'」',reserve?'建设时仍须支付费用。':'移出游戏，随后补牌。',{card:f.id},()=>{
            const chosen=ctx.takeSupply(s,f.id);
            if(reserve)activate(p,e.id).facilities.push(chosen);
            note(s,p.name+' '+verb+'了「'+chosen.name+'」。',p.seat);
            if(!e.first)addEffects(s,{...e,first:f.name});
          });
        }
        skip('结束选择');
        break;
      }
      case 'operatorStrike':{
        const paid=Number.isInteger(e.first);
        prompt(e.reason,paid?'请选择另一名对手的影响力。':'支付 4 金券，各替换两名不同对手的一个影响力。');
        if(paid||p.cash>=4)for(const {x,owner} of targets())if(owner!==seat&&owner!==e.first){
          const q=s.players[owner];
          const replace=(x.city==null||x.city===seat)&&available(s,seat)>0;
          select((replace?'替换 ':'移除 ')+x.id+' · '+q.name,paid?'无需再次付款。':'支付 4 金券。',
            {target:x.id,owner,...(!paid?{payment:{cash:4}}:{})},()=>{
              if(!paid)p.cash-=4;
              const placed=ctx.replaceInfluence(s,x,owner,seat);
              note(s,p.name+(paid?' ':' 支付 4 金券，')+(placed?'替换':'移除')+'了 '+q.name+' 在 '+x.id+' 的影响力。',p.seat);
              if(!paid&&targets().some(t=>t.owner!==owner&&t.owner!==seat))addEffects(s,{...e,first:owner});
            });
        }
        if(!paid)skip('不支付金券');
        break;
      }
      case 'operatorBuild':
      case 'operatorMudrock':{
        const build=e.type==='operatorBuild';
        prompt(e.reason,build?'支付 1 源岩，另付设施费用进行一次建设。':'本次收尾可支付 2 源岩，放置 1 个影响力。');
        for(const payment of paymentOptions(p,{rock:build?1:2})){
          select('支付 '+describe(payment),build?'追加建设，照常付费。':'部署 1 个影响力。',{payment},()=>{
            transfer(p,payment,-1);
            note(s,p.name+' 为「'+e.reason+'」支付 '+describe(payment)+'。',p.seat);
            addEffects(s,{type:build?'construct':'deploy',reason:e.reason});
          });
        }
        skip('不支付资源');
        break;
      }
      default:return false;
    }
    return true;
  }
  return {roles,roleEffects,view,reserved,cleanup,canReceive,credit,spend,stored,takeStored,onBuilt,resolveAuto,queueChoices};
});
