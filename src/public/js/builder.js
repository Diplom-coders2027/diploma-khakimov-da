(() => {
  'use strict';

  /* ───────── НАСТРОЙКИ ───────── */
  const DATA_BASE = '/data/';                       // где лежат light.json, medium.json, heavy.json, builds.json
  const MAIN_COUNT = 5;                             // spec + weapon + 3 gadgets (остальные слоты - reserve)
  const TYPE_KEY = { specialization: 'specializations', weapon: 'weapons', gadget: 'gadgets' };
  const TYPE_TITLE = { specialization: 'Specialization', weapon: 'Weapon', gadget: 'Gadget', reserve: 'Reserve item' };
  const GROUP_TITLE = { specialization: 'Specializations', weapon: 'Weapons', gadget: 'Gadgets' };

  const CLASSES = {
    light:  { label: 'Light',  blurb: 'Fast and fragile. Flanks, mobility, stealth.' },
    medium: { label: 'Medium', blurb: 'Balanced. Healing, turrets and breaching. Best for beginners.' },
    heavy:  { label: 'Heavy',  blurb: 'Slow but very tanky. Shields, explosives, area control.' }
  };

  /* ───────── ПРАВИЛА СОЧЕТАНИЯ ─────────
     Для каждого тега: какие теги хорошо с ним работают.
     Связь считается симметричной (достаточно записать её в одну сторону). */
  const WANTS = {
    close_range:      ['mobility', 'control', 'breach', 'stealth', 'cover'],
    mid_range:        ['cover', 'info', 'healing', 'defense', 'positioning'],
    long_range:       ['info', 'cover', 'stealth', 'vertical', 'positioning'],
    burst_damage:     ['control', 'info', 'mobility', 'stealth'],
    sustained_damage: ['cover', 'healing', 'defense', 'area_denial'],
    melee:            ['mobility', 'stealth', 'control', 'cover', 'vertical'],
    stealth:          ['burst_damage', 'mobility', 'info', 'control'],
    mobility:         ['close_range', 'burst_damage', 'breach', 'vertical'],
    vertical:         ['mobility', 'positioning', 'long_range'],
    healing:          ['cover', 'defense', 'sustained_damage', 'revive'],
    revive:           ['cover', 'defense', 'healing_beam', 'control'],
    defense:          ['healing', 'revive', 'area_denial', 'sustained_damage', 'cover'],
    cover:            ['sustained_damage', 'healing', 'mid_range', 'revive'],
    area_denial:      ['defense', 'control', 'sustained_damage', 'cover'],
    area_damage:      ['breach', 'control', 'close_range', 'area_denial'],
    breach:           ['area_damage', 'burst_damage', 'control', 'close_range'],
    control:          ['burst_damage', 'close_range', 'area_damage', 'mobility'],
    fire:             ['area_denial', 'control', 'cover'],
    info:             ['burst_damage', 'long_range', 'stealth', 'mid_range'],
    positioning:      ['mid_range', 'cover', 'vertical'],
    anti_stealth:     ['info', 'control'],
    anti_gadget:      ['info', 'control'],
    healing_beam :    ['mobility','vertical', 'defense', 'mid_range', 'revive']
  };
  // Роли, которые не стоит дублировать среди гаджетов (два лечилки/две зиплайны - плохо)
  const UNIQUE_ROLES = ['healing', 'revive', 'info', 'cover', 'breach', 'vertical'];

  /* ───────── DOM ───────── */
  const $ = (s, r = document) => r.querySelector(s);
  const slots = [...document.querySelectorAll('.build_main .slot, .build_reserve .slot')];
  const classBtn = $('.slot_class');
  const drawer = $('#drawer'), overlay = $('#drawer_overlay');
  const dTitle = $('#drawer_title'), dMeta = $('#drawer_meta'), dBody = $('#drawer_body');
  const dToggle = $('#drawer_toggle'), dClear = $('#drawer_clear'), dClose = $('#drawer_close');
  const starterList = $('#starter_list'), starterHint = $('#starter_hint'), starterTitle = $('#starter_title');

  /* ───────── СОСТОЯНИЕ ───────── */
  const state = {
    cls: null,
    picks: new Array(slots.length).fill(null),  // предмет в каждом слоте
    drawerFor: null,                            // индекс слота (или 'class')
    showAll: false,
    lastFocus: null
  };
  const dataCache = {};
  let buildsPromise = null;

  /* ───────── УТИЛИТЫ ───────── */
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tagLabel = (t) => t.replace(/_/g, ' ');

  function loadClass(cls) {
    if (!dataCache[cls]) {
      dataCache[cls] = fetch(`${DATA_BASE}${cls}.json`)
        .then(r => { if (!r.ok) throw new Error(`${cls}.json: ${r.status}`); return r.json(); })
        .then(d => {
          for (const type of Object.keys(TYPE_KEY)) {
            (d[TYPE_KEY[type]] || []).forEach(it => { it.cat = type; it.tags = it.tags || []; });
          }
          return d;
        });
    }
    return dataCache[cls];
  }
  function loadBuilds() {
    if (!buildsPromise) buildsPromise = fetch(`${DATA_BASE}builds.json`).then(r => r.json());
    return buildsPromise;
  }

  /* ───────── ПОДБОР ПРЕДМЕТОВ ───────── */
  function pairScore(a, b) {
    let s = 0;
    for (const x of a) for (const y of b) {
      if ((WANTS[x] || []).includes(y) || (WANTS[y] || []).includes(x)) s++;
    }
    return s;
  }

  // Что уже выбрано в основных слотах (кроме того, который меняем)
  function basePicks(slotIdx) {
    return state.picks.filter((p, i) => p && i < MAIN_COUNT && i !== slotIdx);
  }

  function evaluate(item, slotIdx) {
    let score = 0;
    const partners = [];
    const base = basePicks(slotIdx);
    for (const p of base) {
      const s = pairScore(item.tags, p.tags);
      if (s > 0) { score += s; partners.push(p.name); }
    }
    if (item.cat === 'gadget') {
      for (const p of base) {
        if (p.cat === 'gadget' && item.tags.some(t => UNIQUE_ROLES.includes(t) && p.tags.includes(t))) score -= 2;
      }
    }
    return { score, partners };
  }

  function isUsed(item, slotIdx) {
    return state.picks.some((p, i) => p && i !== slotIdx && p.name === item.name && p.cat === item.cat);
  }

  /* ───────── ВЫДВИЖНОЕ МЕНЮ ───────── */
  function openDrawer(target) {
    state.drawerFor = target;
    state.showAll = false;
    state.lastFocus = document.activeElement;
    overlay.hidden = false;
    // кадр на отрисовку, чтобы сработал transition
    requestAnimationFrame(() => {
      drawer.classList.add('open');
      overlay.classList.add('open');
    });
    drawer.setAttribute('aria-hidden', 'false');
    document.body.classList.add('no_scroll');
    renderDrawer();
    dClose.focus();
  }

  function closeDrawer() {
    drawer.classList.remove('open');
    overlay.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('no_scroll');
    state.drawerFor = null;
    setTimeout(() => { if (!drawer.classList.contains('open')) overlay.hidden = true; }, 300);
    if (state.lastFocus && state.lastFocus.focus) state.lastFocus.focus();
  }

  function renderDrawer() {
    if (state.drawerFor === 'class') return renderClassDrawer();
    return renderItemDrawer(state.drawerFor);
  }

  function renderClassDrawer() {
    dTitle.textContent = 'Choose your class';
    dMeta.textContent = 'Changing the class resets the build.';
    dToggle.hidden = true;
    dClear.hidden = true;
    dBody.innerHTML = Object.entries(CLASSES).map(([key, c]) => `
      <button type="button" class="class_card ${state.cls === key ? 'is_active' : ''}" data-class="${key}">
        <span class="class_card_name">${esc(c.label)}</span>
        <span class="class_card_blurb">${esc(c.blurb)}</span>
      </button>`).join('');
  }

  function itemCard(item, idx, info) {
    const used = info.used;
    const why = info.partners && info.partners.length
      ? `<span class="pick_why">Works with: ${esc(info.partners.join(', '))}</span>` : '';
    const lock = item.unlock ? `<span class="pick_badge">${esc(item.unlock)}</span>` : '';
    return `
      <button type="button" class="pick ${used ? 'is_used' : ''}" data-name="${esc(item.name)}" data-cat="${item.cat}" ${used ? 'disabled' : ''}>
        <img src="${esc(item.image)}" alt="" loading="lazy">
        <span class="pick_text">
          <span class="pick_name">${esc(item.name)} ${lock}</span>
          <span class="pick_type">${esc(item.type || '')}${used ? ' · already in build' : ''}</span>
          <span class="pick_tags">${item.tags.map(t => `<i>${esc(tagLabel(t))}</i>`).join('')}</span>
          ${why}
        </span>
      </button>`;
  }

  async function renderItemDrawer(idx) {
    const slotType = slots[idx].dataset.type;
    const data = await loadClass(state.cls);
    if (state.drawerFor !== idx) return;  // пока грузилось - меню закрыли

    const types = slotType === 'reserve' ? ['weapon', 'gadget'] : [slotType];
    dTitle.textContent = `Choose: ${TYPE_TITLE[slotType]}`;

    // оценка всех кандидатов
    const groups = types.map(type => ({
      type,
      items: (data[TYPE_KEY[type]] || []).map(it => ({ it, ...evaluate(it, idx), used: isUsed(it, idx) }))
    }));
    const all = groups.flatMap(g => g.items).filter(x => !x.used);
    const top = all.reduce((m, x) => Math.max(m, x.score), 0);
    const base = basePicks(idx);
    const canFilter = base.length > 0 && top > 0;
    const threshold = Math.max(1, top * 0.34);
    const isRec = (x) => !canFilter || x.score >= threshold;

    dMeta.textContent = base.length
      ? `Based on: ${base.map(p => p.name).join(', ')}`
      : 'Nothing selected yet - showing everything. Pick a weapon or specialization first for tailored suggestions.';

    let html = '';
    for (const g of groups) {
      const sorted = [...g.items].sort((a, b) => b.score - a.score || a.it.name.localeCompare(b.it.name));
      const rec = sorted.filter(isRec);
      const rest = sorted.filter(x => !isRec(x));
      const list = state.showAll ? sorted : rec;
      if (!list.length) continue;
      html += `<h3 class="drawer_group">${GROUP_TITLE[g.type]}${canFilter && !state.showAll ? ' · recommended' : ''}</h3>`;
      html += list.map(x => itemCard(x.it, idx, { used: x.used, partners: isRec(x) && canFilter ? x.partners : [] })).join('');
      if (!state.showAll && rest.length === 0 && canFilter === false) { /* ничего */ }
    }
    if (!html) html = '<p class="drawer_empty">No matching items. Try “Show all items”.</p>';
    dBody.innerHTML = html;

    dToggle.hidden = !canFilter;
    dToggle.textContent = state.showAll ? 'Show recommended only' : 'Show all items';
    dClear.hidden = !state.picks[idx];
  }

  /* ───────── СЛОТЫ ───────── */
  function renderSlot(i) {
    const btn = slots[i], p = state.picks[i];
    if (!p) { btn.textContent = btn.dataset.label; btn.removeAttribute('title'); btn.classList.remove('is_filled'); return; }
    btn.innerHTML = `<img src="${esc(p.image)}" alt="${esc(p.name)}"><span class="slot_name">${esc(p.name)}</span>`;
    btn.title = p.name;
    btn.classList.add('is_filled');
  }

  function renderClassSlot() {
    if (state.cls) { classBtn.textContent = CLASSES[state.cls].label; classBtn.classList.add('is_filled'); }
    else { classBtn.textContent = classBtn.dataset.label; classBtn.classList.remove('is_filled'); }
  }

  function setPick(i, item) {
    state.picks[i] = item;
    renderSlot(i);
  }

  async function setClass(cls) {
    state.cls = cls;
    state.picks.fill(null);
    slots.forEach((_, i) => renderSlot(i));
    renderClassSlot();
    slots.forEach(b => { b.disabled = false; });
    await renderStarterBuilds();
  }

  function resetAll() {
    state.cls = null;
    state.picks.fill(null);
    slots.forEach((b, i) => { renderSlot(i); b.disabled = true; });
    renderClassSlot();
    starterTitle.textContent = 'Starter builds';
    starterHint.hidden = false;
    starterList.innerHTML = '';
  }

  /* ───────── СТАРТОВЫЕ БИЛДЫ ───────── */
  async function renderStarterBuilds() {
    const cls = state.cls;
    const [data, builds] = await Promise.all([loadClass(cls), loadBuilds()]);
    if (state.cls !== cls) return;
    const find = (type, name) => (data[TYPE_KEY[type]] || []).find(x => x.name === name);

    starterTitle.textContent = `${CLASSES[cls].label} starter builds`;
    starterHint.hidden = true;

    starterList.innerHTML = (builds[cls] || []).map(b => {
      const items = [
        find('specialization', b.specialization),
        find('weapon', b.weapon),
        ...b.gadgets.map(g => find('gadget', g))
      ].filter(Boolean);
      return `
        <article class="starter_card">
          <h3 class="starter_name">${esc(b.name)}</h3>
          <p class="starter_tagline">${esc(b.tagline)}</p>
          <ul class="starter_items">
            ${items.map(it => `
              <li title="${esc(it.name)}">
                <img src="${esc(it.image)}" alt="">
                <span>${esc(it.name)}</span>
              </li>`).join('')}
          </ul>
          <button type="button" class="btn_load" data-build="${esc(b.id)}">Load into calculator</button>
        </article>`;
    }).join('');
  }

  async function loadBuild(id) {
    const [data, builds] = await Promise.all([loadClass(state.cls), loadBuilds()]);
    const b = (builds[state.cls] || []).find(x => x.id === id);
    if (!b) return;
    const find = (type, name) => (data[TYPE_KEY[type]] || []).find(x => x.name === name) || null;
    state.picks.fill(null);
    state.picks[0] = find('specialization', b.specialization);
    state.picks[1] = find('weapon', b.weapon);
    b.gadgets.slice(0, 3).forEach((g, k) => { state.picks[2 + k] = find('gadget', g); });
    slots.forEach((_, i) => renderSlot(i));
    $('.build').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /* ───────── СОБЫТИЯ ───────── */
  classBtn.addEventListener('click', () => openDrawer('class'));
  slots.forEach((btn, i) => btn.addEventListener('click', () => { if (state.cls) openDrawer(i); }));

  dBody.addEventListener('click', async (e) => {
    const cc = e.target.closest('.class_card');
    if (cc) { await setClass(cc.dataset.class); closeDrawer(); return; }
    const pick = e.target.closest('.pick');
    if (pick && !pick.disabled) {
      const data = await loadClass(state.cls);
      const item = (data[TYPE_KEY[pick.dataset.cat]] || []).find(x => x.name === pick.dataset.name);
      if (item) setPick(state.drawerFor, item);
      closeDrawer();
    }
  });

  dToggle.addEventListener('click', () => { state.showAll = !state.showAll; renderDrawer(); });
  dClear.addEventListener('click', () => { setPick(state.drawerFor, null); closeDrawer(); });
  dClose.addEventListener('click', closeDrawer);
  overlay.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.drawerFor !== null) closeDrawer(); });

  starterList.addEventListener('click', (e) => {
    const b = e.target.closest('.btn_load');
    if (b) loadBuild(b.dataset.build);
  });
  $('#reset_build').addEventListener('click', resetAll);

  // стартовое состояние: все слоты, кроме класса, неактивны
  resetAll();
})();
