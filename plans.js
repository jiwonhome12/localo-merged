const myPlans = (() => {
  const planPrefix = 'localo.plan.v1.';
  const basketPrefix = 'localo.basket.v1.';
  const selectionKey = 'localo.planner.selection.v1';
  const basketKey = 'localo.active-basket.v1';
  const defaultColor = '#cbb6df';
  const plans = new Map();
  const baskets = new Map();
  let activeBasket = '';
  let selected = ''; // The saved plan last chosen in the planner; empty means the current basket.
  let editing = ''; // Set only while the shared itinerary panel is displaying a saved plan.
  let defaults;
  let nameTarget;
  let deleteTarget;
  let flipCleanup = null;
  let tabDrag = null;
  let pendingTabDelete = null;
  let suppressTabClick = false;

  function cleanupPageFlip() {
    if (!flipCleanup) return;
    const stop = flipCleanup;
    flipCleanup = null;
    stop();
  }

  function cleanupTabDrag() {
    if (tabDrag) {
      tabDrag.stage?.remove();
      tabDrag.btn?.classList.remove('is-tab-peeled');
      tabDrag = null;
    }
    if (pendingTabDelete) {
      pendingTabDelete.flipAnim?.cancel();
      pendingTabDelete.stage?.remove();
      const liveBtn = $('map-basket-list')?.querySelector(`[data-basket="${pendingTabDelete.id}"]`);
      liveBtn?.classList.remove('is-tab-peeled');
      pendingTabDelete.btn?.classList.remove('is-tab-peeled');
      pendingTabDelete = null;
    }
    if ($('tab-delete-dialog')?.open) $('tab-delete-dialog').close('no');
  }

  function cloneNotebookSheet(sheet) {
    const clone = sheet.cloneNode(true);
    clone.removeAttribute('id');
    for (const el of clone.querySelectorAll('[id], [data-action]')) {
      el.removeAttribute('id');
      el.removeAttribute('data-action');
    }
    clone.setAttribute('aria-hidden', 'true');
    clone.inert = true;
    const scrollTop = sheet.querySelector('.trip-layout')?.scrollTop || 0;
    return { clone, scrollTop };
  }

  function clipPolygonHalfPlane(poly, evalFn, keepPositive) {
    const out = [];
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      const fa = evalFn(a[0], a[1]);
      const fb = evalFn(b[0], b[1]);
      const inA = keepPositive ? fa >= 0 : fa <= 0;
      const inB = keepPositive ? fb >= 0 : fb <= 0;
      if (inA) out.push(a);
      if (inA !== inB) {
        const denom = fa - fb;
        if (Math.abs(denom) > 1e-6) {
          const k = fa / denom;
          out.push([a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1])]);
        }
      }
    }
    return out;
  }

  function buildCurledBackPath(backPoly, onCrease, bowScale) {
    const n = backPoly.length;
    if (n < 3) return '';
    let gx = 0;
    let gy = 0;
    for (const [x, y] of backPoly) { gx += x; gy += y; }
    gx /= n;
    gy /= n;
    let d = `M ${backPoly[0][0].toFixed(1)},${backPoly[0][1].toFixed(1)}`;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = backPoly[i];
      const b = backPoly[j];
      if (onCrease[i] && onCrease[j]) {
        d += ` L ${b[0].toFixed(1)},${b[1].toFixed(1)}`;
        continue;
      }
      const ex = b[0] - a[0];
      const ey = b[1] - a[1];
      const len = Math.hypot(ex, ey);
      if (len < 2 || bowScale < 0.02) {
        d += ` L ${b[0].toFixed(1)},${b[1].toFixed(1)}`;
        continue;
      }
      const emx = (a[0] + b[0]) * 0.5;
      const emy = (a[1] + b[1]) * 0.5;
      let nx = -ey / len;
      let ny = ex / len;
      if ((emx - gx) * nx + (emy - gy) * ny < 0) { nx = -nx; ny = -ny; }
      const bow = Math.min(9.5, len * 0.04) * bowScale;
      d += ` Q ${(emx + nx * bow).toFixed(1)},${(emy + ny * bow).toFixed(1)} ${b[0].toFixed(1)},${b[1].toFixed(1)}`;
    }
    return d + ' Z';
  }

  function createCurlSvg(W, H) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'notebook-curl-svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = `
      <defs>
        <clipPath id="curl-rect-clip"><rect x="0" y="0" width="${W}" height="${H}"/></clipPath>
        <linearGradient id="curl-reveal-grad" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="rgba(36, 26, 18, 0.24)"/>
          <stop offset="36%" stop-color="rgba(36, 26, 18, 0.09)"/>
          <stop offset="100%" stop-color="rgba(36, 26, 18, 0)"/>
        </linearGradient>
        <linearGradient id="curl-flat-grad" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="rgba(42, 32, 22, 0.09)"/>
          <stop offset="100%" stop-color="rgba(42, 32, 22, 0)"/>
        </linearGradient>
        <linearGradient id="curl-back-grad" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#cfc8bd"/>
          <stop offset="10%" stop-color="#e7e2da"/>
          <stop offset="28%" stop-color="#ffffff"/>
          <stop offset="56%" stop-color="#f7f5f0"/>
          <stop offset="86%" stop-color="#ede9e2"/>
          <stop offset="100%" stop-color="#dfd9cf"/>
        </linearGradient>
        <filter id="curl-flap-shadow" x="-35%" y="-35%" width="170%" height="170%">
          <feGaussianBlur stdDeviation="5.5"/>
        </filter>
      </defs>
      <polygon class="curl-reveal-shadow" clip-path="url(#curl-rect-clip)" fill="url(#curl-reveal-grad)"/>
      <polygon class="curl-flat-shade" clip-path="url(#curl-rect-clip)" fill="url(#curl-flat-grad)"/>
      <path class="curl-flap-shadow" fill="rgba(40, 30, 20, 0.22)" filter="url(#curl-flap-shadow)"/>
      <path class="curl-flap-back" fill="url(#curl-back-grad)" stroke="#cfc8bd" stroke-width="0.9" stroke-linejoin="round"/>
      <line class="curl-crease-line" stroke="rgba(255, 255, 255, 0.78)" stroke-width="1"/>
    `;
    return svg;
  }

  function flipNotebookPage(prevId, nextId, applyChange) {
    cleanupPageFlip();
    const panel = $('trip-panel');
    const sheet = $('notebook-sheet');
    const canAnimate =
      state.page === 'map' &&
      $('cart-dock')?.classList.contains('is-open') &&
      panel && sheet && prevId && prevId !== nextId &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!canAnimate) {
      applyChange();
      return;
    }
    const order = orderedBaskets();
    const prevIdx = order.findIndex((item) => item.id === prevId);
    const nextIdx = order.findIndex((item) => item.id === nextId);
    const backward = prevIdx !== -1 && nextIdx !== -1 && nextIdx < prevIdx;
    const oldSnap = cloneNotebookSheet(sheet);

    applyChange();

    const W = sheet.offsetWidth;
    const H = sheet.offsetHeight;
    if (!W || !H) return;

    const nodes = [];
    let leaf;
    if (!backward) {
      leaf = oldSnap.clone;
      leaf.classList.add('notebook-flip-leaf');
      panel.append(leaf);
      const leafLayout = leaf.querySelector('.trip-layout');
      if (leafLayout) leafLayout.scrollTop = oldSnap.scrollTop;
      nodes.push(leaf);
    } else {
      const under = oldSnap.clone;
      under.classList.add('notebook-flip-under');
      const newSnap = cloneNotebookSheet(sheet);
      leaf = newSnap.clone;
      leaf.classList.add('notebook-flip-leaf');
      panel.append(under, leaf);
      const underLayout = under.querySelector('.trip-layout');
      if (underLayout) underLayout.scrollTop = oldSnap.scrollTop;
      const leafLayout = leaf.querySelector('.trip-layout');
      if (leafLayout) leafLayout.scrollTop = newSnap.scrollTop;
      nodes.push(under, leaf);
    }

    const svg = createCurlSvg(W, H);
    panel.append(svg);
    nodes.push(svg);

    const revealPoly = svg.querySelector('.curl-reveal-shadow');
    const flatShadePoly = svg.querySelector('.curl-flat-shade');
    const flapShadowPath = svg.querySelector('.curl-flap-shadow');
    const flapBackPath = svg.querySelector('.curl-flap-back');
    const creaseLine = svg.querySelector('.curl-crease-line');
    const revealGrad = svg.querySelector('#curl-reveal-grad');
    const flatGrad = svg.querySelector('#curl-flat-grad');
    const backGrad = svg.querySelector('#curl-back-grad');

    const rect = [[0, 0], [W, 0], [W, H], [0, H]];
    // Curved finger trajectory: pinch bottom-left (0, H) and sweep diagonally up-right past (W, 0).
    const B1x = 0.46 * W;
    const B1y = 0.88 * H;
    const B2x = 0.98 * W;
    const B2y = 0.16 * H;
    const B3x = 2.08 * W;
    const B3y = -1.06 * H;

    function renderCurlFrame(t) {
      const clamped = Math.max(0, Math.min(1, t));
      const mt = 1 - clamped;
      const px = 3 * mt * mt * clamped * B1x + 3 * mt * clamped * clamped * B2x + clamped * clamped * clamped * B3x;
      const py = mt * mt * mt * H + 3 * mt * mt * clamped * B1y + 3 * mt * clamped * clamped * B2y + clamped * clamped * clamped * B3y;
      const dx = px;
      const dy = py - H;
      const L = Math.hypot(dx, dy);

      if (L < 1.5) {
        leaf.style.clipPath = 'none';
        leaf.style.opacity = '1';
        revealPoly.setAttribute('points', '');
        flatShadePoly.setAttribute('points', '');
        flapShadowPath.setAttribute('d', '');
        flapBackPath.setAttribute('d', '');
        creaseLine.setAttribute('visibility', 'hidden');
        return;
      }

      const ux = dx / L;
      const uy = dy / L;
      const mx = px * 0.5;
      const my = (H + py) * 0.5;
      const f = (x, y) => ux * (x - mx) + uy * (y - my);

      const flatPoly = clipPolygonHalfPlane(rect, f, true);
      const peeledPoly = clipPolygonHalfPlane(rect, f, false);

      if (flatPoly.length < 3) {
        leaf.style.clipPath = 'polygon(0 0, 0 0, 0 0)';
        leaf.style.opacity = '0';
        revealPoly.setAttribute('points', '');
        flatShadePoly.setAttribute('points', '');
        flapShadowPath.setAttribute('d', '');
        flapBackPath.setAttribute('d', '');
        creaseLine.setAttribute('visibility', 'hidden');
        return;
      }

      const tailAlpha = clamped > 0.82 ? Math.max(0, 1 - ((clamped - 0.82) / 0.18) ** 2) : 1;
      leaf.style.opacity = String(tailAlpha);
      leaf.style.clipPath = `polygon(${flatPoly.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(', ')})`;

      const onCrease = [];
      const creasePts = [];
      let maxBackDist = 0;
      const backPoly = peeledPoly.map(([x, y]) => {
        const d = f(x, y);
        const near = Math.abs(d) < 0.25;
        onCrease.push(near);
        if (near) creasePts.push([x, y]);
        const rx = x - 2 * d * ux;
        const ry = y - 2 * d * uy;
        const dist = -d;
        if (dist > maxBackDist) maxBackDist = dist;
        return [rx, ry];
      });

      const arcSin = Math.sin(Math.PI * clamped);
      const backD = buildCurledBackPath(backPoly, onCrease, arcSin);
      flapBackPath.setAttribute('d', backD);
      flapBackPath.setAttribute('opacity', String(tailAlpha));

      const gradSpan = Math.max(12, maxBackDist * 1.05);
      backGrad.setAttribute('x1', mx.toFixed(1));
      backGrad.setAttribute('y1', my.toFixed(1));
      backGrad.setAttribute('x2', (mx + ux * gradSpan).toFixed(1));
      backGrad.setAttribute('y2', (my + uy * gradSpan).toFixed(1));

      const lift = 3 + 13 * arcSin;
      flapShadowPath.setAttribute('d', backD);
      flapShadowPath.setAttribute('transform', `translate(${(ux * lift * 0.55 + 2).toFixed(1)}, ${(uy * lift * 0.35 + lift * 0.72).toFixed(1)})`);
      flapShadowPath.setAttribute('opacity', String((0.92 * tailAlpha * Math.min(1, clamped * 4)).toFixed(3)));

      if (creasePts.length >= 2) {
        const [c1, c2] = creasePts;
        creaseLine.setAttribute('visibility', 'visible');
        creaseLine.setAttribute('x1', c1[0].toFixed(1));
        creaseLine.setAttribute('y1', c1[1].toFixed(1));
        creaseLine.setAttribute('x2', c2[0].toFixed(1));
        creaseLine.setAttribute('y2', c2[1].toFixed(1));
        creaseLine.setAttribute('opacity', String(tailAlpha));

        const revealW = 26 + 38 * arcSin;
        const revPts = [
          c1,
          c2,
          [c2[0] - ux * revealW, c2[1] - uy * revealW],
          [c1[0] - ux * revealW, c1[1] - uy * revealW],
        ];
        revealPoly.setAttribute('points', revPts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '));
        revealPoly.setAttribute('opacity', String(tailAlpha));
        revealGrad.setAttribute('x1', mx.toFixed(1));
        revealGrad.setAttribute('y1', my.toFixed(1));
        revealGrad.setAttribute('x2', (mx - ux * revealW).toFixed(1));
        revealGrad.setAttribute('y2', (my - uy * revealW).toFixed(1));

        const flatW = 22;
        const fltPts = [
          c1,
          c2,
          [c2[0] + ux * flatW, c2[1] + uy * flatW],
          [c1[0] + ux * flatW, c1[1] + uy * flatW],
        ];
        flatShadePoly.setAttribute('points', fltPts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '));
        flatShadePoly.setAttribute('opacity', String((0.85 * tailAlpha).toFixed(3)));
        flatGrad.setAttribute('x1', mx.toFixed(1));
        flatGrad.setAttribute('y1', my.toFixed(1));
        flatGrad.setAttribute('x2', (mx + ux * flatW).toFixed(1));
        flatGrad.setAttribute('y2', (my + uy * flatW).toFixed(1));
      } else {
        creaseLine.setAttribute('visibility', 'hidden');
        revealPoly.setAttribute('points', '');
        flatShadePoly.setAttribute('points', '');
      }
    }

    const duration = 560;
    const startTime = performance.now();
    let rafId = 0;

    // C1-smooth paper inertia easing: crisp bottom-left pickup, sweeping diagonal turn, gentle top-right settle.
    const easeTurn = (x) => {
      const inOut = x < 0.5 ? 4 * x * x * x : 1 - ((-2 * x + 2) ** 3) / 2;
      const out = 1 - (1 - x) ** 3;
      return 0.75 * inOut + 0.25 * out;
    };

    const stop = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      for (const node of nodes) node.remove();
    };
    flipCleanup = stop;

    function tick(now) {
      const raw = Math.min(1, (now - startTime) / duration);
      const eased = Math.max(0, Math.min(1, easeTurn(raw)));
      renderCurlFrame(backward ? 1 - eased : eased);
      if (raw < 1) {
        rafId = requestAnimationFrame(tick);
      } else if (flipCleanup === stop) {
        flipCleanup = null;
        stop();
      }
    }
    renderCurlFrame(backward ? 1 : 0);
    rafId = requestAnimationFrame(tick);
  }

  function snapshot() {
    return {
      startDate: $('start-date').value, endDate: $('end-date').value,
      people: state.people, support: state.support,
      stops: Array.from(state.basket, ([id, visit]) => [id, { ...visit }]),
    };
  }

  function restore(trip) {
    state.basket = new Map(trip.stops.map(([id, visit]) => [id, { ...visit }]));
    state.people = trip.people;
    state.support = trip.support;
    state.basketRegion = 'all';
    $('start-date').value = trip.startDate;
    $('end-date').min = trip.startDate;
    $('end-date').value = trip.endDate;
    $('trip-items').replaceChildren();
  }

  function readRecord(prefix, key, raw) {
    const trip = JSON.parse(raw);
    const date = /^\d{4}-\d{2}-\d{2}$/;
    const time = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!trip || typeof trip.id !== 'string' || !trip.id || key !== prefix + trip.id ||
        typeof trip.name !== 'string' || !Array.isArray(trip.stops) ||
        !date.test(trip.startDate) || !date.test(trip.endDate) || trip.endDate < trip.startDate) return null;
    trip.people = Math.max(1, Math.min(99, Number.parseInt(trip.people, 10) || 1));
    if (!supportTypes.includes(trip.support)) trip.support = supportTypes[0];
    if (!/^#[0-9a-f]{6}$/i.test(trip.color)) trip.color = defaultColor;
    if (!Number.isFinite(trip.created)) trip.created = 0;
    trip.stops = trip.stops.filter((entry) => Array.isArray(entry) && placeById.has(entry[0]) && entry[1])
      .map(([id, visit]) => [id, {
        quantity: Math.max(1, Math.min(99, Number.parseInt(visit.quantity, 10) || 1)),
        date: date.test(visit.date) && visit.date >= trip.startDate && visit.date <= trip.endDate ? visit.date : '',
        start: time.test(visit.start) ? visit.start : '', end: time.test(visit.end) ? visit.end : '',
      }]);
    return trip;
  }

  function remember(planId, basketId = activeBasket) {
    selected = planId;
    activeBasket = basketId;
    try {
      sessionStorage.setItem(selectionKey, planId);
      sessionStorage.setItem(basketKey, basketId);
    } catch { /* The selection is also kept in memory. */ }
  }

  function storageError() {
    $('plan-storage-note').textContent = '브라우저에 변경 사항을 저장할 수 없어요. 저장 공간과 사이트 설정을 확인해 주세요.';
    $('plan-storage-note').hidden = false;
  }

  function write(prefix, record) {
    try {
      localStorage.setItem(prefix + record.id, JSON.stringify(record));
      $('plan-storage-note').hidden = true;
      return true;
    } catch {
      storageError();
      return false;
    }
  }

  function plansChanged() {
    window.dispatchEvent(new CustomEvent('localo:plans-changed'));
  }

  function calendarPlans() {
    return [...plans.values()].map(({ id, name, color, startDate, endDate, stops }) => ({
      id, name, color, startDate, endDate, stops: stops.map(([place, visit]) => [place, { ...visit }]),
    }));
  }

  function newId() {
    return Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16).padStart(8, '0')).join('');
  }

  function emptyBasket(id, number) {
    return { ...defaults, id, number, name: String(number), created: Date.now(), stops: [] };
  }

  function orderedBaskets() {
    return [...baskets.values()].sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
  }

  function firstBasket() {
    if (!baskets.size) {
      const first = emptyBasket('first', 1);
      baskets.set(first.id, first);
      write(basketPrefix, first);
    }
    return orderedBaskets()[0];
  }

  function refresh() {
    renderTrip();
    if (state.page === 'map' && state.region) {
      renderMap();
    }
  }

  function selectBasket(id, { force = false } = {}) {
    const basket = baskets.get(id);
    if (!basket) return;
    if (!force && !editing && id === activeBasket) return;
    const prevId = activeBasket;
    flipNotebookPage(prevId, id, () => {
      remember('', id);
      editing = '';
      restore(basket);
      refresh();
    });
  }

  function addBasket() {
    const number = Math.max(0, ...Array.from(baskets.values(), (item) => item.number || 0)) + 1;
    const basket = emptyBasket(newId(), number);
    baskets.set(basket.id, basket);
    write(basketPrefix, basket);
    selectBasket(basket.id);
    const list = $(state.page === 'map' ? 'map-basket-list' : 'planner-basket-list');
    list.querySelector('[aria-current="true"]')?.focus({ preventScroll: true });
  }

  function openInPlanner(id) {
    if (!plans.has(id)) return;
    remember(id);
    if (state.page === 'planner') {
      editing = id;
      restore(plans.get(id));
      renderTrip();
    } else location.hash = 'planner';
  }

  function switchPage(from, to) {
    cleanupPageFlip();
    cleanupTabDrag();
    if (from === 'planner' && editing) {
      editing = '';
      restore(baskets.get(activeBasket));
    }
    if (to === 'planner' && plans.has(selected)) {
      editing = selected;
      restore(plans.get(editing));
    }
    if ($('trip-delete-dialog').open) $('trip-delete-dialog').close('cancel');
  }

  function saveEdits() {
    const collection = editing ? plans : baskets;
    const id = editing || activeBasket;
    const record = { ...collection.get(id), ...snapshot() };
    collection.set(id, record);
    write(editing ? planPrefix : basketPrefix, record);
    if (editing) plansChanged();
  }

  function renderList(list, records, isPlan = false, compact = false) {
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset : null;
    const scroll = list.scrollLeft;
    list.replaceChildren();
    for (const record of records) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset[isPlan ? 'plan' : 'basket'] = record.id;
      const active = isPlan ? editing === record.id : !editing && activeBasket === record.id;
      if (active) button.setAttribute('aria-current', 'true');
      if (compact) {
        button.textContent = record.name;
        button.title = record.name;
        button.setAttribute('aria-label', '장바구니 ' + record.name);
      } else {
        const name = document.createElement('strong');
        name.textContent = record.name;
        const detail = document.createElement('small');
        detail.textContent = (isPlan ? record.startDate.slice(5).replace('-', '.') + ' – ' + record.endDate.slice(5).replace('-', '.') + ' · ' : '') + record.stops.length + '곳';
        button.append(name, detail);
        if (isPlan) button.style.setProperty('--plan-swatch', record.color);
      }
      list.append(button);
      if (focused && (focused.plan === record.id || focused.basket === record.id)) button.focus({ preventScroll: true });
    }
    list.scrollLeft = scroll;
    if (isPlan && !records.length) list.textContent = '일정표에서 찜한 플랜이 여기에 모여요.';
  }

  function renderLists() {
    const carts = orderedBaskets();
    if (state.page === 'map') renderList($('map-basket-list'), carts, false, true);
    if (state.page === 'planner') {
      renderList($('planner-basket-list'), carts);
      renderList($('my-plans-list'), [...plans.values()].sort((a, b) => b.created - a.created), true);
    }
  }

  function render(regionIds) {
    const inPlanner = state.page === 'planner';
    const record = editing ? plans.get(editing) : baskets.get(activeBasket);
    const save = $('save-trip');
    const saveSlot = inPlanner ? $('planner-save-slot') : $('notebook-sheet').querySelector('.trip-person-total');
    if (save.parentElement !== saveSlot) saveSlot.append(save);
    save.hidden = Boolean(editing);
    save.disabled = !state.basket.size;
    const numberedBasket = record.name === String(record.number);
    $('trip-title').textContent = editing ? record.name : numberedBasket ? record.number + '번 일정표' : record.name + ' 일정표';
    $('rename-basket').hidden = Boolean(editing);
    $('delete-trip').hidden = !inPlanner;
    $('plan-color-field').hidden = !editing;
    if (editing) $('plan-color').value = record.color;
    renderLists();
    if (!inPlanner) return;
    const links = regionIds.filter((id) => state.basketRegion === 'all' || state.basketRegion === id)
      .map((id) => {
        const site = reservationSites[id];
        return site ? `<a href="${attr(site.url)}" target="_blank" rel="noopener noreferrer">${attr(regionById.get(id).name)} ${attr(site.label || '사전 신청')} <span aria-hidden="true">↗</span></a>` : '';
      }).join('');
    $('plan-booking').innerHTML = links;
    $('plan-booking').hidden = !links;
  }

  function nameDialog(rename) {
    const basket = baskets.get(activeBasket);
    if (editing || (!rename && !state.basket.size)) return;
    nameTarget = { id: activeBasket, rename };
    const name = $('plan-name');
    $('plan-save-title').textContent = rename ? '장바구니 이름 바꾸기' : '마이 플랜에 찜하기';
    $('plan-name-label').textContent = rename ? '장바구니 이름' : '플랜 이름';
    $('submit-plan-name').textContent = rename ? '이름 저장' : '저장하고 플래너 열기';
    name.value = basket.name;
    if (!rename && basket.name === String(basket.number)) {
      const first = placeById.get(state.basket.keys().next().value);
      const nights = tripNights();
      name.value = regionById.get(first.region).shortName + (nights ? ` ${nights}박 ${nights + 1}일` : ' 당일 여행');
    }
    name.setCustomValidity('');
    $('plan-save-error').hidden = true;
    $('plan-save-dialog').showModal();
    name.focus();
    name.select();
  }

  function submitName(event) {
    event.preventDefault();
    const { id, rename } = nameTarget;
    const name = $('plan-name').value.trim();
    if (!name) {
      $('plan-name').setCustomValidity('이름을 입력해 주세요.');
      $('plan-name').reportValidity();
      return;
    }
    const source = baskets.get(id);
    if (!source) { $('plan-save-dialog').close(); return; }
    const record = rename ? { ...source, name } : {
      ...snapshot(), id: newId(), name, color: defaultColor, created: Date.now(),
    };
    if (!write(rename ? basketPrefix : planPrefix, record)) {
      $('plan-save-error').textContent = '저장하지 못했어요. 브라우저 저장 공간과 사이트 설정을 확인해 주세요.';
      $('plan-save-error').hidden = false;
      return;
    }
    $('plan-save-dialog').close();
    if (rename) {
      baskets.set(id, record);
      renderTrip();
    } else {
      plans.set(record.id, record);
      plansChanged();
      openInPlanner(record.id);
    }
  }

  function tabCardTransform(dx, dy, rotZ, rotY, rotX, scale) {
    return `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) rotateZ(${rotZ.toFixed(1)}deg) rotateY(${rotY.toFixed(1)}deg) rotateX(${rotX.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
  }

  function createTabDragStage(btn, cx, cy) {
    const cs = getComputedStyle(btn);
    const w = btn.offsetWidth;
    const h = btn.offsetHeight;
    const stage = document.createElement('div');
    stage.className = 'tab-drag-stage';
    stage.setAttribute('aria-hidden', 'true');
    stage.style.left = (cx - w / 2) + 'px';
    stage.style.top = (cy - h / 2) + 'px';
    stage.style.width = w + 'px';
    stage.style.height = h + 'px';

    const card = document.createElement('div');
    card.className = 'tab-drag-card';

    const front = document.createElement('div');
    front.className = 'tab-face tab-face-front';
    front.textContent = btn.textContent;
    front.style.padding = cs.padding;
    front.style.backgroundColor = cs.backgroundColor;
    front.style.border = `1px solid ${cs.borderTopColor}`;
    front.style.color = cs.color;
    front.style.font = cs.font;
    const frontSheen = document.createElement('span');
    frontSheen.className = 'tab-face-sheen';
    front.append(frontSheen);

    const back = document.createElement('div');
    back.className = 'tab-face tab-face-back';
    back.style.padding = `${cs.paddingTop} ${cs.paddingLeft} ${cs.paddingBottom} ${cs.paddingRight}`;
    back.style.backgroundColor = cs.backgroundColor;
    back.style.border = `1px solid ${cs.borderTopColor}`;
    back.style.color = cs.color;
    back.style.font = cs.font;
    const adhesive = document.createElement('span');
    adhesive.className = 'tab-back-adhesive';
    const bleed = document.createElement('span');
    bleed.className = 'tab-back-ghost-text';
    bleed.textContent = btn.textContent;
    const backSheen = document.createElement('span');
    backSheen.className = 'tab-face-sheen';
    back.append(adhesive, bleed, backSheen);

    card.append(front, back);
    stage.append(card);
    document.body.append(stage);
    return { stage, card, frontSheen, backSheen };
  }

  function animateTabRestick(pending) {
    pending.flipAnim?.cancel();
    const { id, stage, card, btn, originCenter, tilt, flipDir, pose } = pending;
    const liveBtn = $('map-basket-list')?.querySelector(`[data-basket="${id}"]`) || btn;
    const finish = () => {
      stage?.remove();
      liveBtn?.classList.remove('is-tab-peeled');
      btn?.classList.remove('is-tab-peeled');
    };
    if (!stage || !card || !liveBtn || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish();
      return;
    }
    const targetRect = liveBtn.getBoundingClientRect();
    const targetCx = targetRect.left + targetRect.width / 2;
    const targetCy = targetRect.top + targetRect.height / 2;
    const endDx = targetCx - originCenter[0];
    const endDy = targetCy - originCenter[1];
    const startTransform = tabCardTransform(pose.dx, pose.dy, pose.rotZ, pose.rotY, pose.rotX, pose.scale);
    const midDx = (pose.dx + endDx) * 0.45 + flipDir * 12;
    const midDy = (pose.dy + endDy) * 0.45 - 12;
    const isFlipped = Math.abs(pose.rotY) > 90;
    const frames = isFlipped ? [
      { transform: startTransform, offset: 0 },
      { transform: tabCardTransform(midDx, midDy, tilt + flipDir * 4, flipDir * 82, 16, 1.09), offset: 0.44 },
      { transform: tabCardTransform(endDx - flipDir * 4, endDy - 4, tilt - flipDir * 1.5, flipDir * 12, 4, 1.025), offset: 0.74 },
      { transform: tabCardTransform(endDx + 0.5, endDy + 1, tilt + 0.4, -flipDir * 2, 0, 0.985), offset: 0.88 },
      { transform: tabCardTransform(endDx, endDy, tilt, 0, 0, 1), offset: 1 },
    ] : [
      { transform: startTransform, offset: 0 },
      { transform: tabCardTransform(endDx + 0.5, endDy + 1, tilt + 0.4, -flipDir * 2, 0, 0.985), offset: 0.76 },
      { transform: tabCardTransform(endDx, endDy, tilt, 0, 0, 1), offset: 1 },
    ];

    const anim = card.animate(frames, {
      duration: isFlipped ? 480 : 260,
      easing: 'cubic-bezier(0.22, 0.72, 0.25, 1)',
      fill: 'forwards',
    });
    anim.finished.catch(() => {}).finally(finish);
  }

  function animateNotebookTear(tearSnap, pending) {
    cleanupPageFlip();
    pending.flipAnim?.cancel();
    const panel = $('trip-panel');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || state.page !== 'map' || !$('cart-dock')?.classList.contains('is-open') || !panel || !tearSnap) {
      pending.stage?.remove();
      return;
    }
    const nodes = [];
    const anims = [];

    const cast = document.createElement('div');
    cast.className = 'notebook-flip-cast';
    cast.setAttribute('aria-hidden', 'true');

    const wrap = document.createElement('div');
    wrap.className = 'notebook-tear-wrap';
    wrap.setAttribute('aria-hidden', 'true');
    const leaf = tearSnap.clone;
    leaf.classList.add('notebook-tear-leaf');
    wrap.append(leaf);
    panel.append(cast, wrap);
    const leafLayout = leaf.querySelector('.trip-layout');
    if (leafLayout) leafLayout.scrollTop = tearSnap.scrollTop;
    nodes.push(cast, wrap);

    const tearAnim = wrap.animate([
      { transform: 'translate(0px, 0px) rotate(0deg) perspective(1100px) rotateX(0deg) rotateY(0deg) scale(1)', opacity: 1, offset: 0 },
      { transform: 'translate(-2px, 7px) rotate(-1.1deg) perspective(1100px) rotateX(4deg) rotateY(-2deg) scale(1)', opacity: 1, offset: 0.14 },
      { transform: 'translate(-7px, 22px) rotate(-3.4deg) perspective(1100px) rotateX(9deg) rotateY(-5deg) scale(0.995)', opacity: 1, offset: 0.28 },
      { transform: 'translate(-34px, 118px) rotate(-12deg) perspective(1100px) rotateX(18deg) rotateY(-12deg) scale(0.95)', opacity: 0.94, offset: 0.56 },
      { transform: 'translate(-68px, 255px) rotate(-20deg) perspective(1100px) rotateX(26deg) rotateY(-16deg) scale(0.90)', opacity: 0.58, offset: 0.82 },
      { transform: 'translate(-98px, 410px) rotate(-28deg) perspective(1100px) rotateX(34deg) rotateY(-20deg) scale(0.84)', opacity: 0, offset: 1 },
    ], { duration: 660, easing: 'cubic-bezier(0.36, 0.08, 0.24, 1)', fill: 'forwards' });
    const castAnim = cast.animate([
      { opacity: 0.72, transform: 'scaleY(1)', offset: 0 },
      { opacity: 0.45, transform: 'scaleY(0.82)', offset: 0.35 },
      { opacity: 0, transform: 'scaleY(0.2)', offset: 1 },
    ], { duration: 540, easing: 'ease-out', fill: 'forwards' });
    anims.push(tearAnim, castAnim);

    const scraps = [
      { left: '18%', dx: -22, dy: 52, rot: -65, delay: 95, dur: 430 },
      { left: '41%', dx: -12, dy: 68, rot: 48, delay: 115, dur: 470 },
      { left: '64%', dx: 14, dy: 58, rot: -54, delay: 130, dur: 450 },
      { left: '83%', dx: 24, dy: 48, rot: 72, delay: 145, dur: 420 },
    ];
    for (const s of scraps) {
      const bit = document.createElement('span');
      bit.className = 'notebook-tear-scrap';
      bit.setAttribute('aria-hidden', 'true');
      bit.style.left = s.left;
      panel.append(bit);
      nodes.push(bit);
      anims.push(bit.animate([
        { transform: 'translate(0px, 0px) rotate(0deg) scale(0.6)', opacity: 0, offset: 0 },
        { transform: `translate(${(s.dx * 0.25).toFixed(1)}px, 10px) rotate(${(s.rot * 0.3).toFixed(1)}deg) scale(1)`, opacity: 0.95, offset: 0.2 },
        { transform: `translate(${s.dx}px, ${s.dy}px) rotate(${s.rot}deg) scale(0.7)`, opacity: 0, offset: 1 },
      ], { duration: s.dur, delay: s.delay, easing: 'cubic-bezier(0.2, 0.6, 0.35, 1)', fill: 'forwards' }));
    }

    if (pending.stage && pending.card) {
      nodes.push(pending.stage);
      const { pose, flipDir } = pending;
      anims.push(pending.card.animate([
        { transform: tabCardTransform(pose.dx, pose.dy, pose.rotZ, pose.rotY, pose.rotX, pose.scale), opacity: 1, offset: 0 },
        { transform: tabCardTransform(pose.dx + flipDir * 36, pose.dy + 64, pose.rotZ + flipDir * 18, pose.rotY + flipDir * 95, pose.rotX + 18, 0.92), opacity: 0.82, offset: 0.45 },
        { transform: tabCardTransform(pose.dx + flipDir * 82, pose.dy + 190, pose.rotZ + flipDir * 38, pose.rotY + flipDir * 175, pose.rotX + 26, 0.72), opacity: 0, offset: 1 },
      ], { duration: 500, easing: 'cubic-bezier(0.4, 0, 0.7, 0.45)', fill: 'forwards' }));
    }

    const stop = () => {
      for (const anim of anims) anim.cancel();
      for (const node of nodes) node.remove();
    };
    flipCleanup = stop;
    tearAnim.finished.catch(() => {}).finally(() => {
      if (flipCleanup === stop) {
        flipCleanup = null;
        stop();
      }
    });
  }

  function deleteBasketWithTear(pending) {
    const { id } = pending;
    const record = baskets.get(id);
    if (!record) {
      pending.stage?.remove();
      return;
    }
    const sheet = $('notebook-sheet');
    let tearSnap = null;
    const savedActive = activeBasket;
    if (sheet && state.page === 'map') {
      if (id !== activeBasket) {
        activeBasket = id;
        restore(record);
        renderTrip();
        activeBasket = savedActive;
      }
      tearSnap = cloneNotebookSheet(sheet);
    }

    if (baskets.size === 1) {
      const fresh = emptyBasket(id, 1);
      if (!write(basketPrefix, fresh)) {
        if (id !== savedActive) { restore(baskets.get(savedActive)); renderTrip(); }
        animateTabRestick(pending);
        return;
      }
      baskets.set(id, fresh);
    } else {
      try { localStorage.removeItem(basketPrefix + id); }
      catch {
        storageError();
        if (id !== savedActive) { restore(baskets.get(savedActive)); renderTrip(); }
        animateTabRestick(pending);
        return;
      }
      baskets.delete(id);
    }

    const nextId = baskets.has(activeBasket) ? activeBasket : firstBasket().id;
    remember('', nextId);
    editing = '';
    restore(baskets.get(nextId));
    refresh();
    $('cart-announcement').textContent = '플랜을 삭제했어요.';
    animateNotebookTear(tearSnap, pending);
  }

  function openTabDeleteDialog(pending) {
    const record = baskets.get(pending.id);
    if (!record) {
      animateTabRestick(pending);
      return;
    }
    pendingTabDelete = pending;
    const { card, pose, flipDir, tilt } = pending;
    if (card && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const startTransform = tabCardTransform(pose.dx, pose.dy, pose.rotZ, pose.rotY, pose.rotX, pose.scale);
      const endPose = {
        dx: pose.dx + flipDir * 14,
        dy: pose.dy - 5,
        rotZ: tilt + flipDir * 10,
        rotY: flipDir * 172,
        rotX: 8,
        scale: 1.04,
      };
      const midRotY = Math.abs(pose.rotY) < 95 ? flipDir * 105 : (pose.rotY + endPose.rotY) * 0.5;
      pending.pose = endPose;
      pending.flipAnim = card.animate([
        { transform: startTransform, offset: 0 },
        { transform: tabCardTransform((pose.dx + endPose.dx) * 0.5, pose.dy - 10, tilt + flipDir * 6, midRotY, 16, 1.09), offset: 0.48 },
        { transform: tabCardTransform(endPose.dx, endPose.dy, endPose.rotZ, endPose.rotY, endPose.rotX, endPose.scale), offset: 1 },
      ], { duration: 270, easing: 'cubic-bezier(0.22, 0.78, 0.28, 1)', fill: 'forwards' });
    }
    const label = record.name === String(record.number) ? `${record.number}번 일정표` : record.name;
    $('tab-delete-title').textContent = `‘${label}’ 플랜을 삭제할까요?`;
    $('tab-delete-message').textContent = baskets.size === 1
      ? '마지막 플랜이라 삭제하면 담은 장소와 여행 설정이 초기화돼요.'
      : '이 플랜에 담은 장소와 여행 설정이 함께 삭제돼요.';
    const dialog = $('tab-delete-dialog');
    dialog.returnValue = 'no';
    dialog.showModal();
  }

  function bindMapTabDrag() {
    const list = $('map-basket-list');
    list.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || event.isPrimary === false || tabDrag || pendingTabDelete) return;
      const btn = event.target.closest('button[data-basket]');
      if (!btn) return;
      const tilt = parseFloat(getComputedStyle(btn).getPropertyValue('--tab-tilt')) || 0;
      tabDrag = {
        id: btn.dataset.basket,
        btn,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        curX: event.clientX,
        curY: event.clientY,
        dragging: false,
        stage: null,
        card: null,
        frontSheen: null,
        backSheen: null,
        originCenter: null,
        tilt,
        flipDir: -1,
        flipDirLocked: false,
        pose: { dx: 0, dy: 0, rotZ: tilt, rotY: 0, rotX: 0, scale: 1 },
      };
    });

    window.addEventListener('pointermove', (event) => {
      if (!tabDrag || event.pointerId !== tabDrag.pointerId) return;
      const dx = event.clientX - tabDrag.startX;
      const dy = event.clientY - tabDrag.startY;
      const dist = Math.hypot(dx, dy);
      tabDrag.curX = event.clientX;
      tabDrag.curY = event.clientY;
      if (!tabDrag.dragging) {
        if (dist < 10) return;
        tabDrag.dragging = true;
        const btn = tabDrag.btn;
        const rect = btn.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        tabDrag.originCenter = [cx, cy];
        tabDrag.flipDir = dx > 10 ? 1 : -1;
        const created = createTabDragStage(btn, cx, cy);
        tabDrag.stage = created.stage;
        tabDrag.card = created.card;
        tabDrag.frontSheen = created.frontSheen;
        tabDrag.backSheen = created.backSheen;
        btn.classList.add('is-tab-peeled');
      }
      event.preventDefault();
      if (!tabDrag.flipDirLocked && dist >= 18) {
        tabDrag.flipDir = dx > 12 ? 1 : -1;
        tabDrag.flipDirLocked = true;
      }
      const p = Math.min(1, Math.max(0, (dist - 10) / 78));
      const peelEase = p < 0.35 ? (p / 0.35) * 0.28 : 0.28 + ((p - 0.35) / 0.65) * 0.72;
      const dir = tabDrag.flipDir;
      const rotY = dir * (peelEase * 172);
      const rotX = Math.sin(peelEase * Math.PI) * 16 + Math.max(-10, Math.min(10, -dy * 0.08));
      const rotZ = tabDrag.tilt + dir * (peelEase * 9) + Math.max(-8, Math.min(8, dy * 0.04));
      const scale = 1 + Math.sin(peelEase * Math.PI) * 0.08 + peelEase * 0.03;
      const sheen = Math.sin(peelEase * Math.PI) * 0.85;
      tabDrag.pose = { dx, dy, rotZ, rotY, rotX, scale };
      tabDrag.card.style.transform = tabCardTransform(dx, dy, rotZ, rotY, rotX, scale);
      tabDrag.frontSheen.style.opacity = String(sheen.toFixed(2));
      tabDrag.backSheen.style.opacity = String((sheen * 0.75).toFixed(2));
    });

    function finishTabDrag(event, cancelled = false) {
      if (!tabDrag || (event && event.pointerId != null && event.pointerId !== tabDrag.pointerId)) return;
      const drag = tabDrag;
      tabDrag = null;
      if (!drag.dragging) return;
      suppressTabClick = true;
      window.setTimeout(() => { suppressTabClick = false; }, 0);
      const dx = drag.curX - drag.startX;
      const dy = drag.curY - drag.startY;
      const dist = Math.hypot(dx, dy);
      const pending = {
        id: drag.id,
        btn: drag.btn,
        stage: drag.stage,
        card: drag.card,
        originCenter: drag.originCenter,
        tilt: drag.tilt,
        flipDir: drag.flipDir,
        pose: { ...drag.pose },
        flipAnim: null,
      };
      if (cancelled || dist < 24) {
        animateTabRestick(pending);
        return;
      }
      openTabDeleteDialog(pending);
    }

    window.addEventListener('pointerup', (event) => finishTabDrag(event, false));
    window.addEventListener('pointercancel', (event) => finishTabDrag(event, true));
    window.addEventListener('blur', () => finishTabDrag(null, true));

    $('tab-delete-dialog').addEventListener('close', () => {
      const pending = pendingTabDelete;
      pendingTabDelete = null;
      if (!pending) return;
      if ($('tab-delete-dialog').returnValue === 'yes') {
        deleteBasketWithTear(pending);
      } else {
        animateTabRestick(pending);
      }
    });
  }

  function confirmDelete() {
    deleteTarget = { id: editing || activeBasket, isPlan: Boolean(editing) };
    const record = editing ? plans.get(editing) : baskets.get(activeBasket);
    $('trip-delete-title').textContent = '‘' + record.name + (editing ? '’ 플랜을' : '’ 장바구니를') + ' 삭제할까요?';
    $('trip-delete-message').textContent = editing ? '이 플랜의 일정이 캘린더에서도 사라져요.' : '이 장바구니에 담은 장소와 여행 설정이 함께 삭제돼요.';
    $('trip-delete-dialog').returnValue = 'cancel';
    $('trip-delete-dialog').showModal();
  }

  function deleteTrip() {
    if ($('trip-delete-dialog').returnValue !== 'clear' || !deleteTarget) return;
    const { id, isPlan } = deleteTarget;
    const collection = isPlan ? plans : baskets;
    if (!collection.has(id)) return;
    if (!isPlan && baskets.size === 1) {
      const fresh = emptyBasket(id, 1);
      if (!write(basketPrefix, fresh)) return;
      baskets.set(id, fresh);
    } else {
      try { localStorage.removeItem((isPlan ? planPrefix : basketPrefix) + id); }
      catch { storageError(); return; }
      collection.delete(id);
    }
    selectBasket(baskets.has(activeBasket) ? activeBasket : firstBasket().id, { force: true });
    if (isPlan) plansChanged();
    $('delete-trip').focus({ preventScroll: true });
  }

  function loadRecord(key) {
    const prefix = key?.startsWith(planPrefix) ? planPrefix : basketPrefix;
    if (!key?.startsWith(prefix)) return;
    const collection = prefix === planPrefix ? plans : baskets;
    const raw = localStorage.getItem(key);
    if (raw === null) collection.delete(key.slice(prefix.length));
    else {
      try {
        const record = readRecord(prefix, key, raw);
        if (record) collection.set(record.id, record);
      } catch { /* Other records can still be loaded. */ }
    }
  }

  function loadStoredTrips() {
    baskets.clear();
    plans.clear();
    for (let i = 0; i < localStorage.length; i++) loadRecord(localStorage.key(i));
  }

  function onStorage(event) {
    if (event.storageArea !== localStorage) return;
    const key = event.key;
    const isPlan = key?.startsWith(planPrefix);
    if (key !== null && !isPlan && !key.startsWith(basketPrefix)) return;
    const previousKey = editing ? planPrefix + editing : basketPrefix + activeBasket;
    // Read the current value in case another update followed the queued storage event.
    if (key === null) loadStoredTrips();
    else loadRecord(key);
    remember(plans.has(selected) ? selected : '', baskets.has(activeBasket) ? activeBasket : firstBasket().id);
    if (editing && !plans.has(editing)) editing = '';
    if ($('plan-save-dialog').open && nameTarget.id !== activeBasket) $('plan-save-dialog').close();
    if ($('trip-delete-dialog').open && !(deleteTarget.isPlan ? plans : baskets).has(deleteTarget.id)) $('trip-delete-dialog').close('cancel');
    if ($('tab-delete-dialog')?.open && pendingTabDelete && !baskets.has(pendingTabDelete.id)) $('tab-delete-dialog').close('no');
    if (key === null || key === previousKey) {
      restore(editing ? plans.get(editing) : baskets.get(activeBasket));
      refresh();
    } else renderLists();
    if (isPlan || key === null) plansChanged();
  }

  function initialize() {
    defaults = snapshot();
    let lastPlan, lastBasket;
    try {
      loadStoredTrips();
      lastPlan = sessionStorage.getItem(selectionKey);
      lastBasket = sessionStorage.getItem(basketKey);
    } catch { storageError(); }
    remember(plans.has(lastPlan) ? lastPlan : '', baskets.has(lastBasket) ? lastBasket : firstBasket().id);
    restore(baskets.get(activeBasket));

    for (const list of [$('planner-basket-list'), $('map-basket-list')]) {
      list.addEventListener('click', (event) => {
        if (suppressTabClick) return;
        const id = event.target.closest('[data-basket]')?.dataset.basket;
        if (id) selectBasket(id);
      });
    }
    bindMapTabDrag();
    for (const add of document.querySelectorAll('[data-new-basket]')) add.addEventListener('click', addBasket);
    $('my-plans-list').addEventListener('click', (event) => {
      const id = event.target.closest('[data-plan]')?.dataset.plan;
      if (id) openInPlanner(id);
    });
    document.querySelector('.planner-link').addEventListener('click', () => remember(''));
    $('plan-color').addEventListener('change', () => {
      if (!editing) return;
      plans.get(editing).color = $('plan-color').value;
      saveEdits();
      renderTrip();
    });
    $('delete-trip').addEventListener('click', confirmDelete);
    $('trip-delete-dialog').addEventListener('close', deleteTrip);
    $('save-trip').addEventListener('click', () => nameDialog(false));
    $('rename-basket').addEventListener('click', () => nameDialog(true));
    $('plan-name').addEventListener('input', () => $('plan-name').setCustomValidity(''));
    $('cancel-plan-save').addEventListener('click', () => $('plan-save-dialog').close());
    $('plan-save-form').addEventListener('submit', submitName);
    window.addEventListener('storage', onStorage);
  }

  return { initialize, switchPage, render, saveEdits, calendarPlans, openInPlanner };
})();
