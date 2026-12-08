(() => {
  "use strict";
  const $ = (s) => document.querySelector(s),
    $$ = (s) => [...document.querySelectorAll(s)],
    plants = window.TongpinPlants,
    names = Object.fromEntries(plants.map((p) => [p.id, p.name]));
  const load = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const prefs = load("tp-forest-preferences", {});
  const goalTypes = ["学习", "运动", "休息", "阅读"];
  const state = {
    tab: "plant",
    minutes: prefs.minutes || 25,
    tree: names[prefs.tree] ? prefs.tree : "oak",
    data: null,
    ready: false,
    filter: "all",
    busy: false,
    healthy: false,
    goalType: [...goalTypes, "自定义"].includes(prefs.goalType) ? prefs.goalType : "学习",
    customGoal: typeof prefs.customGoal === "string" ? prefs.customGoal.slice(0,120) : "",
    mode: prefs.mode === "stopwatch" ? "stopwatch" : "countdown",
  };
  let offset = 0,
    flight = null,
    pollTimer,
    failures = 0,
    seenNotes = null,
    lastActive = null,
    remotePrefs = "",
    dirtyPrefs = false,
    returnFocus = null,
    inviteContext = null;
  const escape = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const remaining = (end) =>
    Math.max(0, Math.ceil((end - Date.now() - offset) / 1000));
  const clock = (s) =>
    `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  const date = (t) => new Date(t).toLocaleDateString("zh-CN");
  const day = (t) => new Date(t).toLocaleDateString("zh-CN");
  const durationLabel = t => t.quick ? '10秒体验树' : t.mode === 'stopwatch' ? (t.status==='growing' ? '正计时' : '正计时 · '+Math.floor((t.finishedAt-t.startedAt)/60000)+'分'+Math.floor((t.finishedAt-t.startedAt)%60000/1000)+'秒') : t.minutes+' 分钟';
  function toast(message) {
    $("#toast").textContent = message;
    $("#toast").classList.add("visible");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(
      () => $("#toast").classList.remove("visible"),
      4500,
    );
  }
  function modal(title, html) {
    returnFocus = document.activeElement;
    $("#modal-title").textContent = title;
    $("#modal-body").innerHTML = html;
    $("#modal-error").textContent = "";
    $("#modal").hidden = false;
    (
      $("#modal-body").querySelector("input,button") || $("#modal-close")
    ).focus();
  }
  function closeModal() {
    $("#modal").hidden = true;
    $("#modal-body").innerHTML = "";
    inviteContext = null;
    if (returnFocus?.isConnected) returnFocus.focus();
  }
  function tab(name) {
    state.tab = name;
    $$(".page").forEach((p) => (p.hidden = p.id !== name));
    $$("nav button").forEach((b) =>
      b.classList.toggle("active", b.dataset.tab === name),
    );
    $("#breadcrumb").textContent = {
      plant: "专注种树",
      forest: "我们的森林",
      friends: "森林伙伴",
      me: "我的足迹",
    }[name];
    window.scrollTo({ top: 0, behavior: "smooth" });
    renderLists();
  }
  function savePrefs() {
    try {
      localStorage.setItem(
        "tp-forest-preferences",
        JSON.stringify({ minutes: state.minutes, tree: state.tree, goalType: state.goalType, customGoal: state.customGoal, mode: state.mode }),
      );
    } catch {}
  }
  async function request(action, payload = {}) {
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 12000),
      start = Date.now();
    try {
      const response = await fetch("/api", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
        signal: controller.signal,
      });
      const type = response.headers.get("Content-Type") || "";
      if (!type.includes("application/json"))
        throw new Error("连接返回了异常页面，请检查网络后重试。");
      const result = await response.json();
      if (!result.ok) throw new Error(result.error || "同步失败，请重试。");
      if (result.serverNow)
        offset = result.serverNow - (start + Date.now()) / 2;
      if (result.forest) apply(result);
      return result;
    } catch (e) {
      if (e.name === "AbortError")
        throw new Error("连接超时。操作可能已生效，请先重试同步确认。");
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
  function apply(data) {
    const old = lastActive;
    state.data = data;
    state.ready = true;
    state.healthy = true;
    failures = 0;
    lastActive = data.active?.id || null;
    const p = data.me.preferences || {},
      signature = JSON.stringify(p);
    if (signature !== remotePrefs && !dirtyPrefs) {
      if (Number.isInteger(p.minutes)) state.minutes = p.minutes;
      if (names[p.tree]) state.tree = p.tree;
      if (p.mode === 'stopwatch' || p.mode === 'countdown') state.mode=p.mode;
      remotePrefs = signature;
      savePrefs();
    }
    if (old && !data.active) {
      const record = data.records.find((r) => r.id === old);
      if (record?.status === "completed")
        toast("专注完成，你们的森林又多了一棵树。");
    }
    const notes = new Set(data.notifications.map((n) => n.id));
    if (seenNotes) {
      const fresh = data.notifications.filter(
        (n) => !seenNotes.has(n.id) && !n.read_at,
      );
      if (fresh.length) toast(fresh[0].body);
    }
    seenNotes = notes;
    render();
    renderLists();
  }
  function schedule() {
    clearTimeout(pollTimer);
    if (document.hidden) return;
    const growing = state.data?.forest.members.some((m) => m.active);
    pollTimer = setTimeout(
      sync,
      failures
        ? Math.min(30000, 4000 * 2 ** Math.min(failures, 3))
        : growing
          ? 4000
          : 12000,
    );
  }
  async function sync() {
    if (flight || state.busy) {
      schedule();
      return flight;
    }
    flight = (async () => {
      try {
        await request("snapshot");
      } catch (e) {
        state.healthy = false;
        failures++;
        $("#connection-banner span").textContent =
          e.message + " 正在显示最近一次同步状态。";
        $("#connection-banner").hidden = false;
        renderConnection();
      } finally {
        flight = null;
        schedule();
      }
    })();
    return flight;
  }
  async function run(fn) {
    if (state.busy) return false;
    state.busy = true;
    renderControls();
    $("#modal-error").textContent = "";
    try {
      if (flight) await flight;
      await fn();
      return true;
    } catch (e) {
      if (!$("#modal").hidden) $("#modal-error").textContent = e.message;
      toast(e.message || "连接失败，请重试。");
      return false;
    } finally {
      state.busy = false;
      render();
      schedule();
    }
  }
  function renderConnection() {
    $("#sync-now").classList.toggle("disconnected", !state.healthy);
    $("#sync-now span").textContent = state.healthy
      ? "森林已同步"
      : state.ready
        ? "连接待恢复"
        : "正在连接森林…";
    if (state.healthy) $("#connection-banner").hidden = true;
  }
  function renderControls() {
    const active = state.data?.active,
      locked = !!active || state.busy;
    const mode=active?.mode || state.mode, stopwatch=mode==='stopwatch';
    $$('[data-mode]').forEach(b=>{b.disabled=locked;b.setAttribute('aria-pressed',String(b.dataset.mode===mode));});
    $('.durations').hidden=stopwatch;$('#duration-title').hidden=stopwatch;
    $('#custom-minutes').closest('label').hidden=stopwatch;
    $('#stopwatch-tip').hidden=!stopwatch;$('.demo-control').hidden=stopwatch;
    $('#finish-stopwatch').hidden=!active||!stopwatch;$('#finish-stopwatch').disabled=state.busy;
    if(state.data){const account=state.data.me.account;$('#auth-open').textContent=account?'我的账号':'登录 / 注册';$('#account-title').textContent=account?'已登录：'+account:'为你的森林设置账号';$('#account-description').textContent=account?'在其他设备输入同一账号和密码，继续照顾同一片森林。':'在当前浏览器注册，会保留已有森林、伙伴和记录。其他设备登录同一账号即可继续。';$('#account-register').hidden=!!account;$('#account-login').hidden=!!account;$('#account-password').hidden=!account;$('#account-logout').hidden=!account;}
    if(state.data){$('#iphone-status').textContent=!state.data.me.account?'请先注册或登录，再建立自己的自动化连接。':state.data.me.iphoneAutomation?'状态查询凭证有效至 '+date(state.data.me.iphoneAutomation)+'；是否已配置手机自动化需在快捷指令中确认。':'尚未建立自动化连接。';$('#iphone-revoke').disabled=!state.data.me.iphoneAutomation||state.busy;$('#iphone-configure').disabled=state.busy;}
    $$("[data-minutes],[data-tree]").forEach((b) => (b.disabled = locked));
    $("#custom-minutes").disabled = locked;
    $("#goal").disabled = locked;
    $("#goal-type").disabled = locked;
    const goalType = active ? (goalTypes.includes(active.goal) ? active.goal : "自定义") : state.goalType;
    $("#goal-type").value = goalType;
    $("#custom-goal-field").hidden = goalType !== "自定义";
    if (document.activeElement !== $("#goal")) $("#goal").value = active ? active.goal : state.customGoal;
    $("#quick-demo").disabled = locked;
    $("#plant-start").disabled =
      !state.ready ||
      state.busy ||
      !!active ||
      !Number.isInteger(state.minutes) ||
      state.minutes < 1 ||
      state.minutes > 180 ||
      (state.goalType === "自定义" && !state.customGoal.trim());
    $("#plant-start").textContent = active
      ? "这棵树正在生长"
      : state.busy
        ? "正在和森林确认…"
      : "种下植物，开始专注 ↗";
    $("#abandon").hidden = !active;
    $("#abandon").disabled = state.busy;
    $$("[data-minutes]").forEach((b) =>
      b.classList.toggle(
        "selected",
        +b.dataset.minutes === (active?.minutes || state.minutes),
      ),
    );
    $$("[data-tree]").forEach((b) => {
      b.classList.toggle(
        "chosen",
        b.dataset.tree === (active?.tree || state.tree),
      );
      b.setAttribute("aria-pressed", String(b.dataset.tree === (active?.tree || state.tree)));
    });
    const chosenPlant = plants.find((p) => p.id === (active?.tree || state.tree));
    $("#plant-description").textContent = `${chosenPlant.note} · 建议 ${chosenPlant.minutes} 分钟（可自选时长）`;
    if (document.activeElement !== $("#custom-minutes"))
      $("#custom-minutes").value = active?.minutes || state.minutes;
    if (active && document.activeElement !== $("#goal"))
      $("#goal").value = active.goal;
    $("#invite-create").disabled = state.busy || !state.ready;
    $("#invite-create").hidden = (state.data?.forest.members.length || 0) >= 2;
  }
  function memberMarkup(member) {
    const active = member.active;
    return `<article class="companion-card ${active ? "growing-member" : ""}"><div class="companion-top"><span class="avatar">${escape(member.name[0])}</span><div><h3>${escape(member.name)}${member.isMe ? " <small>· 我</small>" : ""}</h3><span class="member-state">${active ? "正在种树" : "暂未种树 · 按自己的节奏来"}</span></div>${active ? `<img src="/assets/${active.tree}.png" alt="${names[active.tree]}">` : '<span class="rest-leaf">✧</span>'}</div>${active ? `<div class="member-detail"><span>${names[active.tree]} · ${durationLabel(active)}</span><b class="member-countdown" ${active.mode==='stopwatch'?'data-start="'+active.startedAt+'"':'data-end="'+active.endsAt+'"'}></b></div><p class="member-goal">${escape(active.goal || "正在给重要的事一点时间")}</p>` : '<p class="member-goal">森林一直都在，不用等对方开始。</p>'}</article>`;
  }
  function render() {
    const data = state.data,
      active = data?.active,
      tree = active?.tree || state.tree;
    $("#hero-tree").src = `/assets/${tree}.png`;
    $("#hero-tree").alt = `${names[tree]}生长在一小块浮岛上`;
    $("#tree-label").textContent =
      `NO. ${String(Object.keys(names).indexOf(tree) + 1).padStart(2, "0")} / ${names[tree]}`;
    if (data) {
      $("#account-name").innerHTML =
        `${escape(data.me.name)}<small>各自专注，一起生长</small>`;
      $("#profile-name").textContent = data.me.name;
      $("#forest-count").textContent =
        `${data.forest.members.length} / 2 位森林伙伴`;
      const markup =
        data.forest.members.map(memberMarkup).join("") +
        (data.forest.members.length === 1
          ? '<button class="empty-companion" id="invite-from-card"><span>＋</span><b>森林里，为一个人留着位置</b><small>邀请伙伴，分享各自的专注时光 ↗</small></button>'
          : "");
      $("#home-members").innerHTML = markup;
      $("#friend-members").innerHTML = markup.replace(
        'id="invite-from-card"',
        'id="invite-from-friends"',
      );
      if ($("#invite-from-card"))
        $("#invite-from-card").onclick = () => void openInvite();
      if ($("#invite-from-friends"))
        $("#invite-from-friends").onclick = () => void openInvite();
      const partner = data.forest.members.find((m) => !m.isMe);
      $("#partner-title").textContent = partner
        ? `和 ${partner.name}，在同一片森林生长。`
        : "森林里，还为一个人留着位置。";
      $("#join-open").hidden = !!partner;
      $("#invite-revoke").hidden = !!partner;
      $("#disconnect").hidden = !partner;
    }
    $("#independent-tip").textContent = active
      ? active.quick
        ? "这是一棵体验树，不计入正式专注分钟。"
        : "你的倒计时独立运行。提前结束不会影响伙伴的树。"
      : "直接开始，你的树会种在这片森林。伙伴随时可以按自己的节奏开始。";
    renderControls();
    renderConnection();
    tick();
  }
  function tick() {
    const active = state.data?.active,
      duration = active
        ? active.quick
          ? 10
          : active.minutes * 60
        : state.minutes * 60;
    const stopwatch=(active?.mode||state.mode)==='stopwatch';
    const seconds = stopwatch ? (active ? Math.max(0,Math.floor((Math.min(Date.now()+offset,active.endsAt)-active.startedAt)/1000)) : 0) : active
      ? Math.min(duration, remaining(active.endsAt))
      : Math.max(0, state.minutes * 60);
    $("#timer").textContent = clock(seconds);
    $('#timer').setAttribute('aria-label',stopwatch?'我的专注已用时间':'我的专注剩余时间');
    $("#progress-fill").style.width = active && !stopwatch
      ? `${Math.min(100, (1 - seconds / duration) * 100)}%`
      : "0";
    $("#status").textContent = active
      ? stopwatch ? "正计时 · 慢慢生长" : seconds
        ? "我的小树正在生长"
        : "正在确认收获，请稍候"
      : state.ready
        ? "准备开始一段好时光"
        : "正在打开森林";
    $("#caption").textContent = active
      ? active.goal || "你在专注，树也在悄悄长大"
      : "放下纷扰，留一点时间给自己";
    $$(".member-countdown").forEach(
      (el) => (el.textContent = el.dataset.start ? clock(Math.max(0,Math.floor((Date.now()+offset-Number(el.dataset.start))/1000)))+' 已专注' : clock(remaining(Number(el.dataset.end)))),
    );
  }
  function forestCard(tree) {
    return `<article class="forest-item ${tree.status === "growing" ? "growing-tree" : ""}"><span class="tree-owner">${escape(tree.grower)}${tree.isMe ? " · 我" : ""}</span><img src="/assets/${tree.tree}.png" alt="${names[tree.tree]}"><h3>${names[tree.tree]}</h3><p>${tree.status==='growing'?'正在生长':date(tree.finishedAt)} · ${durationLabel(tree)}</p><p class="tree-goal">${escape(tree.goal || "给重要的事一点时间")}</p></article>`;
  }
  function personalRows() {
    const data = state.data;
    if (!data) return [];
    return [
      ...data.records,
      ...data.legacyRecords.map((r) => ({
        id: `old-${r.id}`,
        tree: r.tree,
        minutes: r.minutes,
        quick: r.quick,
        status: r.success ? "completed" : "abandoned",
        goal: "旧版专注记录",
        startedAt: r.date - (r.quick ? 10 : r.minutes * 60) * 1000,
        finishedAt: r.date,
        grower: data.me.name,
        isMe: true,
        legacy: true,
      })),
    ].sort((a, b) => b.finishedAt - a.finishedAt);
  }
  function renderLists() {
    if (!state.data) return;
    const data = state.data,
      records = personalRows(),
      good = records.filter((r) => r.status === "completed"),
      real = good.filter((r) => !r.quick);
    $("#today-minutes").textContent = real
      .filter((r) => day(r.finishedAt) === day(Date.now()))
      .reduce((s, r) => s + r.minutes, 0);
    $("#total-trees").textContent = good.length;
    $("#shared-trees").textContent = data.forest.totals.trees;
    $("#profile-stats").textContent =
      `${good.length} 棵已收获　 /　${real.reduce((s, r) => s + r.minutes, 0)} 分钟　 /　体验树不计入分钟`;
    $("#forest-summary").textContent =
      `同一片森林 · ${data.forest.members.length} 位伙伴 · ${data.forest.totals.trees} 棵已长成 · ${data.forest.totals.minutes} 分钟专注 · 体验树单独标记`;
    const all = [
        ...data.forest.members.filter((m) => m.active).map((m) => m.active),
        ...data.forest.trees,
      ],
      filtered = all.filter(
        (t) =>
          state.filter === "all" || (state.filter === "me" ? t.isMe : !t.isMe),
      );
    explorer.update(data, state.filter, state.tab === "forest");
    $("#home-forest").innerHTML = all.length
      ? all.slice(0, 6).map(forestCard).join("")
      : '<div class="forest-empty-note">第一棵树，还在等一段认真度过的时间。完成专注后，你和伙伴的树都会出现在这里。</div>';
    if ($("#empty-plant")) $("#empty-plant").onclick = () => tab("plant");
    $("#all-history").innerHTML = records.length
      ? records
          .map(
            (r) =>
              `<div class="history-row"><img src="/assets/${r.tree}.png" alt="${names[r.tree]}"><div><h3>${r.status === "completed" ? "收获一棵" + names[r.tree] : "提前结束，下一次再生长"}${r.quick ? " · 体验树" : ""}</h3><p>${escape(r.goal || "给重要的事一点时间")} · ${durationLabel(r)}</p></div><span>${date(r.finishedAt)}</span></div>`,
          )
          .join("")
      : '<div class="empty">还没有足迹。下一棵树会在这里等你。</div>';
    $("#notifications").innerHTML = data.notifications.length
      ? data.notifications
          .map(
            (n) =>
              `<div class="notification ${n.read_at ? "" : "unread"}"><span>${n.read_at ? "" : "● "}${escape(n.body)}</span><small>${new Date(n.created_at).toLocaleString("zh-CN")}</small></div>`,
          )
          .join("")
      : '<div class="empty">暂时没有消息，安心照顾你的小树吧。</div>';
  }
  async function copy(text, input, success) {
    try {
      await navigator.clipboard.writeText(text);
      toast(success);
    } catch {
      input?.focus();
      input?.select();
      toast("请长按或手动复制已选中的内容。");
    }
  }
  function confirm(title, message, label, fn) {
    modal(
      title,
      `<p>${escape(message)}</p><button class="primary" id="confirm-action">${escape(label)}</button><button class="text-button" id="cancel-action">再想一想</button>`,
    );
    $("#cancel-action").onclick = closeModal;
    $("#confirm-action").onclick = () =>
      void run(async () => {
        await fn();
        closeModal();
      });
  }
  async function openInvite() {
    await run(async () => {
      const r = await request("invite_create"),
        link = location.origin + "/#invite=" + r.invitation.token;
      modal(
        "邀请你，在同一片森林生长",
        '<p>把下面的邀请链接发给伙伴。对方确认加入后，你们各自开始种树，就能看到彼此的状态、目标和收获。</p><input id="invite-url" readonly aria-label="森林邀请链接"><button class="primary" id="copy-invite">复制森林邀请链接</button><p class="subtle">24小时有效，仅限一位伙伴。重新生成会使之前未使用的邀请失效。</p>',
      );
      $("#invite-url").value = link;
      $("#copy-invite").onclick = () =>
        void copy(
          link,
          $("#invite-url"),
          "邀请已复制，发给伙伴后等待对方确认。",
        );
    });
  }
  function parseInvite(text) {
    const s = text.trim();
    try {
      const u = new URL(s);
      return (
        new URLSearchParams(u.hash.slice(1)).get("invite") ||
        u.searchParams.get("invite") ||
        ""
      );
    } catch {
      return s.toLowerCase();
    }
  }
  function joinModal(prefill = "") {
    modal(
      "加入同一片森林",
      '<p>粘贴伙伴的森林邀请链接或完整邀请码。</p><input id="join-token" aria-label="森林邀请链接或邀请码" placeholder="粘贴邀请链接"><button class="primary" id="preview-invite">查看邀请</button>',
    );
    $("#join-token").value = prefill;
    $("#preview-invite").onclick = () =>
      void run(async () => {
        const raw = parseInvite($("#join-token").value);
        if (/^[a-f0-9]{64}$/.test(raw))
          throw new Error(
            "这不是森林邀请。跨设备同步请使用账号密码登录；加入伙伴需要森林邀请链接。",
          );
        const result = await request("invite_preview", { token: raw });
        inviteContext = raw;
        if (result.invitation.alreadyJoined) {
          closeModal();
          tab("forest");
          toast("你已经在这片森林里了。");
          return;
        }
        modal(
          "有人在森林里等你",
          `<p><b>${result.invitation.names.map(escape).join("、")}</b> 邀请你来到同一片森林。</p><p>双方各自选择时长、独立种树。加入后可互相查看种树状态、专注目标和已完成记录；你当前这片个人森林的树也会移入共同森林。</p><label class="sharing-consent"><input id="confirm-sharing" type="checkbox">我确认加入，并同意双方查看上述信息</label><button class="primary" id="accept-invite" disabled>确认加入这片森林</button>`,
        );
        inviteContext = raw;
        $("#confirm-sharing").onchange = (e) =>
          ($("#accept-invite").disabled = !e.target.checked);
        $("#accept-invite").onclick = () =>
          void run(async () => {
            await request("invite_accept", {
              token: inviteContext,
              confirmSharing: $("#confirm-sharing").checked,
            });
            closeModal();
            tab("forest");
            toast("你们已连接。现在可以各自按自己的节奏种树。");
          });
      });
  }
  function rename() {
    modal(
      "起一个森林昵称",
      '<p>伙伴和你自己的设备都会看到这个名字。</p><input id="name-input" maxlength="12" aria-label="森林昵称"><button class="primary" id="save-name">保存昵称</button>',
    );
    $("#name-input").value = state.data?.me.name || "";
    $("#save-name").onclick = () =>
      void run(async () => {
        await request("rename", { name: $("#name-input").value });
        closeModal();
      });
  }
  function exportRecords() {
    const cell = (v) =>
      '"' +
      String(v ?? "")
        .replace(/^[\s]*[=+@-]/, (m) => "'" + m)
        .replace(/"/g, '""') +
      '"';
    const lines = [
      [
        "开始时间",
        "结束时间",
        "树种",
        "专注目标",
        "计划分钟",
        "计时方式",
        "结果",
        "体验树",
      ],
      ...personalRows().map((r) => [
        new Date(r.startedAt).toISOString(),
        new Date(r.finishedAt).toISOString(),
        names[r.tree],
        r.goal,
        r.minutes,
        r.mode==='stopwatch'?'正计时':'倒计时',
        r.status,
        r.quick ? "是" : "否",
      ]),
    ];
    const blob = new Blob(
        ["\uFEFF" + lines.map((row) => row.map(cell).join(",")).join("\r\n")],
        { type: "text/csv;charset=utf-8" },
      ),
      url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download = "同频森林-我的足迹.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  $$("nav button").forEach((b) => (b.onclick = () => tab(b.dataset.tab)));
  $$("[data-minutes]").forEach(
    (b) =>
      (b.onclick = () => {
        state.minutes = +b.dataset.minutes;
        dirtyPrefs = true;
        savePrefs();
        render();
      }),
  );
  $(".tree-options").innerHTML = plants.map((p) => `<button type="button" data-tree="${p.id}" aria-pressed="false"><img src="/assets/${p.id}.png" alt="" loading="lazy" width="120" height="100"><span>${p.name}</span><small>${p.group}</small><i aria-hidden="true">✓</i></button>`).join("");
  $$("[data-tree]").forEach(
    (b) =>
      (b.onclick = () => {
        state.tree = b.dataset.tree;
        dirtyPrefs = true;
        savePrefs();
        render();
      }),
  );
  $("#custom-minutes").oninput = (e) => {
    state.minutes = Number(e.target.value);
    dirtyPrefs = true;
    savePrefs();
    renderControls();
    tick();
  };
  $("#goal-type").onchange = (e) => {
    state.goalType = e.target.value;
    savePrefs(); renderControls();
    if (state.goalType === "自定义") $("#goal").focus();
  };
  $("#goal").oninput = (e) => { state.customGoal = e.target.value; savePrefs(); renderControls(); };
  $$('[data-mode]').forEach(b=>b.onclick=()=>{state.mode=b.dataset.mode;dirtyPrefs=true;savePrefs();renderControls();tick();});
  $('#finish-stopwatch').onclick=()=>void run(()=>request('finish_stopwatch',{id:state.data.active.id}));
  $("#plant-start").onclick = () =>
    void run(async () => {
      const r = await request("plant", {
        minutes: state.minutes,
        tree: state.tree,
        quick: $("#quick-demo").checked,
        goal: state.goalType === "自定义" ? state.customGoal.trim() : state.goalType,
        mode: state.mode,
      });
      dirtyPrefs = false;
      remotePrefs = "";
      savePrefs();
      toast(r.notice || "小树已经种下。你和伙伴，都按自己的节奏来。");
    });
  $("#abandon").onclick = () =>
    confirm(
      "这次要先休息一下吗？",
      "这棵树会记为提前结束，不会进入收获的森林。伙伴的计时和树木不受影响。",
      "结束我的这棵树",
      async () => {
        await request("abandon", { id: state.data.active.id });
        $("#goal").value = "";
      },
    );
  $("#invite-create").onclick = () => void openInvite();
  $("#join-open").onclick = () => joinModal();
  $("#invite-revoke").onclick = () =>
    confirm(
      "撤销未使用的邀请？",
      "已加入的伙伴不受影响。旧链接将不能再加入森林。",
      "撤销邀请",
      () => request("invite_revoke"),
    );
  $("#disconnect").onclick = () =>
    confirm(
      "解除伙伴连接？",
      "你会回到一片新的个人森林，可以重新邀请。过去已种在共同森林里的树会保留，你也能在自己的足迹中看到原有记录。",
      "确认解除连接",
      () => request("leave_forest", { confirm: true }),
    );
  function accountModal(kind){
    const register=kind==='register',change=kind==='password';
    modal(change?'修改账号密码':register?'注册并保留当前森林':'登录你的森林',`<p>${change?'修改后，其他设备需要重新登录。':register?'当前森林、伙伴和所有足迹会保留在这个账号下。':'登录会切换到该账号的森林，当前访客记录不会自动合并。已有记录请先在原浏览器注册账号。'}</p><form id="account-form">${change?'<label>原密码<input id="auth-old" type="password" autocomplete="current-password" required></label>':'<label>账号名<input id="auth-name" autocomplete="username" autocapitalize="none" spellcheck="false" minlength="2" maxlength="24" required placeholder="中文、字母、数字均可"></label>'}<label>${change?'新密码':'密码'}<input id="auth-password" type="password" autocomplete="${register||change?'new-password':'current-password'}" required placeholder="请输入密码（不能为空）"></label>${register||change?'<label>确认密码<input id="auth-confirm" type="password" autocomplete="new-password" required></label>':''}<button class="primary" type="submit">${change?'保存新密码':register?'注册并保存森林':'登录'}</button></form><p class="subtle">请保存账号密码，目前暂不提供短信或邮件找回。</p>`);
    if(!change){const switcher=document.createElement('button');switcher.className='text-button';switcher.textContent=register?'已有账号，去登录':'还没有账号？注册并保留当前森林';switcher.onclick=()=>accountModal(register?'login':'register');$('#modal-body').appendChild(switcher);}
    $('#account-form').onsubmit=e=>{e.preventDefault();void run(async()=>{
      const pass=$('#auth-password').value;if((register||change)&&pass!==$('#auth-confirm').value)throw Error('两次密码不一致。');
      const payload=change?{oldPassword:$('#auth-old').value,password:pass}:{username:$('#auth-name').value,password:pass};
      dirtyPrefs=false;remotePrefs='';lastActive=null;seenNotes=null;
      await request('account_'+kind,payload);closeModal();tab('me');toast(register?'账号已建立，原有森林已保留。':change?'密码已更新，其他设备请重新登录。':'登录成功，森林已同步。');
    });};
  }
  $('#account-register').onclick=()=>accountModal('register');$('#account-login').onclick=()=>accountModal('login');$('#account-password').onclick=()=>accountModal('password');
  $('#iphone-configure').onclick=()=>{
    if(!state.data?.me.account){accountModal('login');return;}
    try{const saved=JSON.parse(sessionStorage.getItem('tp-iphone-config')||'null'),link=saved?new URL(saved.url):null;if(saved?.account===state.data.me.account&&saved.expiresAt===state.data.me.iphoneAutomation&&saved.expiresAt>Date.now()&&link.origin===location.origin&&link.pathname==='/iphone-focus'&&/^[a-f0-9]{64}$/.test(link.searchParams.get('key')||'')){window.openIphoneWizard({...saved,modal,copy,toast});return;}}catch(e){}
    modal('生成 iPhone 自动化查询地址？','<p>新地址只查询你是否正在专注，不具有登录和读取记录的权限；90天有效。重新生成会停用旧地址，已有自动化需要更新。</p><button class="primary" id="iphone-create-confirm">生成查询地址</button>');
    $('#iphone-create-confirm').onclick=()=>void run(async()=>{const r=await request('iphone_token_create');await request('snapshot');const saved={account:state.data.me.account,url:location.origin+'/iphone-focus?key='+r.automation.token,expiresAt:r.automation.expiresAt};try{sessionStorage.setItem('tp-iphone-config',JSON.stringify(saved));}catch(e){}window.openIphoneWizard({...saved,modal,copy,toast});});
  };
  $('#iphone-revoke').onclick=()=>confirm('停用 iPhone 自动化连接？','已有查询地址将立即失效，不影响森林账号和专注记录。','停用连接',()=>request('iphone_token_revoke'));
  $('#iphone-install').onclick=()=>modal('把森林放到主屏幕','<p>在 Safari 打开本网站，点分享按钮，选择「添加到主屏幕」，确认名称为「同频森林」后添加。系统不会允许网页替你完成确认。</p><p>图标进入后，使用同一账号登录。不同浏览器或主屏幕模式可能需要分别登录。</p>');
  $('#auth-open').onclick=()=>state.data?.me.account?tab('me'):accountModal('login');
  $('#account-logout').onclick=()=>confirm('退出当前账号？','森林与专注记录会保留。正在进行的专注仍按服务器时间继续，重新登录即可恢复。','退出登录',async()=>{dirtyPrefs=false;remotePrefs='';lastActive=null;seenNotes=null;state.customGoal='';state.goalType='学习';await request('account_logout');savePrefs();});
  $("#rename").onclick = rename;
  $("#rename-profile").onclick = rename;
  $("#view-forest").onclick = () => tab("forest");
  $("#export-records").onclick = exportRecords;
  $("#read-notes").onclick = () =>
    void run(() => request("notifications_read"));
  $("#sync-now").onclick = () => void sync();
  $("#retry").onclick = () => void sync();
  $("#modal-close").onclick = closeModal;
  $("#modal").onclick = (e) => {
    if (e.target === $("#modal")) closeModal();
  };
  $$("[data-filter]").forEach(
    (b) =>
      (b.onclick = () => {
        state.filter = b.dataset.filter;
        $$("[data-filter]").forEach((x) =>
          x.classList.toggle("active", x === b),
        );
        renderLists();
      }),
  );
  $("#rules").onclick = () =>
    modal(
      "一片森林，各自生长",
      "<p>森林最多容纳两位伙伴。邀请只用来加入同一片森林，此后各自选择树种和时长，随时开始，无需等待对方准备。</p><p>双方可查看彼此的种树状态、专注目标和收获。提前结束只影响自己的树；刷新、锁屏和暂时断网不会被当作放弃。倒计时以服务器截止时间校准，收获在联网确认后入林。</p><p>10秒体验树单独标记，不计入正式专注分钟。网页不能检测或拦截其他App，也不能证明真实注意力。消息在页面打开时同步，后台即时推送尚未接入。</p><p>在「我的足迹」中注册账号可保留当前森林，再用同一账号密码登录手机或电脑。请保存好密码，目前暂无短信或邮件找回。正计时从零开始，手动完成收获，24小时自动保存。网页加载和同步受中国大陆实际网络影响。</p>",
    );
  document.addEventListener("keydown", (e) => {
    if ($("#modal").hidden) return;
    if (e.key === "Escape") closeModal();
    if (e.key === "Tab") {
      const items = [
        ...$("#modal").querySelectorAll(
          "button:not(:disabled),input:not(:disabled)",
        ),
      ].filter((el) => !el.hidden);
      const first = items[0],
        last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearTimeout(pollTimer);
    else {
      tick();
      void sync();
    }
  });
  window.addEventListener("online", () => void sync());
  window.addEventListener("focus", () => void sync());
  window.addEventListener("offline", () => {
    state.healthy = false;
    $("#connection-banner span").textContent =
      "当前离线。倒计时继续显示，联网后确认收获和操作结果；离线不等于提前结束。";
    $("#connection-banner").hidden = false;
    renderConnection();
  });
  const explorer = window.createForestExplorer($("#forest-explorer"), request, names, () => tab("plant"));
  setInterval(tick, 500);
  render();
  (async () => {
    await sync();
    const params = new URLSearchParams(location.hash.slice(1)),
      query = new URLSearchParams(location.search),
      invite = params.get("invite") || query.get("invite");
    if (invite) {
      history.replaceState({}, "", location.pathname);
      joinModal(invite);
    } else if (query.get('setup')==='iphone') {
      tab('me');$('#iphone-title').scrollIntoView();
    } else if (query.has("room")) {
      history.replaceState({}, "", location.pathname);
      toast("旧版房间邀请已升级，请让伙伴重新生成森林邀请。");
    }
  })();
})();
