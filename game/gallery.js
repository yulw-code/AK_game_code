(function(F,D){
  'use strict';
  const {S,btn,esc,icon,cost,crop,handlers:H}=F;
  // Rectangles on the supplied photos and rulebook pages, in source pixels.
  // Each facility or style uses the same sheet as its board illustration.
  const portraits={
    liskarm:[1246,46,586,787], elysium:[1850,63,550,781],
        texas:[148,886,609,865], cannot:[1472,930,607,850], tin:[828,914,585,842],
    mountain:[6,54,553,780],mlynar:[646,55,555,784],
    passenger:[65,139,510,705],kaltsit:[682,150,495,696],dorothy:[1258,146,487,696],silverash:[1844,150,496,688],
    eunectes:[19,906,526,773],w:[656,921,517,751],mudrock:[1268,891,509,747],closure:[1872,891,516,746]
  };
  const boxes={
    pit:[225,36,607,803], office:[864,34,585,802], motor:[1506,22,564,791],
    hub:[239,888,638,900], extension:[891,881,615,905], aux:[1535,864,638,926],
    core:[213,33,167,233], works:[545,6224,355,496], escort:[393,33,168,233],
    smelter:[320,6,294,210], refinery:[5,475,295,209], camp:[5,6,295,210],
    administration:[102,6224,355,496], mercenary:[2,4,365,511],
    support:[36,356,594,357], relay:[1233,363,566,352], military:[645,729,566,350],
    drive:[1234,738,569,351], industry:[1239,1125,575,351], transit:[1817,364,578,353],
    bureau:[685,7734,228,318],commerce:[650,356,566,349],outpost:[25,732,598,362],
    development:[21,1125,607,373],park:[641,1123,572,366],command:[1824,735,572,353],guard:[1833,1112,563,365]
  };
  const titles=['角色','设施','城市样式','事件'];
  const extras=window.FrontierEnterpriseCards;
  const roles=[...D.roles,...(D.enterpriseRoles||[]),...(window.FrontierOperators?.roles||[])];
  // One representative bureau per design. All three colours use the same effect.
  const allBuildings=[D.tower(),...D.facilities(),D.extension(1),...(extras?extras.facilities().slice(0,1):[])];
  const facilities=[...new Map(allBuildings.map(x=>[x.id.split('-')[0],x])).entries()]
    .filter(([id])=>boxes[id]).map(([id,card])=>({...card,id}));
  const events=Object.values(D.events(4)).flat().filter(e=>F.original['event-'+e.sourceId])
    .map(e=>({...e,id:'event-'+e.sourceId}));
  const groups=[roles,facilities,[...D.styles,...(extras?.styles||[])],events];
  F.gallery={groups,portraits,boxes};
  let group=0,index=0,detail=false;
  const current=()=>groups[group][index];
  function focusCard(){
    document.querySelector('.plate-menu .active')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function show(modal='gallery'){
    F.open(modal);
    focusCard();
  }
  window.addEventListener('resize',()=>{if(S.modal==='gallery')focusCard()});
  const description=(label,text)=>`<div class="plate-rule"><strong>${esc(label)}</strong><p>${esc(text)}</p></div>`;
  const page=()=>`${String(index+1).padStart(2,'0')} / ${String(groups[group].length).padStart(2,'0')}`;
  function print(card){
    const [file,w,h,rect,turn]=group===0?[card.operator?'operators.jpg':'roles.jpg',2400,1800,portraits[card.id],0]:F.original[card.id];
    const box=boxes[card.id]||rect, aspect=turn?box[3]/box[2]:box[2]/box[3];
    return `<span class="plate-image ${turn?'sideways':''}" style="--ratio:${aspect}">${crop(file,w,h,box,'plate-source',card.name+' · 原牌')}</span>`;
  }
  function source(c){
    if(c.operator)return '罗德岛特派 · 实拍 09';
    if(group===0)return (D.roles.includes(c)?'基础角色':'企业起始角色')+' · 实拍 08'+(c.id==='elysium'?' · 照片右侧不完整':c.id==='mountain'?' · 照片左侧不完整':'');
    if(group===2)return (c.enterprise?'企业样式':'基础样式')+' · 实拍 11'+(['transit','command','guard'].includes(c.id)?' · 照片右侧不完整':'');
    if(c.id==='bureau')return '《拓荒指南》企业刷分 · 另有黄色、蓝色同效果设施';
    const sheet=F.original[c.id][0];
    if(sheet==='guide-1.jpg')return '《拓荒指南》企业家定制版 1 · 基础牌面';
    if(sheet==='facilities-12.jpg')return '实拍 12';
    return c.id==='mercenary'?'《铸基者》规则书 · 红框为原书标注':'《铸基者》规则书 · 示例牌面';
  }
  function rules(c){
    if(group===0)return description('策略 · '+c.strategyName,c.strategy)+description('计谋 · '+c.tacticName,c.tactic)+
      (c.operator?'<p class="plate-note">企业扩展 · 罗德岛特派获得。只用策略时正常弃牌。</p>':'');
    if(group===1){
      const flavor={red:'红色',blue:'蓝色',yellow:'黄色',wild:'多彩'};
      const price=c.id==='core'?'起始设施':c.id==='extension'?'由物流枢纽追加建设':cost(c.cost)+(c.price!=null?' <em>或</em> '+cost({cash:c.price}):'');
      return `<div class="plate-price">${price}</div>`+description(flavor[c.color]+'设施 · '+c.points+' 分'+(c.unique?' · 唯一':''),c.detail);
    }
    if(group===2)return description((c.level===2?'二级':'一级')+' · 宣告获 '+c.points+' 分',c.detail)+
      '<p class="plate-note">图案可以旋转，多彩设施可代任意颜色。换一组未用过的设施可以再次宣告。同一样式的特殊行动每回合限一次。</p>';
    return `<div class="plate-price">每次采集 ${cost({[c.resource]:c.amount})}${c.sourceId==='ecosystem'?'<em>仅四人局</em>':''}</div>
      <div class="plate-rule"><strong>即时奖励 · 二选一</strong><div class="plate-price">${cost(c.rewards[0])}<em>或</em>${cost(c.rewards[1])}</div></div>
      <p class="plate-note">这里收录了能看清整张正面的两张基础事件。游戏里的试配事件会单独标出。</p>`;
  }
  H.gallery=()=>{group=index=0;show()};
  H.albumTab=value=>{
    if(!groups[+value]||group===+value)return;
    group=+value;index=0;show();
  };
  H.albumCard=value=>{
    if(!groups[group][+value])return;
    index=+value;show();
  };
  H.albumStep=value=>{
    const count=groups[group].length;
    index=(index+Number(value)+count)%count;
    show(S.modal);
  };
  H.albumZoom=()=>{detail=false;show(S.modal==='plate'?'gallery':'plate')};
  let drag=null,ignoreClick=null;
  document.addEventListener('pointerdown',e=>{
    ignoreClick=null;
    if(S.modal!=='plate'||!detail||e.pointerType!=='mouse'||e.button!==0)return;
    const button=e.target.closest('.plate-large');
    if(!button)return;
    const area=button.parentElement;
    button.setPointerCapture?.(e.pointerId);
    drag={area,button,x:e.clientX,y:e.clientY,left:area.scrollLeft,top:area.scrollTop};
  });
  document.addEventListener('pointermove',e=>{
    if(!drag)return;
    const x=e.clientX-drag.x,y=e.clientY-drag.y;
    if(Math.hypot(x,y)<5&&!ignoreClick)return;
    drag.area.scrollLeft=drag.left-x;drag.area.scrollTop=drag.top-y;
    ignoreClick=drag.button;
  });
  document.addEventListener('pointerup',()=>{drag=null});
  document.addEventListener('pointercancel',()=>{drag=ignoreClick=null});
  H.albumDetail=(value,button)=>{
    if(button&&ignoreClick===button){ignoreClick=null;return}
    detail=!detail;
    show('plate');
    const area=document.querySelector('.plate-canvas');
    if(detail&&area)area.scrollLeft=(area.scrollWidth-area.clientWidth)/2;
  };
  const dismiss=H.dismiss;
  H.dismiss=()=>{
    if(S.modal==='plate')return show();
    if(S.modal==='gallery')return F.open('guide');
    return dismiss();
  };
  const controls=()=>`<div class="plate-step">${btn('albumStep','-1',icon('back'),'plain',false,'上一张原牌')}<span>${page()}</span>${btn('albumStep','1',icon('next'),'plain',false,'下一张原牌')}</div>`;
  F.dialogs.gallery=()=>{
    const card=current();
    const tabs=titles.map((name,i)=>btn('albumTab',i,name+(i===2?'':' ')+`<small>${groups[i].length}</small>`,group===i?'active':'',false,name,group===i)).join('');
    const names=groups[group].map((c,i)=>btn('albumCard',i,esc(c.name),i===index?'active':'',false,c.name,i===index)).join('');
    return F.dialog('原牌图鉴',`<div class="plate-tabs">${tabs}</div>
      <div class="plate-main">
        <div class="plate-menu">${names}</div>
        ${btn('albumZoom','',print(card)+icon('expand'),'plate-view',false,'放大查看 '+card.name)}
        <div class="plate-info"><h3>${esc(card.name)}</h3>${rules(card)}<small>${esc(source(card))}</small></div>
      </div>`,btn('dismiss','',icon('back')+'玩法指南','plain')+controls(),'album');
  };
  F.dialogs.plate=()=>{
    const card=current();
    return F.dialog(card.name,`<div class="plate-canvas${detail?' enlarged':''}" tabindex="0">${btn('albumDetail','',print(card),'plate-large',false,detail?'缩回整张':'放大两倍')}</div>`,
      btn('albumZoom','',icon('back')+'图鉴','plain')+btn('albumDetail','',detail?'适应':'2×','plain plate-scale',false,detail?'适应窗口':'两倍细看',detail)+controls(),'album plate-full',source(card));
  };
  document.addEventListener('keydown',e=>{
    if(!['gallery','plate'].includes(S.modal)||e.altKey||e.metaKey||e.ctrlKey||!['ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();H.albumStep(e.key==='ArrowLeft'?-1:1);
  });
})(window.FrontierUI,window.FrontierData);
