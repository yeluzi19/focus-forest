// Dates are archived in China Standard Time on every device.
window.createForestExplorer = function(root, request, names, goPlant) {
  const $ = s => root.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const stamp = t => new Date(t + 8 * 3600000).toISOString();
  const current = () => stamp(Date.now()).slice(0,7);
  const time = t => t ? stamp(t).slice(0,16).replace('T',' ') : '尚未完成';
  const duration=t=>t.quick?'10 秒体验 · 不计分钟':t.mode==='stopwatch'?(t.status==='growing'?'正计时进行中':`正计时 · ${Math.floor((t.finishedAt-t.startedAt)/60000)}分${Math.floor((t.finishedAt-t.startedAt)%60000/1000)}秒`):t.minutes+' 分钟';
  let month=current(), data, filter='all', trees=[], selected=null, signature='', generation=0, zoom=.8, visible=false, loading=false;
  root.innerHTML = `<div class="wood-toolbar"><div class="wood-month"><button id="wood-prev" aria-label="上个月">‹</button><label><span>种植月份</span><input id="wood-month" type="month" min="2000-01" aria-label="选择种植月份"></label><button id="wood-next" aria-label="下个月">›</button><button id="wood-current">本月</button></div><div class="wood-tools"><button id="wood-out" aria-label="缩小森林">−</button><output id="wood-scale"></output><button id="wood-in" aria-label="放大森林">＋</button><button id="wood-home">全景</button></div></div><div class="wood-status" role="status" aria-live="polite"></div><div class="wood-frame"><div class="wood-scroll" tabindex="0" role="region" aria-label="月度森林，触屏滑动或鼠标拖动探索，方向键滚动"><div class="wood-space"><div class="wood-land"><div class="wood-title"></div><div class="wood-days"></div><div class="wood-pond" aria-hidden="true"></div><span class="wood-sign">慢慢生长，自有时光</span></div></div></div><div class="wood-hint">滑动探索 · 点击植物看故事 <span>● 我的　◆ 伙伴</span></div></div><section class="wood-detail" aria-label="植物种植记录"></section><button id="wood-plant" class="text-button">种下下一段时光 ↗</button>`;
  $('#wood-plant').onclick=goPlant;
  function scale(value) {
    const sc=$('.wood-scroll'), old=zoom;
    zoom=Math.max(.2, Math.min(1.4,value));
    $('.wood-land').style.transform=`scale(${zoom})`;
    const width=Math.max(sc.clientWidth,1260*zoom);
    $('.wood-space').style.width=width+'px';
    $('.wood-land').style.left=(width-1260*zoom)/2+'px';
    $('.wood-space').style.height=Number($('.wood-land').dataset.height || 1100)*zoom+'px';
    sc.scrollLeft=(sc.scrollLeft+sc.clientWidth/2)*zoom/old-sc.clientWidth/2;
    sc.scrollTop=(sc.scrollTop+sc.clientHeight/2)*zoom/old-sc.clientHeight/2;
    $('#wood-scale').textContent=Math.round(zoom*100)+'%';
    $('#wood-out').disabled=zoom<=.2; $('#wood-in').disabled=zoom>=1.4;
  }
  function fit(){scale(Math.min(1,$('.wood-scroll').clientWidth/1260,$('.wood-scroll').clientHeight/Number($('.wood-land').dataset.height||1100)));$('.wood-scroll').scrollTo(0,0);}
  $('#wood-in').onclick=()=>scale(zoom+.15); $('#wood-out').onclick=()=>scale(zoom-.15); $('#wood-home').onclick=fit;
  async function load(force=false) {
    if(!data || !visible) return;
    const sig=JSON.stringify([data.forest.id,month,data.forest.totals,data.forest.members.map(m=>[m.isMe,m.active])]);
    if(!force && signature===sig)return;
    signature=sig; const id=++generation; loading=true;
    trees=[]; selected=null; draw();
    try {
      let all=[],page=0, result;
      do {result=await request('forest_month',{month,page:page++}); if(id!==generation)return; all.push(...result.trees);} while(result.more);
      trees=all; selected=trees[0]?.id ?? null; loading=false; draw();
    } catch(e) {if(id!==generation)return;signature='';loading=false;$('.wood-status').textContent=e.message+' 点击重试。';$('.wood-status').onclick=()=>load(true);}
  }
  function draw() {
    $('#wood-month').value=month; $('#wood-month').max=current(); $('#wood-next').disabled=month>=current(); $('#wood-prev').disabled=month<='2000-01';
    const rows=trees.filter(t=>filter==='all'||(filter==='me'?t.isMe:!t.isMe));
    if(!rows.some(t=>t.id===selected))selected=rows[0]?.id??null;
    const days=Number(new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).getUTCDate());
    let height=120;
    const groups=[];
    for(let d=1;d<=days;d++) groups.push(rows.filter(t=>Number(stamp(t.startedAt).slice(8,10))===d));
    const markup=[];
    for(let r=0;r<Math.ceil(days/7);r++) {
      const h=Math.max(180,...groups.slice(r*7,r*7+7).map(g=>50+Math.ceil(g.length/2)*112));
      for(let col=0;col<7;col++) {
        const day=r*7+col+1;if(day>days)break;
        markup.push(`<section class="wood-day" style="left:${40+col*170}px;top:${height}px;width:160px;height:${h-14}px" aria-label="${day}日的植物"><h3>${Number(month.slice(5))}月${day}日</h3><div class="wood-cluster">${groups[day-1].map(t=>`<button class="wood-tree ${t.status==='growing'?'is-growing':''}" data-plant="${esc(t.id)}" aria-pressed="${selected===t.id}" aria-label="${esc(t.grower)}的${esc(names[t.tree]||t.tree)}，${time(t.startedAt)}，${t.status==='growing'?'正在生长':t.quick?'体验树':t.minutes+'分钟'}，查看记录"><img src="/assets/${esc(t.tree)}.png" alt="" loading="lazy" draggable="false"><span>${t.isMe?'●':'◆'} ${esc(t.grower)}</span>${t.status==='growing'?'<small>生长中</small>':t.quick?'<small>体验树</small>':''}</button>`).join('')||'<span class="wood-seed" aria-hidden="true">·</span>'}</div></section>`);
      }
      height+=h;
    }
    $('.wood-days').innerHTML=markup.join(''); $('.wood-title').textContent=month.replace('-','年')+'月 · 我们的林地';
    $('.wood-land').style.height=(height+110)+'px'; $('.wood-land').dataset.height=height+110;
    const total=rows.filter(t=>t.status==='completed'&&!t.quick).reduce((s,t)=>s+t.minutes,0);
    $('.wood-status').textContent=loading?'正在打开这片月度林地…':rows.length?`本月 ${rows.length} 株植物 · ${total} 分钟专注 · 按种下时间（北京时间）从左到右、逐行排列`:'这个月还没有符合筛选条件的植物，林地正等着新的故事。'; $('.wood-status').onclick=null;
    root.querySelectorAll('[data-plant]').forEach(b=>b.onclick=()=>{selected=b.dataset.plant;detail();root.querySelectorAll('[data-plant]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));});
    if(!rows.some(t=>t.id===selected))selected=rows[0]?.id??null;
    detail();scale(zoom);
  }
  function detail() {
    const t=trees.find(t=>t.id===selected);
    $('.wood-detail').innerHTML=t?`<div><span class="eyebrow">这一株的故事</span><h2>${esc(names[t.tree]||t.tree)} <small>${t.status==='growing'?'正在生长':'已长成'}</small></h2><p>${esc(t.goal||'给重要的事一点时间')}</p></div><dl><div><dt>种植人</dt><dd>${esc(t.grower)}${t.isMe?' · 我':''}</dd></div><div><dt>种下时间 · 北京时间</dt><dd>${time(t.startedAt)}</dd></div><div><dt>${t.status==='growing'?(t.mode==='stopwatch'?'自动保存时间':'预计完成'):'完成时间'}</dt><dd>${time(t.finishedAt||t.endsAt)}</dd></div><div><dt>专注时长</dt><dd>${duration(t)}</dd></div></dl>`:'<p>点击森林中的植物，看看是谁在什么时候种下了它。</p>';
  }
  function change(value){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)||value<'2000-01'||value>current()){$('#wood-month').value=month;return;}month=value;signature='';load().then(fit);}
  function step(n){const [y,m]=month.split('-').map(Number); change(new Date(Date.UTC(y,m-1+n,1)).toISOString().slice(0,7));}
  $('#wood-month').onchange=e=>change(e.target.value);$('#wood-prev').onclick=()=>step(-1);$('#wood-next').onclick=()=>step(1);$('#wood-current').onclick=()=>change(current());
  // Native scrolling preserves mobile pinch zoom; mouse users can also drag.
  const sc=$('.wood-scroll');let drag=null,dragged=false;
  sc.addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse'||e.button!==0)return;drag={x:e.clientX,y:e.clientY,left:sc.scrollLeft,top:sc.scrollTop};dragged=false;});
  sc.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.abs(dx)+Math.abs(dy)>6){dragged=true;sc.setPointerCapture(e.pointerId);sc.scrollLeft=drag.left-dx;sc.scrollTop=drag.top-dy;}});
  sc.addEventListener('pointerup',()=>{drag=null;});sc.addEventListener('pointercancel',()=>{drag=null;});sc.addEventListener('click',e=>{if(dragged){e.stopPropagation();e.preventDefault();dragged=false;}},true);
  return {update(next,f,isVisible){const changed=filter!==f;data=next;filter=f;visible=isVisible;if(changed)draw();if(visible)void load();}};
};
