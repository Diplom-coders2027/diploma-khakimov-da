(() => {
  'use strict';

  /* ───────── НАСТРОЙКИ ───────── */
  const DATA_BASE = '/data/';                       // где лежат light.json, medium.json, heavy.json, builds.json
  const MAIN_COUNT = 5;                             // spec + weapon + 3 gadgets (остальные слоты - reserve)
  const TYPE_KEY = { specialization: 'specializations', weapon: 'weapons', gadget: 'gadgets' };
  const TYPE_TITLE = { specialization: 'Specialization', weapon: 'Weapon', gadget: 'Gadget', reserve: 'Reserve item' };
  const GROUP_TITLE = { specialization: 'Specializations', weapon: 'Weapons', gadget: 'Gadgets' };

  const CLASSES = {
    light:  { label: 'Light',  blurb: "A thorn in the enemy's side: burst damage, low health, mobility and escape tools." },
    medium: { label: 'Medium', blurb: 'Jack of all trades: fight, defend or support, depending on the build.' },
    heavy:  { label: 'Heavy',  blurb: 'The most health, strong protection tools and heavy damage to the environment.' }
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
    revive:           ['cover', 'defense', 'healing', 'control'],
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
    // узкие теги (см. tags_extra.json)
    melee_dive:       ['survive_close', 'escape', 'decoy', 'reposition'],   // ближний бой: нужна живучесть
    backstab:         ['stealth', 'decoy', 'escape', 'reposition'],        // урон со спины: нужно подойти и уйти
    decoy:            ['stealth', 'melee_dive', 'backstab'],
    healing_beam:     ['mobility', 'vertical', 'defense', 'mid_range', 'revive']
  };
  // Роли, которые не стоит дублировать среди гаджетов (два лечилки/две зиплайны - плохо)
  const UNIQUE_ROLES = ['healing', 'revive', 'info', 'breach', 'vertical'];   // 'cover' убран: на Heavy Dome Shield + Barricade вместе - норма

  /* ───────── ЛИМИТЫ ПОДСКАЗОК ───────── */
  const MAX_PER_NEED = 3;     // сколько вариантов показывать под каждой потребностью роли
  const MAX_EXTRA = 5;        // сколько "популярных" предметов показывать после потребностей
  const AVOID_PENALTY = 5;    // штраф предметам из списка avoid роли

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
    roles: [],                                   // роли выбранного класса (из roles.json)
    pop: {},                                     // популярность предметов (сколько раз встречаются в стартовых билдах)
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

  // дополнительные узкие теги (необязательный файл: если его нет - просто пропускаем)
  let extraTagsPromise = null;
  function loadExtraTags() {
    if (!extraTagsPromise) {
      extraTagsPromise = fetch(`${DATA_BASE}tags_extra.json`)
        .then(r => (r.ok ? r.json() : {}))
        .catch(() => ({}));
    }
    return extraTagsPromise;
  }

  function loadClass(cls) {
    if (!dataCache[cls]) {
      dataCache[cls] = Promise.all([
        fetch(`${DATA_BASE}${cls}.json`).then(r => { if (!r.ok) throw new Error(`${cls}.json: ${r.status}`); return r.json(); }),
        loadExtraTags()
      ]).then(([d, extra]) => {
        const add = extra[cls] || {};
        for (const type of Object.keys(TYPE_KEY)) {
          (d[TYPE_KEY[type]] || []).forEach(it => {
            it.cat = type;
            it.tags = [...new Set([...(it.tags || []), ...(add[it.name] || [])])];   // старые теги + узкие
          });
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

  let rolesPromise = null;
  function loadRoles() {
    if (!rolesPromise) rolesPromise = fetch(`${DATA_BASE}roles.json`).then(r => r.json());
    return rolesPromise;
  }

  /* ───────── РОЛИ ─────────
     Роль определяется по "якорям": спека или оружие (слоты 0 и 1).
     У роли есть потребности (needs). Потребность закрыта, если в основных слотах
     стоит любой предмет из её списка options. */
  function activeRoles() {
    const anchors = [state.picks[0], state.picks[1]].filter(Boolean).map(p => p.name);
    // '*' в anchors = роль действует на весь класс (базовые потребности)
    return state.roles.filter(r => r.anchors.includes('*') || r.anchors.some(a => anchors.includes(a)));
  }
  function pickedNames(exceptIdx) {
    return state.picks.filter((p, i) => p && i < MAIN_COUNT && i !== exceptIdx).map(p => p.name);
  }
  // статус потребностей роли; exceptIdx - слот, который сейчас меняем (его не учитываем)
  function needStatus(role, exceptIdx) {
    const names = pickedNames(exceptIdx);
    return (role.needs || []).map(n => {
      const have = n.options.filter(o => names.includes(o));
      const min = n.min || 1;                       // сколько предметов из списка нужно
      return { ...n, roleName: role.name, have, min, doneBy: have.length >= min ? have.join(' + ') : null };
    });
  }
  function unmetNeeds(idx) {
    return activeRoles().flatMap(r => needStatus(r, idx)).filter(n => !n.doneBy);
  }
  function avoidMap() {
    const m = {};
    activeRoles().forEach(r => (r.avoid || []).forEach(n => { m[n] = r.name; }));
    return m;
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
    const avoidRole = avoidMap()[item.name] || null;
    if (avoidRole) score -= AVOID_PENALTY;
    return { score, partners, avoidRole };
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

  function itemCard(item, info) {
    const used = info.used;
    let note = '';
    if (info.avoidRole) note = `<span class="pick_why pick_warn">Usually kept in reserve by the ${esc(info.avoidRole)}</span>`;
    else if (info.partners && info.partners.length) note = `<span class="pick_why">Works with: ${esc(info.partners.join(', '))}</span>`;
    const badges = (item.unlock ? `<span class="pick_badge">${esc(item.unlock)}</span>` : '')
                 + (info.badge ? `<span class="pick_badge pick_core">${esc(info.badge)}</span>` : '');
    return `
      <button type="button" class="pick ${used ? 'is_used' : ''}" data-name="${esc(item.name)}" data-cat="${item.cat}" ${used ? 'disabled' : ''}>
        <img src="${esc(item.image)}" alt="" loading="lazy">
        <span class="pick_text">
          <span class="pick_name">${esc(item.name)} ${badges}</span>
          <span class="pick_type">${esc(item.type || '')}${used ? ' · already in build' : ''}</span>
          <span class="pick_tags">${item.tags.map(t => `<i>${esc(tagLabel(t))}</i>`).join('')}</span>
          ${note}
        </span>
      </button>`;
  }

  const popular = (item) => state.pop[item.name] || 0;

  // Меню резерва: чем заменить основу по ходу матча
  function renderReserveDrawer(idx, data) {
    dTitle.textContent = 'Choose: Reserve item';
    dMeta.textContent = 'Reserve = what you swap in when the match changes: another range, another gadget.';
    const free = (it) => !isUsed(it, idx);
    const byPop = (a, b) => popular(b) - popular(a) || a.name.localeCompare(b.name);
    const far = (it) => it.tags.some(t => t === 'mid_range' || t === 'long_range');
    const close = (it) => it.tags.includes('close_range');

    // оружие
    const mainW = state.picks[1];
    let weapons = data.weapons.filter(free);
    let wHead = 'Weapons';
    if (!state.showAll) {
      if (mainW) {
        weapons = weapons.filter(w => w.name !== mainW.name);
        if (close(mainW) && !far(mainW)) { weapons = weapons.filter(far); wHead = 'Backup for mid / long range'; }
        else if (far(mainW) && !close(mainW)) { weapons = weapons.filter(close); wHead = 'Backup for close range'; }
        else wHead = 'Backup weapons';
      } else wHead = 'Popular weapons';
      weapons = weapons.sort(byPop).slice(0, 4);
    } else weapons = weapons.sort(byPop);

    // гаджеты: сначала подборка из ролей, иначе по популярности
    const curated = [];
    activeRoles().forEach(r => (r.reserve || []).forEach(n => { if (!curated.includes(n)) curated.push(n); }));
    let gadgets = data.gadgets.filter(free);
    let gHead = 'Gadgets';
    if (!state.showAll) {
      gHead = 'Situational gadgets';
      gadgets = curated.length
        ? curated.map(n => gadgets.find(g => g.name === n)).filter(Boolean)
        : gadgets.sort(byPop);
      gadgets = gadgets.slice(0, 5);
    } else gadgets = gadgets.sort(byPop);

    let html = '';
    if (weapons.length) html += `<h3 class="drawer_group">${wHead}</h3>` + weapons.map(it => itemCard(it, { used: false, partners: [] })).join('');
    if (gadgets.length) html += `<h3 class="drawer_group">${gHead}</h3>` + gadgets.map(it => itemCard(it, { used: false, partners: [] })).join('');
    dBody.innerHTML = html || '<p class="drawer_empty">No items left.</p>';
    dToggle.hidden = false;
    dToggle.textContent = state.showAll ? 'Show suggestions only' : 'Show all items';
    dClear.hidden = !state.picks[idx];
  }

  async function renderItemDrawer(idx) {
    const slotType = slots[idx].dataset.type;
    const data = await loadClass(state.cls);
    if (state.drawerFor !== idx) return;  // пока грузилось - меню закрыли
    if (slotType === 'reserve') return renderReserveDrawer(idx, data);

    dTitle.textContent = `Choose: ${TYPE_TITLE[slotType]}`;

    // оценка всех кандидатов
    const groups = [slotType].map(type => ({
      type,
      items: (data[TYPE_KEY[type]] || []).map(it => ({ it, ...evaluate(it, idx), used: isUsed(it, idx) }))
    }));
    const base = basePicks(idx);

    // роли работают для основных гаджетов
    const roles = slotType === 'gadget' ? activeRoles() : [];
    const roleMode = roles.length > 0;
    const needs = roleMode ? unmetNeeds(idx) : [];
    const shown = new Set();                 // что уже показали в блоках выше
    let html = '';

    // 1) обязательное для роли
    const allFlat = groups.flatMap(g => g.items);
    for (const n of needs) {
      const opts = n.options
        .map(name => allFlat.find(x => x.it.name === name))
        .filter(x => x && !x.used && !shown.has(x.it.name))
        .slice(0, MAX_PER_NEED);
      if (!opts.length) continue;
      html += `<h3 class="drawer_group drawer_need">Needed: ${esc(n.label)}${n.min > 1 ? ` (${n.have.length}/${n.min})` : ''}</h3><p class="need_why">${esc(n.why)}</p>`;
      html += opts.map(x => { shown.add(x.it.name); return itemCard(x.it, { used: false, badge: 'Needed', partners: [], avoidRole: x.avoidRole }); }).join('');
    }

    // 2) популярное для роли (extras из roles.json)
    let extraCount = 0, anyExtras = false;
    if (roleMode && !state.showAll) {
      for (const r of roles) {
        for (const ex of (r.extras || [])) {
          anyExtras = true;
          if (extraCount >= MAX_EXTRA) break;
          const opts = ex.options
            .map(name => allFlat.find(x => x.it.name === name))
            .filter(x => x && !x.used && !x.avoidRole && !shown.has(x.it.name))
            .slice(0, MAX_PER_NEED);
          if (!opts.length) continue;
          html += `<h3 class="drawer_group">Popular: ${esc(ex.label)}</h3><p class="need_why">${esc(ex.why)}</p>`;
          html += opts.map(x => { shown.add(x.it.name); extraCount++; return itemCard(x.it, { used: false, badge: 'Popular', partners: [] }); }).join('');
        }
      }
    }

    // 3) остальное (теги): основной режим для оружия/спеки, запасной для гаджетов без extras
    const rest = allFlat.filter(x => !x.used && !shown.has(x.it.name));
    const top = rest.reduce((m, x) => Math.max(m, x.score), 0);
    const canFilter = base.length > 0 && top > 0;
    const threshold = Math.max(1, top * 0.34);
    const isRec = (x) => !canFilter || x.score >= threshold;

    for (const g of groups) {
      const sorted = g.items
        .filter(x => !shown.has(x.it.name))
        .sort((a, b) => b.score - a.score || popular(b.it) - popular(a.it) || a.it.name.localeCompare(b.it.name));
      let list;
      if (state.showAll) list = sorted;
      else if (roleMode) list = (!anyExtras && base.length) ? sorted.filter(x => x.score > 0 && !x.avoidRole && !x.used).slice(0, MAX_EXTRA) : [];
      else list = sorted.filter(isRec);
      if (!list.length) continue;
      const heading = roleMode ? (state.showAll ? 'All gadgets' : 'Also works')
                               : `${GROUP_TITLE[g.type]}${canFilter && !state.showAll ? ' · recommended' : ''}`;
      html += `<h3 class="drawer_group">${heading}</h3>`;
      html += list.map(x => itemCard(x.it, { used: x.used, partners: x.partners, avoidRole: x.avoidRole })).join('');
    }
    if (!html) html = '<p class="drawer_empty">Nothing else is needed. Use “Show all items” for more options.</p>';
    dBody.innerHTML = html;

    // подпись сверху
    if (roleMode) {
      const named = roles.filter(r => !r.basics).map(r => r.name);
      const left = needs.map(n => n.label);
      dMeta.textContent = (named.length ? `Role: ${named.join(' + ')}` : 'Pick a specialization to see role-specific picks')
        + (left.length ? ` · still needed: ${left.join(', ')}` : ' · all needs covered');
    } else if (base.length) {
      dMeta.textContent = `Based on: ${base.map(p => p.name).join(', ')}`;
    } else {
      dMeta.textContent = 'Nothing selected yet - showing everything. Pick a specialization first for tailored suggestions.';
    }

    dToggle.hidden = !(canFilter || roleMode);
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

  function renderChecklist() {
    const box = $('#build_check');
    if (!state.cls) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    const roles = activeRoles();
    box.innerHTML = '<h2 class="check_title">Build check</h2>' + roles.map(r => {
      const status = needStatus(r, -1);
      const list = status.length
        ? `<ul class="check_list">${status.map(n => n.doneBy
            ? `<li class="ok"><b>✔ ${esc(n.label)}</b> <span>${esc(n.doneBy)}</span></li>`
            : `<li class="miss"><b>✖ ${esc(n.label)}${n.min > 1 ? ` (${n.have.length}/${n.min})` : ''}</b> <span>try ${esc(n.options.slice(0, 3).join(', '))}</span><small>${esc(n.why)}</small></li>`).join('')}</ul>`
        : '<p class="check_summary">No strict requirements here - see “Popular” picks when choosing gadgets.</p>';
      return `
        <div class="check_role">
          <h3 class="check_role_name">${esc(r.name)}</h3>
          <p class="check_summary">${esc(r.summary)}</p>
          ${list}
        </div>`;
    }).join('') + (roles.some(r => !r.basics) ? '' : '<p class="check_hint">Pick a specialization to see what your role needs.</p>');
  }

  function renderClassSlot() {
    if (state.cls) { classBtn.textContent = CLASSES[state.cls].label; classBtn.classList.add('is_filled'); }
    else { classBtn.textContent = classBtn.dataset.label; classBtn.classList.remove('is_filled'); }
  }

  function setPick(i, item) {
    state.picks[i] = item;
    renderSlot(i);
    renderChecklist();
  }

  async function setClass(cls) {
    state.cls = cls;
    state.picks.fill(null);
    state.roles = (await loadRoles())[cls] || [];
    state.pop = {};
    ((await loadBuilds())[cls] || []).forEach(b =>
      [b.specialization, b.weapon, ...b.gadgets, ...(b.reserve || [])].forEach(n => { state.pop[n] = (state.pop[n] || 0) + 1; }));
    slots.forEach((_, i) => renderSlot(i));
    renderClassSlot();
    renderChecklist();
    slots.forEach(b => { b.disabled = false; });
    await renderStarterBuilds();
  }

  function resetAll() {
    state.cls = null;
    state.roles = [];
    state.pop = {};
    state.picks.fill(null);
    slots.forEach((b, i) => { renderSlot(i); b.disabled = true; });
    renderClassSlot();
    renderChecklist();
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
      const reserve = (b.reserve || []).map(n => find('weapon', n) || find('gadget', n)).filter(Boolean);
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
          ${reserve.length ? `
          <p class="starter_reserve_label">Reserve</p>
          <ul class="starter_items starter_reserve">
            ${reserve.map(it => `
              <li title="${esc(it.name)}">
                <img src="${esc(it.image)}" alt="">
                <span>${esc(it.name)}</span>
              </li>`).join('')}
          </ul>` : ''}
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
    (b.reserve || []).slice(0, 4).forEach((n, k) => {
      state.picks[MAIN_COUNT + k] = find('weapon', n) || find('gadget', n);
    });
    slots.forEach((_, i) => renderSlot(i));
    renderChecklist();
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
