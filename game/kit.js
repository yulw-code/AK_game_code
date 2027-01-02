(function(){
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const names = {...FrontierData.names,score:'分数',deploy:'部署',shift:'调度',build:'建设',move:'城市移动',style:'城市样式',special:'特殊行动',explore:'探索',first:'起始玩家'};
  const colors = ['#338dda','#e24332','#f5bd26','#2ea576','#a571d0','#16b8b1'];
  const colorNames = ['蓝','红','黄','绿','紫','青'];
  const levels = {open:'等待玩家',easy:'入门',normal:'标准',hard:'困难'};
  const tactics = {
    easy:{short:'熟悉规则',detail:'看重眼前收益，选择更随性，方便你熟悉地图和手牌。'},
    normal:{short:'均衡发展',detail:'兼顾收入和建设，最后两回合会争夺区块。'},
    hard:{short:'争夺区块',detail:'会规划城市样式，计算移城得失，争夺领先者的区块。'}
  };
  const grade = k=>`<span aria-hidden="true" class="ai-meter grade-${k}"><i></i><i></i><i></i></span>`;
  let scope = "";
  const storageKey = key => "nomad.v1." + (/^(solo\.|practice\.|teaching\.)/.test(key)?scope:"") + key;
  const get = (key,fallback=null)=>{
    try {return JSON.parse(localStorage.getItem(storageKey(key)))??fallback} catch {return fallback}
  };
  const set = (key,value)=>{
    try {
      if (value===null) localStorage.removeItem(storageKey(key));
      else localStorage.setItem(storageKey(key),JSON.stringify(value));
      return true;
    } catch {return false}
  };
  const clean = value => Array.from(String(value||'').replace(/[\x00-\x1f<>]/g,'').trim()).slice(0,12).join('');
  const prof = get('profile')||{};
  const slot = n => Number.isInteger(n)&&n>=0&&n<6?n:0;
  const S = {
    screen:'home', profile:{name:clean(prof.name)||'拓荒者',avatar:slot(prof.avatar),color:slot(prof.color)},
    prefs:{updates:true,sfx:true,motion:true,confirm:true,playback:'normal',...get('prefs',{})}, modal:null,
    size:get('size',2), levels:['normal','normal','normal'], local:null, v:null, mode:'solo', busy:false,
    pick:null, focus:null, group:'', sheet:'', zoom:1, inspect:0, firstVisit:typeof prof.name!=='string'||!clean(prof.name), remote:false,
    teaching:false, replay:null, lastReplay:null
  };
  if(!['normal','fast','manual','off'].includes(S.prefs.playback))S.prefs.playback='normal';
  const paths={
    play:'M6 3v18l15-9z', next:'M3 12h17m-6-6 6 6-6 6',back:'M21 12H4l6-6m-6 6 6 6',
    close:'M5 5l14 14M19 5 5 19', menu:'M3 5h18M3 12h18M3 19h18',
    tick:'m3 12 6 6L21 5', expand:'M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5',
    lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
    down:'m5 9 7 7 7-7',plus:'M12 4v16M4 12h16',minus:'M4 12h16',
    edit:'m3 16 13-13 5 5-13 13H3zm11-11 5 5M12 21h9',
    lan:'M8 3h8v5H8zM2 16h8v5H2zm12 0h8v5h-8zM12 8v4m-6 4v-4h12v4',
    book:'M4 19a2 2 0 0 0 2 2h14V3H6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h14M9 7v6m4-6h3',
    gear:'M10 2h4l.7 2.7 2.3.9 2.4-1.2 2.2 3.4-2 1.9v4.6l2 1.9-2.2 3.4-2.4-1.2-2.3.9L14 22h-4l-.7-2.7-2.3-.9-2.4 1.2-2.2-3.4 2-1.9V9.7l-2-1.9 2.2-3.4L7 5.6l2.3-.9zM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
    load:'M3 6v5h5M3 11a9 9 0 1 1 2 7M12 7v6l4 2',exit:'M4 21h8V3H4v18m5-9h13l-5-5m5 5-5 5',
    help:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9a3 3 0 1 1 5 2.25Q12 12.5 12 14m0 2.6v.4',
    map:'M2 5l6-3 8 3 6-3v17l-6 3-8-3-6 3zM8 2v17m8-14v17',
    cards:'M9 5h12v16H9zM5 18 2 4l13-2m-3 11 3-4 3 4-3 4z',
    city:'M2 20h20M4 19v-9l5-3v12m0-14 7-3v17m0-10 4 2v8M12 8v1m0 3v1',
    market:'m2 10 3-7h14l3 7c-1 3-4 3-5 0-1 3-4 3-5 0-1 3-4 3-5 0-1 3-4 3-5 0m2 3v8h16v-8M9 21v-6h6v6',
    log:'M8 6h13M8 12h13M8 18h13M3 6h1m-1 6h1m-1 6h1',
    hint:'M9 17c0-3-4-4-4-8a7 7 0 0 1 14 0c0 4-4 5-4 8zm1 4h4m-2-4v-6l2-2m-2 2-2-2',
    people:'M15 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 21a8 7 0 0 1 16 0M18 5q5 4 0 7m1 3q3 1 3 5',
    copy:'M8 8h13v13H8zM3 16V3h13',bot:'M3 7h18v12H3zM12 7V3m-1 0h2M8 11v3m8-3v3m-6 2h4',
    sound:'M3 9h4l5-5v16l-5-5H3zm13 0q3 3 0 6m3-9q6 6 0 12',
    mute:'M3 9h4l5-5v16l-5-5H3zm13 0 6 6m0-6-6 6',save:'M4 3h13l4 4v14H3V3zM8 3v6h8V3m0 18v-8H8v8'
  };
  const icon = id => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="${id==='play'?'currentColor':'none'}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[id]||paths.next}"/></svg>`;
  const btn = (doWhat,value,html,cls='',disabled=false,label='',pressed)=>`<button type="button" class="${cls}" data-do="${doWhat}" data-v="${esc(value)}"${disabled?' disabled':''}${label?` title="${esc(label)}" aria-label="${esc(label)}"`:''}${typeof pressed==='boolean'?` aria-pressed="${pressed}"`:''}>${html}</button>`;
  const ib = (key,label,doWhat=key,value='',cls='') => btn(doWhat,value,icon(key),'square '+cls,false,label);
  // All source sheets stay unchanged. The rectangles below are measured in original pixels.
  const crop = (name,W,H,box,cls='',title='',decorative=false)=>{
    const [x,y,w,h]=box;
    const path=name[0]==='@'?'reference/'+name.slice(1):'assets/'+name;
    const description=title&&!decorative?` role="img" aria-label="${esc(title)}"`:' aria-hidden="true"';
    return `<span class="sprite ${cls}" style="background-image:url(${path});background-size:${100*W/w}% ${100*H/h}%;background-position:${100*x/(W-w)}% ${100*y/(H-h)}%"${title?` title="${esc(title)}"`:''}${description}></span>`;
  };
  // Keep the selected rectangles in the script so the file:// entry works offline.
  // See reference/originals.json for source paths and the measurements.
  const original={
    "compass-green":["styles-11.jpg",2400,1800,[2129,5,92,92],0],
    "compass-yellow":["styles-11.jpg",2400,1800,[1066,53,92,92],0],
    "compass-red":["styles-11.jpg",2400,1800,[480,90,92,92],0],
    "event-rock-field":["guide-1.jpg",1000,12059,[102,10479,797,572],0],
    "event-ecosystem":["guide-1.jpg",1000,12059,[102,11091,797,572],0],
    "pit":["facilities-12.jpg",2400,1800,[375,126,455,351],0],
    "office":["facilities-12.jpg",2400,1800,[1014,149,440,335],0],
    "motor":["facilities-12.jpg",2400,1800,[1648,110,421,337],0],
    "hub":["facilities-12.jpg",2400,1800,[408,994,462,414],0],
    "extension":["facilities-12.jpg",2400,1800,[897,997,604,414],0],
    "aux":["facilities-12.jpg",2400,1800,[1705,995,471,390],0],
    "core":["@core-stack.png",590,285,[215,69,163,108],0],
    "works":["guide-1.jpg",1000,12059,[635,6290,260,218],0],
    "administration":["guide-1.jpg",1000,12059,[190,6290,260,218],0],
    "mercenary":["@mercenary.png",379,531,[107,97,253,209],0],
    "escort":["@core-stack.png",590,285,[437,69,122,98],0],
    "smelter":["facility.png",623,700,[449,63,129,150],-90],
    "refinery":["facility.png",623,700,[128,531,132,150],-90],
    "camp":["facility.png",623,700,[128,63,129,150],-90],
    "commerce":["styles-11.jpg",2400,1800,[717,477,147,59],0],
    "outpost":["styles-11.jpg",2400,1800,[119,827,118,109],0],
    "development":["styles-11.jpg",2400,1800,[100,1228,152,103],0],
    "park":["styles-11.jpg",2400,1800,[747,1226,99,101],0],
    "command":["styles-11.jpg",2400,1800,[1908,820,127,120],0],
    "guard":["styles-11.jpg",2400,1800,[1921,1201,129,124],0],
    "bureau":["partners.png",1000,11299,[750,7772,160,170],0],
    "support":["styles-11.jpg",2400,1800,[110,481,156,60],0],
    "relay":["styles-11.jpg",2400,1800,[1315,478,113,64],0],
    "military":["styles-11.jpg",2400,1800,[722,833,119,64],0],
    "drive":["styles-11.jpg",2400,1800,[1317,836,105,102],0],
    "industry":["styles-11.jpg",2400,1800,[1321,1199,124,123],0],
    "transit":["styles-11.jpg",2400,1800,[1901,450,128,123],0],
    "city-blue":["@city-pieces.png",460,444,[149,272,130,79],0],
    "city-green":["@city-pieces.png",460,444,[282,271,133,80],0],
    "city-yellow":["@city-pieces.png",460,444,[149,352,130,78],0],
    "city-red":["@city-pieces.png",460,444,[282,352,132,78],0],
    "build-slot":["@build-grid.png",578,494,[204,2,170,236],0],
    "build-crane":["@build-grid.png",578,494,[220,49,135,143],0],
    "influence-red":["@marks.png",546,441,[299,198,47,49],0],
    "influence-blue":["@marks.png",546,441,[103,308,47,48],0],
    "influence-green":["@influence.png",248,162,[148,66,53,54],0],
    "influence-yellow":["@influence.png",248,162,[90,66,53,54],0],
    "phase-entry":["@phase-icons.png",684,153,[14,13,110,131],0],
    "phase-score":["@phase-icons.png",684,153,[523,13,148,130],0],
    "slot-plus":["styles-11.jpg",2400,1800,[1109,161,52,53],0],
    "unique":["facilities-12.jpg",2400,1800,[987,607,72,37],0],
    "facility-arrival":["facilities-12.jpg",2400,1800,[879,647,71,81],0]
  };
  function art(id,cls='',title=''){
    const a=original[id];
    return a?crop(a[0],a[1],a[2],a[3],cls,title):'';
  }
  const resources={rock:[24,25,81,86],ore:[204,25,87,89],iron:[408,24,85,86]};
  const action={deploy:[14,8,67,63],shift:[15,82,63,60],move:[24,194,99,76],build:[19,274,70,67]};
  const tokens={rock:[207,204,65,66],ore:[209,108,65,65],iron:[207,300,65,65],pure:[405,13,65,65],double:[8,204,65,65]};
  function mark(id,cls=''){
    const c='glyph '+id+' '+cls, t=names[id];
    if(resources[id])return crop('res.png',518,325,resources[id],c,t);
    if(action[id])return crop('action.png',148,354,action[id],c,t);
    if(id==='score')return crop('vp.png',108,122,[23,16,71,68],c,t);
    if(id==='pure')return crop('pure.png',300,334,[88,45,99,99],c,t);
    if(id==='explore')return crop('flag.png',311,212,[99,0,188,183],c,t);
    if(id==='style'||id==='special')return crop('style.png',203,127,[112,37,58,66],c,t);
    return `<img class="${c}" src="assets/${id==='first'?'bird':id}.png" alt="${t}" title="${t}">`;
  }
  const token = (res,n) => crop('tokens.png',704,393,tokens[n===2?'double':res],'tile-token',names[res]+(n===2?' ×2':''));
  const cost = (obj,all=false) => Object.keys(names).slice(0,6).filter(k=>all||obj?.[k]).map(k=>`<span class="pair" title="${names[k]}">${mark(k)}<b>${obj[k]||0}</b></span>`).join('');
  const cards={liskarm:[1277,53,548,391],elysium:[1863,73,534,382],texas:[159,904,578,429],tin:[846,923,560,437],cannot:[1500,941,554,433]};
  const faces=[[1531,173],[2095,184],[462,1057],[1710,1073],[1110,1045]];
  const faceNames=['雷蛇','极境','德克萨斯','坎诺特','锡人','起始玩家'];
  const face = (n,cls='')=>{
    if(n===5)return `<img src="assets/bird.png" class="face ${cls}" alt="起始玩家">`;
    const [x,y]=faces[n]||faces[0];
    return crop('roles.jpg',2400,1800,[x-100,y-98,200,200],'face '+cls,faceNames[n]||faceNames[0],true);
  };
  const enterpriseArt={mountain:[12,54,566,398],mlynar:[647,56,551,399]};
  const operators={
    passenger:[69,140,515,358],kaltsit:[682,151,494,359],
    dorothy:[1251,148,490,360],silverash:[1844,153,495,348],
    eunectes:[20,903,535,401],w:[654,921,517,387],
    mudrock:[1270,890,511,382],closure:[1870,890,514,385]
  };
  const roleArt = id =>{
    const variant=F.infected?.roleArt(id);
    if(variant)return variant;
    const box=cards[id]||enterpriseArt[id]||operators[id];
    if(!Array.isArray(box))return '';
    const def=FrontierData.roles.find(r=>r.id===id)||FrontierData.enterpriseRoles?.find(r=>r.id===id)||window.FrontierOperators?.roles.find(r=>r.id===id);
    return crop(operators[id]?'operators.jpg':'roles.jpg',2400,1800,box,'role-art',def?.name||'角色牌');
  };
  const dot = (p,cls='')=>`<span class="player-dot ${cls}" style="--pc:${colors[p.color]}" title="${esc(p.name)} · ${colorNames[p.color]}">${p.seat+1}</span>`;
  const logo = `<img class="brand" src="assets/logo.png" alt="游城拓荒 · 铸基者">`;
  let toastTimer=0;
  function toast(message,duration=2900){
    clearTimeout(toastTimer);
    $('toasts').textContent = message;
    $('toasts').classList.add('show');
    toastTimer=setTimeout(()=>$('toasts').classList.remove('show'),duration);
  }
  const F = window.FrontierUI = {S,$,esc,btn,ib,icon,colors,colorNames,levels,tactics,grade,mark,token,cost,names,face,roleArt,dot,crop,art,original,logo,toast,clean,get,set,
    faceNames,handlers:{},dialogs:{},pages:{},version:'0.1.6',setScope(id){scope=id?'player.'+id+'.':''}};
  F.dialog=(title,content,foot='',cls='',kicker='')=>`<div class="veil"><section class="dialog ${cls}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header><div>${kicker?`<small>${esc(kicker)}</small>`:''}<h2>${esc(title)}</h2></div>${ib('close','关闭','dismiss')}</header><div class="dialog-body">${content}</div>${foot?`<footer>${foot}</footer>`:''}</section></div>`;
  F.ask = (title,body,yes,cb,critical=false)=>{
    S.question={title,body,yes,cb,critical,prev:S.modal};
    F.open('confirm');
  };
  F.dialogs.confirm = ()=>{
    const q=S.question;
    return F.dialog(q.title,`<p>${esc(q.body)}</p>`,btn('dismiss','','取消','plain')+btn('yes','',esc(q.yes),q.critical?'danger':'gold'),'compact');
  };
  F.open = id=>{
    S.modal=id;
    if(id&&S.replay){F.playback.clear();F.render();return}
    F.overlay();
  };
  F.overlay = ()=>{
    $('overlay').innerHTML=S.modal?F.dialogs[S.modal]():'';
    if(S.modal)$('overlay').querySelector('section')?.scrollTo(0,0);
    $('root').inert=!!S.modal;
  };
  F.render = ()=>{
    if(S.screen!=='game'&&S.replay)F.playback.clear();
    document.body.dataset.screen=S.screen;
    document.body.classList.toggle('still',!S.prefs.motion);
    $('root').innerHTML=F.pages[S.screen]();
    F.overlay();
    F.afterRender?.();
  };
  F.go=(screen)=>{
    S.modal=null;S.screen=screen;F.render();
  };
  F.handlers.yes=()=>{const q=S.question;F.open(null);return q.cb()};
  F.handlers.dismiss=()=>F.open(S.modal==='confirm'?S.question.prev:null);
  F.handlers.open=id=>F.open(id);
  F.handlers.nav=page=>F.go(page);
  F.handlers.full=async()=>{
    try {
      if(document.fullscreenElement)await document.exitFullscreen();
      else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();
      else toast('此设备不支持切换全屏');
    } catch {toast('请在浏览器菜单中切换全屏')}
  };
})();
