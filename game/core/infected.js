// Local Oripathy Dilemma demo. All queued operations are serializable. See INFECTED.md.
(function(root,factory){
  "use strict";
  if(typeof module==="object" && module.exports) module.exports=factory();
  else root.FrontierInfected=factory();
})(globalThis,function(){
  "use strict";
  const founders=[
    ["agnes","艾格尼丝·史密斯",3,"用指令调度部队，战术也可作为特殊行动换取金券。"],
    ["paul","保罗·蒂尔曼",4,"用 4 枚帮派标记争夺资源，帮派撤出时在城市补充普通影响力。"],
    ["tiago","蒂亚戈·H·罗德里格斯",2,"在收尾投资基金，掷骰选择奖励，用声望换取分数。"],
    ["martin","马丁·费舍尔",4,"掌握 9 张城市化区域图纸，可移除影响力，用更高分的设施覆盖旧设施。"],
    ["pioneer","拓荒企业家",1,"开局存有 2 枚标记。收纳撤离的影响力，每 3 枚可换部署或至纯源石。"]
  ].map(([id,name,difficulty,detail])=>({id,name,difficulty,detail,trial:["tiago","martin"].includes(id)}));
  const cards={
    agnes:[
      ["集中驻扎","获得 2 指令，此后每次盖牌前再得 1 指令。战术可放置 1 个影响力并获得 5 金券。","battle"],
      ["分遣部署","获得 2 指令，此后每次盖牌前再得 1 指令。战术可放置 2 个影响力，收尾撤回 1 个。","battle"],
      ["后勤保障","失去 1 分并进行干员特派。此后每获得 1 指令需付 2 金券，自己的影响力被移除或替换可得 1 指令。战术可放置或移除 1 个影响力，再选 1 个普通资源。","battle"],
      ["合作战略","失去 1 分并进行干员特派。可按每个 2 金券购买至多 4 指令，任选一家企业连升两级。此后指令均需付费。战术可付 2 源石移除 1 个影响力，再放置 1 个。","battle"],
      ["战术巡航","获得 2 指令。此后每次移动城市后获得 2 源石并移动 1 个影响力。终局场上影响力独占最多得 2 分，否则失去 1 分。"],
      ["特勤小组","终局场上影响力独占最多得 2 分，否则失去 1 分。战术可移动或移除影响力并获得 1 指令。收尾可用 1 指令执行未用战术。","battle"],
      ["权威支持","获得 1 分。终局影响力并列第一的区块归你控制，该区块减 2 分。你每控制一区另得 1 分。"],
      ["源石之力","获得 4 至纯源石。终局城市额外算 2 影响力。特殊行动可付 1 至纯源石连续免费移动城市两次，该轮禁用角色。","special"]
    ],
    paul:[
      ["宣扬平等","帮派被移除或替换时，在城市补 1 个普通影响力。快速行动可先移动 1 个影响力，移除 1 个自己的影响力，再移动 1 个。","quick"],
      ["广纳人才","帮派被移除或替换时，在城市补 1 个普通影响力。快速行动可付 4 金券替换自己的影响力，再移动 1 个。","quick"],
      ["建设据点","立即放置 1 个普通影响力。此后一般放置和替换只能用帮派。快速行动可付 2 个普通资源放置影响力，收尾可移除资源点的帮派共享产出。","quick"],
      ["隐蔽运输","立即放置 1 个普通影响力。此后一般放置和替换只能用帮派。有帮派的资源点免采集路费，收尾可移除资源点的帮派共享产出。"],
      ["强大领袖","失去 2 分并获得 1 至纯源石和 15 金券。终局有帮派的区块多算 1 影响力。快速行动可撤回城市下的 2 个影响力，收获所有帮派资源点。","quick"],
      ["民心所向","失去 2 分，获得 1 至纯源石和 15 金券，进行干员特派。帮派与普通影响力共处的资源点禁止城市移入。快速行动可撤回城市下的 2 个影响力，收获所有帮派资源点。","quick"],
      ["兑现繁荣","终局按每 6 源岩、4 异铁、25 金券各计 1 分，三人局改为 7、5、30。至纯源石照常计分，源石不计。"],
      ["建立秩序","终局每个有帮派的区块使你得 1 分，控制该区块的玩家也多得 1 分。"]
    ],
    tiago:[
      ["降本增效","获得源岩、源石、异铁各 1。基金投资少付 2 金券。收尾可反复支付 3 声望换 1 分。"],
      ["巨额贷款","失去 1 分，获得 42 金券。收尾可反复支付 3 声望换 1 分。"],
      ["感染者协作","每次投资额外付 4 金券并多得 2 声望。可付 2 声望再执行一枚不同点数骰子的效果。"],
      ["企业赞助商","投资时可选骰面上下浮动 1 点的效果。投资额外付 1 个普通资源并多得 1 声望。"],
      ["声名在外","失去 1 分，兑换每分少付 1 声望。投资额外付 1 个普通资源。"],
      ["公益事业","失去 1 分，投资改为掷 3 枚骰子，额外付 4 金券并多得 1 声望。"],
      ["我愿必达","快速行动可将 3 声望移出游戏，照常支付投资费用，直接指定 0 至 7 的任一效果。","quick"],
      ["孤注一掷","快速行动可付 2 声望，额外进行一次基金投资，仍需照常支付。","quick"]
    ],
    martin:[
      ["拓荒热潮","特殊行动可探索或放置 2 个影响力，再用图纸和供应区同色非多彩设施交换。","special"],
      ["改进锅炉","特殊行动可支付 1 源石免费移动城市，再将图纸中一张同色设施放到一张非多彩供应牌下。","special"],
      ["复合设施","建设核心指挥塔。终局每个设施堆叠格获得 1 分和 1 异铁。",null,true],
      ["拥挤城区","建设核心指挥塔，再从剩余的延伸枢纽中选择一张建设。终局选择一格，其中每个设施得 2 分。",null,true],
      ["技术研发","放置 1 影响力并获得 10 金券。对手建设时可用 1 金券替代 1 普通资源。快速行动可用同色图纸覆盖非多彩供应牌，再将一张供应牌移至牌堆底。","quick"],
      ["另辟蹊径","获得 10 金券。对手建设时可用 1 金券替代 1 普通资源。特殊行动可付 2 金券，从建设图纸选择一张照常付费建设。","special"],
      ["紧急动员","快速行动可将城市里一个可见设施放回盒子，放置 1 个影响力并获得合计 2 个普通资源。","quick"],
      ["源石工业","快速行动可支付 1 至纯源石，执行一次建设，放置 1 个影响力。","quick"]
    ],
    pioneer:[
      ["收购矿区","立即获得 1 至纯源石。"],
      ["前期勘查","立即放置 1 个影响力。"],
      ["探查禁区","获得 1 至纯源石。选择一家企业，所有玩家各提升一级。"],
      ["联邦拨款","获得 18 金券。选择一家企业，所有玩家各提升一级。"],
      ["规范化开采","失去 2 分并进行干员特派。移除自己的 1 个影响力，获得 2 至纯源石。"],
      ["规划安置点","失去 2 分并进行干员特派。放置 2 个影响力。"],
      ["源石大亨","获得 1 至纯源石。终局每拥有 4 至纯源石，额外获得 1 分。"],
      ["称霸荒原","放置 2 个影响力。终局每控制 1 个区块，额外获得 2 分。"]
    ]
  };
  const find=(p,round)=>p.decisions?.find(d=>d.round===round);
  const has=(p,round,side)=>!!find(p,round) && (!side || find(p,round).side===side);
  const idOf=d=>String(d.round)+d.side;
  const count=(x,seat)=>x.marks.filter(i=>i===seat).length;
  const all=(s)=>s.points.concat(s.routes);
  const gangs=s=>all(s).reduce((n,x)=>n+(x.gang||0),0);
  const mine=(s,p)=>all(s).filter(x=>x.marks.includes(p.seat));
  const dieLabels=["触发一项企业特效","移除 1 个影响力","获得 15 金券","选择一家企业提升一级","出售资源","获得 2 源岩、2 源石、1 异铁","放置后移动 1 个影响力","选择一家企业连升两级"];
  const materials=["rock","ore","iron"];
  const mixed=n=>{
    const result=[];
    for(let rock=0;rock<=n;rock++) for(let ore=0;ore<=n-rock;ore++){
      const cost={}; if(rock) cost.rock=rock; if(ore) cost.ore=ore;
      if(n-rock-ore) cost.iron=n-rock-ore;
      result.push(cost);
    }
    return result;
  };
  const log=(s,p,text,ctx)=>ctx.note(s,p.name+" "+text+"。",p.seat);
  const effect=(type,reason,fields={})=>({type,reason,...fields});
  const dispatch=()=>({type:"companyDispatch",private:true,level:1});
  function setup(s,ctx) {
    s.phase="founder";
    s.actor=s.players.length-1;
    for(const p of s.players){
      p.founder=null;p.decisions=[];
      p.founderState={used:[],licenses:0,commands:0,renown:0,bank:0,lost:0};
    }
    for(const x of ctx.places(s)) x.security=0;
  }
  function founderMoves(s,p,add,prompt,ctx){
    prompt("选择企业家","从末位起逆序选择。每位企业家全桌仅一名，选定后公开。","founder");
    const order=p.difficulty==="easy"?["pioneer","tiago","agnes","paul","martin"]:["agnes","martin","pioneer","tiago","paul"];
    for(const f of founders) if(!s.players.some(q=>q.founder===f.id)){
      add("founder",f.name,f.detail,{founder:f.id,name:f.name,difficulty:f.difficulty,trial:f.trial,
        _ai:6+((s.round+3*p.seat+s.supply.reduce((n,x)=>n+x.points,0)+order.indexOf(f.id))%5)*.4},()=>{
        p.founder=f.id;
        if(f.id==="pioneer") p.founderState.bank=2;
        if(f.id==="martin"){
          p.blueprints=ctx.Cards.martinFacilities();
          p.underBuilt=[];
        }
        log(s,p,"选择企业家「"+f.name+"」",ctx);
        if(s.actor) --s.actor;
        else {s.phase="company";s.actor=s.first;}
      });
    }
  }
  function decision(p,round,side){
    const [name,detail,scope,trial]=cards[p.founder][round-1+(side==="B"?1:0)];
    return {round,side,name,detail,trial:!!trial,...(scope?{scope}:{})};
  }
  function view(s,p){
    const f=p.founderState;
    const summary={
      agnes:"指令 "+f.commands+" · 快速战术消耗 2 指令，特殊战术获得 10 金券",
      paul:"可用帮派 "+(4-gangs(s))+" / 4"+(has(p,3)?" · 仅能放置帮派":""),
      tiago:"声望 "+f.renown+" · 每次投资 "+investment(p).cash+" 金券"+(investment(p).goods?"和 "+investment(p).goods+" 个普通资源":""),
      martin:"图纸 "+(p.blueprints?.length||0)+" 张 · 覆盖设施 "+(p.underBuilt?.length||0)+" 张",
      pioneer:"储备 "+f.bank+" 枚 · 每 3 枚可在收尾换部署或至纯源石"
    }[p.founder]||"尚未选择企业家";
    const actions=p.decisions.filter(d=>d.scope).map(d=>({id:idOf(d),name:d.name,detail:d.detail,scope:d.scope,used:f.used.includes(idOf(d))}));
    return {founder:p.founder,decisions:p.decisions,founderState:{summary,actions,commands:f.commands,renown:f.renown,bank:f.bank},
      ...(p.underBuilt?{underBuilt:p.underBuilt,blueprints:p.blueprints}:{})};
  }
  function reserved(s,p) {
    const f=p.founderState;
    if(!f) return 0;
    return f.licenses+f.commands+f.renown+f.bank+f.lost-(p.founder==="paul"?gangs(s):0);
  }
  function control(s,areas){
    const agnes=s.players.find(p=>p.founder==="agnes");
    const paul=s.players.find(p=>p.founder==="paul");
    const board=all(s);
    for(const area of areas){
      const group=board.filter(x=>x.area===area.id);
      const contract=Math.floor(group.reduce((n,x)=>n+(x.security||0),0)/2);
      if(contract) for(const p of s.players) if(p.contract) area.totals[p.seat]+=contract;
      if(agnes && has(agnes,7,"B") && group.some(x=>x.city===agnes.seat)) area.totals[agnes.seat]+=2;
      if(paul && group.some(x=>x.gang)){
        if(has(paul,5,"A")) area.totals[paul.seat]++;
        if(has(paul,7,"B")) area.points++;
      }
    }
  }
  function tie(s,a,top) {
    const p=s.players.find(q=>q.founder==="agnes");
    if(p && has(p,7,"A") && a.totals[p.seat]===top){a.winner=p.seat;a.points-=2;}
  }
  function resources(s,p,base){
    if(p.founder==="paul" && has(p,7,"A")){
      const three=s.players.length===3;
      return Math.floor(p.rock/(three?7:6))+Math.floor(p.iron/(three?5:4))+Math.floor(p.cash/(three?30:25))+p.pure;
    }
    if(p.founder==="martin" && has(p,3,"A")){
      const iron=stacks(p).filter(n=>n>1).length;
      return base+Math.floor((p.iron+iron)/6)-Math.floor(p.iron/6);
    }
    return base;
  }
  function stacks(p){
    return p.grid.map((f,i)=>(f?1:0)+(p.underBuilt||[]).filter(x=>x.underCell===i).length);
  }
  function bonus(s,p,won){
    let score=0;
    if(p.founder==="agnes"){
      if(has(p,5)){
        const totals=s.players.map(q=>all(s).reduce((n,x)=>n+count(x,q.seat),0));
        score+=totals[p.seat]>Math.max(...totals.filter((_,i)=>i!==p.seat))?2:-1;
      }
      if(has(p,7,"A")) score+=won.length;
    }else if(p.founder==="paul" && has(p,7,"B")){
      score+=new Set(all(s).filter(x=>x.gang).map(x=>x.area)).size;
    }else if(p.founder==="martin" && has(p,3)){
      score+=has(p,3,"A")?stacks(p).filter(n=>n>1).length:Math.max(...stacks(p))*2;
    }else if(p.founder==="pioneer" && has(p,7)){
      score+=has(p,7,"A")?Math.floor(p.pure/4):won.length*2;
    }
    return score;
  }

  // Gang pieces count for their owner, but come from the four-piece set.
  // Store the subset separately so the ordinary board and seat APIs stay valid.
  function mayDeploy(s,p,ctx){
    return gangs(s)<4 || (!has(p,3) && ctx.available(s,p.seat)>0);
  }
  function mark(s,p,x,mode,ctx){
    const canGang=gangs(s)<4;
    const normal=ctx.available(s,p.seat)>0;
    const force=mode==="gang" || (mode!=="normal" && (has(p,3) || !normal));
    if(force?!canGang:!normal) return false;
    x.marks.push(p.seat);
    if(force){
      x.gang=(x.gang||0)+1;
      x.gangOwner=p.seat;
    }else if(!mode && canGang && has(p,1)){
      pending(s,{type:"infectedGang",seat:p.seat,target:x.id});
    }
    return true;
  }
  function pending(s,e){
    if(!s.founderInterrupts) s.founderInterrupts=[];
    s.founderInterrupts.push(e);
  }
  function interrupt(s,ctx){
    if(!s.founderInterrupts) return;
    const pending=s.founderInterrupts;
    delete s.founderInterrupts;
    ctx.addEffects(s,...pending,{type:"resume",seat:s.actor});
  }
  function removed(s,p,gang,ctx){
    if(p.founder==="paul" && gang){
      if(has(p,1) && p.city && ctx.mark(s,p.seat,ctx.itemAt(s,p.city),"normal"))
        log(s,p,"帮派撤离，在 "+p.city+" 补充普通影响力",ctx);
      return true;
    }
    if(p.founder==="pioneer"){
      const list=s.founderInterrupts;
      const existing=list?.find(x=>x.type==="infectedStore" && x.seat===p.seat);
      if(existing) existing.count++;
      else pending(s,{type:"infectedStore",seat:p.seat,count:1});
      return true;
    }
    if(p.founder==="agnes" && has(p,3,"A")){
      const existing=s.founderInterrupts?.find(x=>x.type==="infectedCommand" && x.seat===p.seat);
      if(existing) existing.count++;
      else pending(s,{type:"infectedCommand",seat:p.seat,count:1,reason:"后勤保障"});
    }
    return false;
  }
  function freeHarvest(p,x){
    return p.founder==="paul" && has(p,3,"B") && !!x.gang;
  }
  function protectedSite(s,x){
    if(!x.gang) return false;
    const owner=s.players[x.gangOwner];
    return !!owner && has(owner,5,"B") && count(x,owner.seat)>x.gang;
  }
  function onMoved(s,p,ctx){
    if(p.founder==="agnes" && has(p,5,"A")){
      ctx.gain(s,p,{ore:2});
      ctx.addEffects(s,effect("shift","战术巡航"));
    }
  }
  function stackable(s,p,f,ctx){
    return p.founder==="martin" && p.grid.some(x=>x && x.name!=="核心指挥塔" && x.points<f.points) && mine(s,p).length>0;
  }
  function discount(s,p,cost,payments,ctx){
    if(!s.players.some(q=>q.seat!==p.seat && q.founder==="martin" && has(q,5))) return;
    for(const k of materials){
      if(!cost[k]) continue;
      const price={...cost,[k]:cost[k]-1,cash:(cost.cash||0)+1};
      for(const payment of ctx.paymentOptions(p,price)){
        if(!payments.some(x=>Object.keys(payment).every(key=>payment[key]===x[key]) && Object.keys(x).length===Object.keys(payment).length))
          payments.push(payment);
      }
    }
  }
  function investment(p){
    return {
      cash:4-(has(p,1,"A")?2:0)+(has(p,3,"A")?4:0)+(has(p,5,"B")?4:0),
      goods:Number(has(p,3,"B"))+Number(has(p,5,"A")),
      renown:1+(has(p,3,"A")?2:Number(has(p,3,"B")))+Number(has(p,5,"B")),
      dice:has(p,5,"B")?3:2
    };
  }
  function investCosts(p,ctx){
    const rule=investment(p);
    return mixed(rule.goods).flatMap(cost=>ctx.paymentOptions(p,{cash:rule.cash,...cost}));
  }
  function cleanup(s,p,ctx){
    if(p.founder==="tiago") return [effect("infectedFund","基金投资与声望兑换")];
    if(p.founder==="paul" && has(p,3)) return [effect("infectedShare","帮派资源分配")];
    if(p.founder==="pioneer") return [effect("infectedSpend","储备标记兑换")];
    if(p.founder==="agnes" && has(p,5,"B")) return [effect("infectedBattle","特勤小组")];
    return [];
  }
  function finishRound(s,p){p.founderState.used=[];}
  function chooseDecision(s,p,d,ctx){
    const f=p.founderState;
    p.decisions.push(d);
    log(s,p,"选择 "+d.side+" 面「"+d.name+"」",ctx);
    const queue=[];
    const push=(type,props)=>queue.push(effect(type,d.name,props));
    const gain=reward=>ctx.gain(s,p,reward);
    const deploy=n=>{for(let i=0;i<n;i++) push("deploy");};
    const hire=cost=>{p.score-=cost;log(s,p,"失去 "+cost+" 分，进行干员特派",ctx);queue.push(dispatch());};
    if(d.scope){
      if(ctx.available(s,p.seat)>0) f.licenses++;
      else push("infectedLicense");
    }
    const b=d.side==="B";
    switch(p.founder){
      case "pioneer":
        if(d.round===1) {if(b) deploy(1);else gain({pure:1});}
        if(d.round===3) {gain(b?{cash:18}:{pure:1});push("chooseCompany",{mode:"everyone"});}
        if(d.round===5) {
          hire(2);
          if(b) deploy(2);
          else push("infectedWithdraw",{reward:{pure:2}});
        }
        if(d.round===7) {if(b) deploy(2);else gain({pure:1});}
        break;
      case "agnes":
        if(d.round===1) push("infectedCommand",{count:2});
        if(d.round===3){
          hire(1);
          if(b){push("infectedCommand",{count:4});push("chooseCompany",{mode:"doubleLevel"});}
        }
        if(d.round===5 && !b) push("infectedCommand",{count:2});
        if(d.round===7) gain(b?{pure:4}:{score:1});
        break;
      case "paul":
        if(d.round===3) push("infectedNormal");
        if(d.round===5){
          gain({score:-2,cash:15,pure:1});
          if(b) queue.push(dispatch());
        }
        break;
      case "tiago":
        if(d.round===1) gain(b?{score:-1,cash:42}:{rock:1,ore:1,iron:1});
        if(d.round===5) gain({score:-1});
        break;
      case "martin":
        if(d.round===3) {
          if(p.grid.includes(null)) push("place",{facility:ctx.Cards.coreTower(),emptyOnly:true});
          if(b) push("infectedExtension");
        }
        if(d.round===5){gain({cash:10});if(!b) deploy(1);}
        break;
    }
    ctx.addEffects(s,...queue);
  }
  function resolveAuto(s,p,e,ctx){
    switch(e.type){
      case "infectedCover":{
        const next=s.players.find(q=>q.founder==="agnes" && has(q,1));
        if(next) ctx.addEffects(s,effect("infectedCommand","盖牌阶段",{seat:next.seat,count:1}),{type:"infectedReady",seat:s.first});
        else ctx.beginCover(s);
        break;
      }
      case "infectedReady": ctx.beginCover(s);break;
      case "infectedCommand":return ctx.available(s,p.seat)<=0 || (has(p,3) && p.cash<2);
      case "infectedFund":
        return e.spent && p.founderState.renown<(has(p,5,"A")?2:3);
      case "infectedSpend":return p.founderState.bank<3;
      case "infectedShare":return !s.points.some(x=>x.gang);
      case "infectedBattle":return !p.founderState.commands || !p.decisions.some(d=>d.scope==="battle" && !p.founderState.used.includes(idOf(d)));
      case "infectedReward":ctx.gain(s,p,e.reward);break;
      case "infectedSurplus":{
        const room=Math.max(0,ctx.available(s,p.seat));
        const n=Math.min(e.count,room);
        if(n){p.founderState.renown+=n;log(s,p,"获得 "+n+" 声望",ctx);}
        break;
      }
      case "infectedStackComplete":{
        const old=p.grid[e.cell];
        p.underBuilt.push({...old,underCell:e.cell});
        p.grid[e.cell]=e.facility;
        p.score+=e.facility.points;
        ctx.Operators.onBuilt(p,e.facility);
        log(s,p,"以「"+e.facility.name+"」覆盖「"+old.name+"」，获得 "+e.facility.points+" 分",ctx);
        ctx.facilitiesOnEntry(s,p,e.facility,e.cell);
        break;
      }
      case "infectedMaterial":if(e.count) return false;break;
      default:return false;
    }
    return true;
  }
  function investmentResult(s,p,value,ctx){
    const reason="基金投资 · "+value;
    const list=[];
    const push=(type,data)=>list.push(effect(type,reason,data));
    switch(value){
      case 0:push("chooseCompany",{mode:"trigger"});break;
      case 1:push("removeOnly");break;
      case 2:ctx.gain(s,p,{cash:15});break;
      case 3:push("chooseCompany",{mode:"level"});break;
      case 4:push("sell");break;
      case 5:ctx.gain(s,p,{rock:2,ore:2,iron:1});break;
      case 6:push("deploy");push("shift");break;
      case 7:push("chooseCompany",{mode:"doubleLevel"});break;
    }
    log(s,p,"投资选择 "+value+" 点 · "+dieLabels[value],ctx);
    ctx.addEffects(s,...list);
  }
  function triggerInvestment(s,p,payment,mode,ctx,paid=false){
    const rule=investment(p);
    if(!paid)ctx.transfer(p,payment,-1);
    const dice=mode==="7A"?[]:Array.from({length:rule.dice},()=>1+Math.floor(ctx.random(s)*6));
    log(s,p,"支付 "+ctx.describe(payment)+" 投资"+(dice.length?"，掷出 "+dice.join("、"):"，可指定点数"),ctx);
    ctx.addEffects(s,{type:"infectedSurplus",count:rule.renown},
      {type:"infectedDice",dice,mode,reason:"基金投资"});
  }
  function decisionPreference(s,p,id){
    const b=id.endsWith("B");
    const pick={
      pioneer:[false,p.cash<15,true,p.pure<7],
      paul:[false,mine(s,p).length>2,gangs(s)<3,p.iron<12],
      tiago:[true,p.rock+p.ore+p.iron>=8,p.cash>=18,p.founderState.renown<3],
      agnes:[p.cash>15,p.cash>=10,p.ore<3,p.pure<4],
      martin:[p.ore>2,true,p.cash>=4,p.pure>=2]
    }[p.founder][(s.round-1)/2];
    return b===pick?6.25:6;
  }

  function actions(s,p,add,scope,ctx){
    const f=p.founderState;
    const options=p.decisions.filter(d=>d.scope && !f.used.includes(idOf(d)));
    const hasDeploy=()=>all(s).some(x=>ctx.canMark(s,p.seat,x)) && (p.founder==="paul"?mayDeploy(s,p,ctx):ctx.available(s,p.seat)>0);
    for(const d of options){
      const id=idOf(d), reason=d.name, battle=d.scope==="battle";
      const key=p.founder+"-"+id;
      if(battle){
        if(scope==="quick" && f.commands<2 || scope==="cleanup" && f.commands<1) continue;
      }else if(d.scope!==scope) continue;
      const need=scope==="quick" && battle?2:scope==="cleanup"?1:0;
      const extra=scope==="special" && battle?10:0;
      const prefix=scope==="quick"?"快速":scope==="cleanup"?"收尾":"特殊";
      const offer=(detail,queue,ai=8,price={},run=null)=>{
        if(!ctx.afford(p,price)) return;
        const payment=Object.keys(price).length?"支付 "+ctx.describe(price)+"，":"";
        const cost=extra?"获得 10 金券，":need?"支付 "+need+" 指令，":"";
        const label=prefix+" · "+reason+(payment?" · "+ctx.describe(price):"");
        add("tactic",label,cost+payment+detail,{tactic:id,founder:p.founder,name:reason,scope,
          ...(payment?{payment:price}:{}),_ai:ai},()=>{
          if(scope==="special") --s.remaining;
          f.used.push(id);
          f.commands-=need;
          p.cash+=extra;
          ctx.transfer(p,price,-1);
          log(s,p,"发动「"+reason+"」"+(cost||payment?"，"+(cost+payment).slice(0,-1):""),ctx);
          if(run) run();
          ctx.addEffects(s,...queue);
        });
      };
      const q=(type,props)=>effect(type,reason,props);
      const deploy=()=>q("deploy");
      const shift=()=>q("shift");
      const pay=(cost,detail,queue,ai)=>{for(const payment of ctx.paymentOptions(p,cost)) offer(detail,queue,ai,payment);};
      switch(key){
        case "agnes-1A":
          if(hasDeploy()) offer("放置 1 个影响力，获得 5 金券。",[deploy(),q("infectedReward",{reward:{cash:5}})],scope==="quick"?12:p.cash<10?14:7);
          break;
        case "agnes-1B":
          if(hasDeploy()) offer("放置 2 个影响力，收尾时撤回 1 个。",
            [deploy(),deploy(),q("debt"),scope==="cleanup"?q("withdraw"):null],scope==="quick"?11:p.cash<10?14:7);
          break;
        case "agnes-3A":
          if(hasDeploy() || all(s).some(x=>x.security || x.marks.length))
            offer("放置或移除 1 个影响力，再获得一个普通资源。",[q("infectedAdjust"),q("infectedMaterial",{count:1})],scope==="quick"?12:7);
          break;
        case "agnes-3B":
          if(all(s).some(x=>x.security || x.marks.length))pay({ore:2},"移除 1 个影响力，再放置 1 个。",[q("removeOnly"),deploy()],scope==="quick"?13:9);
          break;
        case "agnes-5B":
          if(mine(s,p).length)offer("移动或移除 1 个影响力，获得 1 指令。",[q("infectedAdjust",{shift:true}),q("infectedCommand",{count:1})],scope==="quick"?8:4);
          break;
        case "agnes-7B":
          if(!s.cardPlayed && ctx.moveChoices(s,p).length) offer("免费移动城市两次，本轮不能使用角色牌。",
            [q("freeMove"),q("freeMove")],8,{pure:1},()=>{s.forbidCard=true;});
          break;
        case "paul-1A":
          if(mine(s,p).length)offer("可先移动 1 个影响力。移除 1 个自己的影响力，再移动 1 个。",
            [q("shift",{optional:true}),q("infectedWithdraw"),shift()],has(p,3) && gangs(s)>=4?10:2);
          break;
        case "paul-1B":
          if(mine(s,p).length)offer("替换 1 个自己的影响力，再移动 1 个。",[q("infectedSelfReplace"),shift()],p.cash>=10?6:1,{cash:4});
          break;
        case "paul-3A":
          if(hasDeploy())for(const cost of mixed(2))pay(cost,"放置 1 个影响力。",[deploy()],8);
          break;
        case "paul-5A":
        case "paul-5B":{
          const city=ctx.itemAt(s,p.city);
          if(count(city,p.seat)>=2 && s.points.some(x=>x.gang))
            offer("移除城市下 2 个影响力，获得每个有帮派的资源点的产出。",[q("infectedCity",{left:2})],8);
          break;
        }
        case "tiago-7A":
        case "tiago-7B":{
          const cost=id==="7A"?3:2;
          if(f.renown>=cost)for(const price of investCosts(p,ctx)){
            offer("消耗 "+cost+" 声望，立即进行基金投资。",[],8,price,()=>{
              f.renown-=cost;
              if(id==="7A") f.lost+=cost;
              triggerInvestment(s,p,price,id,ctx,true);
            });
          }
          break;
        }
        case "martin-1A":offer("探索或放置两次影响力，随后交换同色图纸与供应牌。",
          [q("infectedExplore"),q("infectedBlueprint",{mode:"swap"})],9);break;
        case "martin-1B":if(ctx.moveChoices(s,p).length)
          pay({ore:1},"免费移动城市，将同色图纸放在供应牌下。",[q("freeMove"),q("infectedBlueprint",{mode:"below"})],8);
          break;
        case "martin-5A":
          if(s.supply.some(x=>x.color!=="wild" && p.blueprints.some(y=>x.color===y.color)))
            offer("用同色图纸覆盖供应牌，再将一张供应牌移至牌堆底。",[q("infectedBlueprint",{mode:"above"}),q("rotate")],6);
          break;
        case "martin-5B":
          if(p.blueprints.length && p.cash>=2){
            let count=0;
            ctx.buildMoves(s,{...p,cash:p.cash-2},()=>count++,true,{blueprint:true});
            if(count)offer("从图纸中选择一张，照常付费建设。",[q("construct",{blueprint:true})],6,{cash:2});
          }
          break;
        case "martin-7A":
          if(p.grid.some(x=>x && x.name!=="核心指挥塔")) offer("拆除一处设施，放置影响力，获得 2 个普通资源。",
            [q("infectedDemolish"),deploy(),q("infectedMaterial",{count:2})],9);
          break;
        case "martin-7B":offer("执行一次建设，放置 1 个影响力。",[q("construct"),deploy()],7,{pure:1});break;
      }
    }
  }
  function queueChoices(s,p,e,add,prompt,ctx){
    const seat=p.seat, f=p.founderState;
    const choose=(label,detail,data,fn)=>add("select",label,detail,data,fn);
    const skip=(label="跳过",fn=()=>{})=>add("skip",label,"不发动此项可选效果。",{},fn);
    const queue=(...effects)=>ctx.addEffects(s,...effects);
    const gain=reward=>ctx.gain(s,p,reward);
    const own=(callback,filter=()=>true)=>{
      for(const x of mine(s,p).filter(filter)){
        const g=x.gangOwner===seat?x.gang:0;
        if(count(x,seat)>g)callback(x,false);
        if(g) callback(x,true);
      }
    };
    const q=(type,data)=>effect(type,e.reason,data);
    switch(e.type){
      case "infectedDecision":
        prompt("第 "+s.round+" 回合 · 企业家的抉择","选择一面立即执行。已选牌面会公开保留到终局。","decision");
        for(const side of ["A","B"]){
          const card=decision(p,s.round,side);
          add("decision",side+" · "+card.name,card.detail,{...card,founder:p.founder,_ai:decisionPreference(s,p,idOf(card))},
            ()=>chooseDecision(s,p,card,ctx));
        }
        break;
      case "infectedLicense":
      case "infectedWithdraw":
      case "infectedStack":
      case "infectedCity":
      case "infectedSelfReplace":{
        const replace=e.type==="infectedSelfReplace", city=e.type==="infectedCity";
        prompt(e.reason||"升级设施",replace?"选择要替换的自己的影响力。":
          e.type==="infectedLicense"?"备用标记已用尽。取回一枚标记用于记录此次能力。":
            city?"在移动城市所在地移除自己的影响力，还需 "+e.left+" 枚。":"选择要移除的一个自己的影响力。");
        own((x,gang)=>{
          if(gang && e.type==="infectedLicense")return;
          if(replace && ctx.Operators.locked(s,x))return;
          choose((replace?"替换 ":"撤回 ")+x.id+(gang?" · 帮派":" · 普通"),"处理 1 个影响力。",{target:x.id,gang,_ai:gang?2:1},()=>{
            if(replace)ctx.replaceInfluence(s,x,seat,seat,gang);
            else ctx.removeInfluence(s,x,seat,gang);
            log(s,p,(replace?"替换":"撤回")+"了 "+x.id+" 的"+(gang?"帮派":"普通")+"影响力",ctx);
            if(e.type==="infectedLicense") f.licenses++;
            if(e.type==="infectedStack") queue({...e,type:"infectedStackComplete"});
            if(e.reward)gain(e.reward);
            if(city){
              if(e.left>1) queue({...e,left:e.left-1});
              else for(const site of s.points)if(site.gang)gain({[site.resource]:site.amount});
            }
          });
        },x=>!city || x.id===p.city);
        break;
      }
      case "infectedGang":{
        const x=ctx.itemAt(s,e.target);
        prompt("帮派部署","本次放置可使用普通或帮派标记。");
        if(gangs(s)<4 && count(x,seat)>(x.gang||0)){
          choose("使用帮派标记 · "+x.id,"不占用个人备用标记。",{target:x.id,_ai:x.resource?6:2},()=>{
            x.gang=(x.gang||0)+1;x.gangOwner=seat;
            log(s,p,"在 "+x.id+" 放置帮派影响力",ctx);
          });
        }
        skip("保留普通标记");
        break;
      }
      case "infectedNormal":
        prompt(e.reason,"放置 1 个普通影响力。");
        if(ctx.available(s,seat)>0)for(const x of all(s))if(ctx.canMark(s,seat,x))
          add("deploy","部署到 "+x.id,"使用普通标记。",{target:x.id},()=>{
            ctx.mark(s,seat,x,"normal");log(s,p,"在 "+x.id+" 放置普通影响力",ctx);
          });
        break;
      case "infectedCommand":{
        const unit=has(p,3)?2:0;
        const max=Math.min(e.count,ctx.available(s,seat),unit?Math.floor(p.cash/unit):e.count);
        prompt(e.reason,"可获得 "+e.count+" 指令。"+(unit?"每个需 2 金券。":"每个指令占用 1 枚备用标记。"));
        for(let n=max;n>=1;n--)choose("获得 "+n+" 指令",unit?"支付 "+(n*unit)+" 金券。":"从备用区取出 "+n+" 枚标记。",{count:n,_ai:n},()=>{
          f.commands+=n;p.cash-=n*unit;log(s,p,(unit?"支付 "+(n*unit)+" 金券":"")+"获得 "+n+" 指令",ctx);
        });
        skip(unit?"不购买指令":"不领取指令");break;
      }
      case "infectedAdjust":
        prompt(e.reason,"选择战术效果。");
        if(e.shift)choose("移动影响力","移动自己的 1 个影响力。",{_ai:4},()=>queue(q("shift")));
        else if(ctx.available(s,seat)>0 && all(s).some(x=>ctx.canMark(s,seat,x)))
          choose("放置影响力","额外放置 1 个影响力。",{_ai:4},()=>queue(q("deploy")));
        if(all(s).some(x=>x.marks.length || x.security))
          choose("移除影响力","移除 1 个影响力。",{_ai:3},()=>queue(q("removeOnly")));
        break;
      case "infectedBattle":
        prompt(e.reason,"可支付 1 指令发动未用战术。");
        actions(s,p,add,"cleanup",ctx);
        skip("保留指令");break;
      case "infectedStore":{
        const max=Math.min(ctx.available(s,seat),e.count);
        prompt("拓荒企业家","最多可收纳 "+max+" 枚刚撤离的标记。剩余的可另交给多萝西。");
        for(let n=max;n>=0;n--)choose("储存 "+n+" 枚","本次储存后共有 "+(n+f.bank)+" 枚。",{count:n,_ai:n*2},()=>{
          f.bank+=n;
          if(n)log(s,p,"将 "+n+" 枚撤离标记存入企业家能力牌",ctx);
          if(n<max && ctx.Operators.canReceive(p))queue({type:"operatorReceive",count:max-n});
        });
        break;
      }
      case "infectedSpend":
        prompt(e.reason,"共有 "+f.bank+" 枚储备。每 3 枚可换一次部署或 1 至纯源石。");
        if(f.bank>=3){
          choose("获得 1 至纯源石","移除 3 枚储备。",{_ai:4},()=>{f.bank-=3;gain({pure:1});queue(e);});
          if(all(s).some(x=>ctx.canMark(s,seat,x)))choose("部署影响力","移除 3 枚储备。",{_ai:s.round>=7?5:3},()=>{
            f.bank-=3;queue(q("deploy"),e);
          });
        }
        skip("保留储备");break;
      case "infectedShare":
        prompt(e.reason,"移除一枚帮派标记。你与此处拥有影响力的对手各获得一份对应资源。");
        for(const x of s.points)if(x.gang)choose("共享 "+x.id,"每人获得 "+x.amount+" "+ctx.D.names[x.resource]+"。",
          {target:x.id,_ai:x.resource==="pure"?8:x.amount},()=>{
            const owners=Array.from(new Set(x.marks));
            ctx.removeInfluence(s,x,seat,true);
            for(const owner of owners)ctx.gain(s,s.players[owner],{[x.resource]:x.amount});
            log(s,p,"移除 "+x.id+" 的帮派影响力并共享资源",ctx);
          });
        skip("保留帮派");break;
      case "infectedMaterial":
        prompt(e.reason,"任选 "+e.count+" 个普通资源。");
        for(const reward of mixed(e.count))choose(ctx.describe(reward),"立即获得。",{reward},()=>gain(reward));
        break;

      case "infectedFund":{
        const point=has(p,5,"A")?2:3;
        prompt(e.reason,"现有 "+f.renown+" 声望。"+(e.spent?"本次投资已结算。":"可在投资前后多次兑换声望。"));
        if(!e.spent) for(const price of investCosts(p,ctx)) choose("基金投资 · "+ctx.describe(price),
          "掷 "+investment(p).dice+" 枚骰子，获得 "+investment(p).renown+" 声望。",{payment:price,_ai:8},()=>{
            queue({...e,spent:true});triggerInvestment(s,p,price,null,ctx);
          });
        for(let n=Math.floor(f.renown/point);n>0;n--){
          choose("兑换 "+n+" 分","支付 "+n*point+" 声望。",{count:n,_ai:1+Math.min(5,n)},()=>{
            f.renown-=point*n;gain({score:n});queue(e);
          });
        }
        skip("完成基金结算");break;
      }
      case "infectedDice":{
        const numbers=new Set();
        if(e.mode==="7A") for(let i=0;i<=7;i++)numbers.add(i);
        for(const value of e.dice){
          numbers.add(value);
          if(has(p,3,"B")){numbers.add(value-1);numbers.add(value+1);}
        }
        prompt("基金投资",e.second?"可支付 2 声望，再选一个不同点数。":e.mode==="7A"?"任选一项基金效果。":"掷出 "+e.dice.join("、")+"。请选择一项效果。");
        for(const i of numbers)if(i!==e.previous){
          choose(i+" 点 · "+dieLabels[i],e.second?"支付 2 声望。":"执行所选投资效果。",{value:i,_ai:[6,5,5,6,1,4,8,10][i]},()=>{
            if(e.second) f.renown-=2;
            if(!e.second && e.mode!=="7A" && has(p,3,"A") && f.renown>=2 && numbers.size>1)
              queue({...e,second:true,previous:i});
            investmentResult(s,p,i,ctx);
          });
        }
        if(e.second)skip("保留声望");break;
      }
      case "infectedExtension":
        prompt(e.reason,"选择剩余的一张延伸枢纽建设。");
        if(p.grid.includes(null))for(const f of s.extensions)
          choose("建设「"+f.name+"」",f.detail||"占用一个空格。",{card:f.id},()=>{
            s.extensions.splice(s.extensions.indexOf(f),1);queue(q("place",{facility:f,emptyOnly:true}));
          });
        break;
      case "infectedExplore":
        prompt(e.reason,"选择探索一次或部署两次。");
        ctx.mainMoves(s,p,(kind,label,detail,data,run)=>{
          if(kind==="explore")add(kind,label,detail,data,()=>{s.remaining++;run();});
        },e);
        if(ctx.available(s,seat)>0 && all(s).some(x=>ctx.canMark(s,seat,x)))
          choose("部署两次","依次放置两个影响力。",{_ai:7},()=>queue(q("deploy"),q("deploy")));
        break;
      case "infectedBlueprint":{
        const move={swap:"交换",above:"覆盖",below:"垫入"}[e.mode];
        prompt(e.reason,"选择一张图纸和一张同色供应牌进行"+move+"。");
        for(const card of s.supply) if(card.color!=="wild"){
          const seen=new Set();
          for(const blueprint of p.blueprints)if(card.color===blueprint.color && !seen.has(blueprint.name)){
            seen.add(blueprint.name);
            choose(move+" · "+card.name+" / "+blueprint.name,"同色图纸 · "+blueprint.detail,
              {card:card.id,blueprint:blueprint.id,_ai:card.points},()=>{
                const index=s.supply.indexOf(card);
                p.blueprints.splice(p.blueprints.indexOf(blueprint),1);
                if(e.mode==="below"){
                  const underneath=card.beneath?.pop();
                  if(underneath)blueprint.beneath=[underneath];
                  card.beneath=[blueprint];
                }else{
                  if(e.mode==="above") blueprint.beneath=[card];
                  else{
                    if(card.beneath){blueprint.beneath=card.beneath;delete card.beneath;}
                    p.blueprints.push(card);
                  }
                  s.supply[index]=blueprint;
                }
                log(s,p,move+"图纸「"+blueprint.name+"」与供应牌「"+card.name+"」",ctx);
              });
          }
        }
        break;
      }
      case "infectedDemolish":
        prompt(e.reason,"选择一个未被覆盖的设施放回盒子。");
        p.grid.forEach((card,cell)=>{
          if(!card || card.name==="核心指挥塔") return;
          choose("拆除 "+(cell+1)+" · "+card.name,"保留已获得的建设分数。",{cell,card:card.id,_ai:card.used?8:1},()=>{
            ctx.Cards.removeFacility(s,p,cell,ctx);
            log(s,p,"拆除「"+card.name+"」",ctx);
          });
        });
        break;
      default:throw new Error("无法识别的企业家效果 "+e.type);
    }
  }
  return Object.freeze({founders,setup,founderMoves,view,reserved,control,tie,resources,bonus,
    mayDeploy,mark,removed,interrupt,freeHarvest,protectedSite,onMoved,stackable,discount,
    cleanup,finishRound,resolveAuto,queueChoices,actions});
});
