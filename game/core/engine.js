// Seat-scoped, deterministic, serializable board game. See API.md and NOTES.md.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory(require("./data.js"),
    ()=>[require("./companies.js"), require("./operators.js"), require("./enterprise-cards.js")],()=>require("./infected.js"));
  else root.FrontierCore = factory(root.FrontierData,
    ()=>[root.FrontierCompanies,root.FrontierOperators,root.FrontierEnterpriseCards],()=>root.FrontierInfected);
})(globalThis, function (D,extensions,founders) {
  "use strict";
  const ordinary = ["rock","ore","iron"];
  const goods = [...ordinary,"pure"];
  const sale = {rock:3,ore:3,iron:4,pure:15};
  let Companies,Operators,Cards,Infected;
  function requireExpansion() {
    if (!Companies || !Operators || !Cards) [Companies,Operators,Cards]=extensions();
    assert(Companies && Operators && Cards,"企业扩展模块没有完整载入，请使用完整的游戏文件。");
  }
  function requireInfected() {
    requireExpansion();
    if (!Infected) Infected=founders();
    assert(Infected && Operators.setupInfected && Companies.available && Cards.stylesFor,
      "感染者扩展模块没有完整载入，请使用完整的游戏文件。");
  }
  const labels = {founder:"选择企业家",decision:"企业家的抉择",company:"选择初始企业", draft:"保留五张角色", upgrade:"红区开放 · 提升合作等级",
    start:"选择起点", bonus:"后手补偿", prune:"更新供应", cover:"盖放角色",
    action:"玩家行动", collect:"采集资源", cleanup:"收尾", end:"终局计分"};
  const roleOf = id => D.roles.find(x=>x.id===id) || D.enterpriseRoles.find(x=>x.id===id) ||
    Operators.roles.find(x=>x.id===id) || infectedRoles().find(x=>x.id===id);
  const infectedRoles=()=>Operators.infectedRoles.concat(Operators.infectedOperators,Operators.morphRoles);
  const styleOf = id => D.styles.find(x=>x.id===id) || Cards.styles.find(x=>x.id===id) || Cards.stylesFor(true).find(x=>x.id===id);
  const companyOf = (id,s)=>s.infected?Companies.companyOf(id,true):Companies.companies.find(x=>x.id===id);
  const stylesFor = s=>s.enterprise ? s.enterprise.styles.map(styleOf) : D.styles;
  const clone = x=>JSON.parse(JSON.stringify(x));
  const assert = (ok,msg)=>{ if (!ok) throw new Error(msg); };
  const sum = xs=>xs.reduce((a,b)=>a+b,0);
  const itemAt = (s,id)=>s.points.find(x=>x.id===id) || s.routes.find(x=>x.id===id);
  const places = s=>s.points.concat(s.routes);
  const normalGoods = ()=>({rock:0,ore:0,iron:0,pure:0});
  function describe(bundle) {
    return Object.keys(bundle).filter(k=>bundle[k]).map(k=>bundle[k]+" "+(k==="credit"?"代用标记":D.names[k])).join("、") || "免费";
  }
  function afford(p,bundle) {
    return Object.keys(bundle).every(k=>k==="score" ||
      (k==="credit" ? p.persistent && Operators.credit(p)>=bundle[k] : p[k]>=bundle[k]));
  }
  function transfer(p,bundle,sign=1) {
    for (const k of Object.keys(bundle)) {
      if (k==="credit") {
        assert(sign===-1 && bundle[k]<=2 && afford(p,{credit:bundle[k]}),"代用标记不足");
        Operators.spend(p,bundle[k]);
        continue;
      }
      p[k] += bundle[k]*sign;
      assert(Number.isInteger(p[k]) && (k==="score" || p[k]>=0), "资源不足");
    }
  }
  // A Passenger marker substitutes one ordinary material when paying. Offer
  // the actual costs separately so the player can preserve scarce materials.
  function paymentOptions(p,cost) {
    const payments=afford(p,cost) ? [cost] : [];
    const limit=p.persistent ? Math.min(2,Operators.credit(p)) : 0;
    if (!limit) return payments;
    for (let rock=0;rock<=Math.min(cost.rock||0,limit);rock++) {
      for (let ore=0;ore<=Math.min(cost.ore||0,limit-rock);ore++) {
        for (let iron=0;iron<=Math.min(cost.iron||0,limit-rock-ore);iron++) {
          const credit=rock+ore+iron;
          if (!credit) continue;
          const reduced={...cost,credit};
          if (rock) reduced.rock-=rock;
          if (ore) reduced.ore-=ore;
          if (iron) reduced.iron-=iron;
          if (afford(p,reduced)) payments.push(reduced);
        }
      }
    }
    return payments;
  }
  // Keep attribution next to each public line. Names need not be unique.
  // null is an old, untagged entry; -1 is a system announcement.
  function note(s,text,seat=-1) {
    if (!Array.isArray(s.logSeats) || s.logSeats.length!==s.log.length)
      s.logSeats=s.log.map(()=>null);
    s.logSeats.push(seat);
    s.log.push("第"+s.round+"回合 · "+text);
    const trim=s.log.length-120;
    if (trim>0) {
      s.log.splice(0,trim); s.logSeats.splice(0,trim);
      s.logStart=(s.logStart||0)+trim;
    }
  }
  function random(s) {
    // All random decisions are made by the host. The state is never sent to a participant.
    let k = s.rng = (s.rng + 0x6D2B79F5) >>> 0;
    k = Math.imul(k ^ k >>> 15, k | 1);
    k ^= k + Math.imul(k ^ k >>> 7, k | 61);
    return ((k ^ k >>> 14) >>> 0) / 4294967296;
  }
  function shuffled(s,list) {
    for (let i=list.length-1; i>0; --i) {
      const j = Math.floor(random(s)*(i+1));
      [list[i],list[j]] = [list[j],list[i]];
    }
    return list;
  }
  function create(config) {
    const {players, seed} = config || {};
    assert(Array.isArray(players) && [2,3,4].includes(players.length), "请选择 2 至 4 个席位");
    const n = players.length;
    const s = {
      version:1, serial:0, rng:(seed==null ? Date.now() : seed)>>>0, phase:"start", round:1,
      rounds:8, first:0, actor:0, cycle:0, redFrom:D.tables[n].redFrom,
      log:[], queue:[], remaining:0, cardPlayed:false, forbidCard:false, nextFirst:null,
      collection:null, results:null, ...D.board(n),
      players:players.map((profile,i)=>{
        assert(profile && typeof profile==="object","席位资料缺失");
        const grid = Array(12).fill(null); grid[7] = D.tower();
        return {
          seat:i, name:Array.from(String(profile.name || "玩家 "+(i+1))).slice(0,24).join(""),
          ...(typeof profile.title==='string'&&profile.title?{title:Array.from(profile.title).slice(0,16).join('')}:{}),
          avatar:Number.isInteger(profile.avatar)?profile.avatar:i, color:Number.isInteger(profile.color)?profile.color:i,
          difficulty:["easy","normal","hard"].includes(profile.difficulty)?profile.difficulty:"normal",
          bot:!!profile.bot, cash:0, ...normalGoods(), score:0, city:null,
          hand:D.roles.map(r=>r.id), cover:null, discard:[], grid, styles:[], styleCounts:{}, usedStyles:[],
          charges:{}, withdraw:0
        };
      })
    };
    if (config.infected===true && config.enterprise===true) {
      requireInfected();
      s.infected=true;
    }
    if (config.enterprise===true) setupEnterprise(s);
    s.deck = shuffled(s,s.enterprise ? D.facilities().concat(Cards.facilities(!!s.infected)) : D.facilities());
    s.supply = s.deck.splice(0,6);
    s.extensions = [1,2,3].map(D.extension);
    s.events = D.events(n);
    if (s.enterprise) Cards.events(s.events,!!s.infected);
    for (const list of Object.values(s.events)) shuffled(s,list);
    if (s.infected) {
      Operators.setupInfected(s,ctx);
      Infected.setup(s,ctx);
      note(s,n+" 人桌 · 感染者试玩 · 从末位 "+s.players[n-1].name+" 开始逆序选择企业家，红区第 "+s.redFrom+" 回合开放。");
    } else note(s,n+" 人桌 · "+s.players[0].name+(s.enterprise?" 先选企业":" 先选起点")+"，红区第 "+s.redFrom+" 回合开放。");
    return s;
  }

  // Only the host keeps undealt boards, individual offers and pending exclusions.
  // The final four companies and six city styles form the public table.
  function setupEnterprise(s) {
    requireExpansion();
    const n=s.players.length, required=n===2?2:1;
    const pool=shuffled(s,(s.infected?Companies.available(true):Companies.companies).map(c=>c.id));
    const styles=D.styles.concat(s.infected?Cards.stylesFor(true):Cards.styles);
    const draw=(level,count)=>shuffled(s,styles.filter(st=>st.level===level).map(st=>st.id)).slice(0,count);
    s.enterprise={companies:[],styles:draw(1,4).concat(draw(2,2)),roads:8,operators:[]};
    s.phase="company";
    s.companyDraft={
      required,offers:s.players.map(()=>pool.splice(0,2*required)),
      selected:s.players.map(()=>[]),extra:n===3?pool[0]:null
    };
    for (const p of s.players) {
      p.hand.push(...D.enterpriseRoles.map(r=>r.id));
      p.levels={};
      p.removedRoles=[];
      p.persistent=[];
    }
  }
  function confirmCompanies(s) {
    const draft=s.companyDraft;
    note(s,s.players[s.actor].name+" 已确定初始企业。",s.players[s.actor].seat);
    if (s.actor<s.players.length-1) { ++s.actor; return; }
    const ids=draft.selected.flat();
    if (draft.extra) ids.push(draft.extra);
    s.enterprise.companies=ids;
    if (!s.infected && ids.includes("rhodes")) s.enterprise.operators=shuffled(s,Operators.roles.map(r=>r.id));
    const effects=[];
    for (const p of s.players) {
      p.levels=Object.fromEntries(ids.map(id=>[id,0]));
      for (const company of draft.selected[p.seat]) effects.push({type:"companyLevel",company,seat:p.seat});
    }
    Companies.setup(s,ctx);
    note(s,"本局合作企业为"+ids.map(id=>companyOf(id,s).name).join("、")+"。");
    if (ids.includes("rhine")) {
      const seat=draft.selected.findIndex(row=>row.includes("rhine"));
      effects.unshift({type:"companyLab",random:seat===-1,seat:Math.max(0,seat)});
    }
    delete s.companyDraft;
    addEffects(s,...effects,{type:"beginStart",seat:s.first});
  }
  function afterCities(s) {
    if (!s.enterprise) { finishSetup(s); return; }
    s.phase="draft";
    s.actor=-1;
    s.roleDraft=s.players.map(()=>({selected:[],revision:0}));
    note(s,s.infected?"每位玩家从八张初始角色中暗置三张，保留其余五张。":"每位玩家从七张初始角色中暗置两张，保留其余五张。");
  }
  function confirmDraft(s,p) {
    const removed=s.roleDraft[p.seat].selected;
    p.hand=p.hand.filter(id=>!removed.includes(id));
    s.roleDraft[p.seat]=null;
    note(s,p.name+" 已保留五张角色。",p.seat);
    if (s.roleDraft.every(x=>x===null)) {
      delete s.roleDraft;
      finishSetup(s);
    }
  }

  // Before repeat declarations were supported, the unique list was the only record.
  const declared = (p,key)=>(p.styleCounts && p.styleCounts[key]) || (p.styles.includes(key)?1:0);
  const militaryCount = p=>Math.min(3,declared(p,"military"));
  function available(s,seat) {
    const p=s.players[seat];
    let n = 29 - (s.enterprise?Object.keys(p.levels).length+Operators.reserved(p):0);
    if (s.infected) n-=Infected.reserved(s,p,ctx);
    for (const key of p.styles) n-=declared(p,key);
    for (const obj of places(s)) for (const owner of obj.marks) if (owner===seat) --n;
    return n;
  }
  const open = (s,pt)=>pt.color!=="red" || s.round>=s.redFrom;
  function canMark(s,seat,x) {
    return !x.road && !(s.infected && Operators.locked(s,x)) && x.marks.length+(x.security||0)<x.slots && (!!x.points ||
      (!!x.resource && (x.city===null || x.city===seat) && open(s,x)));
  }
  function canSecurity(s,x) { return !!s.infected && canMark(s,-1,x); }
  function markSecurity(s,x) {
    if (!canSecurity(s,x)) return false;
    x.security=(x.security||0)+1;
    return true;
  }
  function mark(s,seat,x,mode) {
    if (!canMark(s,seat,x)) return false;
    if (s.infected && s.players[seat].founder==="paul") return Infected.mark(s,s.players[seat],x,mode,ctx);
    if (available(s,seat)<=0) return false;
    x.marks.push(seat);
    return true;
  }
  function unmark(x,seat,gangFirst=false) {
    const i = x.marks.indexOf(seat);
    assert(i!==-1,"找不到这个影响力");
    x.marks.splice(i,1);
    const gang=!!x.gang && x.gangOwner===seat && (gangFirst || x.marks.filter(k=>k===seat).length<x.gang);
    if (gang && !--x.gang) delete x.gangOwner;
    return gang;
  }
  function removeInfluence(s,x,owner,gangFirst=false) {
    if (owner===-1 && s.infected) {
      assert(x.security>0,"找不到岩蹄安保影响力"); x.security--;return;
    }
    const gang=unmark(x,owner,gangFirst);
    if (s.infected && Infected.removed(s,s.players[owner],gang,ctx)) return;
    if (!s.enterprise || !Operators.canReceive(s.players[owner])) return;
    if (!s.removals) s.removals=s.players.map(()=>0);
    s.removals[owner]++;
  }
  function replaceInfluence(s,x,owner,seat,gangFirst=false) {
    const index=x.marks.indexOf(owner);
    removeInfluence(s,x,owner,gangFirst);
    if (!mark(s,seat,x)) return false;
    // A self-replacement still counts as removal for Dorothy, but the visible
    // marker stays in its original slot and cannot duplicate an empty reserve.
    if (owner===seat) x.marks.splice(index,0,x.marks.pop());
    return true;
  }
  const clockwise = (s,first)=>s.players.map((_,i)=>(first+i)%s.players.length);
  // Interrupt only after a whole command. Multiple displaced markers on the
  // same move can be offered together, then control returns to the initiator.
  function notifyRemovals(s) {
    if (s.infected) Infected.interrupt(s,ctx);
    if (!s.removals) return;
    const pending=clockwise(s,s.actor).filter(seat=>s.removals[seat] && available(s,seat)>0).map(seat=>({
      type:"operatorReceive",seat,count:s.removals[seat]
    }));
    delete s.removals;
    addEffects(s,...pending,{type:"resume",seat:s.actor});
  }
  // Correct the original F award on live legacy tables without rewriting finished games.
  const awardsFor = s=>s.phase!=="end" && s.awards.F===6 ? {...s.awards,F:4} : s.awards;
  function control(s) {
    const data=Object.entries(awardsFor(s)).map(([id,points])=>({
      id, points, totals:Array(s.players.length).fill(0), winner:null
    }));
    for (const item of places(s)) {
      const area = data.find(a=>a.id===item.area);
      for (const seat of item.marks) area.totals[seat]++;
      if (Number.isInteger(item.city)) area.totals[item.city]+=2;
    }
    if (s.infected) Infected.control(s,data,ctx);
    for (const a of data) {
      const top = Math.max(...a.totals);
      if (top && a.totals.indexOf(top)===a.totals.lastIndexOf(top)) a.winner = a.totals.indexOf(top);
      else if (s.infected && top) Infected.tie(s,a,top);
    }
    return data;
  }
  function results(s, areas=control(s)) {
    const rows = s.players.map(p=>{
      const won = areas.filter(x=>x.winner===p.seat);
      const points = sum(won.map(x=>x.points));
      let resources = Math.floor(p.rock/9)+Math.floor(p.ore/8)+Math.floor(p.iron/6)+p.pure;
      if (s.infected) resources=Infected.resources(s,p,resources);
      const founderBonus=s.infected?Infected.bonus(s,p,won,ctx):0;
      return {seat:p.seat, score:p.score, control:points, resources, total:p.score+points+resources+founderBonus,
        ...(s.infected?{founderBonus}:{}),
        cash:p.cash, pure:p.pure, areas:won.map(x=>x.id)};
    });
    const compare = (a,b)=>b.total-a.total || b.cash-a.cash || b.pure-a.pure;
    rows.sort(compare);
    rows.forEach((entry,i)=>{
      entry.rank = i && !compare(entry,rows[i-1]) ? rows[i-1].rank : i+1;
      entry.won = entry.rank===1;
    });
    return rows;
  }

  function toll(s,seat,via) {
    const payments=[], multi=[];
    for (const id of new Set(via)) {
      const r = itemAt(s,id);
      if (r.road || r.marks.includes(seat)) continue;
      const owners = [...new Set(r.marks)];
      if (r.security) owners.push(-1);
      if (owners.length>1) multi.push({id,owners});
      payments.push({seat:owners.length===1?owners[0]:-1,cash:2,route:id,owners});
    }
    return {cost:payments.length*2, payments, multi};
  }
  // Dijkstra minimizes paid lanes, then the number paid to opponents, then hops.
  function paths(s,p,allowed=null) {
    const best = new Map([[p.city,{weight:0, via:[]}]]);
    const pending = new Set([p.city]);
    while (pending.size) {
      let bestId;
      for (const id of pending) if (!bestId || best.get(id).weight<best.get(bestId).weight) bestId=id;
      pending.delete(bestId);
      const here = best.get(bestId);
      for (const r of s.routes) {
        if (!r.points.includes(bestId) || (allowed && !allowed.has(r.id))) continue;
        const weight = here.weight + 1 + (r.road || r.marks.includes(p.seat)?0:10000+(r.marks.length?100:0));
        for (const to of r.points) {
          if (best.has(to) && best.get(to).weight<=weight) continue;
          best.set(to,{weight,via:here.via.concat(r.id)});
          pending.add(to);
        }
      }
    }
    return best;
  }
  // Exact shared-fee search over sets of reachable points. Each frontier step
  // buys one lane, then absorbs all free ones. Discard equivalent frontiers.
  function sharedPaths(s,p,ids) {
    if (!ids.length) return [];
    if (ids.length===1) return paths(s,p).get(ids[0]).via;
    const bits = new Map(s.points.map((x,i)=>[x.id,1<<i]));
    const mask = list=>list.reduce((m,id)=>m | bits.get(id),0);
    const target = mask(ids);
    const free = [], paid = [];
    for (const r of s.routes) {
      const node = {id:r.id, mask:mask(r.points), opponent:r.marks.length>0};
      (r.road || r.marks.includes(p.seat)?free:paid).push(node);
    }
    const expand = bits=>{
      let before;
      do {
        before=bits;
        for (const r of free) if (bits&r.mask) bits |= r.mask;
      } while (before!==bits);
      return bits;
    };
    paid.sort((a,b)=>Number(a.opponent)-Number(b.opponent));
    for (const r of paid) r.mask=expand(r.mask);
    const connected = reach=>(reach & target)===target;
    const start = expand(bits.get(p.city));
    const queue=[{reach:start,from:null}], seen=new Set([start]);
    let exit = connected(start)?queue[0]:null;
    search: for (let i=0; !exit && i<queue.length; i++) {
      const here=queue[i];
      for (const r of paid) {
        if (!(here.reach&r.mask)) continue;
        const reach=here.reach|r.mask;
        if (seen.has(reach)) continue;
        const next={reach,from:here,route:r.id};
        if (connected(reach)) {exit=next; break search;}
        seen.add(reach);
        queue.push(next);
      }
    }
    assert(exit,"无法连接所有采集点");
    const allowed = new Set(free.map(r=>r.id));
    while (exit.from) {allowed.add(exit.route); exit=exit.from;}
    const connections=paths(s,p,allowed);
    const via=new Set();
    for (const id of ids) for (const key of connections.get(id).via) via.add(key);
    return Array.from(via);
  }
  const harvestable = (s,p)=>s.points.filter(x=>x.resource && (x.city===p.seat || x.marks.includes(p.seat) ||
    (s.infected && p.contract && x.security && s.phase==="collect")));
  function harvest(s,p,targets) {
    const paid=s.infected?targets.filter(id=>!Infected.freeHarvest(p,itemAt(s,id))):targets;
    const routes=sharedPaths(s,p,paid);
    const gain=normalGoods();
    for (const id of targets) {
      const site = itemAt(s,id);
      gain[site.resource] += site.amount;
    }
    return {targets,routes,gain,...toll(s,p.seat,routes)};
  }
  // P09 treats collection as simultaneous. Incoming fees are credited immediately
  // but cannot fund this collection, even if the receiving seat acts later.
  const harvestBudget = (s,p)=>s.collectionBudgets ? Math.min(p.cash,s.collectionBudgets[p.seat]) : p.cash;
  function defaultHarvest(s,p) {
    const budget=harvestBudget(s,p);
    const sites = harvestable(s,p);
    const all = harvest(s,p,sites.map(x=>x.id));
    if (all.cost<=budget) return all;
    const byValue = sites.filter(x=>x.city!==p.seat).sort((a,b)=>sale[b.resource]*b.amount-sale[a.resource]*a.amount);
    let choice=harvest(s,p,[p.city]);
    for (const x of byValue) {
      const more=harvest(s,p,choice.targets.concat(x.id));
      if (more.cost<=budget) choice=more;
    }
    return choice;
  }

  function stylePlacements(p,style) {
    const matches=[], seen=new Set();
    let pattern=style.pattern;
    const colorFits=(ch,color)=>color==="wild" ||
      ({B:["blue"],R:["red"],Y:["yellow"],X:["blue","red"],Z:["blue","yellow"]})[ch].includes(color);
    for (let rot=0;rot<4;rot++) {
      const width=pattern[0].length, height=pattern.length;
      for (let row=0;row+height<=4;row++) for (let col=0;col+width<=3;col++) {
        let valid=true;
        const cells=[];
        for (let dr=0;valid && dr<height;dr++) for (let dc=0;dc<width;dc++) {
          const want=pattern[dr][dc];
          if (want===".") continue;
          const index=(row+dr)*3+col+dc;
          const f=p.grid[index];
          if (!f || f.used || !colorFits(want,f.color)) {valid=false;break;}
          cells.push(index);
        }
        const key=cells.join(",");
        if (valid && !seen.has(key)) {matches.push(cells); seen.add(key);}
      }
      pattern=Array.from({length:width},(_,i)=>pattern.map(line=>line[i]).reverse().join(""));
    }
    return matches;
  }
  function price(p,f) {
    const cost={...f.cost};
    if (f.effect==="discount") {
      const colors=new Set(p.grid.concat(p.underBuilt||[]).filter(x=>x && x.color!=="wild").map(x=>x.color));
      cost.rock-=colors.size;
    }
    return cost;
  }
  const cellLabel = i=> (Math.floor(i/3)+1)+" 行 "+(i%3+1)+" 列";
  const nextSeat = s=>(s.actor+1)%s.players.length;
  function takeSupply(s,id,rotate=false) {
    const index=s.supply.findIndex(f=>f.id===id);
    assert(index>=0,"这张设施已经离开供应区");
    const [card]=s.supply.splice(index,1);
    if (rotate) s.deck.push(card);
    if (s.infected && card.beneath?.length) {
      s.supply.splice(index,0,card.beneath.pop());
      delete card.beneath;
    } else if (s.deck.length) s.supply.splice(index,0,s.deck.shift());
    return card;
  }
  function addEffects(s,...effects) {
    s.queue.unshift(...effects.filter(Boolean));
  }
  function gain(s,p,bundle) {
    transfer(p,bundle);
    if (Object.values(bundle).some(Boolean)) note(s,p.name+" 获得 "+describe(bundle)+"。",p.seat);
  }
  function revealEvent(s,site,after) {
    const card=s.events[site.color].pop();
    assert(card,"事件牌不足，请检查牌堆");
    site.resource=card.resource;
    site.amount=card.amount;
    addEffects(s,{type:"event",card,target:site.id,after});
    note(s,site.id+" 触发「"+card.name+"」，产出 "+site.amount+" "+D.names[site.resource]+"。");
  }
  function move(s,p,to,route,placeOnLane=false,keepEnemy=false) {
    const origin=itemAt(s,p.city);
    const dest=itemAt(s,to);
    const r=route && itemAt(s,route);
    const targets = r ? [r,dest] : [dest];
    let removed=0;
    if (s.infected && !keepEnemy) for (const x of targets) if (x.security) {removed+=x.security;x.security=0;}
    if (!keepEnemy) for (const x of targets) {
      for (const owner of x.marks.slice()) if (owner!==p.seat) {
        removeInfluence(s,x,owner);
        removed++;
      }
    }
    origin.city=null;
    dest.city=p.seat;
    p.city=to;
    note(s,p.name+" 的城市从 "+origin.id+" 移至 "+to+(route?"，经过 "+route:"")+(removed?"，清除 "+removed+" 个对方影响力":"")+"。",p.seat);
    const after={type:"moved",origin:origin.id,route,placeOnLane};
    if (!dest.resource) revealEvent(s,dest,after);
    else addEffects(s,after);
  }
  function finishSetup(s) {
    s.players.forEach((p,i)=>{
      p.cash+=D.tables[s.players.length].cash[i];
      if (i===1 && s.players.length===2) p.score+=3;
    });
    note(s,"发放起始金券 "+D.tables[s.players.length].cash.join(" / ")+(s.players.length===2?"，后手另得 3 分。":"。"));
    beginRound(s);
  }
  function beginRound(s) {
    s.cycle=0;
    if (s.round===s.redFrom) note(s,"红区开放，可以探索红色资源点或移入城市。");
    if (s.enterprise && s.round===s.redFrom) {
      s.phase="upgrade";
      s.actor=s.first;
      const upgrades=clockwise(s,s.first).map(seat=>({
        type:"chooseCompany",mode:"level",reason:"红区开放 · 提升合作等级",seat
      }));
      addEffects(s,...upgrades,{type:"afterUpgrade",seat:s.first});
      return;
    }
    beforeCover(s);
  }
  function beforeCover(s) {
    if (s.players.length===2 || (s.infected && s.players.length===3)) {
      s.phase="prune";s.actor=s.first;
    } else afterPrune(s);
  }
  function afterPrune(s) {
    if (!s.infected) {beginCover(s);return;}
    s.phase="decision";s.actor=s.first;
    if (s.round%2) addEffects(s,...clockwise(s,s.first).map(seat=>({type:"infectedDecision",seat})));
    s.queue.push({type:"infectedCover",seat:s.first});
  }
  function cover(s,p,id) {
    if (s.infected && !p.hand.length && !id) {
      p.skipCover=true;
      note(s,p.name+" 没有可盖放的角色牌，本回合跳过盖放。",p.seat);
    } else {
      const i=p.hand.indexOf(id);
      assert(i!==-1,"没有可盖放的这张牌");
      p.hand.splice(i,1);
      p.cover=id;
      note(s,p.name+" 已盖放。",p.seat);
    }
    if (s.players.every(x=>x.cover || x.skipCover)) {
      s.actor=s.first;s.cycle=1;beginAction(s);
    }
  }
  function beginCover(s) {
    s.phase="cover";s.actor=-1;
    for (const p of s.players) if (!p.hand.length) {
      p.hand=p.discard.splice(0);
      note(s,p.name+" 手牌已空，收回角色弃牌。",p.seat);
    }
  }
  function beginAction(s) {
    s.phase="action";
    s.remaining=1;
    s.forbidCard=false;
    s.cardPlayed=false;
    if (s.enterprise) s.command=false;
  }
  function endAction(s) {
    s.actor=nextSeat(s);
    if (s.actor===s.first) {
      if (s.cycle===2) {
        s.cycle=0;
        s.phase="collect";
        if (s.infected) for (const p of s.players) Operators.beforeCollect(s,p,ctx);
        s.collectionBudgets=s.players.map(p=>p.cash);
        s.collection=defaultHarvest(s,s.players[s.actor]);
        return;
      }
      s.cycle++;
    }
    beginAction(s);
  }
  function finishCollection(s) {
    s.actor=nextSeat(s);
    if (s.actor!==s.first) s.collection=defaultHarvest(s,s.players[s.actor]);
    else {
      s.collection=null;
      delete s.collectionBudgets;
      s.phase="cleanup";
      for (const seat of clockwise(s,s.first)) {
        const p=s.players[seat], effects=[];
        if (p.withdraw>0) effects.push({type:"withdraw",reason:p.withdrawReason||"安保协议",seat});
        if (s.enterprise) effects.push(...Operators.cleanup(p));
        if (s.infected) effects.push(...Companies.cleanup(s,p,ctx),...Infected.cleanup(s,p,ctx));
        if (effects.length>1) s.queue.push({type:"cleanupOrder",effects,seat});
        else if (effects.length) s.queue.push({...effects[0],seat});
      }
      s.queue.push({type:"finishRound"});
    }
  }
  function finishRound(s) {
    for (const p of s.players) {
      if (s.infected) {
        Infected.finishRound(s,p);
        Operators.finishRound(s,p,ctx);
        delete p.skipCover;
      }
      if (p.cover) {
        p.hand.push(p.cover,...p.discard.splice(0));
        p.cover=null;
        note(s,p.name+" 保留了盖牌，收回全部角色牌。",p.seat);
      }
      p.usedStyles=[];
      p.withdraw=0;
      delete p.withdrawReason;
    }
    if (s.round===s.rounds) {
      s.phase="end"; s.actor=-1;
      s.results=results(s);
      note(s,"终局 · "+s.results.filter(x=>x.won).map(x=>s.players[x.seat].name).join("、")+" 以 "+s.results[0].total+" 分获胜。");
      return;
    }
    ++s.round;
    s.first=s.nextFirst==null?(s.first+1)%s.players.length:s.nextFirst;
    s.nextFirst=null;
    note(s,s.players[s.first].name+" 获得先手。",s.players[s.first].seat);
    beginRound(s);
  }
  // An effect queue holds plain data, never callbacks. It can be saved at any
  // frame boundary, including between a purchase and placement or two tactics.
  function payRoutes(s,p,bill,after) {
    p.cash-=bill.cost;
    for (const charge of bill.payments) {
      if (charge.seat>=0) {
        const owner=s.players[charge.seat];
        owner.cash+=charge.cash;
        note(s,p.name+" 经 "+charge.route+" 付 "+owner.name+" "+charge.cash+" 金券。",p.seat);
      }
    }
    addEffects(s,...bill.multi.map(x=>({type:"payOwner",route:x.id,owners:x.owners})),after);
  }
  function facilitiesOnEntry(s,p,facility,cell,copied=false) {
    if (s.enterprise && Cards.onEntry(s,p,facility,cell,ctx,copied)) return;
    switch (facility.effect) {
      case "lead":
        s.nextFirst=p.seat;
        note(s,p.name+" 取得下回合先手优先权。",p.seat);
        break;
      case "mine": addEffects(s,{type:"mine"}); break;
      case "motor": addEffects(s,{type:"freeMove",reason:facility.name,placeOnLane:true});break;
      case "extend":
        if (s.extensions.length && p.grid.includes(null)) addEffects(s,{type:"extend"});
        break;
      case "radio": addEffects(s,{type:"deploy",reason:facility.name});break;
      case "mercenary": addEffects(s,{type:"mercenary",reason:facility.name,cost:0});break;
      case "escort":
        addEffects(s,{type:"deploy",reason:facility.name+" · 第 1 次"},{type:"deploy",reason:facility.name+" · 第 2 次"});
        break;
      case "construct": addEffects(s,{type:"construct",reason:facility.name});break;
      case "shift": addEffects(s,{type:"shift",reason:facility.name,optional:true});break;
      case "copy": addEffects(s,{type:"copy",cell});break;
      case "gain": gain(s,p,facility.gain);break;
    }
  }
  function roleEffects(card,order) {
    const effects={
      liskarm: {
        S:[{type:"debt"},{type:"deploy",reason:"安保协议 · 第 1 次"},{type:"deploy",reason:"安保协议 · 第 2 次"}],
        T:[{type:"replace",cost:3,reason:"控制阵地"}]
      },
      elysium: {S:[{type:"lowest"}], T:[{type:"navigate"}]},
      texas:{S:[{type:"delivery"},{type:"rotate"}], T:[{type:"remove",cost:3,reason:"叙拉古人"}]},
      cannot:{S:[{type:"sell"}], T:[{type:"levy"}]},
      tin:{S:[{type:"prestige"},{type:"exchange"}], T:[{type:"recover"}]},
      mountain:{
        S:[{type:"road"}],
        T:[{type:"chooseCompany",mode:"levelTrigger",cost:{cash:2},reason:"商业网络"}]
      },
      mlynar:{
        S:[{type:"chooseCompany",mode:"everyone",reason:"公事公办 · 全员升级"},
          {type:"chooseCompany",mode:"trigger",reason:"公事公办 · 触发特效"}],
        T:[{type:"chooseCompany",mode:"level",reason:"游说赞助"},
          {type:"materialGift"}]
      }
    };
    if (!effects[card]) return Operators.roleEffects(card,order);
    const queue=[];
    for (const letter of order) queue.push(...effects[card][letter]);
    queue.push({type:"discard",card});
    return queue;
  }
  function handlerOf(s,e) {
    if (!s.enterprise) return null;
    if (e.type.startsWith("company")) return Companies;
    if (e.type.startsWith("operator")) return Operators;
    if (e.type.startsWith("expansion")) return Cards;
    if (s.infected && e.type.startsWith("infected")) return Infected;
    return null;
  }
  function resolveAuto(s,e) {
    const p=s.players[s.actor];
    const handler=handlerOf(s,e);
    if (handler) return handler.resolveAuto(s,p,e,ctx);
    switch (e.type) {
      case "resume": break;
      case "beginStart": s.phase="start";break;
      case "afterUpgrade": beforeCover(s);break;
      case "materialGift": gain(s,p,{rock:1,ore:1,iron:1});break;
      case "extraCollect":
        if (!e.collection) e.collection=defaultHarvest(s,p);
        return false;
      case "construct":
        if (e.deck) e.private=true;
        return false;
      case "cleanupOrder":
        if (e.effects.length>1) return false;
        addEffects(s,...e.effects);
        break;
      case "arrive":
        if (s.players.length===2 && p.seat===1) { s.phase="bonus";break; }
        if (p.seat===s.players.length-1) afterCities(s);
        else s.actor++;
        break;
      case "exploreEvent": revealEvent(s,itemAt(s,e.target),{type:"explored",target:e.target}); break;
      case "explored":
        if (mark(s,p.seat,itemAt(s,e.target))) note(s,p.name+" 在 "+e.target+" 放置影响力。",p.seat);
        break;
      case "moved":
        if (mark(s,p.seat,itemAt(s,e.origin))) note(s,p.name+" 在出发点 "+e.origin+" 放置影响力。",p.seat);
        if (e.placeOnLane && mark(s,p.seat,itemAt(s,e.route))) note(s,p.name+" 在 "+e.route+" 获得额外影响力。",p.seat);
        if (s.infected) Infected.onMoved(s,p,ctx);
        break;
      case "harvest":
        transfer(p,e.gain);
        note(s,p.name+" 采集 "+e.targets.length+" 处，支付 "+e.cost+" 金券，"+(e.targets.length?"获得 "+describe(e.gain):"未获得资源")+"。",p.seat);
        if (!e.extra) finishCollection(s);
        break;
      case "finishRound": finishRound(s);break;
      case "withdraw": return p.withdraw<=0;
      case "debt":
        p.withdraw+=e.count||1;
        if (e.reason) p.withdrawReason=e.reason;
        break;
      case "delivery": gain(s,p,{cash:12});break;
      case "prestige": gain(s,p,{score:1});break;
      case "recover": {
        const n=p.discard.length;
        p.hand.push(...p.discard.splice(0));
        note(s,p.name+" 收回了 "+n+" 张角色弃牌。",p.seat);
        if (n) addEffects(s,{type:"tinReward",count:n});
        break;
      }
      case "discard": p.discard.push(e.card);break;
      default: return false;
    }
    return true;
  }

  function moveChoices(s,p,restricted=false) {
    const choices=[];
    for (const r of s.routes) if (r.points.includes(p.city)) {
      for (const id of r.points) {
        const pt=itemAt(s,id);
        if (s.infected && Infected.protectedSite(s,pt)) continue;
        if (pt.city!==null || !open(s,pt) || (restricted && !pt.marks.includes(p.seat))) continue;
        choices.push({target:id,route:r.id,via:[r.id]});
      }
    }
    return choices;
  }
  function locationDescription(x) {
    const room="可再放 "+(x.slots-x.marks.length-(x.security||0))+" 个影响力";
    return x.points?x.area+" 区航道 · "+x.points.join(" / ")+" · "+room:
      x.area+" 区 · "+x.amount+" "+D.names[x.resource]+" · "+room;
  }
  function collectHint(s,c) {
    const p=s.players[s.actor], budget=harvestBudget(s,p);
    return "已选 "+c.targets.length+" 个点，路费 "+c.cost+" 金券。"+
      (c.targets.length?"预计获得 "+describe(c.gain)+"。":"本次没有产出。")+
      (p.cash>budget?"本次可用 "+budget+" 金券，采集阶段新收的路费暂不可用。":"")+
      (c.cost>budget?"金券不足，取消部分地点后再结算。":"共用航道仅计一次。");
  }
  function buildMoves(s,p,add,extra=false,rule={}) {
    const martin=s.infected && p.founder==="martin" && !rule.emptyOnly;
    if (!p.grid.includes(null) && !martin) return;
    const stored=s.enterprise && !rule.deck && !rule.free ? Operators.stored(p) : [];
    // Deck search grants a choice of facilities, not the draw order. Group
    // identical designs without modifying the pile until the choice is made.
    const offers=rule.blueprint?p.blueprints:rule.deck?s.deck.slice().sort((a,b)=>
      (a.price??Infinity)-(b.price??Infinity) || (a.id<b.id?-1:a.id>b.id?1:0)):s.supply.concat(stored);
    for (const f of offers) {
      if (rule.nonWild && f.color==="wild") continue;
      if (f.unique && p.grid.concat(p.underBuilt||[]).some(x=>x && x.name===f.name)) continue;
      if (!p.grid.includes(null) && !Infected.stackable(s,p,f,ctx)) continue;
      if (rule.maxPrice!=null && (f.price==null || f.price>rule.maxPrice)) continue;
      const source=rule.blueprint?"blueprint":rule.deck?"deck":stored.includes(f)?"stored":"supply";
      const payments=rule.free ? [{}] : paymentOptions(p,price(p,f));
      if (s.infected && !rule.free) Infected.discount(s,p,price(p,f),payments,ctx);
      if (!rule.free && f.price!=null && p.cash>=f.price) payments.push({cash:f.price});
      for (const payment of payments) {
        const data={card:f.id,payment};
        if (source!=="supply") Object.assign(data,{source,facility:f});
        add("build",f.name+" · "+describe(payment),f.points+" 分。"+f.detail,data,()=>{
          if (!extra) --s.remaining;
          transfer(p,payment,-1);
          let facility;
          if (source==="stored") facility=Operators.takeStored(p,f.id);
          else if (source==="blueprint") [facility]=p.blueprints.splice(p.blueprints.indexOf(f),1);
          else if (source==="deck") {
            [facility]=s.deck.splice(s.deck.indexOf(f),1);
            shuffled(s,s.deck);
          } else facility=takeSupply(s,f.id);
          const desc=rule.free?"免费":"支付 "+describe(payment)+" ";
          note(s,p.name+" "+desc+"购入「"+f.name+"」"+(source==="supply"?"，补充供应":"")+"。",p.seat);
          addEffects(s,{type:"place",facility,...(rule.emptyOnly?{emptyOnly:true}:{})});
        });
      }
    }
  }
  const mayDeploy=(s,p)=>s.infected && p.founder==="paul"?Infected.mayDeploy(s,p,ctx):available(s,p.seat)>0;
  function markerOptions(x,seat) {
    const gang=x.gangOwner===seat?x.gang:0;
    return gang && x.marks.filter(k=>k===seat).length>gang
      ? [{gang:false,label:" · 普通"},{gang:true,label:" · 帮派"}]
      : [{label:gang?" · 帮派":""}];
  }
  function normalMoves(s,p,add,extra) {
    const seat=p.seat;
    if (mayDeploy(s,p)) for (const x of places(s)) if (canMark(s,seat,x)) {
      add("deploy","部署到 "+x.id,locationDescription(x),{target:x.id},()=>{
        mark(s,seat,x);
        --s.remaining;
        note(s,p.name+" 在 "+x.id+" 部署 1 个影响力。",p.seat);
      });
    }
    for (const from of places(s)) if (from.marks.includes(seat)) {
      if (!places(s).some(dest=>dest!==from && canMark(s,seat,dest))) continue;
      for (const {label,...mode} of markerOptions(from,seat)) add("shift","从 "+from.id+" 调度"+label,"选择一个新位置，最多移动 2 次。",{target:from.id,...mode},()=>{
        --s.remaining;
        addEffects(s,{type:"shift",from:from.id,home:true,reason:"调度 · 第 1 次",remaining:2,...mode,...(extra?{extra}:{})});
      });
    }
    const connections=paths(s,p);
    for (const pt of s.points) if (!pt.resource && open(s,pt)) {
      const via=connections.get(pt.id).via;
      const bill=toll(s,seat,via);
      if (bill.cost>p.cash) continue;
      const color={green:"绿色",yellow:"黄色",red:"红色"}[pt.color];
      add("explore","探索 "+pt.id,via.join(" → ")+"，支付 "+bill.cost+" 金券，翻开"+color+"事件。",{
        target:pt.id,via,cost:bill.cost
      },()=>{
        --s.remaining;
        note(s,p.name+" 探索 "+pt.id+"，路费 "+bill.cost+" 金券。",p.seat);
        payRoutes(s,p,bill,{type:"exploreEvent",target:pt.id});
      });
    }
    for (const payment of paymentOptions(p,{ore:3})) for (const m of moveChoices(s,p)) {
      add("move","移至 "+m.target+" · "+m.route,
        "支付 "+describe(payment)+"，清除 "+m.route+" 和目标处的对手影响力，在出发点留下影响力。",
        s.enterprise?{...m,payment}:m,()=>{
          --s.remaining;
          transfer(p,payment,-1);
          move(s,p,m.target,m.route);
        });
    }
    buildMoves(s,p,add);
  }
  function mainMoves(s,p,add,extra=null,borrow=false) {
    const seat=p.seat;
    if (!borrow) {
      normalMoves(s,p,add,extra);
      if (extra) return;
      if (s.infected) Infected.actions(s,p,add,"special",ctx);
    }
    for (const key of borrow?stylesFor(s).filter(x=>x.level===1).map(x=>x.id):p.styles) {
      const style=styleOf(key);
      if (!style.special || (!borrow && p.usedStyles.includes(key))) continue;
      const locksCard=style.level===2 && key!=="command";
      if (style.level===2 && (!p.charges[key] || (locksCard && s.cardPlayed))) continue;
      const special=(kind,label,detail,data,run)=>add(kind,label,detail,data,()=>{
        if (borrow) {run();return;}
        --s.remaining;
        p.usedStyles.push(key);
        if (style.level===2) --p.charges[key];
        if (locksCard) s.forbidCard=true;
        note(s,p.name+" 启动特殊行动「"+style.name+"」。",p.seat);
        run();
      });
      if (s.enterprise && Cards.styleMoves(s,p,style,special,ctx)) continue;
      const targets=moveChoices(s,p);
      if (key==="transit" && !targets.length) continue;
      if (key==="industry" && p.cash<6) continue;
      if (key==="drive" && (!drivePayments(p).length || !targets.length)) continue;
      if (key==="support" && !places(s).some(x=>x.marks.length || x.security)) continue;
      if (key==="military" && (!militaryCount(p) || !mayDeploy(s,p) || !places(s).some(x=>canMark(s,seat,x)))) continue;
      const payments=key==="transit"?paymentOptions(p,{ore:3}):[null];
      for (const payment of payments) special("special",style.name+(payments.length>1?" · "+describe(payment):""),
        style.detail,s.enterprise && payment ? {style:key,payment}:{style:key},()=>{
        if (key==="support") addEffects(s,{type:"replace",cost:0,reason:style.name});
        if (key==="military") {
          const count=militaryCount(p);
          addEffects(s,...Array.from({length:count},(_,i)=>({type:"deploy",reason:"军工化区域 · 第 "+(i+1)+" 次"})));
        }
        if (key==="industry") {p.cash-=6; s.remaining+=2;}
        if (key==="transit") {
          transfer(p,payment,-1);
          addEffects(s,{type:"freeMove",reason:style.name+" · 第 1 次"},{type:"freeMove",reason:style.name+" · 第 2 次"});
        }
        if (key==="drive") addEffects(s,{type:"drive"});
      });
    }
  }

  function drivePayments(p) {
    const options=new Map();
    for (let rock=0;rock<=3;rock++) for (const payment of paymentOptions(p,{ore:1,rock,iron:3-rock})) {
      options.set(JSON.stringify(payment),payment);
    }
    return Array.from(options.values());
  }

  function quickMoves(s,p,add) {
    if (s.infected) {
      Infected.actions(s,p,add,"quick",ctx);
      Companies.quickMoves(s,p,add,ctx);
      Operators.quickMoves(s,p,add,ctx);
    }
    if (p.cover && !s.forbidCard && !(s.infected && p.recoverCoverRound===s.round && p.recoverCoverCycle===s.cycle)) {
      const role=roleOf(p.cover);
      const orders = {S:"策略",T:"计谋",ST:"策略 → 计谋",TS:"计谋 → 策略"};
      for (const order of Object.keys(orders)) {
        const agreement=order.length>1 && s.first!==p.seat && !s.command;
        if (agreement && !(s.infected && Operators.hasAgreement(p))) continue;
        const text=Array.from(order,c=>c==="S"?role.strategy:role.tactic).join(" ");
        add("reveal",orders[order]+" · "+role.name,(agreement?"消耗合作协议。":"")+text,{card:role.id,order},()=>{
          if (agreement) Operators.useAgreement(s,p,ctx);
          s.cardPlayed=true;
          p.cover=s.infected && p.morphCovers?.length?p.morphCovers.shift():null;
          note(s,p.name+" 翻开「"+role.name+"」· "+orders[order]+"。",p.seat);
          addEffects(s,...roleEffects(role.id,order));
        });
      }
    }
    if (available(s,p.seat)>0) for (const style of stylesFor(s)) {
      for (const cells of stylePlacements(p,style)) {
        add("style",style.name+" · "+style.points+" 分","设施格 "+cells.map(i=>i+1).join("、")+"。"+style.detail,
          {style:style.id,cells},()=>{
            for (const index of cells) p.grid[index].used=true;
            const previous=declared(p,style.id);
            if (!p.styleCounts) p.styleCounts={};
            p.styleCounts[style.id]=previous+1;
            if (!previous) {
              p.styles.push(style.id);
              if (style.level===2) p.charges[style.id]=2;
            }
            p.score+=style.points;
            note(s,p.name+" 宣告「"+style.name+"」，获得 "+style.points+" 分。",p.seat);
            if (style.id==="relay") gain(s,p,{rock:1,ore:1,iron:1});
            if (s.infected) Cards.declared(s,p,style,ctx,cells);
          });
      }
    }
  }

  function collectMoves(s,p,add,title,e=null) {
    const c=e?e.collection:s.collection;
    const hint=collectHint(s,c);
    title(e?e.reason||"额外采集":"选择采集地点",hint,"collect");
    for (const x of harvestable(s,p)) {
      const selected=c.targets.includes(x.id);
      add("collect",(selected?"取消 ":"采集 ")+x.id,x.amount+" "+D.names[x.resource],{target:x.id,selected},()=>{
        const targets=selected ? c.targets.filter(key=>key!==x.id) : c.targets.concat(x.id);
        const next=harvest(s,p,targets);
        if (e) addEffects(s,{...e,collection:next});
        else s.collection=next;
      });
    }
    if (harvestBudget(s,p)>=c.cost) add("confirm",c.targets.length?"确认采集":"不采集",hint,{},()=>{
      payRoutes(s,p,c,{type:"harvest",gain:c.gain,cost:c.cost,targets:c.targets,extra:!!e});
    });
  }
  function companyMoves(s,p,e,add,prompt) {
    const mode=e.mode;
    const hints={
      level:"提升自己的合作等级，立即结算等级奖励。",
      everyone:"所有玩家从你开始按座次各提升一级，随后你可另选企业触发特效。",
      trigger:"选择一家企业，触发一项已解锁特效。",
      all:"触发同一家企业所有已解锁的特效，结算顺序自定。",
      levelTrigger:"提升一级后触发同一企业的特效。满级仍能触发特效。",
      doubleLevel:"选择一家企业，连续提升两级，依次结算奖励。"
    };
    const cost=e.cost||{};
    prompt(e.reason||"选择合作企业",(e.cost?"支付 "+describe(cost)+"。":"")+hints[mode]);
    const payments=paymentOptions(p,cost);
    for (const company of s.enterprise.companies) {
      const level=p.levels[company], canLevel=level<5;
      if (mode==="everyone" && !s.players.some(x=>x.levels[company]<5)) continue;
      if ((mode==="level" || mode==="doubleLevel") && !canLevel) continue;
      if ((mode==="trigger" || mode==="all" || (mode==="levelTrigger" && !canLevel))
        && !Companies.canTrigger(s,p,company,ctx)) continue;
      const name=companyOf(company,s).name;
      const upgrade={type:"companyLevel",company};
      const trigger={type:"companyTrigger",company};
      const modes={
        level:[upgrade],trigger:[trigger],all:[{type:"companyAll",company}],
        levelTrigger:[upgrade,trigger],doubleLevel:[upgrade,{...upgrade}],
        everyone:[...clockwise(s,p.seat).map(seat=>({...upgrade,seat})),{type:"resume",seat:p.seat}]
      };
      const next=Companies.levelsFor(company,s.enterprise.lab,!!s.infected)[level];
      const detail=next && mode!=="trigger" && mode!=="all" ?
        (next.trigger?"解锁特效 · ":"立即获得 · ")+next.detail:hints[mode];
      for (const payment of payments) {
        const label=name+" · "+level+" 级"+(e.cost?" · "+describe(payment):"");
        add("select",label,detail,{company,mode,...(e.cost?{payment}:{})},()=>{
          transfer(p,payment,-1);
          addEffects(s,...modes[mode]);
        });
      }
    }
    if (e.cost) add("skip","放弃支付","不消耗资源，不发动此效果。",{},()=>{});
  }
  function queueChoices(s,p,e,add,prompt) {
    const handler=handlerOf(s,e);
    if (handler) return handler.queueChoices(s,p,e,add,prompt,ctx);
    const seat=p.seat;
    const select=(label,detail,data,fn)=>add("select",label,detail,data,fn);
    function skip(label="略过",detail="不发动这个可选效果。") {
      add("skip",label,detail,{},()=>{});
    }
    function deployments() {
      if (!mayDeploy(s,p)) return;
      for (const x of places(s)) if (canMark(s,seat,x)) {
        add("deploy","放置到 "+x.id,locationDescription(x),{target:x.id},()=>{
          mark(s,seat,x);
          note(s,p.name+" 在 "+x.id+" 放置 1 个影响力。",p.seat);
        });
      }
    }
    const later=()=>e.remaining>1 ? {type:"shift",remaining:e.remaining-1,reason:"调度 · 第 2 次",optional:true} : null;
    switch (e.type) {
      case "chooseCompany": companyMoves(s,p,e,add,prompt);break;
      case "extraCollect": collectMoves(s,p,add,prompt,e);break;
      case "extraMain": {
        prompt(e.reason||"追加行动",(e.allowSpecial?"可执行一次主要行动。":"可执行一次特殊行动以外的主要行动。")+
          (s.command?"也可先使用角色牌或宣告样式。":""));
        mainMoves(s,p,(kind,label,detail,data,run)=>add(kind,label,detail,data,()=>{
          ++s.remaining;
          run();
        }),e.allowSpecial?null:e);
        if (s.command) quickMoves(s,p,(kind,label,detail,data,run)=>add(kind,label,detail,data,()=>{
          addEffects(s,e);
          run();
        }));
        if (e.optional) skip("不追加行动");
        break;
      }
      case "cleanupOrder":
        prompt("选择收尾顺序","先处理一项效果，再继续其他收尾事项。");
        e.effects.forEach((effect,i)=>select(effect.reason||("收尾效果 "+(i+1)),
          "该效果结算完毕后处理剩余效果。",{index:i},()=>{
            const rest=e.effects.filter((_,j)=>j!==i);
            addEffects(s,effect,{...e,effects:rest});
          }));
        break;
      case "road":
        prompt("开辟商路","选择一条航道改为公路。标记被移除的玩家各得 1 分，你另得 1 分。此后所有人免费通行，不能再放影响力。");
        for (const r of s.routes) if (!r.road) {
          const owners=Array.from(new Set(r.marks));
          select("建设公路 "+r.id,r.points.join(" / ")+"。"+(owners.length?
            owners.map(i=>s.players[i].name).join("、")+" 各得 1 分。":"目前没有影响力。"),{target:r.id,route:r.id},()=>{
              for (const owner of r.marks.slice()) removeInfluence(s,r,owner);
              if (r.security) r.security=0;
              r.road=true;
              // P15 permits substitute pieces after the eight physical road markers run out.
              s.enterprise.roads=Math.max(0,s.enterprise.roads-1);
              note(s,p.name+" 将 "+r.id+" 改为公路，所有人免费通行。",p.seat);
              for (const owner of owners) gain(s,s.players[owner],{score:1});
              gain(s,p,{score:1});
            });
        }
        break;
      case "construct":
        prompt(e.reason,e.free?"从新供应中免费建设一张符合条件的设施。":
          e.deck?"从设施牌堆中选择一张设施，照常付费。完成后重新洗牌。":
            "可再购买一张设施并安放，照常付费，不消耗主要行动次数。");
        buildMoves(s,p,add,true,e);
        add("skip","放弃追加建设",e.deck?"重新洗混设施牌堆。":"不购买设施。",{},()=>{
          if (e.deck) shuffled(s,s.deck);
        });
        break;
      case "event": {
        const card=e.card;
        prompt(e.target+" · "+card.name,
          "这里每次采集产出 "+card.amount+" "+D.names[card.resource]+"。选择一项即时奖励。","event");
        for (const reward of card.rewards) {
          if (reward.effect) {
            for (const payment of paymentOptions(p,reward.cost||{})) {
              add("event",reward.label+(payment.credit?" · "+describe(payment):""),"结算企业扩展事件。",
                {target:e.target,reward,payment},()=>{
                  transfer(p,payment,-1);
                  note(s,p.name+" 选择了「"+card.name+"」的企业选项。",p.seat);
                  addEffects(s,{type:reward.effect,reward},e.after);
                });
            }
            continue;
          }
          add("event","获得 "+describe(reward),"立即结算「"+card.name+"」的奖励。",{target:e.target,reward},()=>{
            gain(s,p,reward);
            addEffects(s,e.after);
          });
        }
        break;
      }
      case "place": {
        const stack=s.infected && !e.emptyOnly && Infected.stackable(s,p,e.facility,ctx);
        prompt("安放「"+e.facility.name+"」",(stack?"可移除 1 个自己的影响力，覆盖低分设施。":"选一个城市空格。")+e.facility.detail,"place");
        p.grid.forEach((old,i)=>{
          if (old) {
            if (stack && old.points<e.facility.points && old.name!=="核心指挥塔")
              add("place","覆盖 "+cellLabel(i),"移除 1 个自己的影响力，覆盖「"+old.name+"」。",{cell:i,card:e.facility.id},()=>
                addEffects(s,{type:"infectedStack",facility:e.facility,cell:i}));
            return;
          }
          add("place",cellLabel(i),e.facility.name+" · "+e.facility.points+" 分",{cell:i,card:e.facility.id},()=>{
            p.grid[i]=e.facility;
            p.score+=e.facility.points;
            if (s.enterprise) Operators.onBuilt(p,e.facility);
            note(s,p.name+" 在 "+cellLabel(i)+" 建设「"+e.facility.name+"」，计 "+e.facility.points+" 分。",p.seat);
            facilitiesOnEntry(s,p,e.facility,i);
          });
        });
        break;
      }
      case "payOwner": {
        prompt("选择路费收款人","航道 "+e.route+" 有多名对手的影响力，选择其中一名收取 2 金券。");
        for (const owner of e.owners) select("支付给 "+(owner<0?"银行（岩蹄安保）":s.players[owner].name),"2 金券 · "+e.route,{owner},()=>{
          if (owner>=0) s.players[owner].cash+=2;
          note(s,p.name+" 经 "+e.route+" 付 "+(owner<0?"银行":s.players[owner].name)+" 2 金券。",p.seat);
        });
        break;
      }
      case "deploy": {
        prompt(e.reason,"放置 1 个影响力。可选择空余航道格或没有对手城市的已探索资源点。");
        deployments();
        break;
      }
      case "shift": {
        prompt(e.reason,e.from?"从 "+e.from+" 移动至一个空格。":"选择要调走的影响力。","shift");
        if (e.from) {
          const from=itemAt(s,e.from);
          for (const x of places(s)) if (x!==from && canMark(s,seat,x)) {
            add("shift","移到 "+x.id,locationDescription(x),{target:x.id,from:e.from},()=>{
              const gang=unmark(from,seat,e.gang); mark(s,seat,x,gang?"gang":"normal");
              note(s,p.name+" 从 "+e.from+" 调度至 "+x.id+"。",p.seat);
              addEffects(s,later());
            });
          }
          add("back",e.home?"取消调度":"重选来源","本次移动尚未提交。",{},()=>{
            if (e.extra) addEffects(s,e.extra);
            else if (e.home) s.remaining++;
            else addEffects(s,{...e,from:null});
          });
        } else {
          for (const x of places(s)) if (x.marks.includes(seat) && places(s).some(d=>d!==x && canMark(s,seat,d))) {
            for (const {label,...mode} of markerOptions(x,seat))
              add("shift","从 "+x.id+" 调度"+label,"选择一个新位置。",{target:x.id,...mode},()=>addEffects(s,{...e,from:x.id,...mode}));
          }
          if (e.optional) skip("结束调度","保留当前的影响力分布。");
        }
        break;
      }
      case "withdraw": {
        prompt((e.reason||"安保协议")+" · 收尾","移除自己在资源点或航道上的 1 个影响力。还需撤回 "+p.withdraw+" 个。");
        for (const x of places(s)) if (x.marks.includes(seat)) {
          for (const {label,...mode} of markerOptions(x,seat)) select("撤回 "+x.id+label,"移除 1 个自己的影响力。",{target:x.id,...mode},()=>{
            removeInfluence(s,x,seat,mode.gang);p.withdraw--;
            note(s,p.name+" 从 "+x.id+" 撤回 1 个影响力。",p.seat);
            if (p.withdraw>0) addEffects(s,e);
          });
        }
        break;
      }
      case "mercenary":
      case "replace":
      case "removeOnly":
      case "remove": {
        const replace=e.type==="mercenary" || e.type==="replace";
        const cost=e.cost||0;
        const mercenary=e.type==="mercenary";
        if (mercenary) deployments();
        const prefix=mercenary?"放置 1 个影响力，或":cost?"支付 "+cost+" 金券，":"";
        prompt(e.reason,prefix+(replace?"替换任意玩家的一个影响力。对手城市下只能移除。":
          e.type==="removeOnly"?"移除任意玩家的 1 个影响力。":"移除 1 个影响力，再移动自己的影响力两次。"));
        if (p.cash>=cost) for (const x of places(s)) {
          for (const owner of new Set(x.security?x.marks.concat(-1):x.marks)) {
            const who=owner<0?"岩蹄安保":s.players[owner].name;
            // Replacement first returns the old marker, so a player's own
            // token can be reused even when their reserve was empty.
            const replaceHere = replace && (x.city==null || x.city===seat) &&
              !(s.infected && Operators.locked(s,x)) && (owner===seat || mayDeploy(s,p));
            const verb=replaceHere?"替换":"移除";
            for (const {label,...mode} of markerOptions(x,owner)) select(verb+" "+x.id+" · "+who+label,
              (cost?"支付 "+cost+" 金券。":"")+(replace && !replaceHere?"此处只能移除。":
                replaceHere && owner===seat?"替换自己的标记，归属不变。":"处理 1 个影响力。"),
              {target:x.id,owner,...mode},()=>{
                p.cash-=cost;
                if (replaceHere) replaceInfluence(s,x,owner,seat,mode.gang);
                else removeInfluence(s,x,owner,mode.gang);
                note(s,p.name+" "+verb+"了 "+who+" 在 "+x.id+" 的影响力。",p.seat);
                if (e.type==="remove") addEffects(s,
                  {type:"shift",reason:"叙拉古人 · 第 1 次"},
                  {type:"shift",reason:"叙拉古人 · 第 2 次"});
              });
          }
        }
        if (cost) skip("不支付金券");
        break;
      }
      case "lowest": {
        prompt("后勤调度","在数量最少的普通资源中选择一种。");
        const min=Math.min(...ordinary.map(k=>p[k]));
        for (const k of ordinary) if (p[k]===min) {
          select("获得 4 "+D.names[k],"当前持有 "+min+" 个。",{reward:{[k]:4}},()=>gain(s,p,{[k]:4}));
        }
        break;
      }
      case "drive": {
        prompt("复合动力系统","选择 1 源石外需要支付的 3 份原料。");
        for (const payment of drivePayments(p)) {
          select("支付 "+describe(payment),"再移动一次城市。",{payment},()=>{
            transfer(p,payment,-1);
            addEffects(s,{type:"freeMove",reason:"复合动力系统",placeOnLane:true});
          });
        }
        break;
      }
      case "freeMove":
      case "navigate": {
        const restricted=e.type==="navigate";
        prompt(restricted?"导航通讯":e.reason,restricted?
          "支付 3 源石，移至有自己影响力的相邻资源点。":"选择目的地和航道，免费移动一次。");
        const payments=restricted?paymentOptions(p,{ore:3}):[null];
        for (const payment of payments) for (const m of moveChoices(s,p,restricted)) {
          select("移至 "+m.target+" · "+m.route,restricted?"支付 "+describe(payment)+"。":"免移动费用。",
            s.enterprise && payment?{...m,payment}:m,()=>{
            if (restricted) transfer(p,payment,-1);
            move(s,p,m.target,m.route,!!e.placeOnLane);
          });
        }
        if (restricted) skip("不移动城市");
        break;
      }
      case "rotate": {
        prompt("特别递送","已收到 12 金券。选一张供应牌移至牌堆底，立即翻开新牌。");
        for (const f of s.supply) select("移走 "+f.name,f.detail,{card:f.id},()=>{
          takeSupply(s,f.id,true); note(s,p.name+" 将「"+f.name+"」移至牌堆底。",p.seat);
        });
        break;
      }
      case "sell": {
        prompt("贸易渠道","选择出售数量，完成后确认。可同时出售不同种资源。");
        for (const k of goods) if (p[k]>0) {
          const values=new Set([1,Math.min(3,p[k]),Math.max(1,Math.floor(p[k]/2)),p[k]]);
          for (const n of values) {
            const cash=n*sale[k];
            select("出售 "+n+" "+D.names[k],"获得 "+cash+" 金券。",{key:k,count:n,cash},()=>{
              p[k]-=n;p.cash+=cash;
              note(s,p.name+" 出售 "+n+" "+D.names[k]+"，获得 "+cash+" 金券。",p.seat);
              if (goods.some(k=>p[k]>0)) addEffects(s,e);
            });
          }
        }
        add("confirm","完成交易","结束出售。",{},()=>{});
        break;
      }
      case "levy": {
        prompt("征收物资","选一种普通资源，所有人卖光该资源，每个得 2 金券。你额外得 1 分。");
        for (const k of ordinary) {
          select("征收"+D.names[k],"你将获得 "+(2*p[k])+" 金券及 1 分。",{key:k},()=>{
            for (const other of s.players) {other.cash+=2*other[k];other[k]=0;}
            p.score++;note(s,p.name+" 征收"+D.names[k]+"。所有人出售全部"+D.names[k]+"，发动者得 1 分。",p.seat);
          });
        }
        break;
      }
      case "exchange": {
        prompt("建立威信","已获得 1 分。可以依次支付 12、15 金券购买至纯源石。");
        for (const [n,cost] of [[1,12],[1,15],[2,27]]) if (p.cash>=cost) {
          select("支付 "+cost+" 金券","获得 "+n+" 至纯源石。",{cost,reward:{pure:n}},()=>{
            p.cash-=cost;gain(s,p,{pure:n});
          });
        }
        skip("保留金券");
        break;
      }
      case "tinReward": {
        const rest=e.count>1?{...e,count:e.count-1}:null;
        prompt("深谋远虑","还有 "+e.count+" 次奖励。每次得 5 金券或移动一次自己的影响力。");
        for (const count of new Set([e.count,1])) {
          select("获得 "+(5*count)+" 金券","使用 "+count+" 次奖励。",{reward:{cash:5*count}},()=>{
            gain(s,p,{cash:5*count});
            if (count===1) addEffects(s,rest);
          });
        }
        if (places(s).some(x=>x.marks.includes(seat) && places(s).some(d=>d!==x && canMark(s,seat,d)))) {
          select("移动影响力","使用 1 次奖励。",{},()=>addEffects(s,{type:"shift",reason:"深谋远虑"},rest));
        }
        break;
      }
      case "mine": {
        prompt("开采电铲","从源岩、源石、异铁中任意获得合计 5 个。");
        for (let rock=0;rock<=5;rock++) for (let ore=0;ore<=5-rock;ore++) {
          const reward={rock,ore,iron:5-rock-ore};
          select(describe(reward),"合计 5 个普通资源。",{reward},()=>gain(s,p,reward));
        }
        break;
      }
      case "extend": {
        prompt("物流枢纽","可额外建一座延伸枢纽，占一格并扣 1 分。");
        select("建设延伸枢纽","蓝色设施，扣 1 分，能够参与城市样式。",{},()=>{
          addEffects(s,{type:"place",facility:s.extensions.pop()});
        });
        skip("不建设");
        break;
      }
      case "copy": {
        prompt("附属能源设施","选择一座十字相邻的非多彩设施，再次发动入场效果。");
        p.grid.forEach((f,i)=>{
          const distance=Math.abs(Math.floor(e.cell/3)-Math.floor(i/3))+Math.abs(e.cell%3-i%3);
          if (!f || f.color==="wild" || distance!==1 || !f.effect || f.effect==="discount") return;
          select(f.name+" · "+cellLabel(i),f.detail,{cell:i,card:f.id},()=>facilitiesOnEntry(s,p,f,i,true));
        });
        break;
      }
      default: throw new Error("无法识别的待结算效果");
    }
  }
  function active(s,seat) {
    if (s.phase==="draft") return !!s.roleDraft[seat];
    return s.phase!=="end" && (s.phase==="cover"?!s.players[seat].cover && !s.players[seat].skipCover:s.actor===seat);
  }
  function draftView(s,seat) {
    if (s.phase==="company" && s.companyDraft && seat===s.actor) {
      const d=s.companyDraft;
      return {kind:"company",choices:d.offers[seat],selected:d.selected[seat],required:d.required,
        boards:d.offers[seat].map(id=>companyOf(id,s))};
    }
    if (s.phase==="draft" && s.roleDraft[seat]) {
      return {kind:"roles",choices:s.players[seat].hand,selected:s.roleDraft[seat].selected,required:s.infected?3:2};
    }
    return null;
  }
  function toggleSelection(selected,id) {
    const old=selected.indexOf(id);
    if (old<0) selected.push(id);
    else selected.splice(old,1);
  }
  function menu(s,seat) {
    const p=s.players[seat];
    const e=s.queue[0];
    const list=[];
    let prompt=labels[s.phase],hint="",step=s.phase;
    const title=(a,b,c="effect")=>{prompt=a;hint=b;step=c;};
    const add=(kind,label,detail,data,run)=>{
      // Covering is simultaneous. A different player's choice must not invalidate my option ids.
      const token = s.phase==="cover"?"c"+s.round+(s.infected && p.morphChoice?"m":""):s.phase==="draft"?"d"+s.roleDraft[seat].revision:"a"+s.serial;
      const id=token+"."+seat+"."+list.length;
      list.push({id,kind,label,detail,...data,run});
    };
    if (s.phase==="end") {
      hint="八回合结束。拓荒分、区块控制和剩余资源共同决定胜负。";
    } else if (!active(s,seat)) {
      if (s.phase==="draft") {
        prompt="已确定手牌 · 等待其他玩家";
        hint=s.infected?"其他玩家看不到你移出的三张牌。":"其他玩家看不到你移出的两张牌。";
      } else if (s.phase==="cover") {
        prompt="已盖放 · 等待其他玩家";
        hint="其他玩家看不到你的盖牌。";
      } else {
        prompt="等待 "+s.players[s.actor].name;
        hint=labels[s.phase]+" · 等待对方完成操作。";
      }
    } else if (e) {
      queueChoices(s,p,e,add,title);
    } else if (s.phase==="founder") {
      Infected.founderMoves(s,p,add,title,ctx);
    } else if (s.phase==="company") {
      const d=s.companyDraft, picks=d.selected[seat];
      hint="从 "+d.offers[seat].length+" 家中选择 "+d.required+" 家作为初始企业，合作等级提升至 1 级。所有人确认后公开本局的四家企业。";
      for (const company of d.offers[seat]) {
        const selected=picks.includes(company);
        if (!selected && picks.length===d.required) continue;
        const board=companyOf(company,s);
        add("company",(selected?"取消 ":"选择 ")+board.name,"首级 · "+board.levels[0].detail,
          {company,selected},()=>toggleSelection(picks,company));
      }
      if (picks.length===d.required) add("confirm","确认初始企业",picks.map(id=>companyOf(id,s).name).join("、"),{},()=>confirmCompanies(s));
    } else if (s.phase==="draft") {
      const d=s.roleDraft[seat], required=s.infected?3:2;
      hint="选出 "+required+" 张本局不用的角色牌，暗置后保留其余 5 张。首次游玩建议保留山和玛恩纳。";
      for (const card of p.hand) {
        const role=roleOf(card),selected=d.selected.includes(card);
        if (!selected && d.selected.length===required) continue;
        add("draft",(selected?"撤销移除 ":"移出 ")+role.name,role.strategy+" "+role.tactic,{card,selected},()=>{
          toggleSelection(d.selected,card);
          d.revision++;
        });
      }
      if (d.selected.length===required) add("confirm","确认保留五张","本局移出"+d.selected.map(id=>roleOf(id).name).join("、")+"。",{},()=>confirmDraft(s,p));
    } else if (s.phase==="start") {
      hint="选择一个绿色资源点停靠城市，翻开事件并选取奖励。"+
        (s.players.length===2?"双人局不能选 B-01。":"选择 B-01 还会获得每种普通资源各 2 个。");
      for (const site of s.points) {
        if (site.color!=="green" || site.resource || (site.id==="B-01" && s.players.length===2)) continue;
        add("start",site.id,site.id==="B-01"?"源岩、源石、异铁各额外获得 2 个。":site.area+" 区 · 翻开绿色事件。",
          {target:site.id},()=>{
            site.city=p.seat;p.city=site.id;
            note(s,p.name+" 从 "+site.id+" 出发。",p.seat);
            if (site.id==="B-01") gain(s,p,{rock:2,ore:2,iron:2});
            revealEvent(s,site,{type:"arrive"});
          });
      }
    } else if (s.phase==="bonus") {
      hint="双人局后手可立即放置 1 个影响力，之后领取 18 金券和 3 分。";
      for (const x of places(s)) if (canMark(s,seat,x)) {
        add("deploy","部署到 "+x.id,locationDescription(x),{target:x.id},()=>{
          mark(s,seat,x,"normal");note(s,p.name+" 在 "+x.id+" 完成后手部署。",p.seat);afterCities(s);
        });
        if (s.infected && p.founder==="paul") add("deploy","部署帮派到 "+x.id,locationDescription(x),{target:x.id,gang:true},()=>{
          mark(s,seat,x,"gang");note(s,p.name+" 在 "+x.id+" 完成后手帮派部署。",p.seat);afterCities(s);
        });
      }
      add("skip","放弃部署","保留影响力，领取资金与后手分数。",{},()=>afterCities(s));
    } else if (s.phase==="prune") {
      hint=s.players.length===3?"三人局由先手移除一张供应区设施，补充后进入本回合的抉择或盖牌。":
        "双人局盖放前，双方按顺序各移除一张供应区设施，再立即补充供应。";
      for (const f of s.supply) add("prune","移除 "+f.name,f.points+" 分 · "+f.detail,{card:f.id},()=>{
        takeSupply(s,f.id);
        note(s,p.name+" 移除供应牌「"+f.name+"」。",p.seat);
        s.actor=nextSeat(s);
        if (s.players.length===3 || s.actor===s.first) afterPrune(s);
      });
    } else if (s.phase==="cover") {
      hint=(seat===s.first?"你是先手，能选择两项效果和发动顺序。":"你可选择发动一项效果。")+"本回合不翻牌，收尾时将收回全部角色弃牌。";
      if (s.infected && !p.hand.length) add("skip","跳过盖放","手牌和弃牌区中均没有可用角色，仍能正常行动。",{},()=>cover(s,p,null));
      if (!(s.infected && Operators.coverMoves(s,p,add,ctx))) for (const id of p.hand) {
        const role=roleOf(id);
        add("cover",role.name,"策略 · "+role.strategy+" 计谋 · "+role.tactic,{card:id},()=>cover(s,p,id));
      }
    } else if (s.phase==="action") {
      prompt = s.remaining ? "选择主要行动" : "主要行动已完成";
      if (s.remaining) mainMoves(s,p,add);
      const hasMain=list.length>0;
      quickMoves(s,p,add);
      const hasQuick=list.some(opt=>opt.kind==="reveal" || opt.kind==="style" || opt.scope==="quick");
      hint="第 "+s.cycle+" 轮 · ";
      if (hasMain) hint+=s.remaining+" 次主要行动。"+(hasQuick?"前后均可执行快速行动。":"请在地图上或设施区选择行动。");
      else if (hasQuick) hint+="可执行快速行动，也可直接结束本轮。";
      else hint+="没有剩余行动。";
      if (!hasMain) add("end","结束本轮",s.cycle===2 && p.cover?
        "本回合不使用角色牌，收尾时收回盖牌和弃牌。":"将行动交给下一位玩家。",{},()=>endAction(s));
    } else if (s.phase==="collect") {
      collectMoves(s,p,add,title);
    }
    return {prompt,hint,step,list};
  }

  // Collapse only mechanical work and steps with no available choice.
  function settle(s) {
    for (let count=0; count<100; count++) {
      if (s.phase==="end") return;
      notifyRemovals(s);
      const e=s.queue.shift();
      if (e) {
        if (Number.isInteger(e.seat)) s.actor=e.seat;
        if (resolveAuto(s,e)) continue;
        s.queue.unshift(e);
        const {list,prompt}=menu(s,s.actor);
        if (!list.length || (list.length===1 && (list[0].kind==="skip" ||
          (list[0].kind==="confirm" && e.type==="sell")))) {
          s.queue.shift();
          if (list.length===1) list[0].run();
          note(s,(e.reason||prompt)+" 没有可用目标。");
          continue;
        }
        return;
      }
      if (s.phase==="prune" && !s.supply.length) { afterPrune(s);continue; }
      if (s.phase==="action" && !s.remaining && !s.players[s.actor].cover) {
        const options=menu(s,s.actor).list;
        if (options.length===1 && options[0].kind==="end") {endAction(s);continue;}
      }
      return;
    }
    throw new Error("连续结算次数超出上限");
  }

  function execute(s,option) {
    s.awards=awardsFor(s);
    // Older in-progress saves did not snapshot balances. Start from the
    // saved balances and prevent all subsequent payments from funding fees.
    if (s.phase==="collect" && !s.collectionBudgets) s.collectionBudgets=s.players.map(p=>p.cash);
    if (s.queue.length) s.queue.shift();
    option.run();
    s.serial++;
    settle(s);
  }
  function ensureSeat(s,seat) {
    assert(Number.isInteger(seat) && seat>=0 && seat<s.players.length,"无效席位");
    if (s.enterprise) requireExpansion();
    if (s.infected) requireInfected();
  }
  function act(state,seat,command) {
    ensureSeat(state,seat);
    assert(active(state,seat),"当前不是你的操作时机");
    assert(command && typeof command.id==="string","缺少操作编号");
    const s=clone(state);
    const opt=menu(s,seat).list.find(item=>item.id===command.id);
    assert(opt,"操作已过期或不符合当前规则，请刷新后重试");
    execute(s,opt);
    return s;
  }
  function view(s,seat) {
    ensureSeat(s,seat);
    const p=s.players[seat];
    const {prompt,hint,step,list}=menu(s,seat);
    const e=s.queue[0];
    const collection=seat===s.actor ? (e ? e.type==="extraCollect"?e.collection:null : s.collection) : null;
    const enterprise=s.enterprise?{
      ...Companies.view(s,seat),
      companies:s.enterprise.companies.map(id=>({...companyOf(id,s),levels:Companies.levelsFor(id,s.enterprise.lab,!!s.infected)})),
      ...(s.infected?{morphs:s.enterprise.morphs}:{}),
      roads:s.enterprise.roads,operatorCount:s.enterprise.operators.length
    }:null;
    const event=e && e.type==="event" ? {
      ...(s.enterprise && ["cave-e","platform-e"].includes(e.card.sourceId)?
        {sourceId:e.card.sourceId,trial:false}:D.eventMeta(e.card)),
      name:e.card.name, target:e.target, color:e.card.color, resource:e.card.resource, amount:e.card.amount,
      detail:"「"+e.card.name+"」使 "+e.target+" 每次产出 "+e.card.amount+" "+D.names[e.card.resource]+"。"
    } : null;
    return clone({
      seat, round:s.round, rounds:s.rounds, actor:s.actor, first:s.first, cycle:s.cycle,
      redFrom:s.redFrom, phase:s.phase, phaseLabel:labels[s.phase], step,prompt,hint,
      options:list.map(({run,_ai,...data})=>data),
      players:s.players.map(x=>({
        seat:x.seat,name:x.name,...(x.title?{title:x.title}:{}),avatar:x.avatar,color:x.color,bot:x.bot,difficulty:x.difficulty,
        ...Object.fromEntries([...goods,"score","cash"].map(k=>[k,x[k]])),
        city:x.city,markers:available(s,x.seat),handCount:x.hand.length,
        covered:!!x.cover,discard:x.discard,grid:x.grid,styles:x.styles,
        styleCounts:Object.fromEntries(x.styles.map(id=>[id,declared(x,id)])),
        ...(s.enterprise ? {levels:x.levels,operatorState:Operators.view(s,x,seat),
          removedRoles:x.removedRoles,drafted:s.phase==="draft"?!s.roleDraft[x.seat]:undefined} : {}),
        ...(s.infected?{...Infected.view(s,x,ctx),contract:!!x.contract,medal:x.medal||null,medalUsed:!!x.medalUsed}:{}),
        usedStyles:x.usedStyles,charges:x.charges
      })),
      ...(s.enterprise?{enterprise,draft:draftView(s,seat)}:{}),
      ...(s.infected?{infected:true,founders:Infected.founders}:{}),
      hand:p.hand,cover:p.cover,roles:s.enterprise?D.roles.concat(D.enterpriseRoles,Operators.roles,s.infected?infectedRoles():[]):D.roles,
      points:s.points.map(x=>({...x,open:open(s,x)})),routes:s.routes,areas:control(s),
      supply:s.supply,deckCount:s.deck.length,building:e && e.type==="place"?e.facility:null,
      styles:stylesFor(s),event,collection:collection?{...collection,budget:harvestBudget(s,p)}:null,
      remaining:s.phase==="action" ? s.remaining : 0,log:s.log,logSeats:s.logSeats,logStart:s.logStart||0,results:s.results
    });
  }

  const scoreUnits={rock:9,ore:8,iron:6,pure:1};
  // In the last normal collection, money breaks a tie and unused material
  // below the next scoring threshold does not. Only remove a target if the
  // remaining set is actually cheaper, since several sites can share a lane.
  function trimHarvest(s,p,options) {
    const bill=s.collection;
    if (!bill?.cost) return;
    for (const o of options) if (o.kind==="collect" && o.selected && o.target!==p.city) {
      const x=itemAt(s,o.target), key=x.resource;
      if ((p[key]+bill.gain[key])%scoreUnits[key]<x.amount) continue;
      const smaller=harvest(s,p,bill.targets.filter(id=>id!==x.id));
      if (smaller.cost<bill.cost) return o;
    }
  }

  // Estimate a move on the visible map only. No hypothetical action is sent
  // through execute(), which could turn up a face-down card or advance the RNG.
  function boardPlan(s,p,areas) {
    const me=p.seat, last=s.round===s.rounds, late=s.round>=s.rounds-1;
    const strength=last?3.25:late?1.65:s.round>=5?.78:.42;
    const standings=results(s,areas), best=standings.find(x=>x.seat!==me).total;
    const threat=Object.fromEntries(standings.map(x=>[x.seat,
      x.seat===me?1:s.players.length===2?1:Math.max(.2,.85-(best-x.total)*.055)]));
    const interest=owner=>owner==null?0:owner===me?1:-threat[owner];
    const districts=Object.fromEntries(areas.map(a=>[a.id,a]));
    const spare=available(s,me);
    const production=x=>{
      if (!x.resource || x.city===me || x.marks.includes(me)) return 0;
      if (x.resource==="pure") return last?3.8:late?7:10;
      if (!last) return x.amount*1.65;
      const unit=scoreUnits[x.resource];
      return p[x.resource]%unit+x.amount>=unit?3.4:.2;
    };
    function impact(area,totals) {
      const a=districts[area], high=Math.max(...totals), i=totals.indexOf(high);
      const winner=high && totals.lastIndexOf(high)===i?i:null;
      const lead=totals[me]-Math.max(...totals.filter((_,i)=>i!==me));
      // A transfer between two rivals is worth less than overtaking the
      // leader. A one-marker lead is still vulnerable until the final turn.
      const swing=interest(winner)-interest(a.winner);
      const security=winner===me && a.winner===me && lead===2 && totals[me]>a.totals[me];
      return strength*a.points*(swing+(security?(last?.06:.22):0));
    }
    function markValue(x,owner=null,replace=false) {
      const totals=districts[x.area].totals.slice();
      if (owner!=null && owner>=0) totals[owner]--;
      const place=owner==null || (replace && (x.city==null || x.city===me) && spare>0);
      if (place) totals[me]++;
      let score=impact(x.area,totals);
      if (place && owner!==me) score+=production(x);
      if (owner!=null && x.resource && x.city!==owner && x.marks.filter(k=>k===owner).length===1) {
        score+=(owner===me?-1:threat[owner])*(x.resource==="pure"?(last?3.8:6):(last?.25:1.35));
      }
      return score;
    }
    function travel(m) {
      const origin=itemAt(s,p.city), dest=itemAt(s,m.target), lane=itemAt(s,m.route);
      const touched={};
      const add=(x,owner,n)=>{
        const totals=touched[x.area] ||= districts[x.area].totals.slice();
        totals[owner]+=n;
      };
      // Effects at both ends of a journey can change the *same* area.
      const leave=spare>0 && origin.marks.length<origin.slots;
      add(origin,me,leave?-1:-2);
      add(dest,me,2);
      let score=production(dest);
      for (const x of [lane,dest]) for (const owner of x.marks) if (owner!==me) {
        add(x,owner,-1);
        score+=x.resource==="pure" ? 3 : .85;
      }
      if (!leave && !origin.marks.includes(me) && origin.resource==="pure") score-=last?3.8:6;
      if (!dest.resource) score+=dest.color==="red"?6:3.8;
      for (const [area,totals] of Object.entries(touched)) score+=impact(area,totals);
      return score;
    }
    function road(x) {
      const totals=districts[x.area].totals.slice();
      for (const owner of x.marks) totals[owner]--;
      const bonus=sum(Array.from(new Set(x.marks),interest));
      const links=x.points.filter(id=>id===p.city || itemAt(s,id).marks.includes(me)).length;
      return impact(x.area,totals)+bonus*3.6+links*(last?.35:1.45);
    }
    // Check each colour only once per decision. Placement uses exactly the
    // same rotation, wild-colour and spent-cell checks as human declarations.
    const completions=new Map();
    function completion(color) {
      if (completions.has(color)) return completions.get(color);
      const grid=p.grid.slice(), cells=Array(grid.length).fill(0);
      const size=grid.filter(f=>f && !f.used).length+1;
      const styles=stylesFor(s).filter(st=>st.pattern.join("").replace(/\./g,"").length<=size);
      for (let cell=0;cell<grid.length;cell++) if (!grid[cell]) {
        grid[cell]={color};
        for (const st of styles) if (stylePlacements({grid},st).some(group=>group.includes(cell))) {
          const bonus=st.id==="relay" && !late ? 1 : st.special && !p.styles.includes(st.id) && !last?.45:0;
          cells[cell]=Math.max(cells[cell],st.points+bonus);
        }
        grid[cell]=null;
      }
      const choice={cells,best:Math.max(...cells)};
      completions.set(color,choice);
      return choice;
    }
    return {markValue,travel,road,completion,threat};
  }

  // Heuristics use only the board, public holdings and this seat's own hand.
  // No future cards or hidden orders enter the evaluation.
  function choose(s,seat,options) {
    if (!options.length) return null;
    if (options.length===1) return options[0];
    const p=s.players[seat], hard=p.difficulty==="hard", easy=p.difficulty==="easy";
    const e=s.queue[0];
    const late=s.round>=7, last=s.round===8;
    if (hard && last && s.phase==="collect" && !e) {
      const drop=trimHarvest(s,p,options);
      if (drop) return drop;
    }
    const areas=control(s);
    const plan=hard && s.phase!=="company" && s.phase!=="draft" ? boardPlan(s,p,areas) : null;
    const area = id=>areas.find(a=>a.id===id);
    const neighbors = x=>s.routes.filter(r=>r.points.includes(x.id));
    const occupied=places(s).filter(x=>x.marks.includes(seat));
    // Opening preferences can vary between tables without learning the seed,
    // another seat's draft, or the number of times they changed their mind.
    let turn=s.serial;
    if (s.phase==="company" || s.phase==="draft" || (s.enterprise && s.phase==="cover")) {
      turn=s.round*13+p.hand.length+options.length+p.rock+3*p.ore+5*p.iron;
      for (const f of s.supply) for (const ch of f.id) turn=Math.imul(turn,31)+ch.charCodeAt(0);
    }
    function priority(a,delta=1) {
      const ours=a.totals[seat];
      const other=Math.max(...a.totals.filter((x,i)=>i!==seat));
      const after=ours+delta;
      if (ours>other) return ours===other+1 ? .4 : .05;
      if (after>other) return 1;
      if (after===other) return .65;
      return .08;
    }
    function spot(x) {
      const a=area(x.area);
      let value=hard?plan.markValue(x):(late && !easy?1.6:.4)*priority(a)*a.points;
      if (x.points) {
        const touches=x.points.filter(id=>id===p.city || itemAt(s,id).marks.includes(seat)).length;
        value+=x.marks.includes(seat) ? 0 : touches*(last?.5:1.5)+x.points.length*.3;
      } else if (!hard && x.resource && x.city!==seat && !x.marks.includes(seat)) {
        value+=x.resource==="pure"?6:x.amount*1.6;
      }
      return value;
    }
    function rewardValue(g) {
      if (!g) return 0;
      let val=(g.score||0)*3.8+(g.pure||0)*3.8+(g.cash||0)*(p.cash<5?.48:.24);
      if (hard && g.cash && !last && p.cash<9) val+=g.cash*.36;
      for (const k of ordinary) {
        if (!g[k]) continue;
        val+=g[k]*(p[k]===0?1.25:.8);
        if (hard && p[k]>=6) val-=g[k]*.5;
        if (hard && s.supply.some(f=>!afford(p,price(p,f)) && afford({...p,[k]:p[k]+g[k]},price(p,f)))) val+=1.2;
      }
      return val;
    }
    function moved(m) {
      if (hard) return plan.travel(m);
      const x=itemAt(s,m.target), origin=itemAt(s,p.city);
      const lane=itemAt(s,m.route);
      const hit=[...x.marks,...lane.marks].filter(k=>k!==seat).length;
      let val=hit*2.8+(!x.resource?3:0)+(x.resource==="pure"?2:0);
      if (x.area!==origin.area) {
        const a=area(x.area);
        val+=priority(a,2)*a.points*.55;
        if (area(origin.area).winner===seat) val-=late?2:1;
      }
      return val;
    }
    function openingCompany(id) {
      if (id==="stonehoove" || id==="maylander") return Companies.evaluate(s,p,id,"initial",ctx);
      if (easy) {
        // Prefer a clear, immediate use over planning several level-ups.
        return {blacksteel:6,hyde:7,raythean:7,rim:7,rhine:5,rhodes:5,bank:7,john:5}[id];
      }
      if (!hard) return Companies.evaluate(s,p,id,"initial",ctx);
      const offered=s.companyDraft.offers[seat], picked=s.companyDraft.selected[seat];
      const partners=picked.length?picked:offered;
      const cash=D.tables[s.players.length].cash[seat];
      const demand=kind=>s.supply.filter(f=>f.cost[kind]>=2).length;
      const pair=s.players.length===2;
      switch (id) {
        case "raythean": return 7.6+demand("ore")*.35+(pair && partners.includes("rhodes")?1.25:0);
        case "rhodes": return 7.65+(pair && partners.includes("raythean")?1.25:0);
        case "rim": return 7.2+s.supply.filter(f=>ordinary.every(k=>f.cost[k]===1)).length;
        case "hyde": return 6.6+demand("rock")*.4;
        case "bank": return 7.1+(cash<14?1.2:0)+(pair && partners.includes("john")?2:0);
        case "john": return 5.8+(cash>=18?1.2:0)+(pair && partners.includes("bank")?3.6:0);
        case "blacksteel": return pair?7.8:7.5;
        case "rhine": return 7.2+(s.supply.some(f=>f.cost.pure)?1:0);
        default: return 7;
      }
    }
    function keepValue(id) {
      if (id==="amiya") return hard?10.7:easy?6:8;
      if (easy) return {liskarm:8,elysium:8,texas:8,cannot:6.5,tin:5,mountain:6.7,mlynar:6.2}[id];
      // The opening purse is granted only after the draft. Hold a way to
      // finance turns unless our public starting contracts already provide it.
      const money=p.cash+D.tables[s.players.length].cash[seat];
      const income=p.levels.bank || p.levels.hyde || p.levels.john;
      const reserve=sum(ordinary.map(k=>p[k]));
      if (!hard) return {liskarm:7,elysium:reserve<5?6.8:5.5,texas:money<16?8:6,
        cannot:reserve>=8?7:4,tin:money>=16?6.5:5,mountain:8,mlynar:9}[id];
      switch (id) {
        case "mlynar":return 12;
        case "mountain":return 11;
        case "tin":return 10;
        case "liskarm":return 9;
        case "texas":return (income && money>=18) || p.levels.bank && money>=15?7:8.5;
        case "elysium":return reserve<5?7.4:5;
        case "cannot":return reserve>=8 && !income?9.2:4;
      }
    }
    function contract(id,mode) {
      const base=Companies.evaluate(s,p,id,mode==="everyone"?"level":mode,ctx);
      if (!hard) return base;
      const next=Companies.levelsFor(id,s.enterprise.lab,!!s.infected)[p.levels[id]];
      let value=base;
      if (["trigger","levelTrigger","all"].includes(mode) && !last && p.cash<9) {
        if (id==="bank" || (id==="hyde" && p.rock>=2 && p.levels[id]>=1)) value+=3.5;
        if (id==="john" && p.levels[id]>=1) value+=2;
        if (id==="raythean" && p.ore>=6) value-=2;
      }
      if (!next || mode==="trigger" || mode==="all") return value;
      if (next.reward?.score) value+=next.reward.score*(late?3.3:1.3);
      if (mode==="levelTrigger" && next.trigger) value+=.7;
      if (id==="rhodes" && [3,5].includes(next.level)) value+=late?-1:2;
      if (mode==="everyone") {
        // Opponents get their upgrades too. Inspect only public level tracks.
        for (const q of s.players) if (q.seat!==seat) {
          const row=Companies.levelsFor(id,s.enterprise.lab,!!s.infected)[q.levels[id]];
          if (!row) continue;
          const points=row.reward?.score || (id==="rhodes" && !row.trigger?1:0);
          value-=plan.threat[q.seat]*(points*(late?3.6:2.1)+(row.trigger&&!late?.65:0));
        }
      }
      return value;
    }
    function roleValue(role) {
      if (hard) {
        const first=s.first===seat;
        if (role==="mountain") return p.cash>=2?(first?11:8):4;
        if (role==="mlynar") return first?10:late?6:8.5;
        if (role==="tin") return p.discard.length>=2 || last ? (first?12:8) : p.discard.length?5:1;
        if (role==="texas") return p.cash<7 && !last?11.5:late?7:4.5;
        if (role==="liskarm") return last?13:late?11:first?8:5.5;
        if (role==="cannot" && !late) return sum(ordinary.map(k=>p[k]))>=8 && p.cash<7?9:3;
      }
      switch (role) {
        case "amiya":return s.enterprise.operators.length?9:4;
        case "mountain":return p.cash>=2 ? 8 : 5;
        case "mlynar":return late ? 6 : 9;
        case "tin":return 3+p.discard.length*2.6+(p.cash>=12?2:0);
        case "texas":return p.cash<8?10:5;
        case "cannot":return sum(ordinary.map(k=>p[k]))>9 || last?8:3;
        case "liskarm":return late?8:5;
        case "elysium":return ordinary.some(k=>p[k]===0)?6:3;
        default:return roleOf(role)?.operator ? 8 : 1;
      }
    }
    function orderValue(o) {
      const name=o.card;
      if (name==="mountain" && o.order.includes("T") && p.cash<2) return -1;
      if (name==="mlynar" && o.order==="T") return 9;
      if (name==="cannot" && hard && !o.order.includes("T")) return 1;
      if (name==="tin") {
        if (hard && last && s.first!==seat && !s.command) return o.order==="S"?10:4;
        if (!p.discard.length) return o.order==="S"?9:-2;
        return o.order==="TS"?12:o.order==="T"?10:o.order==="ST"?8:5;
      }
      if (name==="texas" && o.order.includes("T") && !places(s).some(x=>x.marks.some(i=>i!==seat))) return -2;
      if (hard && name==="liskarm" && o.order==="T" && p.cash>=3 &&
          places(s).some(x=>x.marks.some(owner=>owner!==seat && plan.markValue(x,owner,true)>=5))) return 10;
      if (name==="cannot" && o.order.includes("S") && sum(ordinary.map(k=>p[k]))<4) return -1;
      if (name==="elysium" && o.order.includes("T") && !moveChoices(s,p,true).length) return -1;
      if (name==="liskarm" && o.order.includes("T") && (p.cash<3 ||
        !places(s).some(x=>x.marks.some(i=>i!==seat && !Number.isInteger(x.city))))) return -2;
      if (o.order==="ST") return 11;
      if (o.order==="TS") return 10;
      if (o.order==="S") return 8;
      return name==="cannot"?9:4;
    }
    function placeValue(o) {
      const cells=p.grid.slice();
      cells[o.cell]=e.facility;
      let val=0;
      if (hard) val=plan.completion(e.facility.color).cells[o.cell]*4;
      else for (const f of stylesFor(s)) {
        if (stylePlacements({grid:cells},f).some(c=>c.includes(o.cell))) val+=f.points*3;
      }
      const neighbors=cells.filter((x,i)=>x && i!==o.cell &&
        Math.abs(Math.floor(i/3)-Math.floor(o.cell/3))+Math.abs(i%3-o.cell%3)===1);
      return val+neighbors.length+(o.cell%3===1?.5:0);
    }
    function rank(o,index) {
      let value=0;
      if (o.kind==="back") return -Infinity;
      if (o.selected && (o.kind==="company" || o.kind==="draft")) return -Infinity;
      switch (o.kind) {
        case "company": value=openingCompany(o.company);break;
        case "draft": value=12-keepValue(o.card);break;
        case "start": value=(o.target==="B-01"?6:0)+neighbors(itemAt(s,o.target)).length;break;
        case "cover": value=roleValue(o.card);break;
        case "event": value=o.reward.effect?4:rewardValue(o.reward);break;
        case "prune": {
          const f=o.facility || s.supply.find(x=>x.id===o.card);
          value=(f.points*-1)+(afford(p,price(p,f))?-1:2)+(f.price||0)/20;
          if (hard && seat!==s.first) {
            const rival=s.players[s.first];
            const reachable=afford(rival,price(rival,f)) || (f.price!=null && rival.cash>=f.price);
            if (reachable) value+=f.points*2.5+(["mercenary","escort","bureau"].includes(f.effect) || f.gain?.ore>=5?3:0);
          }
          break;
        }
        case "deploy": value=1+spot(itemAt(s,o.target));break;
        case "shift": {
          const x=itemAt(s,o.target);
          if (o.from) value=1+spot(x);
          else if (hard) value=.3+plan.markValue(x,seat)+(x.marks.filter(i=>i===seat).length>1?1:0);
          else {
            const a=area(x.area);
            const loss=a.winner!==seat || a.totals[seat]-1>Math.max(...a.totals.filter((_,i)=>i!==seat));
            value=(loss?0.3:-4)+(x.marks.filter(i=>i===seat).length>1?1:0);
          }
          break;
        }
        case "explore": {
          const x=itemAt(s,o.target);
          const reward=x.color==="red" ? (hard?5.5:3) : hard&&x.color==="yellow" ? 1.1 : 0;
          value=5 + reward - o.cost*(p.cash<6?1:.45) + spot(x);
          if (occupied.length<3) value+=1;
          break;
        }
        case "move": value=2+moved(o);break;
        case "build": {
          const f=o.facility || s.supply.find(x=>x.id===o.card);
          const occupied=p.grid.filter(x=>x).length;
          value=2+f.points*2.15+(f.effect==="radio"?2:0)+(occupied<3?1.5:0);
          if (f.effect==="mercenary") value+=2.8;
          if (f.effect==="escort") value+=4;
          if (f.effect==="construct" && occupied<11 && p.cash>=16) value+=4;
          value+=f.effect==="mine" && !late?2:0;
          value+=f.gain?rewardValue(f.gain)*.55:0;
          if (!hard && f.color==="yellow" && !p.styles.includes("relay")) value+=2.1;
          if (hard) {
            value+=plan.completion(f.color).best*1.95;
            value+=f.points*.65;
            if (f.effect==="bureau") value+=3.3;
            if (f.effect==="mercenary" || f.effect==="escort") value+=late?5.5:1.4;
            if (!late && f.effect==="lead") value+=2.5;
            if (!late && f.effect==="mine") value+=1.8;
            if (!late && f.gain?.ore>=5 && p.ore<3) value+=2;
          }
          if ((o.payment.cash||0)>0) value-=o.payment.cash*.09;
          if (o.payment.pure) value-=2*o.payment.pure;
          break;
        }
        case "place": value=placeValue(o);break;
        case "style": value=18+styleOf(o.style).points*2;break;
        case "special": {
          const military=militaryCount(p);
          value={industry:14,support:hard?7:6,military:hard?military*1.6+3.4:6,drive:4,transit:5,
            command:12,guard:9,commerce:10,development:4,park:8,outpost:6}[o.style]||1;
          if (o.style==="support" && !places(s).some(x=>x.marks.some(i=>i!==seat))) value=-5;
          if (hard && o.style==="support") for (const x of places(s)) {
            for (const owner of x.marks) if (owner!==seat) value=Math.max(value,2+plan.markValue(x,owner,true));
          }
          if (hard && late && o.style==="military" && military>=2) value+=military*3;
          if (hard && late && o.style==="guard") value+=6;
          break;
        }
        case "reveal": {
          const power=orderValue(o);
          value=power<0 ? -2 : power+3;
          if (p.discard.length>=3 && p.cover!=="tin" && !last && !(hard && late) && s.first!==seat &&
              (!hard || !p.hand.includes("tin"))) value=-2;
          if (p.cover==="tin" && p.discard.length===0 && s.round<5) value=-2;
          break;
        }
        case "select": {
          value=1+rewardValue(o.reward);
          if (e.type==="chooseCompany") value=contract(o.company,e.mode);
          if (e.type==="road") {
            const r=itemAt(s,o.target);
            const nearby=r.points.filter(id=>id===p.city || itemAt(s,id).marks.includes(seat)).length;
            value=nearby*1.5+Number(r.marks.includes(seat))*(late?-4:1)+
              r.marks.filter(i=>i!==seat).length*(late?2:.3);
          }
          if (e.type==="exchange") value=(o.reward.pure*2-o.cost*.1)+(late?2:-1);
          if (e.type==="levy") {
            const total=sum(s.players.map(x=>x[o.key]));
            value=hard ? (total-p[o.key])*.3-(late ? .6 : .15)*p[o.key] : p[o.key]-total*.15;
          }
          if (e.type==="sell") {
            if (o.key==="pure") value=-5;
            else {
              const reserve=late?1:2;
              value=p[o.key]-o.count<reserve || p.cash>=20 ? -5 : o.cash/2;
            }
          }
          if (e.type==="withdraw") {
            const x=itemAt(s,o.target);
            value=area(x.area).winner!==seat?2:0;
            if (x.resource==="pure") value-=2;
          }
          if (["replace","remove","removeOnly","mercenary"].includes(e.type)) value=o.owner===seat?-5:spot(itemAt(s,o.target))+2;
          if (e.type==="navigate" || e.type==="freeMove") value=moved(o);
          if (e.type==="rotate") value=-s.supply.find(x=>x.id===o.card).points;
          if (e.type==="payOwner") value=o.owner<0?1:-s.players[o.owner].score;
          break;
        }
        case "confirm": value=s.phase==="collect" || e?.type==="extraCollect" || s.phase==="company" || s.phase==="draft"?100:0;break;
        case "collect": value=o.selected?1:-100;break;
        case "skip": value=e && e.type==="shift"?-.5:0;break;
        case "end": value=0;break;
      }
      if (Number.isFinite(o._ai)) value=o._ai;
      if (plan && o.kind==="deploy") value=1+spot(itemAt(s,o.target));
      if (plan && o.kind==="select") {
        const x=o.target && itemAt(s,o.target);
        if (e.type==="companyOther") value=contract(o.company,"level");
        if (e.type==="companyRival") value=plan.threat[o.owner]*10;
        if (e.type==="payOwner") value=o.owner<0?1:-plan.threat[o.owner]*10;
        if (e.type==="companyRecover") value=roleValue(o.card);
        if (e.type==="companyExchange") value=e.card===o.card?-8:(p.discard.includes(o.card)?14:10)-roleValue(o.card);
        if (e.type==="road") value=plan.road(x);
        if (e.type==="operatorMove") value=moved(o);
        if (e.type==="withdraw" || e.type==="operatorRelease") value=plan.markValue(x,seat);
        if (e.type==="operatorRelocate") value=x.resource==="pure"?-9:x.points?1:-1;
        if (x && o.owner!=null && ["replace","mercenary","companyReplace","operatorStrike",
              "remove","removeOnly","companyInfluence","operatorBalance"].includes(e.type)) {
          const swap=["replace","mercenary","companyReplace","operatorStrike"].includes(e.type);
          value=o.owner===seat && swap?-8:plan.markValue(x,o.owner,swap)+(o.owner===seat?-3:1);
        }
      }
      if (plan && last && o.payment) {
        // Avoid paying away the last material that forms a scoring bundle.
        const loss=ordinary.reduce((sum,k)=>sum+
          Math.floor(p[k]/scoreUnits[k])-Math.floor((p[k]-(o.payment[k]||0))/scoreUnits[k]),0);
        value-=loss*2.4;
      }
      const jitter = Math.imul((turn+1)*173+(index+3)*577+seat*29, 0x9E3779B1)>>>0;
      const noise = ((jitter ^ jitter>>>16)>>>0)/4294967296;
      const scale=hard?.12:!easy?1:s.phase==="company" || s.phase==="draft"?3.5:
        ["start","event","cover","action"].includes(s.phase)?7:1;
      return value + noise*scale;
    }
    let pick=null,best=-Infinity;
    options.forEach((option,i)=>{
      const priority=rank(option,i);
      if (priority>best) {pick=option;best=priority;}
    });
    return pick;
  }
  function suggest(s,seat) {
    ensureSeat(s,seat);
    const selection=choose(s,seat,menu(s,seat).list);
    return selection ? {id:selection.id} : null;
  }
  // Public, transient steps for the local spectator. The receiver is never
  // given an option object, a state reference, a hand or a face-down card.
  function advanceBots(state,observe) {
    if (state.enterprise) requireExpansion();
    if (state.infected) requireInfected();
    const s=clone(state);
    for (let count=0;count<2000;count++) {
      if (s.phase==="end") return s;
      const player=s.players.find(p=>p.bot && active(s,p.seat));
      if (!player) return s;
      const choices=menu(s,player.seat);
      const choice=choose(s,player.seat,choices.list);
      assert(choice,"电脑未找到合法操作");
      let step;
      if(typeof observe==='function'){
        step={seat:player.seat,kind:choice.kind,phase:s.phase,round:s.round,cycle:s.cycle};
        if(!["cover","draft","company"].includes(s.phase) && !s.queue[0]?.private){
          step.label=choice.label;
          step.prompt=choices.prompt;
          for(const key of ['target','from','route','via','cell','cells','style','card','order','cost','reward','payment','founder','side','tactic','scope'])
            if(choice[key]!=null)step[key]=clone(choice[key]);
          const collection=s.queue[0]?.type==="extraCollect"?s.queue[0].collection:s.collection;
          if(choice.kind==='confirm'&&collection){
            step.targets=collection.targets.slice();
            step.via=collection.routes.slice();
            step.cost=collection.cost;
          }
        }
      }
      execute(s,choice);
      if(step)observe(step,view(s,0));
    }
    throw new Error("电脑行动次数超出上限");
  }
  // A score preview uses only public resources and area totals. It cannot
  // advance the game, reveal hands or read the order of either deck.
  function standings(visible) {
    if (visible.infected) requireInfected();
    return results(visible,visible.areas);
  }
  // Modules receive only the rules operations they need. No closure or
  // executable option is ever stored in the serialized game state.
  const ctx=Object.freeze({
    D,addEffects,note,gain,shuffled,random,transfer,afford,describe,paymentOptions,
    available,canMark,mark,unmark,removeInfluence,replaceInfluence,places,itemAt,moveChoices,move,
    get Companies(){return Companies;},get Cards(){return Cards;},get Operators(){return Operators;},
    roleOf,styleOf,declared,takeSupply,buildMoves:(s,p,add,extra=true,rule={})=>buildMoves(s,p,add,extra,rule),
    mainMoves,mayDeploy,roleEffects,cover,beginCover,canSecurity,markSecurity,facilitiesOnEntry
  });
  return Object.freeze({create,view,act,suggest,advanceBots,standings});
});
