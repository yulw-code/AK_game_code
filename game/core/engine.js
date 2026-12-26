// Seat-scoped, deterministic, serializable board game. See API.md and NOTES.md.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory(require("./data.js"));
  else root.FrontierCore = factory(root.FrontierData);
})(globalThis, function (D) {
  "use strict";
  const ordinary = ["rock","ore","iron"];
  const goods = [...ordinary,"pure"];
  const sale = {rock:3,ore:3,iron:4,pure:15};
  const labels = {start:"选择起点", bonus:"后手补偿", prune:"更新供应", cover:"盖放角色",
    action:"玩家行动", collect:"采集资源", cleanup:"收尾", end:"终局计分"};
  const roleOf = id => D.roles.find(x=>x.id===id);
  const styleOf = id => D.styles.find(x=>x.id===id);
  const clone = x=>JSON.parse(JSON.stringify(x));
  const assert = (ok,msg)=>{ if (!ok) throw new Error(msg); };
  const sum = xs=>xs.reduce((a,b)=>a+b,0);
  const itemAt = (s,id)=>s.points.find(x=>x.id===id) || s.routes.find(x=>x.id===id);
  const places = s=>s.points.concat(s.routes);
  const normalGoods = ()=>({rock:0,ore:0,iron:0,pure:0});
  function describe(bundle) {
    return Object.keys(bundle).filter(k=>bundle[k]).map(k=>bundle[k]+" "+D.names[k]).join("、") || "免费";
  }
  function afford(p,bundle) {
    return Object.keys(bundle).every(k=>p[k]>=bundle[k]);
  }
  function transfer(p,bundle,sign=1) {
    for (const k of Object.keys(bundle)) {
      p[k] += bundle[k]*sign;
      assert(Number.isInteger(p[k]) && (k==="score" || p[k]>=0), "资源不足");
    }
  }
  function note(s,text) {
    s.log.push("第"+s.round+"回合 · "+text);
    if (s.log.length>120) s.log.splice(0,s.log.length-120);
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
          avatar:Number.isInteger(profile.avatar)?profile.avatar:i, color:Number.isInteger(profile.color)?profile.color:i,
          difficulty:["easy","normal","hard"].includes(profile.difficulty)?profile.difficulty:"normal",
          bot:!!profile.bot, cash:0, ...normalGoods(), score:0, city:null,
          hand:D.roles.map(r=>r.id), cover:null, discard:[], grid, styles:[], usedStyles:[],
          charges:{}, withdraw:0
        };
      })
    };
    s.deck = shuffled(s,D.facilities());
    s.supply = s.deck.splice(0,6);
    s.extensions = [1,2,3].map(D.extension);
    s.events = D.events(n);
    for (const list of Object.values(s.events)) shuffled(s,list);
    note(s,n+" 人桌 · "+s.players[0].name+" 先选起点，红区第 "+s.redFrom+" 回合开放。");
    return s;
  }

  // A route has its own identity and may connect more than two points.
  function available(s,seat) {
    let n = 29 - s.players[seat].styles.length;
    for (const obj of places(s)) for (const owner of obj.marks) if (owner===seat) --n;
    return n;
  }
  const open = (s,pt)=>pt.color!=="red" || s.round>=s.redFrom;
  function canMark(s,seat,x) {
    return x.marks.length < x.slots && (!!x.points ||
      (!!x.resource && (x.city===null || x.city===seat) && open(s,x)));
  }
  function mark(s,seat,x) {
    if (!canMark(s,seat,x) || available(s,seat)<=0) return false;
    x.marks.push(seat);
    return true;
  }
  function unmark(x,seat) {
    const i = x.marks.indexOf(seat);
    assert(i!==-1,"找不到这个影响力");
    x.marks.splice(i,1);
  }
  function control(s) {
    const data=Object.entries(s.awards).map(([id,points])=>({
      id, points, totals:Array(s.players.length).fill(0), winner:null
    }));
    for (const item of places(s)) {
      const area = data.find(a=>a.id===item.area);
      for (const seat of item.marks) area.totals[seat]++;
      if (Number.isInteger(item.city)) area.totals[item.city]+=2;
    }
    for (const a of data) {
      const top = Math.max(...a.totals);
      if (top && a.totals.indexOf(top)===a.totals.lastIndexOf(top)) a.winner = a.totals.indexOf(top);
    }
    return data;
  }
  function results(s, areas=control(s)) {
    const rows = s.players.map(p=>{
      const won = areas.filter(x=>x.winner===p.seat);
      const points = sum(won.map(x=>x.points));
      const resources = Math.floor(p.rock/9)+Math.floor(p.ore/8)+Math.floor(p.iron/6)+p.pure;
      return {seat:p.seat, score:p.score, control:points, resources, total:p.score+points+resources,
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
      if (r.marks.includes(seat)) continue;
      const owners = [...new Set(r.marks)];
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
        const weight = here.weight + 1 + (r.marks.includes(p.seat)?0:10000+(r.marks.length?100:0));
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
      (r.marks.includes(p.seat)?free:paid).push(node);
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
  const harvestable = (s,p)=>s.points.filter(x=>x.resource && (x.city===p.seat || x.marks.includes(p.seat)));
  function harvest(s,p,targets) {
    const routes=sharedPaths(s,p,targets);
    const gain=normalGoods();
    for (const id of targets) {
      const site = itemAt(s,id);
      gain[site.resource] += site.amount;
    }
    return {targets,routes,gain,...toll(s,p.seat,routes)};
  }
  function defaultHarvest(s,p) {
    const sites = harvestable(s,p);
    const all = harvest(s,p,sites.map(x=>x.id));
    if (all.cost<=p.cash) return all;
    const byValue = sites.filter(x=>x.city!==p.seat).sort((a,b)=>sale[b.resource]*b.amount-sale[a.resource]*a.amount);
    let choice=harvest(s,p,[p.city]);
    for (const x of byValue) {
      const more=harvest(s,p,choice.targets.concat(x.id));
      if (more.cost<=p.cash) choice=more;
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
      const colors=new Set(p.grid.filter(x=>x && x.color!=="wild").map(x=>x.color));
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
    if (s.deck.length) s.supply.splice(index,0,s.deck.shift());
    return card;
  }
  function addEffects(s,...effects) {
    s.queue.unshift(...effects.filter(Boolean));
  }
  function gain(s,p,bundle) {
    transfer(p,bundle);
    if (Object.values(bundle).some(Boolean)) note(s,p.name+" 获得 "+describe(bundle)+"。");
  }
  function revealEvent(s,site,after) {
    const card=s.events[site.color].pop();
    assert(card,"事件牌不足，请检查牌堆");
    site.resource=card.resource;
    site.amount=card.amount;
    addEffects(s,{type:"event",card,target:site.id,after});
    note(s,site.id+" 触发「"+card.name+"」，产出 "+site.amount+" "+D.names[site.resource]+"。");
  }
  function move(s,p,to,route,placeOnLane=false) {
    const origin=itemAt(s,p.city);
    const dest=itemAt(s,to);
    const r=route && itemAt(s,route);
    const targets = r ? [r,dest] : [dest];
    let removed=0;
    for (const x of targets) {
      const before=x.marks.length;
      x.marks=x.marks.filter(seat=>seat===p.seat);
      removed+=before-x.marks.length;
    }
    origin.city=null;
    dest.city=p.seat;
    p.city=to;
    note(s,p.name+" 的城市从 "+origin.id+" 移至 "+to+"，经过 "+route+(removed?"，清除 "+removed+" 个对方影响力":"")+"。");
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
    if (s.players.length===2) {
      s.phase="prune";s.actor=s.first;
    } else beginCover(s);
  }
  function beginCover(s) {
    s.phase="cover";s.actor=-1;
    for (const p of s.players) if (!p.hand.length) {
      p.hand=p.discard.splice(0);
      note(s,p.name+" 手牌已空，收回角色弃牌。");
    }
  }
  function beginAction(s) {
    s.phase="action";
    s.remaining=1;
    s.forbidCard=false;
    s.cardPlayed=false;
  }
  function endAction(s) {
    s.actor=nextSeat(s);
    if (s.actor===s.first) {
      if (s.cycle===2) {
        s.cycle=0;
        s.phase="collect";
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
      s.phase="cleanup";
      const order=Array.from({length:s.players.length},(_,i)=>(s.first+i)%s.players.length);
      for (const i of order) if (s.players[i].withdraw>0) s.queue.push({type:"withdraw",seat:i});
      s.queue.push({type:"finishRound"});
    }
  }
  function finishRound(s) {
    for (const p of s.players) {
      if (p.cover) {
        p.hand.push(p.cover,...p.discard.splice(0));
        p.cover=null;
        note(s,p.name+" 保留了盖牌，收回全部角色牌。");
      }
      p.usedStyles=[];
      p.withdraw=0;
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
    note(s,s.players[s.first].name+" 获得先手。");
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
        note(s,p.name+" 经 "+charge.route+" 付 "+owner.name+" "+charge.cash+" 金券。");
      }
    }
    addEffects(s,...bill.multi.map(x=>({type:"payOwner",route:x.id,owners:x.owners})),after);
  }
  function facilitiesOnEntry(s,p,facility,cell) {
    switch (facility.effect) {
      case "lead":
        s.nextFirst=p.seat;
        note(s,p.name+" 取得下回合先手优先权。");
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
      tin:{S:[{type:"prestige"},{type:"exchange"}], T:[{type:"recover"}]}
    };
    const queue=[];
    for (const letter of order) queue.push(...effects[card][letter]);
    queue.push({type:"discard",card});
    return queue;
  }
  function resolveAuto(s,e) {
    const p=s.players[s.actor];
    switch (e.type) {
      case "arrive":
        if (s.players.length===2 && p.seat===1) { s.phase="bonus";break; }
        if (p.seat===s.players.length-1) finishSetup(s);
        else s.actor++;
        break;
      case "exploreEvent": revealEvent(s,itemAt(s,e.target),{type:"explored",target:e.target}); break;
      case "explored":
        if (mark(s,p.seat,itemAt(s,e.target))) note(s,p.name+" 在 "+e.target+" 放置影响力。");
        break;
      case "moved":
        if (mark(s,p.seat,itemAt(s,e.origin))) note(s,p.name+" 在出发点 "+e.origin+" 放置影响力。");
        if (e.placeOnLane && mark(s,p.seat,itemAt(s,e.route))) note(s,p.name+" 在 "+e.route+" 获得额外影响力。");
        break;
      case "harvest":
        transfer(p,e.gain);
        note(s,p.name+" 采集 "+e.targets.length+" 处，支付 "+e.cost+" 金券，"+(e.targets.length?"获得 "+describe(e.gain):"未获得资源")+"。");
        finishCollection(s);
        break;
      case "finishRound": finishRound(s);break;
      case "debt": p.withdraw++; break;
      case "delivery": gain(s,p,{cash:12});break;
      case "prestige": gain(s,p,{score:1});break;
      case "recover": {
        const n=p.discard.length;
        p.hand.push(...p.discard.splice(0));
        note(s,p.name+" 收回了 "+n+" 张角色弃牌。");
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
        if (pt.city!==null || !open(s,pt) || (restricted && !pt.marks.includes(p.seat))) continue;
        choices.push({target:id,route:r.id,via:[r.id]});
      }
    }
    return choices;
  }
  function locationDescription(x) {
    const room="可再放 "+(x.slots-x.marks.length)+" 个影响力";
    return x.points?x.area+" 区航道 · "+x.points.join(" / ")+" · "+room:
      x.area+" 区 · "+x.amount+" "+D.names[x.resource]+" · "+room;
  }
  function collectHint(s,c) {
    return "已选 "+c.targets.length+" 个点，路费 "+c.cost+" 金券。"+
      (c.targets.length?"预计获得 "+describe(c.gain)+"。":"本次没有产出。")+
      (c.cost>s.players[s.actor].cash?"金券不足，取消部分地点后再结算。":"共用航道仅计一次。");
  }
  function buildMoves(s,p,add,extra=false) {
    if (!p.grid.includes(null)) return;
    for (const f of s.supply) {
      if (f.unique && p.grid.some(x=>x && x.name===f.name)) continue;
      const payments=[price(p,f)];
      if (f.price!=null) payments.push({cash:f.price});
      for (const payment of payments) if (afford(p,payment)) {
        add("build",f.name+" · "+describe(payment),f.points+" 分。"+f.detail,{card:f.id,payment},()=>{
          if (!extra) --s.remaining;
          transfer(p,payment,-1);
          const facility=takeSupply(s,f.id);
          note(s,p.name+" 支付 "+describe(payment)+" 购入「"+f.name+"」，补充供应。");
          addEffects(s,{type:"place",facility});
        });
      }
    }
  }
  function mainMoves(s,p,add) {
    const seat=p.seat;
    if (available(s,seat)>0) for (const x of places(s)) if (canMark(s,seat,x)) {
      add("deploy","部署到 "+x.id,locationDescription(x),{target:x.id},()=>{
        mark(s,seat,x);
        --s.remaining;
        note(s,p.name+" 在 "+x.id+" 部署 1 个影响力。");
      });
    }
    for (const from of places(s)) if (from.marks.includes(seat)) {
      if (!places(s).some(dest=>dest!==from && canMark(s,seat,dest))) continue;
      add("shift","从 "+from.id+" 调度","选择一个新位置，最多移动 2 次。",{target:from.id},()=>{
        --s.remaining;
        addEffects(s,{type:"shift",from:from.id,home:true,reason:"调度 · 第 1 次",remaining:2});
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
        note(s,p.name+" 探索 "+pt.id+"，路费 "+bill.cost+" 金券。");
        payRoutes(s,p,bill,{type:"exploreEvent",target:pt.id});
      });
    }
    if (p.ore>=3) for (const m of moveChoices(s,p)) {
      add("move","移至 "+m.target+" · "+m.route,
        "支付 3 源石，清除 "+m.route+" 和目标处的对手影响力，在出发点留下影响力。",m,()=>{
          --s.remaining;
          p.ore-=3;
          move(s,p,m.target,m.route);
        });
    }
    buildMoves(s,p,add);
    for (const key of p.styles) {
      const style=styleOf(key);
      if (!style.special || p.usedStyles.includes(key)) continue;
      if (style.level===2 && (!p.charges[key] || s.cardPlayed)) continue;
      const targets=moveChoices(s,p);
      if (key==="transit" && (p.ore<3 || !targets.length)) continue;
      if (key==="industry" && p.cash<6) continue;
      if (key==="drive" && (p.ore<1 || p.rock+p.iron<3 || !targets.length)) continue;
      if (key==="support" && !places(s).some(x=>x.marks.some(i=>i!==seat))) continue;
      if (key==="military" && (!available(s,seat) || !places(s).some(x=>canMark(s,seat,x)))) continue;
      add("special",style.name,style.detail,{style:key},()=>{
        --s.remaining;
        p.usedStyles.push(key);
        if (style.level===2) {s.forbidCard=true; --p.charges[key];}
        note(s,p.name+" 启动特殊行动「"+style.name+"」。");
        if (key==="support") addEffects(s,{type:"replace",cost:0,reason:style.name});
        if (key==="military") {
          const count=Math.min(3,s.players.filter(x=>x.styles.includes(key)).length);
          addEffects(s,...Array.from({length:count},(_,i)=>({type:"deploy",reason:"军工化区域 · 第 "+(i+1)+" 次"})));
        }
        if (key==="industry") {p.cash-=6; s.remaining+=2;}
        if (key==="transit") {
          p.ore-=3;
          addEffects(s,{type:"freeMove",reason:style.name+" · 第 1 次"},{type:"freeMove",reason:style.name+" · 第 2 次"});
        }
        if (key==="drive") addEffects(s,{type:"drive"});
      });
    }
  }

  function quickMoves(s,p,add) {
    if (p.cover && !s.forbidCard) {
      const role=roleOf(p.cover);
      const orders = {S:"策略",T:"计谋",ST:"策略 → 计谋",TS:"计谋 → 策略"};
      for (const order of Object.keys(orders)) {
        if (order.length>1 && s.first!==p.seat) continue;
        const text=Array.from(order,c=>c==="S"?role.strategy:role.tactic).join(" ");
        add("reveal",orders[order]+" · "+role.name,text,{card:role.id,order},()=>{
          s.cardPlayed=true;
          p.cover=null;
          note(s,p.name+" 翻开「"+role.name+"」· "+orders[order]+"。");
          addEffects(s,...roleEffects(role.id,order));
        });
      }
    }
    if (available(s,p.seat)>0) for (const style of D.styles) if (!p.styles.includes(style.id)) {
      for (const cells of stylePlacements(p,style)) {
        add("style",style.name+" · "+style.points+" 分","设施格 "+cells.map(i=>i+1).join("、")+"。"+style.detail,
          {style:style.id,cells},()=>{
            for (const index of cells) p.grid[index].used=true;
            p.styles.push(style.id);
            if (style.level===2) p.charges[style.id]=2;
            p.score+=style.points;
            note(s,p.name+" 宣告「"+style.name+"」，获得 "+style.points+" 分。");
            if (style.id==="relay") gain(s,p,{rock:1,ore:1,iron:1});
          });
      }
    }
  }

  function queueChoices(s,p,e,add,prompt) {
    const seat=p.seat;
    const select=(label,detail,data,fn)=>add("select",label,detail,data,fn);
    function skip(label="略过",detail="不发动这个可选效果。") {
      add("skip",label,detail,{},()=>{});
    }
    function deployments() {
      if (available(s,seat)<=0) return;
      for (const x of places(s)) if (canMark(s,seat,x)) {
        add("deploy","放置到 "+x.id,locationDescription(x),{target:x.id},()=>{
          mark(s,seat,x);
          note(s,p.name+" 在 "+x.id+" 放置 1 个影响力。");
        });
      }
    }
    const later=()=>e.remaining>1 ? {type:"shift",remaining:e.remaining-1,reason:"调度 · 第 2 次",optional:true} : null;
    switch (e.type) {
      case "construct":
        prompt(e.reason,"可再购买一张设施并安放，照常付费，不消耗主要行动次数。");
        buildMoves(s,p,add,true);
        skip("放弃追加建设");
        break;
      case "event": {
        const card=e.card;
        prompt(e.target+" · "+card.name,
          "这里每次采集产出 "+card.amount+" "+D.names[card.resource]+"。选择一项即时奖励。","event");
        for (const reward of card.rewards) {
          add("event","获得 "+describe(reward),"立即结算「"+card.name+"」的奖励。",{target:e.target,reward},()=>{
            gain(s,p,reward);
            addEffects(s,e.after);
          });
        }
        break;
      }
      case "place": {
        prompt("安放「"+e.facility.name+"」","选一个城市空格。"+e.facility.detail,"place");
        p.grid.forEach((old,i)=>{
          if (old) return;
          add("place",cellLabel(i),e.facility.name+" · "+e.facility.points+" 分",{cell:i,card:e.facility.id},()=>{
            p.grid[i]=e.facility;
            p.score+=e.facility.points;
            note(s,p.name+" 在 "+cellLabel(i)+" 建设「"+e.facility.name+"」，计 "+e.facility.points+" 分。");
            facilitiesOnEntry(s,p,e.facility,i);
          });
        });
        break;
      }
      case "payOwner": {
        prompt("选择路费收款人","航道 "+e.route+" 有多名对手的影响力，选择其中一名收取 2 金券。");
        for (const owner of e.owners) select("支付给 "+s.players[owner].name,"2 金券 · "+e.route,{owner},()=>{
          s.players[owner].cash+=2;
          note(s,p.name+" 经 "+e.route+" 付 "+s.players[owner].name+" 2 金券。");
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
              unmark(from,seat); mark(s,seat,x);
              note(s,p.name+" 从 "+e.from+" 调度至 "+x.id+"。");
              addEffects(s,later());
            });
          }
          add("back",e.home?"取消调度":"重选来源","本次移动尚未提交。",{},()=>{
            if (e.home) s.remaining++;
            else addEffects(s,{...e,from:null});
          });
        } else {
          for (const x of places(s)) if (x.marks.includes(seat) && places(s).some(d=>d!==x && canMark(s,seat,d))) {
            add("shift","从 "+x.id+" 调度","选择一个新位置。",{target:x.id},()=>addEffects(s,{...e,from:x.id}));
          }
          if (e.optional) skip("结束调度","保留当前的影响力分布。");
        }
        break;
      }
      case "withdraw": {
        prompt("安保协议 · 收尾","移除自己在资源点或航道上的 1 个影响力。");
        for (const x of places(s)) if (x.marks.includes(seat)) {
          select("撤回 "+x.id,"移除 1 个自己的影响力。",{target:x.id},()=>{
            unmark(x,seat);p.withdraw--;
            note(s,p.name+" 从 "+x.id+" 撤回 1 个影响力。");
          });
        }
        break;
      }
      case "mercenary":
      case "replace":
      case "remove": {
        const replace=e.type!=="remove";
        const cost=e.cost;
        const mercenary=e.type==="mercenary";
        if (mercenary) deployments();
        const prefix=mercenary?"放置 1 个影响力，或":cost?"支付 "+cost+" 金券，":"";
        prompt(e.reason,prefix+(replace?"替换对手的一个影响力。对手城市下只能移除。":"移除 1 个影响力，再移动自己的影响力两次。"));
        if (p.cash>=cost) for (const x of places(s)) {
          for (const owner of new Set(x.marks)) {
            if (replace && owner===seat) continue;
            const replaceHere = replace && (x.city==null || x.city===seat) && available(s,seat)>0;
            const verb=replaceHere?"替换":"移除";
            select(verb+" "+x.id+" · "+s.players[owner].name,
              (cost?"支付 "+cost+" 金券。":"")+(replace && !replaceHere?"此处只能移除。":"处理 1 个影响力。"),
              {target:x.id,owner},()=>{
                p.cash-=cost;
                unmark(x,owner);
                if (replaceHere) mark(s,seat,x);
                note(s,p.name+" "+verb+"了 "+s.players[owner].name+" 在 "+x.id+" 的影响力。");
                if (!replace) addEffects(s,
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
        for (let rock=0;rock<=3;rock++) {
          const payment={ore:1,rock,iron:3-rock};
          if (afford(p,payment)) select("支付 "+describe(payment),"再移动一次城市。",{payment},()=>{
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
        if (!restricted || p.ore>=3) for (const m of moveChoices(s,p,restricted)) {
          select("移至 "+m.target+" · "+m.route,restricted?"支付 3 源石。":"免移动费用。",m,()=>{
            if (restricted) p.ore-=3;
            move(s,p,m.target,m.route,!!e.placeOnLane);
          });
        }
        if (restricted) skip("不移动城市");
        break;
      }
      case "rotate": {
        prompt("特别递送","已收到 12 金券。选一张供应牌移至牌堆底，立即翻开新牌。");
        for (const f of s.supply) select("移走 "+f.name,f.detail,{card:f.id},()=>{
          takeSupply(s,f.id,true); note(s,p.name+" 将「"+f.name+"」移至牌堆底。");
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
              note(s,p.name+" 出售 "+n+" "+D.names[k]+"，获得 "+cash+" 金券。");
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
            p.score++;note(s,p.name+" 征收"+D.names[k]+"。所有人出售全部"+D.names[k]+"，发动者得 1 分。");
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
          select(f.name+" · "+cellLabel(i),f.detail,{cell:i,card:f.id},()=>facilitiesOnEntry(s,p,f,i));
        });
        break;
      }
      default: throw new Error("无法识别的待结算效果");
    }
  }
  function active(s,seat) {
    return s.phase!=="end" && (s.phase==="cover"?!s.players[seat].cover:s.actor===seat);
  }
  function menu(s,seat) {
    const p=s.players[seat];
    const e=s.queue[0];
    const list=[];
    let prompt=labels[s.phase],hint="",step=s.phase;
    const title=(a,b,c="effect")=>{prompt=a;hint=b;step=c;};
    const add=(kind,label,detail,data,run)=>{
      // Covering is simultaneous. A different player's choice must not invalidate my option ids.
      const token = s.phase==="cover"?"c"+s.round:"a"+s.serial;
      const id=token+"."+seat+"."+list.length;
      list.push({id,kind,label,detail,...data,run});
    };
    if (s.phase==="end") {
      hint="八回合结束。拓荒分、区块控制和剩余资源共同决定胜负。";
    } else if (!active(s,seat)) {
      if (s.phase==="cover") {
        prompt="已盖放 · 等待其他玩家";
        hint="其他玩家看不到你的盖牌。";
      } else {
        prompt="等待 "+s.players[s.actor].name;
        hint=labels[s.phase]+" · 等待对方完成操作。";
      }
    } else if (e) {
      queueChoices(s,p,e,add,title);
    } else if (s.phase==="start") {
      hint="选择一个绿色资源点停靠城市，翻开事件并选取奖励。"+
        (s.players.length===2?"双人局不能选 B-01。":"选择 B-01 还会获得每种普通资源各 2 个。");
      for (const site of s.points) {
        if (site.color!=="green" || site.resource || (site.id==="B-01" && s.players.length===2)) continue;
        add("start",site.id,site.id==="B-01"?"源岩、源石、异铁各额外获得 2 个。":site.area+" 区 · 翻开绿色事件。",
          {target:site.id},()=>{
            site.city=p.seat;p.city=site.id;
            note(s,p.name+" 从 "+site.id+" 出发。");
            if (site.id==="B-01") gain(s,p,{rock:2,ore:2,iron:2});
            revealEvent(s,site,{type:"arrive"});
          });
      }
    } else if (s.phase==="bonus") {
      hint="双人局后手可立即放置 1 个影响力，之后领取 18 金券和 3 分。";
      for (const x of places(s)) if (canMark(s,seat,x)) {
        add("deploy","部署到 "+x.id,locationDescription(x),{target:x.id},()=>{
          mark(s,seat,x);note(s,p.name+" 在 "+x.id+" 完成后手部署。");finishSetup(s);
        });
      }
      add("skip","放弃部署","保留影响力，领取资金与后手分数。",{},()=>finishSetup(s));
    } else if (s.phase==="prune") {
      hint="双人局盖放前，双方按顺序各移除一张供应区设施，再立即补充供应。";
      for (const f of s.supply) add("prune","移除 "+f.name,f.points+" 分 · "+f.detail,{card:f.id},()=>{
        takeSupply(s,f.id);
        note(s,p.name+" 移除供应牌「"+f.name+"」。");
        s.actor=nextSeat(s);
        if (s.actor===s.first) beginCover(s);
      });
    } else if (s.phase==="cover") {
      hint=(seat===s.first?"你是先手，能选择两项效果和发动顺序。":"你可选择发动一项效果。")+"本回合不翻牌，收尾时将收回全部角色弃牌。";
      for (const id of p.hand) {
        const role=roleOf(id);
        add("cover",role.name,"策略 · "+role.strategy+" 计谋 · "+role.tactic,{card:id},()=>{
          p.hand.splice(p.hand.indexOf(id),1);
          p.cover=id;
          note(s,p.name+" 已盖放。");
          if (s.players.every(x=>x.cover)) {
            s.actor=s.first;s.cycle=1;beginAction(s);
          }
        });
      }
    } else if (s.phase==="action") {
      prompt = s.remaining ? "选择主要行动" : "主要行动已完成";
      if (s.remaining) mainMoves(s,p,add);
      const hasMain=list.length>0;
      quickMoves(s,p,add);
      const hasQuick=list.some(opt=>opt.kind==="reveal" || opt.kind==="style");
      hint="第 "+s.cycle+" 轮 · ";
      if (hasMain) hint+=s.remaining+" 次主要行动。"+(hasQuick?"前后均可执行快速行动。":"请在地图上或设施区选择行动。");
      else if (hasQuick) hint+="可执行快速行动，也可直接结束本轮。";
      else hint+="没有剩余行动。";
      if (!hasMain) add("end","结束本轮",s.cycle===2 && p.cover?
        "本回合不使用角色牌，收尾时收回盖牌和弃牌。":"将行动交给下一位玩家。",{},()=>endAction(s));
    } else if (s.phase==="collect") {
      const c=s.collection;
      prompt="选择采集地点";hint=collectHint(s,c);
      for (const x of harvestable(s,p)) {
        const selected=c.targets.includes(x.id);
        add("collect",(selected?"取消 ":"采集 ")+x.id,x.amount+" "+D.names[x.resource],{target:x.id,selected},()=>{
          const targets=selected ? c.targets.filter(key=>key!==x.id) : c.targets.concat(x.id);
          s.collection=harvest(s,p,targets);
        });
      }
      if (p.cash>=c.cost) add("confirm",c.targets.length?"确认采集":"不采集",hint,{},()=>{
        payRoutes(s,p,c,{type:"harvest",gain:c.gain,cost:c.cost,targets:c.targets});
      });
    }
    return {prompt,hint,step,list};
  }

  // Collapse only mechanical work and steps with no available choice.
  function settle(s) {
    for (let count=0; count<100; count++) {
      if (s.phase==="end") return;
      const e=s.queue.shift();
      if (e) {
        if (e.type==="withdraw") s.actor=e.seat;
        if (resolveAuto(s,e)) continue;
        s.queue.unshift(e);
        const {list,prompt}=menu(s,s.actor);
        if (!list.length || (list.length===1 && (list[0].kind==="skip" ||
          (list[0].kind==="confirm" && e.type==="sell")))) {
          s.queue.shift();
          note(s,(e.reason||prompt)+" 没有可用目标。");
          continue;
        }
        return;
      }
      if (s.phase==="prune" && !s.supply.length) { beginCover(s);continue; }
      if (s.phase==="action" && !s.remaining && !s.players[s.actor].cover) {
        const options=menu(s,s.actor).list;
        if (options.length===1 && options[0].kind==="end") {endAction(s);continue;}
      }
      return;
    }
    throw new Error("连续结算次数超出上限");
  }

  function execute(s,option) {
    if (s.queue.length) s.queue.shift();
    option.run();
    s.serial++;
    settle(s);
  }
  function ensureSeat(s,seat) {
    assert(Number.isInteger(seat) && seat>=0 && seat<s.players.length,"无效席位");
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
    const event=e && e.type==="event" ? {
      ...D.eventMeta(e.card),
      name:e.card.name, target:e.target, color:e.card.color, resource:e.card.resource, amount:e.card.amount,
      detail:"「"+e.card.name+"」使 "+e.target+" 每次产出 "+e.card.amount+" "+D.names[e.card.resource]+"。"
    } : null;
    return clone({
      seat, round:s.round, rounds:s.rounds, actor:s.actor, first:s.first, cycle:s.cycle,
      redFrom:s.redFrom, phase:s.phase, phaseLabel:labels[s.phase], step,prompt,hint,
      options:list.map(({run,...data})=>data),
      players:s.players.map(x=>({
        seat:x.seat,name:x.name,avatar:x.avatar,color:x.color,bot:x.bot,difficulty:x.difficulty,
        ...Object.fromEntries([...goods,"score","cash"].map(k=>[k,x[k]])),
        city:x.city,markers:available(s,x.seat),handCount:x.hand.length,
        covered:!!x.cover,discard:x.discard,grid:x.grid,styles:x.styles,
        usedStyles:x.usedStyles,charges:x.charges
      })),
      hand:p.hand,cover:p.cover,roles:D.roles,
      points:s.points.map(x=>({...x,open:open(s,x)})),routes:s.routes,areas:control(s),
      supply:s.supply,deckCount:s.deck.length,building:e && e.type==="place"?e.facility:null,
      styles:D.styles,event,collection:seat===s.actor && !e ? s.collection : null,
      remaining:s.phase==="action" ? s.remaining : 0,log:s.log,results:s.results
    });
  }

  // Heuristics use only the board, public holdings and this seat's own hand.
  // No future cards or hidden orders enter the evaluation.
  function choose(s,seat,options) {
    if (!options.length) return null;
    if (options.length===1) return options[0];
    const p=s.players[seat], hard=p.difficulty==="hard", easy=p.difficulty==="easy";
    const e=s.queue[0];
    const late=s.round>=7, last=s.round===8;
    const areas=control(s);
    const area = id=>areas.find(a=>a.id===id);
    const neighbors = x=>s.routes.filter(r=>r.points.includes(x.id));
    const occupied=places(s).filter(x=>x.marks.includes(seat));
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
      // Save late turns for control. In a duel both players can build quite
      // freely, so secure productive districts sooner.
      const earlyWeight = s.players.length===2 ? .61 : .33;
      const weight=hard ? (last ? 2 : late ? 1.05 : earlyWeight) : (late ? 1.6 : .4);
      let value=weight*priority(a)*a.points;
      if (x.points) {
        const touches=x.points.filter(id=>id===p.city || itemAt(s,id).marks.includes(seat)).length;
        value+=x.marks.includes(seat) ? 0 : touches*(last?.5:1.5)+x.points.length*.3;
      } else if (x.resource && x.city!==seat && !x.marks.includes(seat)) {
        value+=x.resource==="pure"?(hard&&!last?10:6):x.amount*1.6;
      }
      return value;
    }
    function rewardValue(g) {
      if (!g) return 0;
      let val=(g.score||0)*3.8+(g.pure||0)*3.8+(g.cash||0)*(p.cash<5?.48:.24);
      for (const k of ordinary) {
        if (!g[k]) continue;
        val+=g[k]*(p[k]===0?1.25:.8);
        if (hard && s.supply.some(f=>!afford(p,price(p,f)) && afford({...p,[k]:p[k]+g[k]},price(p,f)))) val+=1.2;
      }
      return val;
    }
    function moved(m) {
      const x=itemAt(s,m.target), origin=itemAt(s,p.city);
      const lane=itemAt(s,m.route);
      const hit=[...x.marks,...lane.marks].filter(k=>k!==seat).length;
      let val=hit*2.8+(!x.resource?3:0)+(x.resource==="pure"?2:0);
      if (hard) {
        if (x.resource==="pure" && !x.marks.includes(seat)) val+=5;
        if (!x.resource && x.color==="red") val+=2;
        if (origin.resource==="pure" && !origin.marks.includes(seat) && origin.marks.length>=origin.slots) val-=5;
      }
      if (x.area!==origin.area) {
        const a=area(x.area);
        val+=priority(a,2)*a.points*(hard?(last?1.5:late?1:.48):.55);
        if (area(origin.area).winner===seat) val-=late?2:1;
      }
      return val;
    }
    function roleValue(role) {
      switch (role) {
        case "tin":return 3+p.discard.length*2.6+(p.cash>=12?2:0);
        case "texas":return p.cash<8?10:5;
        case "cannot":return sum(ordinary.map(k=>p[k]))>9 || last?8:3;
        case "liskarm":return late?8:5;
        case "elysium":return ordinary.some(k=>p[k]===0)?6:3;
        default:return 1;
      }
    }
    function orderValue(o) {
      const name=o.card;
      if (name==="cannot" && hard && !o.order.includes("T")) return 1;
      if (name==="tin") {
        if (!p.discard.length) return o.order==="S"?9:-2;
        return o.order==="TS"?12:o.order==="T"?10:o.order==="ST"?8:5;
      }
      if (name==="texas" && o.order.includes("T") && !places(s).some(x=>x.marks.some(i=>i!==seat))) return -2;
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
      for (const f of D.styles) if (!p.styles.includes(f.id)) {
        if (stylePlacements({grid:cells},f).some(c=>c.includes(o.cell))) val+=f.points*3;
      }
      const neighbors=cells.filter((x,i)=>x && i!==o.cell &&
        Math.abs(Math.floor(i/3)-Math.floor(o.cell/3))+Math.abs(i%3-o.cell%3)===1);
      return val+neighbors.length+(o.cell%3===1?.5:0);
    }
    function rank(o,index) {
      let value=0;
      switch (o.kind) {
        case "start": value=(o.target==="B-01"?6:0)+neighbors(itemAt(s,o.target)).length;break;
        case "cover": value=roleValue(o.card);break;
        case "event": value=rewardValue(o.reward);break;
        case "prune": {
          const f=s.supply.find(x=>x.id===o.card);
          value=(f.points*-1)+(afford(p,price(p,f))?-1:2)+(f.price||0)/20;
          break;
        }
        case "deploy": value=1+spot(itemAt(s,o.target));break;
        case "shift": {
          const x=itemAt(s,o.target);
          if (o.from) value=1+spot(x);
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
          const f=s.supply.find(x=>x.id===o.card);
          const occupied=p.grid.filter(x=>x).length;
          value=2+f.points*2.15+(f.effect==="radio"?2:0)+(occupied<3?1.5:0);
          if (f.effect==="mercenary") value+=2.8;
          if (f.effect==="escort") value+=4;
          if (f.effect==="construct" && occupied<11 && p.cash>=16) value+=4;
          value+=f.effect==="mine" && !late?2:0;
          value+=f.gain?rewardValue(f.gain)*.55:0;
          if (f.color==="yellow" && !p.styles.includes("relay")) value+=2.1;
          if (hard) value+=(s.players.length===2 ? .3 : 1)+(f.color==="red" && !p.styles.includes("military") ? 1 : 0);
          if ((o.payment.cash||0)>0) value-=o.payment.cash*.09;
          if (o.payment.pure) value-=2*o.payment.pure;
          break;
        }
        case "place": value=placeValue(o);break;
        case "style": value=18+styleOf(o.style).points*2;break;
        case "special": {
          const military=Math.min(3,s.players.filter(x=>x.styles.includes("military")).length);
          value={industry:14,support:hard?7:6,military:hard?military*1.6+3.4:6,drive:4,transit:5}[o.style]||1;
          break;
        }
        case "reveal": {
          const power=orderValue(o);
          value=power<0 ? -2 : power+3;
          if (p.discard.length>=3 && p.cover!=="tin" && !last && s.first!==seat &&
              (!hard || !p.hand.includes("tin"))) value=-2;
          if (p.cover==="tin" && p.discard.length===0 && s.round<5) value=-2;
          break;
        }
        case "select": {
          value=1+rewardValue(o.reward);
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
          if (["replace","remove","mercenary"].includes(e.type)) value=o.owner===seat?-5:spot(itemAt(s,o.target))+2;
          if (e.type==="navigate" || e.type==="freeMove") value=moved(o);
          if (e.type==="rotate") value=-s.supply.find(x=>x.id===o.card).points;
          if (e.type==="payOwner") value=-s.players[o.owner].score;
          break;
        }
        case "confirm": value=s.phase==="collect"?100:0;break;
        case "collect": value=o.selected?1:-100;break;
        case "skip": value=e && e.type==="shift"?-.5:0;break;
        case "end": value=0;break;
        case "back": return -Infinity;
      }
      // Reproducible public-state jitter avoids peeking at the shuffle seed.
      const jitter = Math.imul((s.serial+1)*173+(index+3)*577+seat*29, 0x9E3779B1)>>>0;
      const noise = ((jitter ^ jitter>>>16)>>>0)/4294967296;
      const scale=easy && ["start","event","cover","action"].includes(s.phase)?7:hard?.12:1;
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
        if(choice.kind!=='cover'){
          step.label=choice.label;
          step.prompt=choices.prompt;
          for(const key of ['target','from','route','via','cell','cells','style','card','order','cost','reward','payment'])
            if(choice[key]!=null)step[key]=clone(choice[key]);
          if(choice.kind==='confirm'&&s.phase==='collect'&&s.collection){
            step.targets=s.collection.targets.slice();
            step.via=s.collection.routes.slice();
            step.cost=s.collection.cost;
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
  const standings=visible=>results(visible,visible.areas);
  return Object.freeze({create,view,act,suggest,advanceBots,standings});
});
