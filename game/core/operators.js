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
  // cv40249502 P1_02–04 in the supplied photo archive. Keep these out of
  // the original role arrays so old saves and seeded games remain identical.
  const infectedCards=(entries,flags)=>entries.map(([id,name,strategyName,strategy,tacticName,tactic,tacticType='normal'])=>({
    id,name,strategyName,strategy,tacticName,tactic,tacticType,infected:true,...flags
  }));
  const infectedRoles=infectedCards([
    ['amiya','阿米娅','调用凭证','干员特派。查看 3 张干员牌，选 1 张加入手牌，再公开移出 1 张角色。也可全部放回，获得 1 分。',
      '合作协议','持续。之后使用角色牌时，可将阿米娅移入弃牌区，按自选顺序发动该角色的策略与计谋。','persistent']
  ],{});
  const infectedOperators=infectedCards([
    ['hellagur','赫拉格','诡道兵法','连续执行 3 次放置或移除 1 个影响力。本回合收尾移除自己的 2 个影响力。',
      '运筹帷幄','可将 1 张手牌移至弃牌区。再从手牌或弃牌中选 1 张盖放，本轮不能使用这张牌。'],
    ['lin','林','特殊渠道','交易至多 10 次。源岩、源石、异铁、至纯源石的单个售价为 3、4、5、15 金券。买入价各低 2 金券。',
      '劫富济贫','持续。存放至多 2 枚标记。每次收尾可花 1 枚，从持有至少 20 金券的对手处取 10 金券。用尽后弃牌。','persistent'],
    ['swire','诗怀雅','分散投资','触发两项不同的 1 至 2 级企业特效。',
      '和气生财','持续。最多向两名对手各借 1 枚标记。每次收尾可归还 1 枚，获得 6 金券，你和对方在同一家企业各升一级。归还完毕后弃牌。','persistent'],
    ['ceobe','刻俄柏','可靠伙伴','可支付 1 源石，追加一次特殊行动以外的主要行动。',
      '我都想要','掷骰。1 至 2 点移除 1 个影响力再部署 2 个。3 至 4 点得 2 至纯源石。5 至 6 点追加一次主要行动，再将此牌交给一名对手。'],
    ['gavialAlter','百炼嘉维尔','丛林之魂','免费移动城市到已有产出的资源点。若因此移除了对手的影响力，再部署 1 个影响力。',
      '撼地巨斧','持续。将嘉维尔置于任意资源点。每次收尾移至相邻资源点，再为该处 1 个影响力选择合法新位置。','persistent'],
    ['silenceAlter','淬羽赫默','技术顾问','执行场上一张一级样式的特殊行动，无需宣告，不改变该样式使用状态。',
      '锁定协议','得 1 分。锁定标记跟随你的城市。下个行动轮前，所有人都不能在该区块放置或移入影响力。'],
    ['jessicaAlter','涤火杰西卡','仗义之举','选择一名对手，触发一项该对手已解锁的企业特效。',
      '不义之财','持续。可支付 2 分免费建设一座设施。每次收尾可付该设施金券价另加 2 金券，获得 2 分并将此牌弃置。','persistent'],
    ['muelsyse','缪尔赛思','生机勃发','放置并移动各 1 个影响力。本回合收尾再次放置并移动各 1 个影响力。',
      '流形技艺','持续。将 3 张流形牌分别加入手牌或弃牌区。盖牌阶段可额外盖放 1 张流形牌。采集开始时收回仍盖放的流形牌。','persistent']
  ],{operator:true});
  const morphRoles=infectedCards([
    ['morphA','缪尔赛思·流形A','分流','移动 2 个影响力。','汇聚','一次性。放置 1 个影响力，随后移出游戏。','once'],
    ['morphB','缪尔赛思·流形B','洞察','从供应区选择至多 2 张不同名设施置于设施牌堆底。','沟通','一次性。触发一项 1 至 2 级企业特效，随后移出游戏。','once'],
    ['morphC','缪尔赛思·流形C','滋养','选择两次，每次获得 1 个普通资源或 4 金券。','交流','一次性。将一家企业的合作等级提升一级，随后移出游戏。','once']
  ],{morph:true});
  const cards=roles.concat(infectedRoles,infectedOperators,morphRoles);
  const role=id=>cards.find(r=>r.id===id);
  const morph=id=>morphRoles.some(r=>r.id===id);
  function setupInfected(s,ctx){
    if(s.infected!==true)return;
    s.enterprise.operators=ctx.shuffled(s,roles.concat(infectedOperators).map(r=>r.id));
    s.enterprise.morphs=morphRoles.map(r=>r.id);
    for(const p of s.players){
      p.hand.push('amiya');
      p.morphCovers=[];
    }
  }
  const ordinary=['rock','ore','iron'];
  const active=(p,id)=>p.persistent?.find(x=>x.id===id);
  const reserved=p=>(p.persistent||[]).reduce((n,x)=>n+(x.markers||0),p.swireHeld||0);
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
    if(p.jessicaBuilding===facility.id){
      delete p.jessicaBuilding;
      Object.assign(activate(p,'jessicaAlter'),{facilityId:facility.id,price:facility.price??null});
    }
  }
  function onDemolished(s,p,facility,ctx){
    if(s.infected!==true||!facility||active(p,'jessicaAlter')?.facilityId!==facility.id)return;
    p.persistent=p.persistent.filter(o=>o.id!=='jessicaAlter');
    p.removedRoles.push('jessicaAlter');
    ctx.note(s,p.name+' 将「'+facility.name+'」上的涤火杰西卡一同移出游戏。',p.seat);
  }
  function view(s,p,seat){
    const out={persistent:(p.persistent||[]).map(({id,markers,facilities,point,owners,facilityId,price})=>({
      id,markers,facilities,...(point?{point}:{}),...(owners?{owners,markers:owners.length}:{}),
      ...(facilityId?{facilityId,price}:{})
    }))};
    if(s?.infected===true){
      if(p.seat===seat){
        out.morphCovers=p.morphCovers||[];
        if(p.morphChoice)out.morphChoice=p.morphChoice;
      }
      if(hasLock(s,p))out.lockArea=s.points.find(x=>x.id===p.city)?.area;
    }
    return out;
  }
  function cleanup(p){
    const effects=[];
    if(active(p,'mudrock'))effects.push({type:'operatorMudrock',reason:'泥岩小队',seat:p.seat});
    if(active(p,'dorothy'))effects.push({type:'operatorDorothy',reason:'为了大家…',seat:p.seat});
    for(const [id,type] of [['lin','operatorLin'],['swire','operatorSwire'],['gavialAlter','operatorGavial'],['jessicaAlter','operatorRepay']]){
      if(active(p,id))effects.push({type,reason:role(id).tacticName,seat:p.seat});
    }
    if(p.muelsyseDue)effects.push({type:'operatorRegrow',reason:'生机勃发',seat:p.seat});
    return effects;
  }
  const hasAgreement=p=>!!active(p,'amiya');
  function useAgreement(s,p,ctx){
    if(!hasAgreement(p))throw new Error('没有生效中的合作协议');
    release(p,'amiya');
    ctx.note(s,p.name+' 使用合作协议，将阿米娅放入弃牌区。',p.seat);
  }
  const hasLock=(s,p)=>p.lockedRound===s.round&&(p.lockedCycle===s.cycle||(s.cycle===0&&p.lockedCycle===2));
  const locked=(s,x)=>s.infected===true&&s.players.some(p=>hasLock(s,p)&&s.points.some(pt=>pt.id===p.city&&pt.area===x.area));
  function beforeCollect(s,p,ctx){
    // Unused morph cards return early. They cannot recover the discard pile.
    if(s.infected!==true)return;
    const cards=p.morphCovers?.splice(0)||[];
    if(morph(p.cover)){cards.push(p.cover);p.cover=null;}
    if(cards.length){
      p.hand.push(...cards);
      ctx.note(s,p.name+' 在采集开始时收回 '+cards.length+' 张流形牌。',p.seat);
    }
  }
  function finishRound(s,p,ctx){
    beforeCollect(s,p,ctx);
    delete p.morphChoice;
    delete p.recoverCoverRound;delete p.recoverCoverCycle;
    delete p.lockedRound;delete p.lockedCycle;
    delete p.muelsyseDue;
  }
  function coverMoves(s,p,add,ctx){
    if(s.infected!==true||!active(p,'muelsyse')||!p.hand.some(morph)||p.hand.length<2)return false;
    const pending=p.morphChoice;
    for(const id of p.hand){
      const r=ctx.roleOf(id);
      const label=pending===id?'只盖这一张 · ':pending?'再盖 · ':morph(id)?'先盖 · ':'单独盖放 · ';
      add('cover',label+r.name,(morph(id)&&!pending?'还可再盖一张角色牌。':'')+r.strategy+' '+r.tactic,{card:id},()=>{
        if(!pending&&morph(id)){
          p.morphChoice=id;
          return;
        }
        if(pending&&pending!==id){
          p.hand.splice(p.hand.indexOf(pending),1);
          (p.morphCovers??=[]).push(pending);
        }
        delete p.morphChoice;
        ctx.cover(s,p,id);
      });
    }
    return true;
  }
  function quickMoves(s,p,add,ctx){
    if(s.infected!==true||s.forbidCard)return;
    for(const id of p.morphCovers||[]){
      const r=role(id);
      for(const [order,label] of Object.entries({S:'策略',T:'计谋',ST:'策略 → 计谋',TS:'计谋 → 策略'})){
        const agreement=order.length>1&&s.first!==p.seat&&!s.command;
        if(agreement&&!hasAgreement(p))continue;
        const text=Array.from(order,c=>c==='S'?r.strategy:r.tactic).join(' ');
        add('reveal',label+' · '+r.name,(agreement?'消耗合作协议。':'')+text,{card:id,order,extraMorph:true},()=>{
          if(agreement)useAgreement(s,p,ctx);
          s.cardPlayed=true;
          p.morphCovers.splice(p.morphCovers.indexOf(id),1);
          ctx.note(s,p.name+' 翻开「'+r.name+'」· '+label+'。',p.seat);
          ctx.addEffects(s,...roleEffects(id,order));
        });
      }
    }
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
      case 'amiya':return tactic?[{type:'operatorAgreement'}]:[{type:'companyDispatch',level:0,private:true}];
      case 'hellagur':return tactic?[{type:'operatorDiscard',reason,private:true},{type:'operatorRecover',reason,private:true}]:
        [{type:'debt',count:2,reason},...Array.from({length:3},(_,i)=>({type:'operatorCommand',reason,step:i+1}))];
      case 'lin':return tactic?[{type:'operatorReserve',id,reason}]:[{type:'operatorMarket',reason,left:10}];
      case 'swire':return tactic?[{type:'operatorBorrow',reason}]:[{type:'operatorCompanyChoice',reason,twice:true}];
      case 'ceobe':return tactic?[{type:'operatorDice',reason}]:[{type:'operatorExtra',reason}];
      case 'gavialAlter':return tactic?[{type:'operatorPoint',reason}]:[{type:'operatorJungle',reason}];
      case 'silenceAlter':return tactic?[{type:'operatorLock',reason}]:[{type:'operatorSpecial',reason}];
      case 'jessicaAlter':return tactic?[{type:'operatorLoan',reason}]:[{type:'operatorOpponent',reason}];
      case 'muelsyse':return tactic?[{type:'operatorMimic',reason}]:
        [{type:'operatorGrow',reason},{type:'deploy',reason},{type:'shift',reason}];
      case 'morphA':return tactic?deploy(reason,1):[{type:'shift',reason},{type:'shift',reason}];
      case 'morphB':return tactic?[{type:'operatorCompanyChoice',reason}]:[{type:'operatorSupply',id,reason}];
      case 'morphC':return tactic?[choose('level',reason)]:[{type:'operatorNourish',reason},{type:'operatorNourish',reason}];
    }
  }
  function roleEffects(id,order){
    const r=role(id);
    if(!r)return null;
    const list=[];
    for(const letter of order)list.push(...steps(id,letter==='T',letter==='T'?r.tacticName:r.strategyName));
    if(id==='ceobe'&&order.includes('T'))list.push({type:'operatorCeobeEnd'});
    else if(order.includes('T')&&r.tacticType!=='normal')list.push({type:'operatorFinish',id});
    else list.push({type:'discard',card:id});
    return list;
  }
  function resolveAuto(s,p,e,ctx){
    switch(e.type){
      case 'operatorAgreement':activate(p,'amiya');return true;
      case 'operatorLock':
        ctx.gain(s,p,{score:1});
        p.lockedRound=s.round;p.lockedCycle=s.cycle;
        ctx.note(s,p.name+' 发动锁定协议，锁定城市所在区块直至下个行动轮。',p.seat);
        return true;
      case 'operatorGrow':p.muelsyseDue=true;return true;
      case 'operatorRegrow':
        delete p.muelsyseDue;
        ctx.addEffects(s,{type:'deploy',reason:e.reason},{type:'shift',reason:e.reason});
        return true;
      case 'operatorMimic':
        activate(p,'muelsyse');
        ctx.addEffects(s,...s.enterprise.morphs.splice(0).map(id=>({type:'operatorMimicCard',id,reason:e.reason,private:true})));
        return true;
      case 'operatorDice':{
        const die=1+Math.floor(ctx.random(s)*6);
        ctx.note(s,p.name+' 的刻俄柏掷出 '+die+' 点。',p.seat);
        if(die<=2)ctx.addEffects(s,{type:'removeOnly',reason:e.reason},...deploy(e.reason,2));
        else if(die<=4)ctx.gain(s,p,{pure:2});
        else ctx.addEffects(s,{type:'extraMain',reason:e.reason,allowSpecial:true},{type:'operatorGive',reason:e.reason});
        return true;
      }
      case 'operatorCeobeEnd':
        if(!p.gaveCeobe)p.discard.push('ceobe');
        delete p.gaveCeobe;
        return true;
      case 'operatorGain':ctx.gain(s,p,e.reward);return true;
      case 'operatorTeam':activate(p,'mudrock');return true;
      case 'operatorRelocate':{
        const from=ctx.itemAt(s,e.from);
        if(from.city!==p.seat||ctx.places(s).some(x=>x!==from&&ctx.canMark(s,e.owner,x)))return false;
        // With a completely full board there may be no legal relocation. A
        // rival token cannot remain under the city that just moved here.
        ctx.removeInfluence(s,from,e.owner);
        ctx.note(s,p.name+' 驶入 '+from.id+'，没有合法空位，移除 '+(s.players[e.owner]?.name||'岩蹄安保')+' 的影响力。',p.seat);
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
    const targets=(security=false)=>places(s).flatMap(x=>Array.from(new Set(security&&x.security?x.marks.concat(-1):x.marks),owner=>({x,owner})));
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
        const room=(id==='passenger'?5:id==='lin'?2:4)-(stock?.markers||0);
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
            for(const from of [m.route,m.target]){
              const x=itemAt(s,from);
              for(const owner of x.marks.concat(Array(x.security||0).fill(-1))){
                if(owner!==seat)shifts.push({type:'operatorRelocate',reason:e.reason,from,owner});
              }
            }
            ctx.move(s,p,m.target,m.route,false,true);
            addEffects(s,...shifts);
          });
        }
        break;
      }
      case 'operatorRelocate':{
        const from=itemAt(s,e.from),q=s.players[e.owner]||{name:'岩蹄安保'};
        prompt(e.reason,'为 '+q.name+' 在 '+e.from+' 的影响力选择合法空位。');
        for(const x of places(s))if(x!==from&&canMark(s,e.owner,x)){
          select('移至 '+x.id,'归属仍是 '+q.name+'。',{owner:e.owner,from:e.from,target:x.id},()=>{
            if(e.owner===-1){
              removeInfluence(s,from,-1);
              ctx.markSecurity(s,x);
            }else{
              const gang=ctx.unmark(from,e.owner);
              mark(s,e.owner,x,gang?'gang':'normal');
            }
            note(s,p.name+' 将 '+q.name+' 的影响力从 '+e.from+' 移到 '+x.id+'。',p.seat);
          });
        }
        break;
      }
      case 'operatorSupply':{
        const reserve=e.id==='closure',rotate=e.id==='morphB',verb=reserve?'预留':rotate?'沉底':'移除';
        prompt(e.reason,verb+'至多两张不同名设施。每次选择后立即补牌。');
        for(const f of s.supply)if(f.name!==e.first){
          select(verb+'「'+f.name+'」',reserve?'建设时仍须支付费用。':rotate?'置于设施牌堆底，随后补牌。':'移出游戏，随后补牌。',{card:f.id},()=>{
            const chosen=ctx.takeSupply(s,f.id,rotate);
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
        if(paid||p.cash>=4)for(const {x,owner} of targets(s.infected===true))if(owner!==seat&&owner!==e.first){
          const q=s.players[owner]||{name:'岩蹄安保'};
          const supply=s.infected?ctx.mayDeploy(s,p):available(s,seat)>0;
          const replace=(x.city==null||x.city===seat)&&supply&&!locked(s,x);
          select((replace?'替换 ':'移除 ')+x.id+' · '+q.name,paid?'无需再次付款。':'支付 4 金券。',
            {target:x.id,owner,...(!paid?{payment:{cash:4}}:{})},()=>{
              if(!paid)p.cash-=4;
              const placed=ctx.replaceInfluence(s,x,owner,seat);
              note(s,p.name+(paid?' ':' 支付 4 金券，')+(placed?'替换':'移除')+'了 '+q.name+' 在 '+x.id+' 的影响力。',p.seat);
              if(!paid&&targets(s.infected===true).some(t=>t.owner!==owner&&t.owner!==seat))addEffects(s,{...e,first:owner});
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
      default:return s.infected===true&&infectedChoices(s,p,e,add,prompt,ctx);
    }
    return true;
  }
  // Ask the company module to price the copied effect and check its legal
  // targets. This avoids granting an effect the acting player cannot pay for.
  function companyCopies(s,p,e,add,ctx){
    const other=s.players[e.owner];
    for(const company of s.enterprise.companies){
      const ceiling=other?(other.levels[company]||0):2;
      for(const row of ctx.Companies.levelsFor(company,s.enterprise.lab,true)){
        if(!row.trigger||row.level>ceiling||e.used===company+':'+row.level)continue;
        const trigger={type:'companyTrigger',company,level:row.level,force:true};
        ctx.Companies.queueChoices(s,p,trigger,(kind,label,detail,data,run)=>{
          if(kind!=='select')return;
          add(kind,ctx.Companies.companyOf(company,true).name+' · '+label,detail,data,()=>{
            if(e.twice)ctx.addEffects(s,{...e,used:company+':'+row.level,twice:false});
            run();
          });
        },()=>{},ctx);
      }
    }
  }
  function infectedChoices(s,p,e,add,prompt,ctx){
    const {addEffects,note,places,itemAt,available,describe,paymentOptions,D}=ctx;
    const select=(label,detail,data,fn)=>add('select',label,detail,data,fn);
    const skip=label=>add('skip',label,'本次不再选择。',{},()=>{});
    const reason=e.reason,seat=p.seat;
    switch(e.type){
      case 'operatorCommand':{
        prompt(reason+' · '+e.step+' / 3','本次可放置或移除 1 个影响力。收尾时需要撤回自己的 2 个影响力。');
        const locations=places(s);
        if(locations.some(x=>ctx.canMark(s,seat,x))&&ctx.mayDeploy(s,p)){
          select('放置影响力','从个人备用区放置 1 个。',{mode:'deploy',_ai:8},()=>addEffects(s,{type:'deploy',reason}));
        }
        if(locations.some(x=>x.marks.length||x.security)){
          select('移除影响力','移除任意 1 个。',{mode:'remove',_ai:4},()=>addEffects(s,{type:'removeOnly',reason}));
        }
        break;
      }
      case 'operatorDiscard':{
        prompt(reason,'可先将一张手牌移至弃牌区，随后选择要盖放的角色。');
        for(const id of p.hand)select('弃置 · '+ctx.roleOf(id).name,'随后仍可选它盖放。',{card:id},()=>{
          p.hand.splice(p.hand.indexOf(id),1);p.discard.push(id);
        });
        skip('保留手牌');
        break;
      }
      case 'operatorRecover':{
        prompt(reason,'从手牌或弃牌区盖放一张角色。本轮不能翻开，下轮可用。');
        for(const src of ['hand','discard'])for(const id of p[src]){
          const r=ctx.roleOf(id);
          select((src==='hand'?'手牌':'弃牌')+' · '+r.name,r.strategy+' '+r.tactic,{card:id,source:src},()=>{
            p[src].splice(p[src].indexOf(id),1);
            if(p.cover)(p.morphCovers??=[]).push(p.cover);
            p.cover=id;p.recoverCoverRound=s.round;p.recoverCoverCycle=s.cycle;
            note(s,p.name+' 通过运筹帷幄重新盖放一张角色牌。',seat);
          });
        }
        break;
      }
      case 'operatorMarket':{
        prompt(reason,'还可交易 '+e.left+' 次，每次买入或售出 1 个资源。你有 '+p.cash+' 金券。');
        for(const [key,price] of Object.entries({rock:3,ore:4,iron:5,pure:15})){
          for(const buy of [true,false]){
            const amount=buy?price-2:price;
            const payment=buy?{cash:amount}:{[key]:1};
            if(!ctx.afford(p,payment))continue;
            const reward=buy?{[key]:1}:{cash:amount};
            select((buy?'买入':'出售')+' 1 '+D.names[key],(buy?'支付 ':'获得 ')+amount+' 金券。库存 '+p[key]+'。',
              {key,payment,reward,mode:buy?'buy':'sell',_ai:buy?(key==='pure'?8:5):(key==='pure'?1:6)},()=>{
                ctx.transfer(p,payment,-1);ctx.transfer(p,reward);
                note(s,p.name+' 用 '+describe(payment)+' 交换 '+describe(reward)+'。',seat);
                if(e.left>1)addEffects(s,{...e,left:e.left-1});
              });
          }
        }
        skip('结束交易');
        break;
      }
      case 'operatorLin':{
        const stock=active(p,'lin');
        if(!stock?.markers)break;
        prompt(reason,'可移除牌上 1 枚标记，取走持有至少 20 金券的对手的 10 金券。');
        const rich=s.players.filter(q=>q!==p&&q.cash>=20);
        for(const q of rich.length?rich:[null]){
          select(q?'从 '+q.name+' 取 10 金券':'只取回标记','使用后牌上剩余 '+(stock.markers-1)+' 枚标记。',{owner:q?.seat??null,_ai:q?10:0},()=>{
            if(q){q.cash-=10;p.cash+=10;}
            note(s,p.name+' 使用劫富济贫，'+(q?'从 '+q.name+' 取走 10 金券':'只取回标记')+'。',seat);
            if(!--stock.markers)release(p,'lin');
          });
        }
        skip('保留标记');
        break;
      }
      case 'operatorCompanyChoice':{
        prompt(reason,Number.isInteger(e.owner)?'触发对手已解锁的一项企业特效。':
          e.twice?'依次触发两项不同的 1 至 2 级企业特效。':'触发一项 1 至 2 级企业特效。');
        companyCopies(s,p,e,add,ctx);
        break;
      }
      case 'operatorBorrow':{
        const held=active(p,'swire')?.owners||[];
        prompt(reason,'向不同的对手各借 1 枚标记，最多借 2 枚。');
        for(const q of s.players)if(q!==p&&!held.includes(q.seat)&&available(s,q.seat)>0){
          select('向 '+q.name+' 借 1 枚','归还时你们可提升同一家企业的合作等级。',{owner:q.seat,_ai:8},()=>{
            activate(p,'swire').owners=held.concat(q.seat);
            q.swireHeld=(q.swireHeld||0)+1;
            note(s,p.name+' 向 '+q.name+' 借用 1 枚标记。',seat);
            if(held.length===0)addEffects(s,{...e});
          });
        }
        skip('结束借用');
        break;
      }
      case 'operatorSwire':{
        const stock=active(p,'swire');
        if(!stock?.owners.length)break;
        prompt(reason,'归还 1 枚标记，获得 6 金券，你和对方可提升同一家企业的合作等级。');
        for(const owner of stock.owners){
          const q=s.players[owner];
          select('归还给 '+q.name,'获得 6 金券，再选择一家企业。',{owner,_ai:9},()=>{
            stock.owners.splice(stock.owners.indexOf(owner),1);
            if(!--q.swireHeld)delete q.swireHeld;
            if(!stock.owners.length)release(p,'swire');
            ctx.gain(s,p,{cash:6});
            note(s,p.name+' 归还 '+q.name+' 的标记。',seat);
            addEffects(s,{type:'operatorBoth',owner,reason});
          });
        }
        skip('下次再归还');
        break;
      }
      case 'operatorBoth':{
        const q=s.players[e.owner];
        prompt(reason,'你和 '+q.name+' 的合作等级各提升一级。');
        for(const company of s.enterprise.companies){
          const effects=[p,q].filter(x=>x.levels[company]<5).map(x=>({type:'companyLevel',seat:x.seat,company}));
          if(!effects.length)continue;
          select(ctx.Companies.companyOf(company,true).name,'你 '+p.levels[company]+' 级 · '+q.name+' '+q.levels[company]+' 级。',{company},()=>{
            addEffects(s,...effects,{type:'resume',seat});
          });
        }
        break;
      }
      case 'operatorExtra':{
        prompt(reason,'可支付 1 源石，执行一次特殊行动以外的主要行动。');
        for(const payment of paymentOptions(p,{ore:1}))select('支付 '+describe(payment),'追加 1 次主要行动。',{payment,_ai:9},()=>{
          ctx.transfer(p,payment,-1);
          note(s,p.name+' 向可靠伙伴支付 '+describe(payment)+'。',seat);
          addEffects(s,{type:'extraMain',reason});
        });
        skip('不支付源石');
        break;
      }
      case 'operatorGive':{
        prompt(reason,'选择一名对手，将刻俄柏加入其手牌。');
        for(const q of s.players)if(q!==p)select('交给 '+q.name,'本次不会把刻俄柏放入你的弃牌区。',{owner:q.seat},()=>{
          q.hand.push('ceobe');p.gaveCeobe=true;
          note(s,p.name+' 将刻俄柏交给 '+q.name+'。',seat);
        });
        break;
      }
      case 'operatorJungle':{
        prompt(reason,'免费移动至相邻的已探索资源点。清除对手影响力后，额外部署 1 个。');
        for(const m of ctx.moveChoices(s,p))if(itemAt(s,m.target).resource){
          const bonus=[m.route,m.target].some(id=>{
            const x=itemAt(s,id);
            return x.security||x.marks.some(owner=>owner!==seat);
          });
          select('移至 '+m.target+' · '+m.route,bonus?'清除对手影响力，额外部署 1 个。':'没有需要清除的影响力。',{...m,_ai:bonus?9:4},()=>{
            if(bonus)addEffects(s,{type:'deploy',reason});
            ctx.move(s,p,m.target,m.route);
          });
        }
        break;
      }
      case 'operatorPoint':
      case 'operatorGavial':{
        const point=active(p,'gavialAlter')?.point,initial=e.type==='operatorPoint';
        prompt(reason,initial?'将嘉维尔指示物放在任意资源点。':'从 '+point+' 移至相邻资源点，再移动那里 1 个影响力。');
        for(const x of s.points)if(initial||x.id!==point&&s.routes.some(r=>r.points.includes(point)&&r.points.includes(x.id))){
          select((initial?'放在 ':'移至 ')+x.id,x.area+' 区 · '+(x.marks.length+(x.security||0))+' 个影响力。',
            {target:x.id,_ai:x.marks.some(i=>i!==seat)?8:3},()=>{
              activate(p,'gavialAlter').point=x.id;
              note(s,p.name+' 将嘉维尔指示物放在 '+x.id+'。',seat);
              if(!initial)addEffects(s,{type:'operatorGavialOwner',reason,from:x.id});
            });
        }
        break;
      }
      case 'operatorGavialOwner':{
        const from=itemAt(s,e.from);
        prompt(reason,'选择一个影响力，随后决定其新位置。');
        for(const owner of new Set(from.security?from.marks.concat(-1):from.marks)){
          if(!places(s).some(x=>x!==from&&ctx.canMark(s,owner,x)))continue;
          select('移动 '+(s.players[owner]?.name||'岩蹄安保')+' 的影响力','影响力归属不变。',{owner,target:e.from},()=>{
            addEffects(s,{type:'operatorRelocate',from:e.from,owner,reason});
          });
        }
        break;
      }
      case 'operatorSpecial':{
        prompt(reason,'选择一个在场的一级样式使用。无需提前宣告，也不会占用本回合的样式次数。');
        ctx.mainMoves(s,p,(kind,label,detail,data,run)=>add(kind,label,detail,data,()=>{
          note(s,p.name+' 通过技术顾问执行「'+label+'」。',seat);run();
        }),null,true);
        break;
      }
      case 'operatorOpponent':{
        prompt(reason,'选择一名对手，触发其已解锁的一项企业特效。');
        for(const q of s.players)if(q!==p){
          const next={type:'operatorCompanyChoice',owner:q.seat,reason};
          const labels=[];
          companyCopies(s,p,next,(_,label)=>labels.push(label),ctx);
          if(labels.length)select(q.name,labels.slice(0,2).join('、'),{owner:q.seat},()=>addEffects(s,next));
        }
        break;
      }
      case 'operatorLoan':{
        prompt(reason,'支付 2 分，免费建设一座设施。收尾时可按该设施的金券价加 2 赎回此牌。');
        ctx.buildMoves(s,p,(kind,label,detail,data,run)=>{
          const f=s.supply.find(x=>x.id===data.card);
          add(kind,f.name+' · 支付 2 分',detail+' '+(f.price==null?'此设施没有金券价。':'赎回需 '+(f.price+2)+' 金券。'),
            {...data,payment:{score:2}},()=>{
              p.score-=2;p.jessicaBuilding=f.id;
              note(s,p.name+' 支付 2 分，委托涤火杰西卡建设。',seat);run();
            });
        },true,{free:true});
        skip('不支付分数');
        break;
      }
      case 'operatorRepay':{
        const stock=active(p,'jessicaAlter');
        if(!stock||stock.price==null)break;
        const f=p.grid.concat(p.underBuilt||[]).find(x=>x?.id===stock.facilityId);
        if(!f)break;
        const cost=stock.price+2;
        prompt(reason,'按「'+f.name+'」的金券价加 2 支付，获得 2 分并弃置涤火杰西卡。');
        if(p.cash>=cost)select('支付 '+cost+' 金券','获得 2 分。',{payment:{cash:cost},_ai:8},()=>{
          p.cash-=cost;ctx.gain(s,p,{score:2});release(p,'jessicaAlter');
          note(s,p.name+' 支付 '+cost+' 金券，赎回涤火杰西卡。',seat);
        });
        skip('下次再支付');
        break;
      }
      case 'operatorMimicCard':{
        const r=role(e.id);
        prompt(reason+' · '+r.name,r.strategy+' '+r.tactic);
        for(const dest of ['hand','discard'])select(dest==='hand'?'加入手牌':'放入弃牌区',r.name,
          {dest,_ai:dest==='hand'?9:2},()=>p[dest].push(e.id));
        break;
      }
      case 'operatorNourish':{
        prompt(reason,'获得 1 个普通资源或 4 金券。');
        for(const key of ordinary.concat('cash')){
          const reward={[key]:key==='cash'?4:1};
          select('获得 '+describe(reward),'直接加入库存。',{key,reward},()=>ctx.gain(s,p,reward));
        }
        break;
      }
      default:return false;
    }
    return true;
  }
  return {roles,roleEffects,view,reserved,cleanup,canReceive,credit,spend,stored,takeStored,onBuilt,resolveAuto,queueChoices,
    infectedRoles,infectedOperators,morphRoles,setupInfected,coverMoves,quickMoves,beforeCollect,finishRound,hasAgreement,useAgreement,locked,onDemolished};
});
