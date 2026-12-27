// Enterprise boards. The engine owns turn order, queues and shuffling.
// The module never reads a second player's hand or exports an operator deck.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FrontierCompanies = factory();
})(globalThis, function () {
  "use strict";

  const locked = (detail, fields={})=>({trigger:true,detail,...fields});
  const instant = (detail, fields={})=>({trigger:false,detail,...fields});
  const points = score=>instant("获得 "+score+" 分",{reward:{score}});
  const empty = ()=>instant("无奖励",{empty:true});
  const track = (id,name,color,rows,first=1)=>({
    id, name, color, levels:rows.map((row,i)=>({...row,level:i+first}))
  });
  const companies = [
    track("blacksteel","黑钢国际","#893f3e",[
      locked("放置或移除 1 个影响力"),
      locked("移动 2 次自己的影响力"),
      points(1),
      locked("执行 2 次，每次放置或移除 1 个影响力"),
      points(1)
    ]),
    track("hyde","海德兄弟","#896834",[
      locked("获得 4 源岩",{reward:{rock:4}}),
      locked("支付 2 源岩，获得 15 金券",{cost:{rock:2},reward:{cash:15}}),
      points(1),
      locked("支付 6 源岩，洗回全部供应并补满，可免费建设 1 张新供应的设施",{cost:{rock:6}}),
      points(2)
    ]),
    track("raythean","雷神工业","#565e64",[
      locked("获得 3 源石",{reward:{ore:3}}),
      points(1),
      locked("支付 2 源石，额外建设 1 次，设施照价支付",{cost:{ore:2}}),
      points(1),
      locked("从设施牌堆挑选 1 张照价建设，随后洗混牌堆")
    ]),
    track("rim","雷姆必拓","#82468c",[
      locked("获得 1 源岩、1 源石、1 异铁",{reward:{rock:1,ore:1,iron:1}}),
      locked("支付 4 金券，替换资源点上的 1 个影响力",{cost:{cash:4}}),
      points(1),
      locked("失去 1 分，立即单独采集 1 次",{loss:1}),
      points(2)
    ]),
    track("rhine","莱茵生命","#6d902c",[
      locked("切换到另一张科室板，只有你领取当前等级的奖励"),
      ...Array.from({length:4},()=>instant("按激活的科室板结算"))
    ]),
    track("rhodes","罗德岛制药","#176ca3",[
      locked("选择另一家企业，提升 1 级合作等级"),
      locked("在航道上放置 1 个影响力，再按自己在航道上的影响力每个获得 1 金券"),
      instant("干员特派"),
      locked("收回并公开 1 张角色弃牌，弃掉其他手牌，获得 10 金券"),
      instant("干员特派")
    ]),
    track("bank","富森银行","#1e6744",[
      locked("获得 8 金券",{reward:{cash:8}}),
      empty(),
      locked("获得 20 金券，每位对手获得 4 金券"),
      locked("获得 1 分，选择 1 位对手失去 1 分"),
      points(3)
    ]),
    track("john","约翰老妈","#be8e10",[
      empty(),
      locked("失去 1 分，获得 20 金券",{loss:1,reward:{cash:20}}),
      locked("获得 1 分",{reward:{score:1}}),
      locked("支付 25 金券，获得 3 分",{cost:{cash:25},reward:{score:3}}),
      points(3)
    ])
  ];
  // The expansion replaces Rhodes Island rather than adding a second board.
  // Only the explicit infected flag switches catalogues, including on resume.
  const infectedCompanies = companies.map(c=>c.id!=="rhodes" ? c :
    track("rhodes","罗德岛","#176ca3",[
      locked("选择另一家企业，提升 1 级合作等级"),
      locked("在航道上放置 1 个影响力，再按自己在航道上的影响力每个获得 1 金券"),
      locked("公开收回 1 张角色弃牌，弃掉其他手牌，获得 10 金券"),
      instant("干员特派，本次可以从整副干员牌中挑选"),
      points(2)
    ])
  ).concat([
    track("stonehoove","岩蹄安保","#9d612c",[
      locked("移除 1 个影响力，随后放置 1 个岩蹄标记或移动 2 次岩蹄标记"),
      locked("放置 2 个岩蹄标记，可移除自己的 1 个影响力，提升岩蹄安保 1 级"),
      points(1),
      locked("替换 1 个影响力，再移动 1 个岩蹄标记"),
      instant("获得 1 至纯源石，放置 1 个岩蹄标记，并领取剩余合约中的一份")
    ]),
    track("maylander","梅兰德基金会","#275483",[
      locked("获得 4 金券和合计 2 个普通资源"),
      locked("执行探索，之后移除 1 个自己的影响力"),
      locked("支付 4 异铁，获得 2 分",{cost:{iron:4},reward:{score:2}}),
      instant("从剩余授勋牌中选取 1 张，展示并领取奖励"),
      points(2)
    ])
  ]);
  const labs = [
    track("defense","防卫科","#af4944",[
      instant("获得 7 金券",{reward:{cash:7}}),
      instant("支付 3 金券，放置 1 个或移动 2 次影响力",{cost:{cash:3}}),
      instant("支付 12 金券，每次放置或移除 1 个影响力，共 2 次",{cost:{cash:12}}),
      instant("支付 25 金券，获得 3 至纯源石",{cost:{cash:25},reward:{pure:3}})
    ],2),
    track("engineering","工程科","#ab8a34",[
      instant("获得 3 源岩",{reward:{rock:3}}),
      instant("获得 2 异铁",{reward:{iron:2}}),
      instant("支付 3 源岩，额外建设 1 次，设施照价支付",{cost:{rock:3}}),
      instant("支付 1 至纯源石，免费建设供应区 1 张金券价格不超过 23 的设施",{cost:{pure:1}})
    ],2),
    track("structure","结构科","#5362a2",[
      instant("获得 3 源石",{reward:{ore:3}}),
      points(1),
      instant("支付 3 源石，获得 1 至纯源石",{cost:{ore:3},reward:{pure:1}}),
      instant("合作等级降到 4 级，获得该等级的奖励")
    ],2)
  ];

  const byId = Object.fromEntries(companies.map(entry=>[entry.id,entry]));
  const infectedById = Object.fromEntries(infectedCompanies.map(c=>[c.id,c]));
  const available = (infected=false)=>infected===true ? infectedCompanies : companies;
  const companyOf = (id,infected=false)=>(infected===true ? infectedById : byId)[id];
  const labById = Object.fromEntries(labs.map(entry=>[entry.id,entry]));
  function levelsFor(id,lab,infected=false) {
    const base=companyOf(id,infected)?.levels || [];
    return id==="rhine" && labById[lab] ? [base[0],...labById[lab].levels] : base;
  }
  const rows = (s,id)=>levelsFor(id,s.enterprise.lab,s.infected);
  const current = (s,id,level)=>rows(s,id)[level-1];
  const caption = (s,id,level)=>companyOf(id,s.infected).name+" "+level+" 级"+
    (id==="rhine" && level>1 && s.enterprise.lab ? " · "+labById[s.enterprise.lab].name : "");
  const roleName = (ctx,id)=>ctx.roleOf(id)?.name || id;
  const owned = (p,id)=>p.levels?.[id] || 0;
  const applied = (s,id)=>s.enterprise?.companies.includes(id);
  const otherPartners = (s,p)=>s.enterprise.companies.filter(id=>id!=="rhodes" && owned(p,id)<5);
  const hasReserve = (s,p,ctx)=>s.infected===true?ctx.mayDeploy(s,p):ctx.available(s,p.seat)>0;
  const canPlace = (s,p,ctx,sites)=>hasReserve(s,p,ctx) &&
    sites.some(x=>ctx.canMark(s,p.seat,x));
  const canShift = (s,p,ctx,sites)=>sites.some(x=>x.marks.includes(p.seat) &&
    sites.some(y=>y!==x && ctx.canMark(s,p.seat,y)));

  function setup(s) {
    s.enterprise.lab=null;
    for (const p of s.players) p.removedRoles ||= [];
    if (s.infected!==true) return;
    if (applied(s,"stonehoove")) for (const p of s.players) p.contract=false;
    if (applied(s,"maylander")) {
      s.enterprise.medals=["A","B","C","D"];
      for (const p of s.players) { p.medal=null; p.medalUsed=false; }
    }
  }

  const securityCount = s=>s.points.concat(s.routes).reduce((n,x)=>n+(x.security||0),0);
  const contractHolders = s=>s.players.filter(p=>p.contract).map(p=>p.seat);

  // The only private dispatch data is carried by the active seat's options.
  // Even the number of cards on offer is not exposed via the common view.
  function view(s) {
    const result=applied(s,"rhine") ? {lab:s.enterprise.lab || null,labs} : {};
    if (s.infected===true && applied(s,"stonehoove")) {
      const holders=contractHolders(s);
      result.security={remaining:8-securityCount(s),contracts:2-holders.length,holders};
    }
    if (s.infected===true && applied(s,"maylander")) result.medals={
      available:s.enterprise.medals.slice(),
      holders:s.players.filter(p=>p.medal).map(p=>({seat:p.seat,medal:p.medal,used:p.medalUsed}))
    };
    return result;
  }

  function payments(p,row,ctx) {
    if (!row.cost) return [null];
    return ctx.paymentOptions(p,row.cost);
  }
  function eligible(s,p,id,row,ctx,force=false) {
    if (!row.trigger || !force && owned(p,id)<row.level) return false;
    if (id==="rhodes" && row.level===1 && !otherPartners(s,p).length) return false;
    if (id==="rhodes" && row.level===(s.infected===true?3:4) && !p.discard.length) return false;
    if (!ctx) return true;
    if (!payments(p,row,ctx).length) return false;
    if (id==="blacksteel") {
      const sites=ctx.places(s);
      if (row.level===2) return canShift(s,p,ctx,sites);
      return canPlace(s,p,ctx,sites) || sites.some(x=>x.marks.length || s.infected===true && x.security);
    }
    if (id==="rim" && row.level===2) return s.points.some(x=>x.marks.length || s.infected===true && x.security);
    if (id==="maylander" && row.level===2) {
      let canExplore=false;
      ctx.mainMoves(s,p,kind=>{if (kind==="explore") canExplore=true;},true);
      return canExplore;
    }
    if (id==="rhodes" && row.level===2)
      return canPlace(s,p,ctx,s.routes) || s.routes.some(x=>x.marks.includes(p.seat));
    return true;
  }
  function canTrigger(s,p,id,ctx) {
    return !!applied(s,id) && rows(s,id).some(row=>eligible(s,p,id,row,ctx));
  }

  // Rank only visible rewards and this seat's resources. No shuffled deck
  // contents, unrevealed role, or future draw is read to choose a company.
  function value(s,p,id,row,ctx) {
    if (!row || row.empty) return 0;
    const r=row.reward || {}, n=row.level;
    const late=s.round>=7;
    if (row.cost && !payments(p,row,ctx).length) return 0;
    if (row.loss && id==="john") return late && p.cash>14 ? 1 : p.cash<9 ? 7 : 3;
    if (r.score) return 4+2*r.score;
    if (r.pure) return 5+2*r.pure;
    if (r.cash) return p.cash<9 ? 8 : late ? 3 : 5;
    if (r.rock || r.ore || r.iron) return late ? 3 : 6;
    switch (id) {
      case "blacksteel": return n===4 ? 11 : n===2 ? 4 : 7;
      case "hyde": return p.grid.includes(null) && s.supply.length ? 10 : 1;
      case "raythean": return !p.grid.includes(null) || (n===5 ? !s.deck.length : !s.supply.length) ? 1 : n===5 ? 9 : 6;
      case "rim": return n===2 ? 8 : s.points.filter(x=>x.city===p.seat || x.marks.includes(p.seat)).length>=3 ? 9 : 2;
      case "rhine": return n===1 ? (owned(p,id)>=2 ? 8 : 2) : 6;
      case "rhodes": return n===(s.infected===true?3:4) ? (p.hand.length>2 ? 3 : 8) : 7;
      case "stonehoove": return n===5 ? 11 : n===2 && owned(p,id)<5 ? 9 : 5;
      case "maylander": return n===4 ? 11 : n===1 ? 7 : 6;
      case "bank": return n===4 ? 11 : late ? 4 : 8;
      default: return 4;
    }
  }
  function evaluate(s,p,id,mode,ctx) {
    if (!companyOf(id,s.infected)) return 0;
    const level=owned(p,id);
    if (mode==="initial") {
      const first={blacksteel:7,hyde:6.9,raythean:7,rim:7,rhine:7,rhodes:7.1,bank:6.9,john:5.8,
        stonehoove:7.15,maylander:7.2};
      const offer=s.companyDraft?.offers[p.seat] || [];
      // In a duel one player can start with both halves of the cash/score
      // engine. Otherwise the last seat's larger starting purse favours John.
      if (s.players.length===2 && offer.includes("bank") && offer.includes("john") &&
          (id==="john" || id==="bank")) return 9;
      if (id==="john" && p.seat===s.players.length-1) return 7;
      if (id==="bank" && p.seat===0) return 7.2;
      return first[id];
    }
    const track=rows(s,id);
    if (mode==="trigger" || mode==="all") {
      const scores=track.filter(row=>eligible(s,p,id,row,ctx)).map(row=>value(s,p,id,row,ctx));
      return mode==="all" ? Math.min(12,scores.reduce((a,b)=>a+b,0)) : Math.max(0,...scores);
    }
    const bonuses=track.slice(level,level+(mode==="doubleLevel" ? 2 : 1));
    let potential=bonuses.reduce((total,row)=>total+(row.trigger?
      (s.round>=8 ? 1 : 4) : value(s,p,id,row,ctx)),0);
    // A blank slot is not worth spending the last action on. Earlier in
    // the game it can be the bridge to the next profitable trigger.
    if (s.round<7 && bonuses.length && level+bonuses.length<5) {
      const next=track[level+bonuses.length];
      if (bonuses[bonuses.length-1].empty) potential+=3;
      potential+=next.trigger ? 1.5 : .3*value(s,p,id,next,ctx);
    }
    if (id==="john" && level>=1 && p.cash>=20 && level<4) potential+=2;
    if (mode==="levelTrigger") {
      const higher={...p,levels:{...p.levels,[id]:Math.min(5,level+1)}};
      return Math.min(12,potential*.6+evaluate(s,higher,id,"trigger",ctx));
    }
    return Math.min(12,potential+(level<5 ? 1 : 0));
  }

  function paid(s,p,row,payment,ctx) {
    // Losing points is a condition that may bring the total below zero.
    if (row.loss) {
      p.score-=row.loss;
      ctx.note(s,p.name+" 失去 "+row.loss+" 分。",p.seat);
    } else if (payment) {
      ctx.transfer(p,payment,-1);
      ctx.note(s,p.name+" 支付 "+ctx.describe(payment)+"。",p.seat);
    }
  }
  function shifts(s,reason,ctx) {
    ctx.addEffects(s,{type:"shift",reason:reason+" · 第一次移动"},{type:"shift",reason:reason+" · 第二次移动"});
  }
  function areaMoney(s,p,ctx) {
    const cash=s.routes.reduce((n,x)=>n+x.marks.filter(seat=>seat===p.seat).length,0);
    if (cash) ctx.gain(s,p,{cash});
  }
  function labBonus(s,p,level,ctx) {
    const lab=s.enterprise.lab, reason=caption(s,"rhine",level);
    if (lab==="structure" && level===5) {
      p.levels.rhine=4;
      ctx.note(s,p.name+" 的莱茵生命合作等级降至 4，结算结构科 4 级奖励。",p.seat);
      instantBonus(s,p,"rhine",4,ctx);
    } else if (lab==="engineering" && level===4) {
      ctx.addEffects(s,{type:"construct",reason});
    } else if (lab==="engineering" && level===5) {
      ctx.addEffects(s,{type:"construct",reason,free:true,maxPrice:23});
    } else if (lab==="defense" && level===3) {
      ctx.addEffects(s,{type:"companyDefense",reason});
    } else if (lab==="defense" && level===4) {
      ctx.addEffects(s,{type:"companyInfluence",reason,count:2});
    }
  }
  function instantBonus(s,p,id,level,ctx) {
    const row=current(s,id,level);
    if (!row || row.trigger) return;
    if (row.cost) {
      ctx.addEffects(s,{type:"companyReward",company:id,level,reason:caption(s,id,level)});
    } else if (row.reward) ctx.gain(s,p,row.reward);
    else if (id==="rhodes") {
      // Peek only when the entitled seat is making this choice. Until then
      // even future queued dispatches draw from the same untouched pile.
      ctx.addEffects(s,{type:"companyDispatch",private:true,level,
        ...(s.infected===true && level===4?{search:true}:{})});
    } else if (id==="rhine") labBonus(s,p,level,ctx);
    else if (id==="stonehoove" && level===5) {
      const reason=caption(s,id,level);
      ctx.gain(s,p,{pure:1});
      ctx.addEffects(s,{type:"companySecurity",reason},{type:"companyContract",reason});
    } else if (id==="maylander" && level===4) {
      ctx.addEffects(s,{type:"companyMedal",reason:caption(s,id,level)});
    }
  }
  function levelUp(s,p,id,ctx) {
    if (!applied(s,id) || owned(p,id)>=5) return;
    const level=++p.levels[id];
    const row=current(s,id,level);
    ctx.note(s,p.name+" 与"+companyOf(id,s.infected).name+"的合作升至 "+level+" 级"+
      (row.trigger?"，解锁企业特效。":"。"),p.seat);
    instantBonus(s,p,id,level,ctx);
  }
  function activate(s,p,id,row,payment,ctx) {
    const level=row.level, reason=caption(s,id,level);
    ctx.note(s,p.name+" 触发"+reason+"特效。",p.seat);
    paid(s,p,row,payment,ctx);
    if (row.reward) {
      ctx.gain(s,p,row.reward);
      return;
    }
    switch (id) {
      case "blacksteel":
        if (level===2) shifts(s,reason,ctx);
        else ctx.addEffects(s,{type:"companyInfluence",reason,count:level===4?2:1});
        break;
      case "hyde":
        // Martin can cover a face-up card. Return all layers as separate
        // facilities, not as one stack the next player could buy together.
        s.deck=ctx.shuffled(s,s.deck.concat(s.infected===true?s.supply.flatMap(unstack):s.supply));
        s.supply=s.deck.splice(0,6);
        ctx.note(s,p.name+" 洗回所有供应牌，翻开 "+s.supply.length+" 张设施。",p.seat);
        ctx.addEffects(s,{type:"construct",reason,free:true});
        break;
      case "raythean":
        ctx.addEffects(s,{type:"construct",reason,deck:level===5});
        break;
      case "rim":
        ctx.addEffects(s,{type:level===2 ? "companyReplace" : "extraCollect",reason});
        break;
      case "rhine":
        ctx.addEffects(s,{type:"companyLab",switch:true,reason});
        break;
      case "rhodes":
        if (level===1) ctx.addEffects(s,{type:"companyOther",reason});
        else if (level===2) {
          if (canPlace(s,p,ctx,s.routes)) ctx.addEffects(s,{type:"companyLane",reason});
          else areaMoney(s,p,ctx);
        } else ctx.addEffects(s,{type:"companyRecover",reason});
        break;
      case "stonehoove":
        if (level===1) ctx.addEffects(s,{type:"removeOnly",reason},{type:"companySecurityChoice",reason});
        if (level===2) ctx.addEffects(s,{type:"companySecurity",reason},{type:"companySecurity",reason},
          {type:"companyRemoveOwn",reason,upgrade:true});
        if (level===4) ctx.addEffects(s,{type:"replace",cost:0,reason},{type:"companySecurity",reason,move:true});
        break;
      case "maylander":
        if (level===1) ctx.addEffects(s,{type:"companyResources",reason});
        if (level===2) ctx.addEffects(s,{type:"companyExplore",reason},{type:"companyRemoveOwn",reason});
        break;
      case "bank":
        if (level===3) {
          for (let i=0;i<s.players.length;i++) {
            const q=s.players[(p.seat+i)%s.players.length];
            ctx.gain(s,q,{cash:i===0 ? 20 : 4});
          }
        } else ctx.addEffects(s,{type:"companyRival",reason});
        break;
    }
  }

  function unstack(f) {
    if (!f.beneath) return [f];
    const {beneath,...top}=f;
    return [top,...beneath.flatMap(unstack)];
  }

  function resolveAuto(s,p,e,ctx) {
    if (s.infected===true && e.type==="companyContract") {
      if (!p.contract && contractHolders(s).length<2) {
        p.contract=true;
        ctx.note(s,p.name+" 与岩蹄安保达成合作，获得一份合约。",p.seat);
      } else ctx.note(s,p.name+" 未领到新的岩蹄安保合约。",p.seat);
      return true;
    }
    if (e.type==="companyLevel") {
      levelUp(s,p,e.company,ctx);
      return true;
    }
    if (e.type==="companyLab" && e.random) {
      const lab=labs[Math.floor(ctx.random(s)*labs.length)];
      s.enterprise.lab=lab.id;
      ctx.note(s,"莱茵生命随机激活"+lab.name+"。");
      return true;
    }
    return false;
  }

  // One choice fixes the next effect. A queued 'all' retains the remaining
  // unlocked slots but recalculates their costs after every resolved effect.
  function triggerOptions(s,p,e,add,prompt,ctx) {
    const id=e.company, all=e.type==="companyAll";
    const force=s.infected===true && !all && e.force===true && Number.isInteger(e.level);
    const remaining=rows(s,id).filter(row=>applied(s,id) && row.trigger && (force?row.level===e.level:row.level<=owned(p,id)) &&
      (!e.pending || e.pending.includes(row.level)));
    const valid=remaining.filter(row=>eligible(s,p,id,row,ctx,force));
    prompt(companyOf(id,s.infected).name+(all?" · 结算特效":" · 触发特效"),all?
      "选择下一项特效，共余 "+remaining.length+" 项。每项只结算一次。":
      force?"发动指定等级的企业特效。需要支付的项目可以放弃。":
        "选择一项已经解锁的特效。需要支付的项目可以放弃。");
    for (const row of valid) {
      for (const payment of payments(p,row,ctx)) {
        const label=row.level+" 级 · "+(payment?.credit ? "代用 "+payment.credit+" 枚" : row.detail);
        const detail=payment?.credit ? row.detail+"。实际支付 "+ctx.describe(payment)+"。" :
          (all?"本次结算后继续选择其他特效。":"本次只发动这一项特效。");
        const data={company:id,level:row.level,_ai:value(s,p,id,row,ctx)};
        if (payment) data.payment=payment;
        if (row.reward) data.reward=row.reward;
        add("select",label,detail,data,()=>{
          if (all && remaining.length>1) {
            const pending=remaining.filter(x=>x!==row).map(x=>x.level);
            ctx.addEffects(s,{...e,pending});
          }
          activate(s,p,id,row,payment,ctx);
        });
      }
    }
    if (valid.length && valid.every(row=>row.cost || row.loss)) {
      add("skip",all?"放弃余下的支付":"不支付","跳过本次可选的条件效果。",{_ai:0},()=>{});
    }
  }
  function chooseLab(s,p,e,add,prompt,ctx) {
    const level=owned(p,"rhine");
    prompt(e.switch?"切换莱茵生命科室":"激活莱茵生命科室",e.switch?
      "全桌共用激活的科室。只有你按当前合作等级领取新科室的奖励。":
      "科室决定 2 至 5 级的即时奖励。之后可通过 1 级企业特效切换。");
    for (const lab of labs) {
      if (lab.id===s.enterprise.lab) continue;
      const row=lab.levels.find(r=>r.level===level);
      const hint=e.switch ? row ? level+" 级 · "+row.detail : "1 级切换科室，不领取额外奖励。" :
        lab.levels.map(r=>r.level+" 级 "+r.detail).join("。");
      const priority=row ? value(s,p,"rhine",row,ctx) : lab.id==="structure"?7:6;
      add("select",lab.name,hint,{lab:lab.id,company:"rhine",level,_ai:priority},()=>{
        s.enterprise.lab=lab.id;
        ctx.note(s,p.name+" "+(e.switch?"切换":"激活")+"了莱茵生命"+lab.name+"。",p.seat);
        if (e.switch && level>1) instantBonus(s,p,"rhine",level,ctx);
      });
    }
  }
  function payForReward(s,p,e,add,prompt,ctx) {
    const row=current(s,e.company,e.level);
    prompt(e.reason+" · 奖励",row.detail+"。可选择不支付，放弃这次奖励。");
    for (const payment of payments(p,row,ctx)) {
      const data={company:e.company,level:e.level,payment,_ai:value(s,p,e.company,row,ctx)};
      if (row.reward) data.reward=row.reward;
      add("select","支付 "+ctx.describe(payment),row.detail,data,()=>{
        paid(s,p,row,payment,ctx);
        if (row.reward) ctx.gain(s,p,row.reward);
        else labBonus(s,p,e.level,ctx);
      });
    }
    add("skip","放弃这次奖励","已获得的合作等级不变。",{_ai:0},()=>{});
  }

  function influenceOptions(s,p,e,add,prompt,ctx) {
    const laneOnly=e.type==="companyLane", replace=e.type==="companyReplace";
    const locations=laneOnly ? s.routes : replace ? s.points : ctx.places(s);
    const reserve=hasReserve(s,p,ctx);
    const sites=ctx.places(s);
    const standings={};
    for (const x of sites) {
      const totals=standings[x.area] ||= s.players.map(()=>0);
      for (const seat of x.marks) totals[seat]++;
      if (Number.isInteger(x.city)) totals[x.city]+=2;
    }
    const impact=(x,owner)=>{
      if (owner===p.seat) return 0;
      const totals=standings[x.area];
      const us=totals[p.seat], rival=Math.max(...totals.filter((_,seat)=>seat!==p.seat));
      const swing=Math.abs(us-rival)<=1 && (owner==null || totals[owner]===rival);
      const first=x.resource && x.city!==p.seat && !x.marks.includes(p.seat);
      const production=x.resource==="pure" ? 4 : 2;
      const strategic=owner==null ? (first?production:0) :
        x.resource && x.city!==owner && x.marks.filter(k=>k===owner).length===1 ? production : 0;
      return 3+(swing?(s.round>=7 ? 4 : 2):0)+(s.round===8 ? strategic/2 : strategic);
    };
    const hint=laneOnly ? "放置后，每个自己在航道上的影响力带来 1 金券。" :
      replace ? "只能选择资源点。对手城市下的影响力只能移除。" :
      "选择放置或移除一个影响力。还可操作 "+e.count+" 次。";
    prompt(e.reason,hint);
    function next() {
      if (e.count>1) ctx.addEffects(s,{...e,count:e.count-1});
      if (laneOnly) areaMoney(s,p,ctx);
    }
    for (const x of locations) {
      if (!replace && reserve && ctx.canMark(s,p.seat,x)) {
        add("deploy","放置到 "+x.id,hint,{target:x.id,_ai:impact(x,null)},()=>{
          ctx.mark(s,p.seat,x);
          ctx.note(s,p.name+" 在 "+x.id+" 放置 1 个影响力。",p.seat);
          next();
        });
      }
      if (laneOnly) continue;
      for (const owner of new Set(s.infected===true && x.security?x.marks.concat(-1):x.marks)) {
        const own=owner===p.seat;
        const swap=replace && (x.city==null || x.city===p.seat) && (reserve || own) &&
          !(s.infected===true && ctx.Operators.locked(s,x));
        const verb=swap?"替换":"移除", who=owner===-1?"岩蹄安保":s.players[owner].name;
        const detail=own && swap ? "替换自己的影响力，归属不变。" :
          replace && !swap ? "该处无法放置，只移除影响力。" : hint;
        add("select",verb+" "+x.id+" · "+who,detail,{owner,target:x.id,_ai:impact(x,owner)+(swap&&!own?1:0)},()=>{
          if (swap) ctx.replaceInfluence(s,x,owner,p.seat);
          else ctx.removeInfluence(s,x,owner);
          ctx.note(s,p.name+" 在 "+x.id+" "+verb+"了"+who+"的 1 个影响力。",p.seat);
          next();
        });
      }
    }
  }

  function dispatch(s,p,e,add,prompt,ctx) {
    const deck=s.enterprise.operators;
    // A full-deck search reveals the faces, never the unseen draw order.
    const search=s.infected===true && e.search===true;
    const cards=search?deck.slice().sort():deck.slice(0,s.infected===true || s.players.length===2 ? 3 : 2);
    prompt(search?"罗德岛 · 指定干员":"罗德岛 · 干员特派",
      (search?"从整副牌的 ":"从 ")+cards.length+" 张干员牌中选 1 张加入手牌，再公开移出 1 张角色牌。也可全部洗回并获得 1 分。");
    for (const id of cards) {
      const role=ctx.roleOf(id);
      const detail="策略 · "+role.strategy+"　计谋 · "+role.tactic;
      const priority=s.round===8 ? 1 : ["kaltsit","closure","w"].includes(id)?10:8;
      add("select","选择 "+role.name,detail,{company:"rhodes",card:id,_ai:priority},()=>{
        // Wait until the player confirms the outgoing card. This keeps
        // re-selection deterministic and the incoming role out of the log.
        ctx.addEffects(s,{type:"companyExchange",private:true,card:id,level:e.level,...(search?{search:true}:{})});
      });
    }
    add("confirm","全部洗回，获得 1 分","手牌和弃牌不变。",{reward:{score:1},_ai:5},()=>{
      ctx.shuffled(s,deck);
      ctx.note(s,p.name+" 将特派候选全部洗回干员牌堆。",p.seat);
      ctx.gain(s,p,{score:1});
    });
  }
  function exchange(s,p,e,add,prompt,ctx) {
    const deck=s.enterprise.operators;
    prompt("特派 · 公开移出一张牌","已选"+roleName(ctx,e.card)+"。移出的角色将向全桌公开。已经生效的收尾效果仍正常结算。");
    for (const id of [...p.discard,...p.hand,e.card]) {
      const fresh=id===e.card, discarded=p.discard.includes(id);
      const pool=discarded?"弃牌":fresh?"新干员":"手牌";
      add("select","移出 "+roleName(ctx,id)+" · "+pool,
        fresh?"这张新干员将直接放回游戏盒。":"从"+pool+"中移出这张角色牌，本局不能再使用。",
        {company:"rhodes",card:id,_ai:fresh ? 0 : discarded ? 10 : 6},()=>{
          deck.splice(deck.indexOf(e.card),1);
          ctx.shuffled(s,deck);
          p.hand.push(e.card);
          const source=discarded?p.discard:p.hand;
          source.splice(source.indexOf(id),1);
          p.removedRoles.push(id);
          ctx.note(s,p.name+" 完成干员特派，公开移出「"+roleName(ctx,id)+"」。",p.seat);
        });
    }
    add("back","重选干员","仍从相同的候选牌里选择。",{_ai:-1},()=>{
      ctx.addEffects(s,{type:"companyDispatch",private:true,level:e.level,...(e.search?{search:true}:{})});
    });
  }
  const medals={
    A:"快速行动，选择一家企业并触发一项特效，随后将此牌放回游戏盒。",
    B:"每次收尾获得 3 金券和 1 个普通资源，再移动 1 个自己的影响力。",
    C:"立即获得 20 金券，选择两条航道，清除所有影响力并改为公路。",
    D:"立即获得 1 分。"
  };
  function quickMoves(s,p,add,ctx) {
    if (s.infected!==true || p.medal!=="A" || p.medalUsed ||
        !s.enterprise.companies.some(id=>canTrigger(s,p,id,ctx))) return;
    const name="梅兰德授勋 A";
    add("tactic","授勋 A · 触发企业特效",medals.A,{tactic:"medal",scope:"quick",name,_ai:8},()=>{
      p.medalUsed=true;
      ctx.note(s,p.name+" 使用了"+name+"，选择一家企业触发特效。",p.seat);
      ctx.addEffects(s,{type:"chooseCompany",mode:"trigger",reason:name});
    });
  }
  function cleanup(s,p) {
    return s.infected===true && p.medal==="B" && !p.medalUsed ?
      [{type:"companyMedalB",seat:p.seat,reason:"梅兰德授勋 B"}] : [];
  }
  function awardMedal(s,p,e,add,prompt,ctx) {
    prompt(e.reason+" · 授勋","每张授勋只有一份。A 可在行动时使用，B 持续生效，C、D 立即结算。");
    for (const medal of s.enterprise.medals) {
      const priority={A:6,B:Math.min(12,2*(9-s.round)),C:p.cash<15?10:7,D:s.round===8?11:5};
      add("select","授勋 "+medal,medals[medal],{medal,_ai:priority[medal]},()=>{
        s.enterprise.medals.splice(s.enterprise.medals.indexOf(medal),1);
        p.medal=medal;
        p.medalUsed=medal==="C" || medal==="D";
        ctx.note(s,p.name+" 获得梅兰德基金会授勋 "+medal+"。",p.seat);
        if (medal==="D") ctx.gain(s,p,{score:1});
        if (medal==="C") {
          ctx.gain(s,p,{cash:20});
          const reason="梅兰德授勋 C";
          ctx.addEffects(s,{type:"companyMedalRoad",reason,index:1},{type:"companyMedalRoad",reason,index:2});
        }
      });
    }
  }
  function medalRoad(s,p,e,add,prompt,ctx) {
    prompt(e.reason+" · 第 "+e.index+" 条公路","清除选中航道上的所有影响力，改为公路。移除影响力不额外计分。");
    for (const r of s.routes) if (!r.road) {
      const mine=r.marks.filter(owner=>owner===p.seat).length;
      const count=r.marks.length+(r.security||0);
      const priority=Math.max(0,5+2*count-4*mine);
      add("select","建设公路 "+r.id,r.points.join(" / ")+" · 清除 "+count+" 个影响力，免费通行。",
        {target:r.id,route:r.id,_ai:priority},()=>{
          for (const owner of r.marks.slice()) ctx.removeInfluence(s,r,owner);
          while (r.security) ctx.removeInfluence(s,r,-1);
          r.road=true;
          s.enterprise.roads=Math.max(0,s.enterprise.roads-1);
          ctx.note(s,p.name+" 使用授勋 C 清除 "+r.id+" 的影响力并改建公路。",p.seat);
        });
    }
  }
  function chooseResources(s,p,e,add,prompt,ctx) {
    const medal=e.type==="companyMedalB", total=medal?1:2;
    const hint=medal?"获得 3 金券和 1 个普通资源，再移动 1 个自己的影响力。":"获得 4 金券和合计 2 个普通资源。";
    prompt(e.reason,hint);
    for (let rock=0;rock<=total;rock++) for (let ore=0;ore<=total-rock;ore++) {
      const iron=total-rock-ore, reward={cash:medal?3:4,rock,ore,iron};
      const priority=5+(p.rock<2?rock:0)+(p.ore<2?ore:0)+(p.iron<4?2*iron:0);
      add("select","获得 "+ctx.describe(reward),hint,{reward,_ai:priority},()=>{
        ctx.gain(s,p,reward);
        if (medal) ctx.addEffects(s,{type:"shift",reason:e.reason});
      });
    }
  }
  function removeOwn(s,p,e,add,prompt,ctx) {
    if (e.upgrade && owned(p,"stonehoove")>=5) return;
    const hint=e.upgrade?"移除 1 个自己的影响力，提升岩蹄安保 1 级。":"探索完成，移除 1 个自己的影响力。";
    prompt(e.reason,hint);
    for (const x of ctx.places(s)) if (x.marks.includes(p.seat)) {
      const priority=x.city===p.seat || x.marks.filter(k=>k===p.seat).length>1?9:x.points?6:4;
      add("select","移除 "+x.id+" 的影响力",hint,{target:x.id,owner:p.seat,_ai:priority},()=>{
        ctx.removeInfluence(s,x,p.seat);
        ctx.note(s,p.name+" 从 "+x.id+" 移除自己的 1 个影响力。",p.seat);
        if (e.upgrade) ctx.addEffects(s,{type:"companyLevel",company:"stonehoove"});
      });
    }
    if (e.upgrade) add("skip","保留影响力","不再提升岩蹄安保等级。",{_ai:0},()=>{});
  }
  function securityChoice(s,p,e,add,prompt,ctx) {
    const sites=ctx.places(s), count=securityCount(s);
    prompt(e.reason,"放置 1 个岩蹄标记，或将场上的岩蹄标记移动两次。");
    if (count<8 && sites.some(x=>ctx.canSecurity(s,x)))
      add("select","放置 1 个岩蹄标记","供应区剩余 "+(8-count)+" 个。",{mode:"place",_ai:9},()=>{
        ctx.addEffects(s,{type:"companySecurity",reason:e.reason});
      });
    if (count && sites.some(x=>x.security && sites.some(y=>x!==y && ctx.canSecurity(s,y))))
      add("select","移动 2 次岩蹄标记","每次选择来源，再选择目的地。",{mode:"move",_ai:6},()=>{
        const move={type:"companySecurity",move:true,reason:e.reason};
        ctx.addEffects(s,move,{...move});
      });
  }
  function securityMove(s,p,e,add,prompt,ctx) {
    const sites=ctx.places(s);
    if (!e.move && securityCount(s)>=8) return;
    if (e.move && !e.from) {
      prompt(e.reason,"选择要调动的岩蹄标记。");
      for (const x of sites) if (x.security && sites.some(y=>x!==y && ctx.canSecurity(s,y))) {
        add("select","从 "+x.id+" 调动","此处有 "+x.security+" 个岩蹄标记。",{target:x.id,_ai:5},()=>{
          ctx.addEffects(s,{...e,from:x.id});
        });
      }
      return;
    }
    const from=e.from && ctx.itemAt(s,e.from);
    const hint=from?"将 "+from.id+" 的岩蹄标记移动到另一处。":"将 1 个岩蹄标记放到空余位置。";
    prompt(e.reason,hint);
    for (const x of sites) if (x!==from && ctx.canSecurity(s,x)) {
      const priority=p.contract && x.resource && !x.marks.includes(p.seat)?9:
        x.marks.includes(p.seat)?3:x.points?5:6;
      add("select",(from?"移动至 ":"放置到 ")+x.id,hint,{target:x.id,_ai:priority},()=>{
        if (from) ctx.removeInfluence(s,from,-1);
        ctx.markSecurity(s,x);
        ctx.note(s,p.name+(from?" 从 "+from.id+" 调动岩蹄标记至 ":" 放置岩蹄标记到 ")+x.id+"。",p.seat);
      });
    }
    if (from) add("back","重选调动来源","岩蹄标记保持原位。",{_ai:-1},()=>{
      ctx.addEffects(s,{type:"companySecurity",move:true,reason:e.reason});
    });
  }
  function queueChoices(s,p,e,add,prompt,ctx) {
    if (s.infected===true) switch (e.type) {
      case "companyMedal": return awardMedal(s,p,e,add,prompt,ctx);
      case "companyMedalRoad": return medalRoad(s,p,e,add,prompt,ctx);
      case "companyResources":
      case "companyMedalB": return chooseResources(s,p,e,add,prompt,ctx);
      case "companyRemoveOwn": return removeOwn(s,p,e,add,prompt,ctx);
      case "companySecurityChoice": return securityChoice(s,p,e,add,prompt,ctx);
      case "companySecurity": return securityMove(s,p,e,add,prompt,ctx);
      case "companyExplore":
        prompt(e.reason,"执行一次探索，照常支付路费，然后移除自己的 1 个影响力。");
        ctx.mainMoves(s,p,(kind,label,detail,data,run)=>{
          if (kind==="explore") add(kind,label,detail,data,()=>{++s.remaining;run();});
        },true);
        return;
    }
    switch (e.type) {
      case "companyTrigger":
      case "companyAll": return triggerOptions(s,p,e,add,prompt,ctx);
      case "companyLab": return chooseLab(s,p,e,add,prompt,ctx);
      case "companyReward": return payForReward(s,p,e,add,prompt,ctx);
      case "companyDispatch": return dispatch(s,p,e,add,prompt,ctx);
      case "companyExchange": return exchange(s,p,e,add,prompt,ctx);
      case "companyInfluence":
      case "companyReplace":
      case "companyLane": return influenceOptions(s,p,e,add,prompt,ctx);
      case "companyDefense": {
        prompt(e.reason,"选择放置 1 个影响力或移动 2 次自己的影响力。");
        const sites=ctx.places(s);
        if (canPlace(s,p,ctx,sites)) add("select","放置 1 个影响力","在任意合法位置放置。",{_ai:9},()=>{
          ctx.addEffects(s,{type:"deploy",reason:e.reason});
        });
        if (canShift(s,p,ctx,sites)) add("select","移动 2 次影响力","依次选择来源和目的地。",{_ai:5},()=>{
          shifts(s,e.reason,ctx);
        });
        return;
      }
      case "companyRival":
        prompt(e.reason,"获得 1 分，并指定 1 位对手失去 1 分。允许负分。");
        for (const q of s.players) if (q!==p) {
          add("select","选择 "+q.name,q.name+" 失去 1 分。",{owner:q.seat,_ai:Math.max(1,Math.min(12,5+q.score/4))},()=>{
            ctx.gain(s,p,{score:1});
            q.score--;
            ctx.note(s,q.name+" 因富森银行失去 1 分。",q.seat);
          });
        }
        return;
      case "companyOther":
        prompt(e.reason,"选择罗德岛以外的一家合作企业，提升 1 级。");
        for (const company of otherPartners(s,p)) {
          const level=owned(p,company)+1, row=current(s,company,level);
          add("select",caption(s,company,level),(row.trigger?"解锁特效 · ":"")+row.detail,
            {company,level,_ai:evaluate(s,p,company,"level",ctx)},()=>{
              ctx.addEffects(s,{type:"companyLevel",company});
            });
        }
        return;
      case "companyRecover":
        prompt(e.reason,"收回并公开 1 张角色弃牌。其余手牌全部进入弃牌区，获得 10 金券。");
        for (const card of p.discard) {
          const name=roleName(ctx,card);
          add("select","收回 "+name,"弃置现有的 "+p.hand.length+" 张手牌。",
            {card,company:"rhodes",reward:{cash:10},_ai:card==="tin"?9:6},()=>{
              p.discard.splice(p.discard.indexOf(card),1);
              p.discard.push(...p.hand);
              p.hand=[card];
              ctx.note(s,p.name+" 公开收回「"+name+"」，其他手牌进入弃牌区。",p.seat);
              ctx.gain(s,p,{cash:10});
            });
        }
        return;
      default: throw new Error("未知的合作企业操作。");
    }
  }

  return Object.freeze({companies,available,companyOf,labs,levelsFor,setup,view,resolveAuto,queueChoices,
    quickMoves,cleanup,canTrigger,evaluate});
});
