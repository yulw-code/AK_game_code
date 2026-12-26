(function(F){
  'use strict';
  const {btn,icon,esc,roleArt}=F;
  // The catalogue drives setup, room creation, the lobby and its read-only view.
  // Only playable options may enter a new game. A preview is never a rule flag.
  const catalogue=Object.freeze([
    {id:'base',title:'铸基者',tag:'基础版 · 必选',detail:'探索航道，建设移动城市',state:'required'},
    {id:'enterprise',title:'企业扩展',tag:'同盒扩展',detail:'合作企业 · 七选五 · 干员特派',state:'optional'},
    {id:'infected',title:'感染者',tag:'待开放',detail:'后续版本加入',state:'preview'}
  ].map(Object.freeze));
  const optional=catalogue.filter(m=>m.state==='optional');
  const read=plan=>Object.fromEntries(optional.map(m=>[m.id,plan?.[m.id]===true]));
  function toggle(plan,id){
    if(!plan||!optional.some(m=>m.id===id))return false;
    plan[id]=plan[id]!==true;
    return true;
  }
  const active=(plan,m)=>m.state==='required'||(m.state==='optional'&&plan[m.id]===true);
  const name=plan=>catalogue.filter(m=>active(plan,m)).map(m=>m.title).join(' ＋ ');
  const hand=plan=>plan.enterprise?'入场后七选五':'固定五张起手';
  function artwork(id){
    if(id==='enterprise')return `<span class="plan-art" aria-hidden="true">${roleArt('mlynar')}</span>`;
    return `<span class="plan-art" aria-hidden="true"><img src="assets/${id==='base'?'logo':'infected-logo'}.png" alt=""></span>`;
  }
  function item(m,plan,command,readonly){
    const selected=active(plan,m),future=m.state==='preview',fixed=m.state==='required';
    const tag=m.tag+(fixed||future?'':selected?' · 已启用':readonly?' · 未启用':' · 可选');
    const glyph=future?icon('lock'):selected?icon('tick'):'';
    const state=future?'preview':selected?'included':'available';
    const label=[m.title,tag,m.detail].join(' · ');
    const inside=`${artwork(m.id)}<span class="plan-check">${glyph}</span><span class="plan-text">
      <span class="plan-tag">${esc(tag)}</span><b>${esc(m.title)}</b><small>${esc(m.detail)}</small></span>`;
    return btn(command,m.id,inside,`plan-card plan-${m.id} ${state}`,readonly||fixed||future,label)
      .replace('<button ',`<button role="checkbox" aria-checked="${selected}" `);
  }
  function panel(plan,command,{readonly=false,dialog=false}={}){
    const description=readonly?'由房主选择扩展':'勾选这次同行的扩展';
    return `<section class="plan-picker${dialog?' plan-overlay':''}" aria-label="拓荒计划">
      <div class="plan-head">${dialog?'':'<strong>拓荒计划</strong>'}<span>${description}</span></div>
      <div class="plan-set" role="group" aria-label="拓荒计划">${catalogue.map(m=>item(m,plan,command,readonly)).join('')}</div>
      <div class="plan-recap" aria-live="polite">${icon('cards')} <span>${plan.enterprise?'先选合作企业，入场后从七张角色中保留五张。':'基础版直接选起点，每人以相同的五张角色牌开局。'}</span></div>
    </section>`;
  }
  // A checked option stays operable after rendering so keyboard and touch
  // users can change their mind without having to find the control again.
  function focus(command,id){
    if(!optional.some(m=>m.id===id))return;
    document.querySelector(`[data-do="${command}"][data-v="${id}"]`)?.focus({preventScroll:true});
  }
  F.plans=Object.freeze({catalogue,read,toggle,name,hand,panel,focus});
})(window.FrontierUI);
