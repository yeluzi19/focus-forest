(() => {
  'use strict';
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const names = { oak: '晴空橡树', pine: '山间青松', sakura: '晚风樱花' };
  const safeLoad = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (_) { return fallback; } };
  const state = { tab: 'plant', mode: 'team', minutes: 25, tree: 'oak', name: safeLoad('tp-name', '森林旅人'), room: safeLoad('tp-room', null), records: [] };
  const save = () => { try { localStorage.setItem('tp-room', JSON.stringify(state.room));  localStorage.setItem('tp-name', JSON.stringify(state.name)); } catch (_) {} };
  const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const day = time => new Date(time).toLocaleDateString('zh-CN');
  function toast(message) { $('#toast').textContent = message; $('#toast').classList.add('visible'); clearTimeout(toast.timeout); toast.timeout = setTimeout(() => $('#toast').classList.remove('visible'), 2800); }
  function modal(title, html) { $('#modal-title').textContent = title; $('#modal-body').innerHTML = html; $('#modal').hidden = false; $('#modal').querySelector('input, .primary, .modal-close').focus(); }
  function closeModal() { $('#modal').hidden = true; }
  function confirmAction(title, message, callback) { modal(title, `<p>${escape(message)}</p><button class="primary" id="confirm-action">确认结束</button><button class="text-button" id="cancel-action">继续专注</button>`); $('#confirm-action').onclick = () => { closeModal(); callback(); }; $('#cancel-action').onclick = closeModal; }
  function tab(name) { state.tab = name; $$('.page').forEach(p => p.hidden = p.id !== name); $$('nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === name)); $('#breadcrumb').textContent = ({plant:'专注种树',forest:'我的森林',friends:'一起生长',me:'我的足迹'})[name]; renderHistory(); window.scrollTo({top:0,behavior:'smooth'}); }

  let offset = 0, polling = false, busy = false;
  async function api(action, payload = {}) {
    const response = await fetch('/api', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,code:state.room?.code,...payload})});
    const result = await response.json();
    if(!result.ok)throw new Error(result.error || '网络繁忙，请重试');
    offset = result.serverNow - Date.now();
    if(result.room){state.room=result.room;save();}
    if(result.records){state.records=result.records;}
    return result;
  }
  async function run(fn){if(busy)return;busy=true;try{await fn();}catch(e){toast(e.message || '连接失败，请重试');}finally{busy=false;render();}}
  async function refresh(){if(polling||busy||!state.room)return;polling=true;const before=state.room.status;try{await api('get');if(state.room.status==='finished'&&before!=='finished'){await api('stats');toast(state.room.failed?'本轮专注结束，下次再一起种树。':'专注完成，你的小森林多了一棵树 🌱');}render();renderHistory();}catch(e){$('#room-tip').textContent='同步暂时中断，正在重试…';}finally{polling=false;}}
  async function invite(){const link=location.origin+'/?room='+state.room.code;try{await navigator.clipboard.writeText(link);toast('邀请链接已复制，发给好友就能一起种树。');}catch(e){modal('邀请好友一起种树','<p>复制下面的邀请链接，发送给好友：</p><input id="invite-url" readonly aria-label="邀请链接">');$('#invite-url').value=link;}}
  function render() {
    if (state.room) { state.tree = state.room.tree; state.minutes = state.room.minutes; state.mode = state.room.mode; }
    $$('[data-mode]').forEach(b => { b.classList.toggle('active', b.dataset.mode === state.mode); b.disabled = !!state.room; });
    $$('[data-minutes]').forEach(b => b.classList.toggle('selected', +b.dataset.minutes === state.minutes));
    $$('[data-tree]').forEach(b => b.classList.toggle('chosen', b.dataset.tree === state.tree));
    $('#hero-tree').src = `/assets/${state.tree}.png`;
    $('#tree-label').textContent = `NO. 0${Object.keys(names).indexOf(state.tree) + 1} / ${names[state.tree]}`;
    $('#create').innerHTML = state.mode === 'team' ? '创建房间，邀请好友 <span>↗</span>' : '种下小树，开始专注 <span>↗</span>';
    $('#join-open').hidden = state.mode !== 'team';
    $('#together-note').innerHTML = state.mode === 'team' ? '独自走得快，一起走得远。<small>邀请 1–3 位好友，种下共同的专注时光。</small>' : '和自己相处，也是一件美好的事。<small>放下手机，给当下一个完整的拥抱。</small>';
    $('#preparation').hidden = !!state.room; $('#room-panel').hidden = !state.room;
    $('#quick-demo').disabled = !!state.room;
    $('#account-name').innerHTML = `${escape(state.name)}<small>今天也要好好生活</small>`;
    $('#profile-name').textContent = state.name;
    const r = state.room;
    if (r) {
      $('#room-code').textContent = r.code;
      $('#members').innerHTML = r.members.map((m,i) => `<div class="room-member"><div class="avatar">${escape(m.name[0])}</div>${escape(m.name)}${m.isMe ? ' · 我' : ''}<small>${r.status === 'waiting' ? (m.ready ? '已准备' : '待准备') : m.failed ? '已放弃' : r.status === 'finished' ? '已长成' : '专注中'}</small></div>`).join('');
      $('#simulate').hidden = r.status !== 'waiting' || r.mode === 'solo'; $('#simulate').disabled = false;
      $('#start').hidden = r.status === 'growing'; $('#start').disabled = busy || (r.status === 'waiting' && r.isOwner && (r.mode === 'team' && r.members.length < 2 || r.members.some(m=>!m.ready)));
      $('#start').textContent = r.status === 'finished' ? (r.failed ? '再试一次，重新种树 →' : '收下小树，再种一棵 →') : r.isOwner ? '一起开始专注 ↗' : r.members.find(m=>m.isMe)?.ready ? '取消准备' : '我准备好了 ✓';
      $('#leave').hidden = r.status === 'growing' && r.failed;
      $('#leave').textContent = r.status === 'growing' ? '提前结束' : r.status === 'finished' ? '查看我的森林 →' : '离开房间';
      $('#room-tip').textContent = r.status === 'waiting' ? (r.isOwner ? '分享邀请链接给好友，所有人准备后即可开始。' : '点击准备，等房主带大家一起开始。') : r.status === 'finished' ? (r.failed ? '这次没有长成，下次再来。伙伴的树仍然会生长。' : '专注已完成，小树已经放进你的森林。') : r.failed ? '没关系，下一次再好好生长。' : '让小树陪着你，安心做一件喜欢的事。';
    }
    $('#hero-tree').classList.toggle('withered', !!(r && r.failed));
    renderStats(); tick();
  }
  function tick() {
    const r = state.room;
    if (r && r.status === 'growing' && Date.now()+offset >= r.endsAt) {
      refresh();
      $('#timer').textContent='00:00'; return;
    }
    const seconds = r ? r.status === 'finished' ? 0 : r.status === 'growing' ? Math.max(0, Math.ceil((r.endsAt - Date.now() - offset) / 1000)) : r.minutes * 60 : state.minutes * 60;
    $('#timer').textContent = `${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
    $('#progress-fill').style.width = r ? r.status === 'finished' ? '100%' : r.status === 'growing' ? `${Math.min(100,(1 - seconds / r.duration)*100)}%` : '0' : '0';
    $('#status').textContent = r ? ({waiting:'等待伙伴，一起出发',growing:r.failed?'下次再好好生长':'正在生长，请保持专注',finished:'一段专注，圆满结束'})[r.status] : '准备开始一段好时光';
    $('#caption').textContent = r && r.failed ? '没关系，下一次再好好生长' : r && r.status === 'finished' ? '时间有了形状，森林多了一棵树' : r && r.status === 'growing' ? '你在专注，树也在悄悄长大' : '放下纷扰，留一点时间给自己';
  }
  function renderStats() {
    const success = state.records.filter(r => r.success), real = success.filter(r => !r.quick);
    $('#today-minutes').textContent = real.filter(r => day(r.date) === day(Date.now())).reduce((s,r)=>s+r.minutes,0);
    $('#total-trees').textContent = success.length; $('#team-trees').textContent = success.filter(r => r.teamSize>1).length;
    $('#forest-summary').textContent = `已种下 ${success.length} 棵树 · 累计专注 ${real.reduce((s,r)=>s+r.minutes,0)} 分钟 · 体验树不计入专注分钟`;
    $('#profile-stats').textContent = `${success.length} 棵树　 /　${real.reduce((s,r)=>s+r.minutes,0)} 分钟　 /　${success.filter(r=>r.teamSize>1).length} 棵一起种`;
  }
  function history(rows) { return rows.length ? rows.map(r=>`<div class="history-row"><img src="/assets/${r.tree}.png" alt="${names[r.tree]}"><div><h3>${r.success ? '种下了一棵' + names[r.tree] : '本次专注提前结束'}${r.quick ? ' · 体验树' : ''}</h3><p>${r.teamSize>1 ? '和 '+r.companions.map(escape).join('、') : '独自生长'} · ${r.quick ? '10 秒演示' : r.minutes+' 分钟'}</p></div><span>${day(r.date)}</span></div>`).join('') : '<div class="empty">还没有足迹，下一棵树会在这里等你。</div>'; }
  function renderHistory() {
    const good = state.records.filter(r=>r.success);
    $('#forest-grid').innerHTML = good.length ? good.map(r=>`<article class="forest-item"><img src="/assets/${r.tree}.png" alt="${names[r.tree]}"><h3>${names[r.tree]}</h3><p>${day(r.date)} · ${r.quick?'体验树':r.minutes+' 分钟'}</p><p>${r.teamSize>1?'一起种下':'独自生长'}</p></article>`).join('') : '<div class="empty"><img src="/assets/oak.png" alt="一棵等待种下的树"><h3>森林的故事，从第一棵树开始</h3><p>完成一次专注，在这里遇见你的树。</p><button class="primary" id="empty-plant">去种第一棵树 ↗</button></div>';
    if ($('#empty-plant')) $('#empty-plant').onclick = ()=>tab('plant');
    $('#team-history').innerHTML = history(state.records.filter(r=>r.teamSize>1));
    $('#all-history').innerHTML = history(state.records); renderStats();
  }
  async function start() { await api('start'); render(); toast('小树已经种下，开始你的专注时光。'); }
  function clearRoom() { state.room = null; save(); render(); }
  function rename() { modal('起一个森林昵称','<p>给森林旅人起一个喜欢的名字。</p><input id="name-input" maxlength="12" aria-label="昵称"><button class="primary" id="save-name">保存昵称</button>'); $('#name-input').value = state.name; $('#save-name').onclick = () => { state.name = $('#name-input').value.trim().slice(0,12)||'森林旅人'; save(); render(); closeModal(); }; }
  $$('nav button').forEach(b=>b.onclick=()=>tab(b.dataset.tab));
  $$('[data-mode]').forEach(b=>b.onclick=()=>{ if (!state.room) {state.mode=b.dataset.mode;render();} });
  $$('[data-minutes]').forEach(b=>b.onclick=()=>{state.minutes=+b.dataset.minutes;render();});
  $$('[data-tree]').forEach(b=>b.onclick=()=>{state.tree=b.dataset.tree;render();});
  $('#create').onclick=()=>run(async()=>{if(state.room)return;await api('create',{mode:state.mode,minutes:state.minutes,tree:state.tree,name:state.name,quick:$('#quick-demo').checked});if(state.room.mode==='solo'&&state.room.status==='waiting')await start();render();});
  $('#simulate').onclick=invite;
  $('#start').onclick=()=>run(async()=>{const r=state.room;if(r.status==='finished'){await api('leave');clearRoom();}else if(r.isOwner)await start();else await api('ready');});
  $('#leave').onclick=()=>{const r=state.room;if(!r)return;if(r.status==='growing'){confirmAction('要提前离开吗？','这棵树将无法长成，好友的专注不受影响。你仍可等待本轮结束。',()=>run(async()=>{await api('giveup');render();}));}else run(async()=>{await api('leave');clearRoom();await api('stats');if(r.status==='finished')tab('forest');});};
  $('#copy-code').onclick=async()=>{try{await navigator.clipboard.writeText(state.room.code);toast('房间码已复制：'+state.room.code);}catch(e){toast('房间码：'+state.room.code);}};
  function joinModal(code=''){
    if(state.room && state.room.code!==code){toast('请先完成或离开当前房间');return;}
    if(state.room && state.room.code===code){tab('plant');return;}
    modal('加入好友的小森林','<p>输入好友的 6 位房间码，约一段一起专注的时光。</p><input id="join-name" maxlength="12" placeholder="你的森林昵称" aria-label="森林昵称"><input id="join-code" maxlength="6" inputmode="numeric" placeholder="6 位房间码" aria-label="房间码"><button class="primary" id="join-submit">加入房间 →</button>');
    $('#join-name').value=state.name;$('#join-code').value=code;
    $('#join-submit').onclick=()=>run(async()=>{const roomCode=$('#join-code').value.trim();if(!/^\d{6}$/.test(roomCode))throw new Error('请输入 6 位房间码');state.name=$('#join-name').value.trim().slice(0,12)||'森林旅人';await api('join',{code:roomCode,name:state.name});save();closeModal();tab('plant');window.history.replaceState({},'',location.pathname);});
  }
  $('#join-open').onclick=()=>joinModal();
  $('#rules').onclick=()=>{modal('让专注慢慢生长','<p>支持独自专注或 2–4 人组队。好友全部准备后，由房主开始计时。完成专注，就能收获一棵树。</p><p>提前放弃只影响自己的树。允许锁屏和切换后台，请自觉保持专注。</p><p>创建房间后，复制邀请链接发送给好友。也可开启「10 秒体验模式」快速走完流程；体验树单独标记，不累计专注分钟。森林身份保存在当前浏览器，清除网站数据或换设备会产生新身份。</p>');};
  $('#rename').onclick=rename;$('#rename-profile').onclick=rename;$('#friends-create').onclick=()=>tab('plant');$('#modal-close').onclick=closeModal;
  $('#modal').onclick=e=>{if(e.target===$('#modal'))closeModal();};
  document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal();});
  render();renderHistory();setInterval(tick,500);setInterval(refresh,4000);document.addEventListener('visibilitychange',()=>{tick();if(!document.hidden)refresh();});
  (async()=>{try{await api('login');if(state.room){try{await api('get');}catch(e){clearRoom();}}await api('stats');render();renderHistory();const code=new URLSearchParams(location.search).get('room');if(code&&/^\d{6}$/.test(code))joinModal(code);}catch(e){toast(e.message);}})();
})();
