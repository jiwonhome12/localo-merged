const $ = (id) => document.getElementById(id);
const regionById = new Map(regions.map((region) => [region.id, region]));
const placeById = new Map(places.map((place) => [place.id, place]));
const state = {
  filter: 'all', region: null, regionListOpen: null, category: 'all', photoCategory: 'spot', place: null, landmark: null, zoom: 1,
  people: 2, support: '일반', basketRegion: 'all', basket: new Map(),
  drawerOpen: false, drawerManuallyClosed: false, page: 'map',
};

const supportTypes = ['일반', '청년', '가족'];
const sampleRefundRate = 0.5;
const numberFormat = new Intl.NumberFormat('ko-KR');
const won = (value) => numberFormat.format(value) + '원';
const attr = (value) => String(value).replace(/[&"<]/g, (char) => ({
  '&': '&amp;', '"': '&quot;', '<': '&lt;',
})[char]);
const star = '<span class="tourism-star" aria-label="디지털 관광주민증 혜택">★</span>';
const icons = {
  focus: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/><circle cx="12" cy="12" r="2"/>',
  bag: '<path d="M6 5.5h12v16H6z"/><path d="M7.8 6.8V3.6a.7.7 0 0 1 1.4 0v3.2M11.3 6.8V3.6a.7.7 0 0 1 1.4 0v3.2M14.8 6.8V3.6a.7.7 0 0 1 1.4 0v3.2"/><path d="M8.8 11.5h6.4M8.8 15h4.5"/>',
};

for (const element of document.querySelectorAll('[data-icon]')) {
  element.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[element.dataset.icon] + '</svg>';
}

function chip(label, action, value, active, className = '') {
  return `<button type="button" class="chip ${className}" data-action="${action}" data-value="${value}" aria-pressed="${active}">${label}</button>`;
}

function categoryIcon(category) {
  return `<span class="category-icon ${category}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${categories[category].icon}</svg></span>`;
}

const travelLabels = { available: '여행 가능', applying: '신청 중', upcoming: '여행 예정', ended: '여행 종료', unknown: '일정 미정' };
const travelDateFormat = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Seoul',
});
const koreaClock = new Intl.DateTimeFormat('sv-SE', {
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Seoul',
});

function openForApplications(period, date, time) {
  return period.start <= date && date <= period.end &&
    (date !== period.end || !period.closingTime || time < period.closingTime);
}

function travelStatus(regionId, date = travelDateFormat.format(new Date()), time = koreaClock.format(new Date())) {
  const periods = travelPeriods.filter((period) => period.region === regionId);
  if (periods.some(({ start, end }) => start <= date && date <= end)) return 'available';
  if (applicationPeriods.some((p) => p.region === regionId && openForApplications(p, date, time))) return 'applying';
  if (periods.some(({ start }) => date < start)) return 'upcoming';
  return periods.length ? 'ended' : 'unknown';
}

function selectableStatus(status) {
  return status === 'available' || status === 'applying';
}

function visibleRegions() {
  return regions.filter((region) => state.filter === 'all' || travelStatus(region.id) === 'available');
}

function visiblePlaces() {
  return places.filter((place) => place.region === state.region &&
    (state.category === 'all' || place.category === state.category));
}

const compactRegions = window.matchMedia('(max-width: 820px)');
function regionListVisible() {
  return state.regionListOpen ?? !compactRegions.matches;
}

function slidePanel(panel, open, movingElement) {
  if (panel.dataset.open === String(open)) return;
  const firstRender = panel.dataset.open === undefined;
  panel.inert = !open;
  if (open && panel.hidden) {
    panel.hidden = false;
    // Establish the offscreen position before reversing the transition.
    panel.getBoundingClientRect();
  }
  panel.dataset.open = String(open);
  if (open) return;
  const animations = firstRender ? [] : movingElement.getAnimations();
  if (!animations.length) {
    panel.hidden = true;
    return;
  }
  Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
    if (panel.inert && !movingElement.getAnimations().length) panel.hidden = true;
  });
}

let focusedCardAnim = null;
const PEEL_REST = 32;
const PEEL_HOVER = 42;
let peelSize = PEEL_REST;
let peelRaf = 0;
let peelDrag = null;
let peelCompleting = false;

function cancelPeelAnimation() {
  if (peelRaf) {
    cancelAnimationFrame(peelRaf);
    peelRaf = 0;
  }
}

function peelGradientId(status) {
  if (status === 'available') return 'peel-grad-available';
  if (status === 'applying') return 'peel-grad-applying';
  return 'peel-grad-neutral';
}

function clearFocusedSource() {
  for (const row of $('region-pane').querySelectorAll('.region-row.is-focused-source')) {
    row.classList.remove('is-focused-source');
  }
}

function formatShortRange(item) {
  const fmt = (iso) => iso.slice(5).replace('-', '.');
  const range = item.start === item.end ? fmt(item.start) : `${fmt(item.start)} – ${fmt(item.end)}`;
  return item.closingTime ? `${range} (${item.closingTime} 마감)` : range;
}

function focusedScheduleMarkup(regionId) {
  const schedule = typeof festivalCalendar?.regionSchedule === 'function'
    ? festivalCalendar.regionSchedule(regionId)
    : {
      application: applicationPeriods.find((item) => item.region === regionId) || null,
      travel: travelPeriods.find((item) => item.region === regionId) || null,
      events: [],
    };
  const rows = [];
  if (schedule.application) {
    rows.push(`<span class="focused-sched-row"><span class="focused-sched-key">신청 기간</span><span class="focused-sched-val">${formatShortRange(schedule.application)}</span></span>`);
  }
  if (schedule.travel) {
    rows.push(`<span class="focused-sched-row"><span class="focused-sched-key">여행 기간</span><span class="focused-sched-val">${formatShortRange(schedule.travel)}</span></span>`);
  }
  for (const event of schedule.events.slice(0, 2)) {
    rows.push(`<span class="focused-sched-row"><span class="focused-sched-key">${attr(event.name)}</span><span class="focused-sched-val">${formatShortRange(event)}</span></span>`);
  }
  if (!rows.length) {
    rows.push('<span class="focused-sched-row is-empty"><span class="focused-sched-key">일정</span><span class="focused-sched-val">세부 일정 공고 예정</span></span>');
  }
  return `<span class="focused-schedule">${rows.join('')}</span>`;
}

function applyPeel(size) {
  const card = $('focused-region-card');
  const paper = card.querySelector('.focused-paper');
  const svg = card.querySelector('.peel-layer');
  if (!paper || !svg) return;
  const W = paper.offsetWidth;
  const H = paper.offsetHeight;
  if (!W || !H) return;
  const maxS = W + H;
  const s = Math.max(0, Math.min(maxS, size));
  peelSize = s;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const shadowPoly = svg.querySelector('.peel-shadow-under');
  const flapPoly = svg.querySelector('.peel-flap');
  const creaseLine = svg.querySelector('.peel-crease');
  if (s <= 0.5) {
    paper.style.clipPath = 'none';
    shadowPoly.setAttribute('points', '');
    flapPoly.setAttribute('points', '');
    creaseLine.setAttribute('visibility', 'hidden');
    card.style.opacity = '';
    card.style.transform = '';
    return;
  }
  const ax = s <= W ? W - s : 0;
  const ay = s <= W ? 0 : s - W;
  const bx = s <= H ? W : W - (s - H);
  const by = s <= H ? s : H;

  const paperPts = [];
  if (s <= W) paperPts.push([0, 0]);
  paperPts.push([ax, ay], [bx, by]);
  if (s <= H) paperPts.push([W, H]);
  paperPts.push([0, H]);
  paper.style.clipPath = `polygon(${paperPts.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(', ')})`;

  // Exact isometric reflection of peeled region across diagonal crease y - x = s - W
  const flapPts = [[ax, ay]];
  if (s > W) flapPts.push([W - s, s - W]);
  flapPts.push([W - s, s]);
  if (s > H) flapPts.push([H - s + W, s]);
  flapPts.push([bx, by]);
  const ptsStr = flapPts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  flapPoly.setAttribute('points', ptsStr);

  const lift = Math.min(14, 2 + s * 0.045);
  shadowPoly.setAttribute('points', ptsStr);
  shadowPoly.setAttribute('transform', `translate(${(-lift * 0.45).toFixed(1)}, ${(lift * 0.7).toFixed(1)})`);
  shadowPoly.setAttribute('opacity', String(Math.max(0, 1 - Math.max(0, s / maxS - 0.72) / 0.28)));

  creaseLine.setAttribute('visibility', s >= maxS - 1 ? 'hidden' : 'visible');
  creaseLine.setAttribute('x1', ax.toFixed(1));
  creaseLine.setAttribute('y1', ay.toFixed(1));
  creaseLine.setAttribute('x2', bx.toFixed(1));
  creaseLine.setAttribute('y2', by.toFixed(1));

  const progress = Math.max(0, (s - PEEL_REST) / Math.max(1, maxS - PEEL_REST));
  if (progress > 0.68) {
    const tail = (progress - 0.68) / 0.32;
    card.style.opacity = String(Math.max(0, 1 - tail * tail));
    card.style.transform = `translate(${(-tail * 20).toFixed(1)}px, ${(tail * 24).toFixed(1)}px)`;
  } else {
    card.style.opacity = '';
    card.style.transform = '';
  }
}

function animatePeelTo(targetS, duration = 200, onDone = null) {
  cancelPeelAnimation();
  const startS = peelSize;
  if (Math.abs(targetS - startS) < 0.5 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    applyPeel(targetS);
    onDone?.();
    return;
  }
  const startTime = performance.now();
  function step(now) {
    const t = Math.min(1, (now - startTime) / duration);
    const eased = 1 - (1 - t) ** 3;
    applyPeel(startS + (targetS - startS) * eased);
    if (t < 1) {
      peelRaf = requestAnimationFrame(step);
    } else {
      peelRaf = 0;
      onDone?.();
    }
  }
  peelRaf = requestAnimationFrame(step);
}

function animatePeelOff(focusCard = false) {
  if (peelCompleting || !state.region) return;
  const card = $('focused-region-card');
  const paper = card.querySelector('.focused-paper');
  const maxS = paper ? paper.offsetWidth + paper.offsetHeight : 520;
  peelCompleting = true;
  peelDrag = null;
  card.classList.add('is-peeling');
  $('tourism-body').classList.add('is-peel-hiding');
  const remaining = Math.max(0, 1 - peelSize / Math.max(1, maxS));
  const duration = Math.max(150, Math.min(340, 140 + remaining * 220));
  animatePeelTo(maxS, duration, () => {
    peelCompleting = false;
    card.classList.remove('is-peeling');
    deselectRegion(focusCard, { peeled: true });
  });
}

function bindPeelHandle() {
  const handle = $('peel-handle');
  const card = $('focused-region-card');
  if (!handle) return;
  handle.addEventListener('pointerenter', () => {
    if (!peelDrag && !peelCompleting && !focusedCardAnim) animatePeelTo(PEEL_HOVER, 150);
  });
  handle.addEventListener('pointerleave', () => {
    if (!peelDrag && !peelCompleting && !focusedCardAnim) animatePeelTo(PEEL_REST, 170);
  });
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || peelCompleting || !state.region) return;
    event.preventDefault();
    event.stopPropagation();
    cancelPeelAnimation();
    if (focusedCardAnim) {
      focusedCardAnim.cancel();
      focusedCardAnim = null;
    }
    handle.setPointerCapture(event.pointerId);
    const paper = card.querySelector('.focused-paper');
    const maxS = paper ? paper.offsetWidth + paper.offsetHeight : 520;
    const startS = Math.max(PEEL_REST, peelSize);
    peelDrag = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startS,
      maxS,
      moved: false,
      lastS: startS,
      lastT: performance.now(),
      vel: 0,
    };
    card.classList.add('is-peeling');
    $('tourism-body').classList.add('is-peel-hiding');
    applyPeel(startS);
  });
  handle.addEventListener('pointermove', (event) => {
    if (!peelDrag || peelDrag.id !== event.pointerId) return;
    const dxLeft = peelDrag.startX - event.clientX;
    const dyDown = event.clientY - peelDrag.startY;
    if (Math.hypot(dxLeft, dyDown) >= 6) peelDrag.moved = true;
    const nextS = Math.max(18, Math.min(peelDrag.maxS, peelDrag.startS + (dxLeft + dyDown) * 0.56));
    const now = performance.now();
    const dt = Math.max(1, now - peelDrag.lastT);
    peelDrag.vel = peelDrag.vel * 0.5 + ((nextS - peelDrag.lastS) / dt) * 0.5;
    peelDrag.lastS = nextS;
    peelDrag.lastT = now;
    applyPeel(nextS);
    const progress = (nextS - PEEL_REST) / Math.max(1, peelDrag.maxS - PEEL_REST);
    if (progress >= 0.78) {
      if (handle.hasPointerCapture(peelDrag.id)) handle.releasePointerCapture(peelDrag.id);
      animatePeelOff(false);
    }
  });
  function finishDrag(event, cancelled = false) {
    if (!peelDrag || peelDrag.id !== event.pointerId) return;
    const drag = peelDrag;
    peelDrag = null;
    if (handle.hasPointerCapture(drag.id)) handle.releasePointerCapture(drag.id);
    card.classList.remove('is-peeling');
    const progress = (peelSize - PEEL_REST) / Math.max(1, drag.maxS - PEEL_REST);
    if (!cancelled && (!drag.moved || progress >= 0.30 || (drag.vel > 0.42 && progress > 0.12))) {
      animatePeelOff(false);
    } else {
      $('tourism-body').classList.remove('is-peel-hiding');
      animatePeelTo(PEEL_REST, 220);
    }
  }
  handle.addEventListener('pointerup', (event) => finishDrag(event, false));
  handle.addEventListener('pointercancel', (event) => finishDrag(event, true));
  handle.addEventListener('click', (event) => {
    // Pointer click already handled on pointerup; handle keyboard Enter/Space activation here.
    if (event.detail === 0) animatePeelOff(true);
  });
}

function renderFocusedCard(regionId = state.region) {
  const card = $('focused-region-card');
  const region = regionById.get(regionId);
  if (!region) return;
  const status = travelStatus(region.id);
  const title = travelLabels[status];
  card.className = `focused-region-card ${status}`;
  card.dataset.value = region.id;
  card.style.opacity = '';
  card.style.transform = '';
  const gradId = peelGradientId(status);
  card.innerHTML = `<div class="focused-paper">
      <span class="focused-kicker"><span class="focused-province">${region.province}</span><span class="focused-kicker-dot" aria-hidden="true">·</span><span class="focused-status">${title}</span></span>
      <h2 class="focused-title">${region.name}${region.star ? star : ''}</h2>
      ${focusedScheduleMarkup(region.id)}
    </div>
    <svg class="peel-layer" aria-hidden="true">
      <defs>
        <linearGradient id="peel-grad-neutral" x1="100%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#ded0bc"/>
          <stop offset="30%" stop-color="#f7efe3"/>
          <stop offset="72%" stop-color="#ece0cd"/>
          <stop offset="100%" stop-color="#d7c5ad"/>
        </linearGradient>
        <linearGradient id="peel-grad-available" x1="100%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#ebe09e"/>
          <stop offset="32%" stop-color="#fffef2"/>
          <stop offset="74%" stop-color="#faf2c4"/>
          <stop offset="100%" stop-color="#e3d68f"/>
        </linearGradient>
        <linearGradient id="peel-grad-applying" x1="100%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#8eb8e0"/>
          <stop offset="32%" stop-color="#e3f2ff"/>
          <stop offset="74%" stop-color="#b4d8f7"/>
          <stop offset="100%" stop-color="#7eaed9"/>
        </linearGradient>
        <filter id="peel-flap-blur" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="4.5"/>
        </filter>
      </defs>
      <polygon class="peel-shadow-under" fill="rgba(54, 40, 28, 0.22)" filter="url(#peel-flap-blur)"/>
      <polygon class="peel-flap" fill="url(#${gradId})"/>
      <line class="peel-crease"/>
    </svg>
    <button type="button" class="peel-handle" id="peel-handle" aria-label="${region.province} ${region.name} 카드 귀접이를 왼쪽 아래로 당겨 벗기기"></button>`;
  bindPeelHandle();
}

function regionCardSourceRect(regionId) {
  const row = $('region-pane').querySelector(`.region-row[data-value="${regionId}"]`);
  if (row && !$('region-list-panel').hidden && regionListVisible() && getComputedStyle(row).visibility !== 'hidden') {
    const rect = row.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return rect;
  }
  const path = mapRegionPaths.get(regionId);
  if (path) {
    const rect = path.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return rect;
  }
  return null;
}

function finalizeTourismPanelHide() {
  const panel = $('region-tourism');
  const body = $('tourism-body');
  const card = $('focused-region-card');
  if (!panel.inert || card.classList.contains('is-returning')) return;
  const animations = [...body.getAnimations(), ...card.getAnimations()];
  if (!animations.length) {
    card.hidden = true;
    panel.hidden = true;
    clearFocusedSource();
    return;
  }
  Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
    if (panel.inert && !card.classList.contains('is-returning') &&
        !body.getAnimations().length && !card.getAnimations().length) {
      card.hidden = true;
      panel.hidden = true;
      clearFocusedSource();
    }
  });
}

function syncFocusedCard(sourceRect = null, forceAnimate = false) {
  const card = $('focused-region-card');
  cancelPeelAnimation();
  peelDrag = null;
  peelCompleting = false;
  card.classList.remove('is-peeling', 'is-returning');
  $('tourism-body').classList.remove('is-peel-hiding');
  $('tourism-body').style.opacity = '';
  if (focusedCardAnim) {
    focusedCardAnim.cancel();
    focusedCardAnim = null;
  }
  const wasHidden = forceAnimate || card.hidden;
  const prevRegion = card.dataset.value;
  renderFocusedCard(state.region);
  clearFocusedSource();
  const sourceRow = $('region-pane').querySelector(`.region-row[data-value="${state.region}"]`);
  if (sourceRow) sourceRow.classList.add('is-focused-source');
  card.hidden = false;
  if (!sourceRect || window.matchMedia('(prefers-reduced-motion: reduce)').matches || (!wasHidden && prevRegion === state.region)) {
    applyPeel(PEEL_REST);
    return;
  }
  const targetRect = card.getBoundingClientRect();
  if (!targetRect.width || !targetRect.height) {
    applyPeel(PEEL_REST);
    return;
  }
  // Distinct rhythmic Post-it beats:
  // 1) Peel off pinboard -> 2) Brief hold -> 3) Carry & expand -> 4) Hover pause -> 5) Crisp press-down stick -> Curl dog-ear.
  applyPeel(0);
  const dx = (sourceRect.left + sourceRect.width / 2) - (targetRect.left + targetRect.width / 2);
  const dy = (sourceRect.top + sourceRect.height / 2) - (targetRect.top + targetRect.height / 2);
  const sx = Math.max(0.28, Math.min(1.05, sourceRect.width / targetRect.width));
  const sy = Math.max(0.28, Math.min(1.05, sourceRect.height / targetRect.height));
  const startTilt = parseFloat(sourceRow?.style.getPropertyValue('--tilt')) || (dx > 0 ? -2.2 : 1.8);
  const peelDir = dx > 0 ? -1 : 1;
  const liftX = (dx + peelDir * 10).toFixed(1);
  const liftY = (dy - 20).toFixed(1);
  const liftSx = (sx * 1.12).toFixed(3);
  const liftSy = (sy * 1.12).toFixed(3);
  const liftTilt = (startTilt + peelDir * 6).toFixed(1);
  focusedCardAnim = card.animate([
    {
      transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy}) rotate(${startTilt}deg) perspective(900px) rotateX(0deg) rotateY(0deg)`,
      filter: 'drop-shadow(0 6px 12px rgba(68, 50, 38, 0.16))',
      opacity: 0.96,
      offset: 0,
      easing: 'cubic-bezier(.14, .92, .24, 1)',
    },
    {
      transform: `translate(${liftX}px, ${liftY}px) scale(${liftSx}, ${liftSy}) rotate(${liftTilt}deg) perspective(900px) rotateX(22deg) rotateY(${(peelDir * 14).toFixed(1)}deg)`,
      filter: 'drop-shadow(0 28px 34px rgba(48, 36, 22, 0.30))',
      opacity: 1,
      offset: 0.20,
      easing: 'linear',
    },
    {
      transform: `translate(${(Number(liftX) + peelDir * 2).toFixed(1)}px, ${(Number(liftY) - 2).toFixed(1)}px) scale(${liftSx}, ${liftSy}) rotate(${liftTilt}deg) perspective(900px) rotateX(20deg) rotateY(${(peelDir * 12).toFixed(1)}deg)`,
      filter: 'drop-shadow(0 28px 34px rgba(48, 36, 22, 0.28))',
      opacity: 1,
      offset: 0.34,
      easing: 'cubic-bezier(.25, .82, .24, 1)',
    },
    {
      transform: 'translate(4px, -10px) scale(1.045, 1.045) rotate(-2.2deg) perspective(900px) rotateX(11deg) rotateY(0deg)',
      filter: 'drop-shadow(0 22px 30px rgba(48, 36, 22, 0.24))',
      opacity: 1,
      offset: 0.70,
      easing: 'linear',
    },
    {
      transform: 'translate(3px, -9px) scale(1.04, 1.04) rotate(-1.9deg) perspective(900px) rotateX(9deg) rotateY(0deg)',
      filter: 'drop-shadow(0 20px 28px rgba(48, 36, 22, 0.22))',
      opacity: 1,
      offset: 0.80,
      easing: 'cubic-bezier(.45, 0, .85, .35)',
    },
    {
      transform: 'translate(0px, 1.5px) scale(0.985, 0.985) rotate(0.3deg) perspective(900px) rotateX(-2deg) rotateY(0deg)',
      filter: 'drop-shadow(0 3px 7px rgba(56, 42, 26, 0.16))',
      opacity: 1,
      offset: 0.91,
      easing: 'ease-out',
    },
    {
      transform: 'translate(0, 0) scale(1, 1) rotate(0deg) perspective(900px) rotateX(0deg) rotateY(0deg)',
      filter: 'drop-shadow(0 9px 20px rgba(68, 54, 40, 0.15))',
      opacity: 1,
      offset: 1,
    },
  ], { duration: 760 });
  const anim = focusedCardAnim;
  anim.finished.catch(() => {}).finally(() => {
    if (focusedCardAnim === anim) focusedCardAnim = null;
    if (!card.hidden && !peelDrag && !peelCompleting) animatePeelTo(PEEL_REST, 200);
  });
}

new ResizeObserver(() => {
  const card = $('focused-region-card');
  if (!card.hidden && !peelDrag && !peelCompleting) applyPeel(peelSize);
}).observe($('focused-region-card'));

function animateFocusedCardOut(prevId, fromRect) {
  const card = $('focused-region-card');
  const panel = $('region-tourism');
  if (focusedCardAnim) {
    focusedCardAnim.cancel();
    focusedCardAnim = null;
  }
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const row = prevId && $('region-pane').querySelector(`.region-row[data-value="${prevId}"]`);
  if (!fromRect || !row || reduced || getComputedStyle(row).visibility === 'hidden') {
    card.classList.remove('is-returning');
    card.hidden = true;
    clearFocusedSource();
    finalizeTourismPanelHide();
    return;
  }
  const slider = compactRegions.matches ? row.closest('.province-group') : row.closest('.region-bank');
  const sliderTransform = slider ? getComputedStyle(slider).transform : 'none';
  const shiftX = sliderTransform && sliderTransform !== 'none' ? new DOMMatrix(sliderTransform).m41 : 0;
  const rowRect = row.getBoundingClientRect();
  if (!rowRect.width || !rowRect.height) {
    card.classList.remove('is-returning');
    card.hidden = true;
    clearFocusedSource();
    finalizeTourismPanelHide();
    return;
  }
  const destLeft = rowRect.left - shiftX;
  const destTop = rowRect.top;
  clearFocusedSource();
  row.classList.add('is-focused-source');
  panel.hidden = false;
  card.classList.add('is-returning');
  card.hidden = false;
  applyPeel(0);
  const curRect = card.getBoundingClientRect();
  const startDx = (fromRect.left + fromRect.width / 2) - (curRect.left + curRect.width / 2);
  const startDy = (fromRect.top + fromRect.height / 2) - (curRect.top + curRect.height / 2);
  const endDx = (destLeft + rowRect.width / 2) - (curRect.left + curRect.width / 2);
  const endDy = (destTop + rowRect.height / 2) - (curRect.top + curRect.height / 2);
  const sx = Math.max(0.25, Math.min(1.1, rowRect.width / curRect.width));
  const sy = Math.max(0.25, Math.min(1.1, rowRect.height / curRect.height));
  focusedCardAnim = card.animate([
    { transform: `translate(${startDx}px, ${startDy}px) scale(1, 1)`, opacity: 1 },
    { transform: `translate(${endDx}px, ${endDy}px) scale(${sx}, ${sy})`, opacity: 0.12 },
  ], { duration: 340, easing: 'cubic-bezier(.22, .68, .25, 1)', fill: 'forwards' });
  const anim = focusedCardAnim;
  anim.finished.catch(() => {}).finally(() => {
    if (focusedCardAnim === anim) focusedCardAnim = null;
    card.classList.remove('is-returning');
    anim.cancel();
    if (!state.region) {
      card.hidden = true;
      clearFocusedSource();
      finalizeTourismPanelHide();
    }
  });
}

function syncRegionList(sourceRect = null) {
  const open = regionListVisible();
  const panel = $('region-list-panel');
  slidePanel(panel, open, panel.querySelector('.rail-filter'));
  syncTourismPanel(Boolean(state.region) && !open, sourceRect);
}
compactRegions.addEventListener('change', () => syncRegionList());

function setRegionList(open, keyboard = false) {
  // The list is an overlay. Stop on the displayed frame if it opens mid-zoom.
  if (open) cancelMapAnimation();
  state.regionListOpen = open;
  syncRegionList();
  if (keyboard) {
    const target = open
      ? $('region-pane').querySelector('.region-row[aria-pressed="true"]') || $('region-pane').querySelector('.rail-filter .chip[aria-pressed="true"]')
      : ($('peel-handle') || mapViewport);
    target?.focus({ preventScroll: true });
  }
}

function landmarkPhoto(regionId) {
  return regionPhotos[regionId]?.find((photo) => !photo.isExample);
}

const photoCategories = { spot: '관광지', food: '식당', cafe: '베이커리 앤 카페', other: '그 외' };

function tourismCards(photos) {
  return photos.map((photo) => `<figure class="tourism-photo">
      <img src="${attr(photo.src)}" alt="${attr(photo.alt)}" width="480" height="540" decoding="async">
      <figcaption><strong>${attr(photo.caption)}</strong>${photo.description ? `<span>${attr(photo.description)}</span>` : ''}</figcaption>
      <button type="button" class="tourism-locate" data-action="${photo.placeId ? 'place' : 'landmark-location'}" data-value="${attr(photo.placeId || photo.caption)}"
        aria-label="${attr(photo.caption)}${photo.isExample ? ' (예시 장소)' : ''} 지도에서 위치 보기"${photo.placeId ? '' : ` aria-pressed="${photo === state.landmark}"`}></button>
      ${photo.credit ? `<details class="tourism-credit"><summary aria-label="${attr(photo.caption)} 사진 출처">ⓘ</summary>
        <small><a href="${attr(photo.source)}" target="_blank" rel="noreferrer">${attr(photo.credit)}</a> ·
        <a href="${attr(photo.licenseUrl)}" target="_blank" rel="noreferrer">${attr(photo.license)}</a> · 축소·크롭</small></details>` : ''}
    </figure>`).join('');
}

function renderTourismCategory() {
  const category = state.photoCategory;
  const label = photoCategories[category];
  for (const button of $('tourism-filters').children) {
    button.setAttribute('aria-pressed', String(button.dataset.value === category));
  }
  $('tourism-select').value = category;
  const scroll = $('region-tourism-scroll');
  scroll.setAttribute('aria-label', `${regionById.get(state.region).name} · ${label} 사진 목록`);
  const photos = regionGalleryPhotos(state.region, category);
  $('region-tourism-cards').innerHTML = photos.length ? tourismCards(photos)
    : '<p class="tourism-empty">등록된 사진이 없어요.</p>';
  scroll.scrollTop = 0;
}

function selectPhotoCategory(category) {
  if (!state.region || !Object.hasOwn(photoCategories, category) || state.photoCategory === category) return;
  if (pendingPhotoId || state.landmark) cancelMapAnimation();
  if (state.landmark) setLandmark(null);
  closeBalloon(false);
  state.photoCategory = category;
  renderTourismCategory();
}

function syncTourismPanel(open, sourceRect = null) {
  const panel = $('region-tourism');
  const region = regionById.get(state.region);
  if (!region) delete panel.dataset.region;
  if (!open) {
    panel.inert = true;
    panel.dataset.open = 'false';
    cancelPeelAnimation();
    peelDrag = null;
    if (focusedCardAnim && !$('focused-region-card').classList.contains('is-returning')) {
      focusedCardAnim.cancel();
      focusedCardAnim = null;
    }
    queueMicrotask(finalizeTourismPanelHide);
    return;
  }
  if (!region) return;
  const switchingRegion = panel.dataset.region !== region.id;
  if (switchingRegion) {
    panel.dataset.region = region.id;
    $('region-tourism-title').textContent = region.name + ' 가볼 만한 곳';
    state.photoCategory = 'spot';
    renderTourismCategory();
  }
  const wasHidden = panel.hidden || panel.dataset.open !== 'true';
  panel.inert = false;
  if (panel.hidden) {
    panel.hidden = false;
    panel.dataset.open = 'false';
    panel.getBoundingClientRect();
  }
  syncFocusedCard(sourceRect, wasHidden);
  panel.dataset.open = 'true';
  if (wasHidden || switchingRegion) $('region-tourism-scroll').scrollTop = 0;
}

const regionTags = {
  hwacheon: ['산천어', '파로호'],
  pyeongchang: ['대관령', '오대산'],
  hoengseong: ['한우', '숲체원'],
  yeongwol: ['청령포', '별마로'],
  jecheon: ['의림지', '청풍호'],
  taean: ['안면도', '해변길'],
  seocheon: ['갈대밭', '갯벌'],
  andong: ['하회마을', '월영교', '도산서원'],
  yeongcheon: ['보현산', '은해사'],
  geochang: ['수승대', '동호숲'],
  hamyang: ['상림숲', '남계서원', '학사루'],
  hapcheon: ['해인사', '황매산'],
  sancheong: ['지리산', '예담촌'],
  hadong: ['화개장터', '녹차밭'],
  miryang: ['영남루', '위양지'],
  goseong: ['상족암', '해안길'],
  namhae: ['다랭이마을', '독일마을'],
  gochang: ['고창읍성', '고인돌', '선운사'],
  yeonggwang: ['백수해안', '불갑사'],
  yeongam: ['월출산', '구림마을'],
  jangheung: ['편백숲', '정남진'],
  gangjin: ['다산초당', '가우도'],
  haenam: ['땅끝마을', '대흥사'],
  goheung: ['나로우주', '쑥섬'],
  wando: ['청산도', '다도해'],
};

const provinceScrapbook = {
  충북: { indent: 26, tilt: -3.2 },
  충남: { indent: 0,  tilt: 2.6 },
  전북: { indent: 32, tilt: -2.5 },
  전남: { indent: 4,  tilt: 2.9 },
  강원: { indent: 18, tilt: 3.1 },
  경북: { indent: 28, tilt: -3.4 },
  경남: { indent: 4,  tilt: 2.3 },
};

const regionScrapbook = {
  jecheon:     { tilt: -4.1, lead: 14, trail: 4,  drop: 0  },
  taean:       { tilt: 3.6,  lead: 0,  trail: 8,  drop: 6  },
  seocheon:    { tilt: -3.2, lead: 18, trail: 0,  drop: 0  },
  gochang:     { tilt: -3.9, lead: 8,  trail: 6,  drop: 4  },
  yeonggwang:  { tilt: 3.8,  lead: 0,  trail: 6,  drop: 8  },
  yeongam:     { tilt: -3.3, lead: 14, trail: 0,  drop: 0  },
  jangheung:   { tilt: 4.2,  lead: 4,  trail: 8,  drop: 10 },
  gangjin:     { tilt: -4.0, lead: 18, trail: 0,  drop: 0  },
  haenam:      { tilt: 3.1,  lead: 2,  trail: 10, drop: 8  },
  goheung:     { tilt: 3.9,  lead: 14, trail: 0,  drop: 2  },
  wando:       { tilt: -4.3, lead: 8,  trail: 4,  drop: 6  },
  hwacheon:    { tilt: -3.8, lead: 0,  trail: 8,  drop: 0  },
  pyeongchang: { tilt: 4.2,  lead: 14, trail: 0,  drop: 10 },
  hoengseong:  { tilt: 2.9,  lead: 20, trail: 4,  drop: 0  },
  yeongwol:    { tilt: -3.9, lead: 4,  trail: 8,  drop: 8  },
  andong:      { tilt: 3.7,  lead: 0,  trail: 6,  drop: 0  },
  yeongcheon:  { tilt: -3.6, lead: 18, trail: 0,  drop: 10 },
  geochang:    { tilt: 3.9,  lead: 10, trail: 4,  drop: 8  },
  hamyang:     { tilt: -3.8, lead: 4,  trail: 8,  drop: 0  },
  hapcheon:    { tilt: 3.3,  lead: 14, trail: 0,  drop: 0  },
  sancheong:   { tilt: -4.1, lead: 0,  trail: 8,  drop: 10 },
  hadong:      { tilt: -3.1, lead: 20, trail: 0,  drop: 0  },
  miryang:     { tilt: 4.3,  lead: 6,  trail: 8,  drop: 8  },
  goseong:     { tilt: 3.5,  lead: 16, trail: 0,  drop: 2  },
  namhae:      { tilt: -4.2, lead: 2,  trail: 6,  drop: 10 },
};

function regionListContent(statuses) {
  const availableCount = regions.filter((item) => statuses[item.id] === 'available').length;
  const filters = chip('전체 ' + regions.length, 'filter', 'all', false) +
    chip('여행 가능 ' + availableCount, 'filter', 'available', false);
  function provinceCard(province) {
    const group = regions.filter((region) => region.province === province);
    const meta = provinceScrapbook[province] || { indent: 0, tilt: 0 };
    const makeRow = (region) => {
      const status = statuses[region.id];
      const title = travelLabels[status];
      const active = selectableStatus(status);
      const pin = regionScrapbook[region.id] || { tilt: 0, lead: 0, trail: 0, drop: 0 };
      const tags = (regionTags[region.id] || []).slice(0, 3);
      const inner = active
        ? `<span class="region-state">${title}</span>
           <span class="region-name">${region.shortName}${region.star ? star : ''}</span>
           ${tags.length ? `<span class="region-tags">${tags.map((tag) => `<span>#${tag}</span>`).join('')}</span>` : ''}`
        : `<span class="region-name">${region.shortName}${region.star ? star : ''}</span>
           ${status === 'unknown' ? '' : `<span class="region-state">${title}</span>`}`;
      return `
      <button type="button" class="region-row ${status}" data-action="region" data-value="${region.id}"
        style="--tilt:${pin.tilt}deg;--lead:${pin.lead}px;--trail:${pin.trail}px;--drop:${pin.drop}px"
        aria-pressed="false" aria-label="${region.province} ${region.name}, ${title}" title="${region.province} ${region.name} · ${title}">
        ${inner}
      </button>`;
    };
    const activeRows = group.filter((region) => selectableStatus(statuses[region.id])).map(makeRow).join('');
    const inactiveRows = group.filter((region) => !selectableStatus(statuses[region.id])).map(makeRow).join('');
    return `<section class="province-group province-card" style="--group-indent:${meta.indent}px;--tape-tilt:${meta.tilt}deg" aria-labelledby="province-${province}">
      <header class="province-head"><h2 id="province-${province}">${province}</h2></header>
      <div class="province-tiles">
        ${activeRows ? `<div class="province-postits">${activeRows}</div>` : ''}
        ${inactiveRows ? `<div class="province-dashed">${inactiveRows}</div>` : ''}
      </div>
    </section>`;
  }
  const banks = [
    ['west', ['충북', '충남', '전북', '전남']],
    ['east', ['강원', '경북', '경남']],
  ].map(([side, provinces]) => {
    const cards = provinces.map(provinceCard).join('');
    return `<div class="region-bank bank-${side}">${cards}</div>`;
  }).join('');

  return `<div class="rail-filter" role="group" aria-label="여행 가능 지역 필터">${filters}
      ${availableCount === 0 ? '<span class="region-empty">오늘 여행 가능한 예시 지역이 없어요.</span>' : ''}
    </div><div class="region-list" tabindex="0" role="region" aria-label="시도별 지역 목록">${banks}</div>`;
}

function renderRegionPane(sourceRect = null) {
  const pane = $('region-pane');
  const now = new Date();
  const date = travelDateFormat.format(now), time = koreaClock.format(now);
  const statuses = Object.fromEntries(regions.map(({ id }) => [id, travelStatus(id, date, time)]));
  const statusKey = Object.values(statuses).join(',');
  if (pane.dataset.statuses !== statusKey) {
    pane.innerHTML = regionListContent(statuses);
    pane.dataset.statuses = statusKey;
  }
  pane.dataset.filter = state.filter;
  for (const button of pane.querySelectorAll('[data-action="filter"]')) {
    button.setAttribute('aria-pressed', String(button.dataset.value === state.filter));
  }
  for (const button of pane.querySelectorAll('.region-row[aria-pressed]')) {
    button.setAttribute('aria-pressed', String(button.dataset.value === state.region));
  }
  $('workspace').classList.toggle('has-region', Boolean(state.region));
  syncRegionList(sourceRect);
}

document.addEventListener('pointerdown', (event) => {
  if ($('basket-confirm').open || $('tab-delete-dialog')?.open) return;
  if ((state.region || compactRegions.matches) && regionListVisible() &&
      !event.target.closest('#region-list-panel')) {
    setRegionList(false);
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || $('basket-confirm').open || $('tab-delete-dialog')?.open) return;
  if (regionListVisible() && (state.region || compactRegions.matches || $('region-list-panel').contains(event.target)) && state.page === 'map' && !$('intro').open) {
    event.preventDefault();
    event.stopPropagation();
    setRegionList(false, true);
  }
}, true);

function project(lon, lat) {
  return [112 + (lon - 125.55) * 94, 32 + (38.7 - lat) * 109];
}

const mapRegionPaths = new Map();
const mapGeometry = $('map-geometry');
const mapViewport = $('map-viewport');
$('skip-map').addEventListener('click', (event) => {
  event.preventDefault();
  mapViewport.focus();
});
const mapScene = $('map-scene');
const minMapZoom = 0.3;
const maxMapZoom = 400;
let placePinZoom = Infinity;
let tallestRegionId;
// Extents of the contiguous mainland and Jeju in this map's projected coordinates.
const mainlandAndJeju = { left: 164.8, right: 491.2, top: 41.4, bottom: 632.1 - 36 };
let mapLayout;
let mapAnimation = 0;
let completeMapAnimation = null;
let pendingZoom = null;
let pendingAnchor = null;
let pendingPhotoId = null;
let highlightedRegion = null;
let openedFromOverviewAt = 0;

const MIN_ISLAND_AREA = 30;
function polygonMetrics(subpath) {
  const nums = subpath.match(/-?\d+(?:\.\d+)?/g);
  if (!nums || nums.length < 6) return { area: 0, cx: 0 };
  let area = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  const count = nums.length >> 1;
  for (let i = 0; i < count; i++) {
    const x1 = +nums[i * 2];
    const y1 = +nums[i * 2 + 1];
    const j = (i + 1) % count;
    const x2 = +nums[j * 2];
    const y2 = +nums[j * 2 + 1];
    area += x1 * y2 - x2 * y1;
    if (x1 < minX) minX = x1;
    if (x1 > maxX) maxX = x1;
  }
  return { area: Math.abs(area) * 0.5, cx: (minX + maxX) * 0.5 };
}

function stripSmallIslands(pathData, code) {
  const parts = pathData.split(/(?=M)/).filter(Boolean);
  if (parts.length <= 1) return pathData;
  const kept = [];
  let largest = parts[0];
  let maxArea = -1;
  for (const part of parts) {
    const { area, cx } = polygonMetrics(part);
    if (area > maxArea) {
      maxArea = area;
      largest = part;
    }
    if (area >= MIN_ISLAND_AREA || (code === '37' && cx > 690)) kept.push(part);
  }
  return (kept.length ? kept : [largest]).join('');
}

const provinceLayer = provincePaths.map(([code, path]) =>
  `<path class="district province" data-province="${code}" d="${stripSmallIslands(path, code)}"/>`).join('');
const targetLayer = targetPaths.map(([id, path]) =>
  `<path class="district target" data-region="${id}" d="${stripSmallIslands(path, id)}"/>`).join('');
mapGeometry.innerHTML = `<defs>
    <filter id="land-shadow" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
      <feDropShadow dx="0" dy="1.5" stdDeviation="1.2" flood-color="#554d55" flood-opacity=".2"/>
    </filter>
    <filter id="target-shadow" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
      <feDropShadow dx="0.3" dy="1.6" stdDeviation="1.3" flood-color="#4d3d52" flood-opacity=".22"/>
    </filter>
    <filter id="raised-shadow" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
      <feGaussianBlur in="SourceAlpha" stdDeviation="2.8" result="soft-blur"/>
      <feOffset in="soft-blur" dx="0.6" dy="3.8" result="soft-offset"/>
      <feFlood flood-color="#3c2a44" flood-opacity="0.28" result="soft-color"/>
      <feComposite in="soft-color" in2="soft-offset" operator="in" result="shadow-soft"/>
      <feGaussianBlur in="SourceAlpha" stdDeviation="0.9" result="near-blur"/>
      <feOffset in="near-blur" dx="0" dy="1.4" result="near-offset"/>
      <feFlood flood-color="#4e3759" flood-opacity="0.24" result="near-color"/>
      <feComposite in="near-color" in2="near-offset" operator="in" result="shadow-near"/>
      <feMerge>
        <feMergeNode in="shadow-soft"/>
        <feMergeNode in="shadow-near"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  </defs>
  <g id="map-provinces" fill-rule="evenodd" filter="url(#land-shadow)">${provinceLayer}</g>
  <g id="map-districts">${targetLayer}</g>
  <g id="district-halos" aria-hidden="true"></g>
  <g id="raised-districts" aria-hidden="true"></g>
  <g class="district-outlines" aria-hidden="true"><path id="hover-outline"/><path id="selection-outline"/></g><g id="map-labels"></g>`;
for (const path of mapGeometry.querySelectorAll('[data-region]')) {
  mapRegionPaths.set(path.dataset.region, path);
}

const districtOutlines = [$('hover-outline'), $('selection-outline')];
const districtHalos = $('district-halos');
const raisedDistricts = $('raised-districts');
const landShadow = $('land-shadow');
const shadowEffect = landShadow.firstElementChild;
const targetShadow = $('target-shadow');
const targetShadowEffect = targetShadow.firstElementChild;
const raisedShadow = $('raised-shadow');
const [raisedSoftBlur, raisedSoftOffset, , , raisedNearBlur, raisedNearOffset] = raisedShadow.children;

// Lift active, selected, and hovered districts slightly in the overview for 3D depth.
function overviewLiftFactor() {
  return state.zoom >= 8 ? 0 : Math.min(1, (8 - state.zoom) / 7);
}

function districtLiftPx(tier) {
  const base = tier === 'hover' ? 3.6 : tier === 'selected' ? 3.2 : 2.6;
  return base * overviewLiftFactor();
}

function renderRaisedDistricts() {
  const raised = [];
  for (const [id] of mapRegionPaths) {
    if (id === state.region || id === highlightedRegion) continue;
    const status = travelStatus(id);
    if (selectableStatus(status)) raised.push([id, status, 'active']);
  }
  if (state.region && state.region !== highlightedRegion && mapRegionPaths.has(state.region)) {
    raised.push([state.region, travelStatus(state.region), 'selected']);
  }
  if (highlightedRegion && mapRegionPaths.has(highlightedRegion)) {
    raised.push([highlightedRegion, travelStatus(highlightedRegion), 'hover']);
  }
  const signature = raised.map(([id, status, tier]) => `${id}:${status}:${tier}`).join(',');
  if (raisedDistricts.dataset.raised !== signature) {
    raisedDistricts.dataset.raised = signature;
    raisedDistricts.innerHTML = raised.map(([id, status, tier]) => {
      const d = mapRegionPaths.get(id).getAttribute('d');
      return `<g class="raised-district ${status} tier-${tier}" data-region-raised="${id}" data-tier="${tier}" filter="url(#raised-shadow)">
        <path class="district-extrude-base" d="${d}"/>
        <path class="district-extrude-mid" d="${d}"/>
        <path class="district-face" d="${d}"/>
        <path class="district-rim" d="${d}"/>
      </g>`;
    }).join('');
  }
  if (mapLayout) syncRaisedDistricts(mapLayout.width / 620);
}

function syncRaisedDistricts(scale) {
  const activeLiftPx = districtLiftPx('active');
  if (activeLiftPx < 0.05) {
    districtHalos.removeAttribute('transform');
  } else {
    districtHalos.setAttribute('transform', `translate(0 ${-activeLiftPx / scale})`);
  }
  for (const group of raisedDistricts.children) {
    const liftPx = districtLiftPx(group.dataset.tier);
    const [base, mid, face, rim] = group.children;
    if (liftPx < 0.05) {
      base.setAttribute('display', 'none');
      mid.setAttribute('display', 'none');
      face.removeAttribute('transform');
      rim.removeAttribute('transform');
    } else {
      const liftUnits = liftPx / scale;
      base.removeAttribute('display');
      mid.removeAttribute('display');
      mid.setAttribute('transform', `translate(0 ${-liftUnits * 0.5})`);
      face.setAttribute('transform', `translate(0 ${-liftUnits})`);
      rim.setAttribute('transform', `translate(0 ${-liftUnits})`);
    }
  }
}

function scaleDistrictOutline(layer) {
  const regionId = layer.dataset.outlineFor;
  const tier = layer.id === 'hover-outline' || regionId === highlightedRegion ? 'hover' : 'selected';
  const liftPx = districtLiftPx(tier);
  if (!regionId || !mapLayout || liftPx < 0.05) {
    layer.removeAttribute('transform');
    return;
  }
  const scale = mapLayout.width / 620;
  const transform = `translate(0 ${-liftPx / scale})`;
  if (layer.getAttribute('transform') !== transform) layer.setAttribute('transform', transform);
}

function setDistrictOutline(layer, regionId) {
  if (layer.dataset.outlineFor === (regionId || '')) return;
  layer.dataset.outlineFor = regionId || '';
  const outline = mapRegionPaths.get(regionId)?.getAttribute('d');
  if (outline) {
    layer.setAttribute('d', outline);
    layer.setAttribute('class', travelStatus(regionId));
  } else {
    layer.removeAttribute('d');
  }
  scaleDistrictOutline(layer);
}

function layoutMap(center, anchor) {
  const locked = state.zoom <= 1;
  mapViewport.classList.toggle('national-view', locked);
  const viewportWidth = mapViewport.clientWidth;
  const viewportHeight = mapViewport.clientHeight;
  if (!viewportWidth || !viewportHeight) return;
  const viewport = mapViewport.getBoundingClientRect();
  const regionFrame = state.region && !locked ? regionalFrame(state.region) : null;
  const usable = regionFrame || visibleMapBounds();
  const centerX = (regionFrame?.centerX ?? (usable.left + usable.right) / 2) - viewport.left;
  const centerY = (usable.top + usable.bottom) / 2 - viewport.top;
  const fittedWidth = fittedMapWidth();
  const previous = mapLayout;
  if (!center && previous) {
    const oldX = anchor?.[0] ?? previous.centerX;
    const oldY = anchor?.[1] ?? previous.centerY;
    center = [
      (mapViewport.scrollLeft + oldX - previous.left) / previous.width,
      (mapViewport.scrollTop + oldY - previous.top) / previous.height,
    ];
  }
  center ??= overviewCenter();
  const width = fittedWidth * state.zoom;
  const height = width * 640 / 620;
  const targetX = anchor?.[0] ?? centerX;
  const targetY = anchor?.[1] ?? centerY;
  const left = locked ? targetX - width * center[0] : viewportWidth;
  const top = locked ? targetY - height * center[1] : viewportHeight;
  mapLayout = { width, height, left, top, centerX, centerY };
  // Only this empty spacer grows with zoom. SVG painting stays viewport-sized.
  $('map-surface').style.width = (locked ? viewportWidth : width + left * 2) + 'px';
  $('map-surface').style.height = (locked ? viewportHeight : height + top * 2) + 'px';
  mapScene.style.width = viewportWidth + 'px';
  mapScene.style.height = viewportHeight + 'px';
  mapViewport.scrollLeft = locked ? 0 : left + width * center[0] - targetX;
  mapViewport.scrollTop = locked ? 0 : top + height * center[1] - targetY;
  syncMapProjection();
  positionMapControls(regionFrame);
  if (!state.region && locked && !mapAnimation) positionRegionLabels(usable, []);
}

function fittedMapWidth() {
  const frame = visibleMapBounds({ baseline: true });
  return Math.max(1, 620 * Math.min((frame.right - frame.left - 4) / (mainlandAndJeju.right - mainlandAndJeju.left),
    (frame.bottom - frame.top - 4) / (mainlandAndJeju.bottom - mainlandAndJeju.top)));
}

function syncMapProjection() {
  if (!mapLayout) return;
  for (const layer of districtOutlines) scaleDistrictOutline(layer);
  const scale = mapLayout.width / 620;
  const x = mapViewport.scrollLeft - mapLayout.left;
  const y = mapViewport.scrollTop - mapLayout.top;
  mapScene.style.setProperty('--pixel-scale', scale + 'px');
  mapScene.style.setProperty('--origin-x', -x + 'px');
  mapScene.style.setProperty('--origin-y', -y + 'px');
  mapGeometry.setAttribute('viewBox', `${x / scale} ${y / scale} ${mapViewport.clientWidth / scale} ${mapViewport.clientHeight / scale}`);
  // Clip the shadow surface to the viewport and keep its relief a few screen pixels at every scale.
  landShadow.setAttribute('x', (x - 6) / scale);
  landShadow.setAttribute('y', (y - 6) / scale);
  landShadow.setAttribute('width', (mapViewport.clientWidth + 12) / scale);
  landShadow.setAttribute('height', (mapViewport.clientHeight + 12) / scale);
  shadowEffect.setAttribute('dy', 1.5 / scale);
  shadowEffect.setAttribute('stdDeviation', 1.2 / scale);
  targetShadow.setAttribute('x', (x - 12) / scale);
  targetShadow.setAttribute('y', (y - 12) / scale);
  targetShadow.setAttribute('width', (mapViewport.clientWidth + 24) / scale);
  targetShadow.setAttribute('height', (mapViewport.clientHeight + 24) / scale);
  targetShadowEffect.setAttribute('dx', 0.3 / scale);
  targetShadowEffect.setAttribute('dy', 1.6 / scale);
  targetShadowEffect.setAttribute('stdDeviation', 1.3 / scale);
  raisedShadow.setAttribute('x', (x - 24) / scale);
  raisedShadow.setAttribute('y', (y - 24) / scale);
  raisedShadow.setAttribute('width', (mapViewport.clientWidth + 48) / scale);
  raisedShadow.setAttribute('height', (mapViewport.clientHeight + 48) / scale);
  raisedSoftBlur.setAttribute('stdDeviation', 2.8 / scale);
  raisedSoftOffset.setAttribute('dx', 0.6 / scale);
  raisedSoftOffset.setAttribute('dy', 3.8 / scale);
  raisedNearBlur.setAttribute('stdDeviation', 0.9 / scale);
  raisedNearOffset.setAttribute('dy', 1.4 / scale);
  syncRaisedDistricts(scale);
  // Leader offsets belong to the labels on screen, not to the terrain.
  // Ease them down to zero by 200%, where every label sits on its coordinate.
  const labelScale = Math.min(scale, 1) * Math.max(0, 2 - state.zoom);
  mapLayout.labelScale = labelScale;
  mapScene.style.setProperty('--label-scale', labelScale + 'px');
  for (const line of mapGeometry.querySelectorAll('[data-leader]')) {
    const region = regionById.get(line.dataset.leader);
    const [x1, y1] = project(region.lon, region.lat);
    line.setAttribute('x2', x1 + region.offsetX * labelScale / scale);
    line.setAttribute('y2', y1 + region.offsetY * labelScale / scale);
    line.nextElementSibling.setAttribute('r', 1.7 / scale);
  }
  mapScene.classList.toggle('direct-labels', state.zoom >= 2);
}

function overviewCenter() {
  return [(mainlandAndJeju.left + mainlandAndJeju.right) / 2 / 620,
    (mainlandAndJeju.top + mainlandAndJeju.bottom) / 2 / 640];
}

function updateZoomControls() {
  $('map-zoom').value = numberFormat.format(Math.round(state.zoom * 100)) + '%';
  $('map-stage').querySelector('[data-action="zoom-in"]').disabled = state.zoom >= maxMapZoom;
  $('map-stage').querySelector('[data-action="zoom-out"]').disabled = state.zoom <= minMapZoom;
}

function cancelMapAnimation() {
  if (mapAnimation) cancelAnimationFrame(mapAnimation);
  mapAnimation = 0;
  completeMapAnimation = null;
  pendingZoom = null;
  pendingAnchor = null;
  pendingPhotoId = null;
}

function animateMap(previous, center, zoom, fittedWidth, anchor, onArrival) {
  function draw(value, focus, zoomAnchor) {
    const overviewChanged = (state.zoom <= 1) !== (value <= 1);
    const placesChanged = state.region && placePinsVisible() !== placePinsVisible(value);
    state.zoom = value;
    if (overviewChanged) renderMap();
    else if (placesChanged) renderMapMarkers();
    layoutMap(focus, zoomAnchor);
    updateZoomControls();
    positionBalloon();
  }
  const finish = () => {
    const target = pendingZoom ?? zoom;
    cancelMapAnimation();
    draw(target, center, anchor);
    onArrival?.();
  };
  if (!previous || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    finish();
    return;
  }
  let startZoom = Math.min(maxMapZoom, Math.max(minMapZoom, previous.width / fittedWidth));
  let startTime = performance.now();
  let targetZoom = zoom;
  // Accelerate through the first 90%, using just the final tenth to come to rest.
  const ease = (t) => t < 0.9 ? t * t / 0.9 : 1 - (1 - t) ** 2 / 0.1;
  function frame(now) {
    let t = Math.min(1, (now - startTime) / 510);
    const target = pendingZoom ?? zoom;
    if (target !== targetZoom) {
      const current = startZoom * (targetZoom / startZoom) ** ease(t);
      // Rebase from this frame, keeping momentum and time to reach a new goal.
      t = Math.min(t, 0.55);
      const p = ease(t);
      startZoom = Math.exp((Math.log(current) - p * Math.log(target)) / (1 - p));
      startTime = now - t * 510;
      targetZoom = target;
    }
    if (t >= 1) { finish(); return; }
    const progress = ease(t);
    const focus = previous.center.map((value, index) => value + (center[index] - value) * progress);
    draw(startZoom * (targetZoom / startZoom) ** progress, focus, anchor);
    mapAnimation = requestAnimationFrame(frame);
  }
  completeMapAnimation = finish;
  mapAnimation = requestAnimationFrame(frame);
}

function currentMapCamera(anchor) {
  if (!mapLayout) return null;
  const x = anchor?.[0] ?? mapLayout.centerX;
  const y = anchor?.[1] ?? mapLayout.centerY;
  return { width: mapLayout.width, center: [
    (mapViewport.scrollLeft + x - mapLayout.left) / mapLayout.width,
    (mapViewport.scrollTop + y - mapLayout.top) / mapLayout.height,
  ] };
}

function zoomMap(factor, anchor) {
  const zoom = Math.min(maxMapZoom, Math.max(minMapZoom, (pendingZoom ?? state.zoom) * factor));
  if (zoom === pendingZoom || (!mapAnimation && state.zoom === zoom)) return;
  const sameAnchor = anchor && pendingAnchor ? Math.hypot(anchor[0] - pendingAnchor[0], anchor[1] - pendingAnchor[1]) < 2
    : !anchor && !pendingAnchor;
  if (pendingZoom !== null && mapAnimation && sameAnchor && (zoom <= 1) === (pendingZoom <= 1)) {
    // A stream of wheel ticks should keep moving instead of restarting the ease-in.
    pendingZoom = zoom;
    return;
  }
  cancelMapAnimation();
  // Nationwide zoom steps use the current center, including any manual pan.
  if (zoom <= 1) anchor = null;
  const previous = currentMapCamera(anchor);
  const width = fittedMapWidth();
  const center = previous?.center ?? overviewCenter();
  pendingZoom = zoom;
  pendingAnchor = anchor;
  animateMap(previous, center, zoom, width, anchor);
}

function mapPosition(x, y) {
  return `--map-x:${x};--map-y:${y};left:calc(var(--origin-x) + var(--map-x) * var(--pixel-scale));top:calc(var(--origin-y) + var(--map-y) * var(--pixel-scale))`;
}

function placeBalloon(place, x, y) {
  const added = state.basket.has(place.id);
  const region = regionById.get(place.region);
  const location = [region.name, place.locality].filter(Boolean).join(' ');
  const name = attr(place.name);
  const cartAction = added ? '<path d="m14 5 2 2 4-4"/>' : '<path d="M17 2v6m-3-3h6"/>';
  return `<article class="place-balloon ${place.category}" style="${mapPosition(x, y)}" draggable="true"
      data-drag-place="${place.id}" aria-label="${name} 사진과 위치">
    <div class="balloon-bubble">
      <div class="balloon-face">
        <img src="assets/places/${place.photo || place.id}.jpg" alt="${name} 예시 사진" draggable="false">
        <div class="balloon-caption"><strong>${name}</strong><span class="balloon-address">예시<span class="balloon-location-word"> 위치</span> · ${attr(location)}</span></div>
      </div>
      <button type="button" class="balloon-close" data-action="close-balloon" aria-label="사진 닫기">×</button>
      <button type="button" class="place-add balloon-add" data-action="add" data-value="${place.id}" ${added ? 'disabled' : ''} aria-label="${name} ${added ? '일정에 담김' : '일정에 담기'}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 4h3l2.2 10.7a2 2 0 0 0 2 1.6h8a2 2 0 0 0 1.9-1.4l1.8-5.6M6 8h5"/><circle cx="9.4" cy="20" r="1.25"/><circle cx="17.1" cy="20" r="1.25"/>${cartAction}</svg>
        <span>${added ? '담음' : '담기'}</span>
      </button>
    </div>
  </article>`;
}

function renderMap() {
  const region = regionById.get(state.region);
  const matching = visibleRegions();

  const header = $('map-header');
  header.classList.toggle('is-region-view', Boolean(region));
  header.innerHTML = region
    ? `<h1 id="map-title">${region.name}</h1>`
    : `<div><h1 id="map-title">반값여행 지역 지도</h1><p>예시 일정 · ${travelDateFormat.format(new Date()).replaceAll('-', '.')} 기준</p></div>`;

  highlightRegion(null);
  const activeBorders = [];
  for (const [id, path] of mapRegionPaths) {
    const status = travelStatus(id);
    path.setAttribute('class', `district target ${status}${id === state.region ? ' selected' : ''}`);
    if (selectableStatus(status)) activeBorders.push([id, status]);
  }
  renderDistrictHalos(activeBorders);
  setDistrictOutline($('selection-outline'), state.region);
  renderRaisedDistricts();

  updatePlacePinZoom();
  renderMapMarkers(region, matching);
}

function renderDistrictHalos(borders) {
  const layer = $('district-halos');
  const signature = borders.map(([id, status]) => id + ':' + status).join(',');
  if (layer.dataset.borders === signature) return;
  layer.dataset.borders = signature;
  // All three strokes stay the same screen width, including at 40,000% zoom.
  const shapes = borders.map(([id]) =>
    `<path id="rim-${id}" d="${mapRegionPaths.get(id).getAttribute('d')}" vector-effect="non-scaling-stroke"/>`).join('');
  const strokes = ['aura', 'glow', 'edge'].map((weight) =>
    borders.map(([id, status]) => `<use class="${weight} ${status}" href="#rim-${id}"/>`).join('')).join('');
  layer.innerHTML = `<defs>${shapes}</defs>${strokes}`;
}

function renderMapMarkers(region = regionById.get(state.region), matching = visibleRegions()) {
  const lines = [];
  const labels = [];
  if (region) {
    const showPlaces = placePinsVisible();
    if (!showPlaces) {
      if (document.activeElement?.closest('.place-balloon, .map-marker.place')) mapViewport.focus({ preventScroll: true });
      closeBalloon(false);
    }
    const [centerX, centerY] = project(region.lon, region.lat);
    labels.push(`<span class="area-label" style="${mapPosition(centerX, centerY)}" aria-hidden="true">${region.shortName}</span>`);
    for (const place of showPlaces ? visiblePlaces() : []) {
      const x = centerX + place.x;
      const y = centerY + place.y;
      const preview = place.featured ? `<span class="place-preview" data-drag-place="${place.id}" draggable="true" hidden aria-hidden="true">
        <img src="assets/places/${place.photo || place.id}.jpg" alt="" draggable="false"><span>${attr(place.name)}</span></span>` : '';
      labels.push(`<button type="button" class="map-marker place ${place.category} ${state.place === place.id ? 'active' : ''}"
        data-action="place" data-value="${place.id}" aria-expanded="${state.place === place.id}" aria-label="${categories[place.category].name} ${place.name} 사진 보기"
        style="${mapPosition(x, y)}">${categoryIcon(place.category)}<span class="pin-name" aria-hidden="true">${place.name}</span>${preview}</button>`);
      if (state.place === place.id) labels.push(placeBalloon(place, x, y));
    }
  }
  if (!region || state.zoom <= 1) {
    for (const item of matching) {
      const [x, y] = project(item.lon, item.lat);
      const status = travelStatus(item.id);
      if (region && (item.id === region.id || !selectableStatus(status))) continue;
      const offsetX = status === 'unknown' ? 0 : item.offsetX;
      const offsetY = status === 'unknown' ? 0 : item.offsetY;
      if (status !== 'unknown') lines.push(`<line class="map-leader" data-leader="${item.id}" x1="${x}" y1="${y}" x2="${x}" y2="${y}"/><circle class="map-anchor" cx="${x}" cy="${y}" r="0"/>`);
      labels.push(`<button type="button" class="map-marker region-marker ${status}" data-action="region" data-value="${item.id}"
        aria-label="${item.name} ${travelLabels[status]}" style="${mapPosition(x, y)};--offset-x:${offsetX};--offset-y:${offsetY}">
        <span class="status-dot" aria-hidden="true"></span><span class="marker-name">${item.shortName}</span></button>`);
    }
  }
  $('map-labels').innerHTML = lines.join('');
  $('map-markers').innerHTML = labels.join('');
  syncMapProjection();
  updateZoomControls();
  positionBalloon();
  if (!region && state.zoom <= 1 && mapLayout && !mapAnimation) positionRegionLabels(visibleMapBounds(), []);
}

function visibleMapBounds({ baseline = false, national = !state.region || state.zoom <= 1, avoidDrawer = false } = {}) {
  const frame = mapViewport.getBoundingClientRect();
  let left = Math.max(0, frame.left);
  let top = Math.max(0, frame.top);
  let right = Math.min(window.innerWidth, baseline ? frame.right : frame.left + mapViewport.clientWidth);
  let bottom = Math.min(window.innerHeight, baseline ? frame.bottom : frame.top + mapViewport.clientHeight);
  const nationalFrame = (baseline || national) && $('national-map-area').getBoundingClientRect();
  if (nationalFrame?.width && nationalFrame.height) {
    left = Math.max(left, nationalFrame.left);
    right = Math.min(right, nationalFrame.right);
    top = Math.max(top, nationalFrame.top);
    bottom = Math.min(bottom, nationalFrame.bottom);
  }
  if (!baseline && !national && state.region) {
    // The map keeps its framing while the region list temporarily covers the gallery.
    left = Math.max(left, frame.left + parseFloat(getComputedStyle($('region-tourism')).width) + 6);
  }
  const headerEl = $('map-header');
  const header = headerEl.classList.contains('is-region-view')
    ? { left: 0, right: 0, top: 0, bottom: 0 }
    : headerEl.getBoundingClientRect();
  const regional = !baseline && !national;
  const belowHeader = (edge) => regional && header.bottom > top && header.top < bottom && header.right > left && header.left < edge
    ? header.bottom + 6 : top;
  const controlsHeight = regional ? $('map-stage').querySelector('.map-controls').offsetHeight + 14 : 0;
  if (avoidDrawer) {
    // The dock's anchor is stationary throughout the drawer's slide animation.
    const dock = $('cart-dock').getBoundingClientRect();
    const panel = $('trip-panel');
    const drawerLeft = dock.right - panel.offsetWidth;
    const drawerTop = dock.bottom - panel.offsetHeight;
    if (drawerLeft < right && drawerTop < bottom) {
      const roomAbove = Math.max(0, drawerTop - 6 - belowHeader(right) - controlsHeight) * (right - left);
      const roomBeside = Math.max(0, drawerLeft - 6 - left) * Math.max(0, bottom - belowHeader(drawerLeft - 6) - controlsHeight);
      if (roomAbove > roomBeside) {
        bottom = drawerTop - 6;
      } else {
        right = drawerLeft - 6;
      }
    }
  }
  top = belowHeader(right);
  bottom -= controlsHeight;
  return { left, top, right, bottom: Math.max(top, bottom) };
}

// Use the same regional frame with the drawer open or closed. Its button can
// overlay the map without changing the camera or its anchor for subsequent zooms.
function regionalFrame(id) {
  const full = visibleMapBounds({ national: false });
  const room = visibleMapBounds({ national: false, avoidDrawer: true });
  const bounds = mapRegionPaths.get(id).getBBox();
  const width = room.right - room.left;
  const height = room.bottom - room.top;
  const pad = Math.min(22, Math.min(width, height) * .035);
  const scale = Math.min((width - 2 * pad) / bounds.width, (height - 2 * pad) / bounds.height);
  const halfWidth = bounds.width * scale / 2 + pad;
  const middle = (full.left + full.right) / 2;
  const centerX = Math.max(room.left + halfWidth, Math.min(middle, room.right - halfWidth));
  return { ...room, centerX, scale };
}

function positionMapControls(regionFrame) {
  if (state.page !== 'map' || !mapViewport.clientWidth) return;
  const viewport = mapViewport.getBoundingClientRect();
  const controls = $('map-stage').querySelector('.map-controls');
  const room = regionFrame || (state.drawerOpen && visibleMapBounds({ national: false, avoidDrawer: true }));
  if (room) {
    const besideDrawer = room.right < viewport.left + mapViewport.clientWidth - 10;
    const right = room.right - (besideDrawer ? $('cart-toggle').offsetWidth + 8 : 0);
    const half = controls.offsetWidth / 2 + 3;
    const middle = regionFrame?.centerX ?? (room.left + room.right) / 2;
    controls.style.left = (Math.max(room.left + half, Math.min(middle, right - half)) - viewport.left) + 'px';
    controls.style.bottom = (viewport.bottom - room.bottom - controls.offsetHeight) + 'px';
  } else {
    const frame = visibleMapBounds();
    const width = frame.right - frame.left;
    controls.style.left = (frame.left - viewport.left + width / 2 + Math.min(95, width * .22)) + 'px';
    controls.style.bottom = (viewport.bottom - frame.bottom + 7) + 'px';
  }
}

function balloonFrame() {
  const normal = visibleMapBounds({ avoidDrawer: state.drawerOpen });
  if (normal.bottom - normal.top >= 190) return normal;
  // In landscape, the space beside a control may fit the whole bubble even
  // when treating that control as a full-width row leaves very little room.
  const viewport = mapViewport.getBoundingClientRect();
  let rooms = [{ left: Math.max(0, viewport.left), top: Math.max(0, viewport.top),
    right: Math.min(innerWidth, viewport.left + mapViewport.clientWidth),
    bottom: Math.min(innerHeight, viewport.top + mapViewport.clientHeight) }];
  const overlays = [...$('map-stage').querySelectorAll('.map-controls, .compass')];
  if (!$('map-header').classList.contains('is-region-view')) overlays.push(...$('map-header').children);
  if (!$('region-tourism').inert) overlays.push($('region-tourism'));
  const bounds = overlays.map((element) => element.getBoundingClientRect()).filter((rect) => rect.width && rect.height);
  if (state.drawerOpen) {
    const anchor = $('cart-dock').getBoundingClientRect(), panel = $('trip-panel'), toggle = $('cart-toggle');
    const left = anchor.right - panel.offsetWidth;
    bounds.push({ left, top: anchor.bottom - panel.offsetHeight, right: anchor.right, bottom: anchor.bottom });
    bounds.push({ left: left - toggle.offsetWidth - 8, top: anchor.bottom - toggle.offsetHeight, right: left - 8, bottom: anchor.bottom });
  }
  for (const block of bounds) {
    rooms = rooms.flatMap((room) => {
      if (block.right <= room.left || block.left >= room.right || block.bottom <= room.top || block.top >= room.bottom) return [room];
      return [{ ...room, left: block.right + 3 }, { ...room, right: block.left - 3 },
        { ...room, top: block.bottom + 3 }, { ...room, bottom: block.top - 3 }]
        .filter((r) => r.right - r.left >= 95 && r.bottom - r.top >= 80);
    });
  }
  const available = (r) => Math.max(Math.min(r.right - r.left - 12, r.bottom - r.top - 28),
    Math.min(r.right - r.left - 28, r.bottom - r.top - 8));
  return rooms.reduce((best, room) => available(room) > available(best) ? room : best, normal);
}

function sizeBalloon(balloon, frame) {
  const aspect = parseFloat(getComputedStyle(balloon).aspectRatio) || 1.07;
  const width = frame.right - frame.left, height = frame.bottom - frame.top;
  const verticalFit = Math.min(width - 12, (height - 28) * aspect);
  const sideFit = Math.min(width - 28, (height - 8) * aspect);
  const beside = verticalFit < 190 && sideFit > verticalFit;
  balloon.classList.toggle('beside', beside);
  balloon.style.setProperty('--balloon-fit', Math.max(110, beside ? sideFit : verticalFit) + 'px');
}

function positionRegionLabels(frame, occupied) {
  if (!mapLayout) return;
  for (const label of mapScene.querySelectorAll('.region-marker:not(.unknown)')) {
    label.style.translate = '';
    const { left, top, width, height } = label.getBoundingClientRect();
    const candidates = [[left, top], ...occupied.flatMap((r) => [
      [r.left - width - 3, top], [r.right + 3, top],
      [left, r.top - height - 3], [left, r.bottom + 3],
    ])];
    const distance = ([x, y]) => Math.hypot(x - left, y - top);
    const target = candidates.sort((a, b) => distance(a) - distance(b)).find(([x, y]) =>
      x >= frame.left && x + width <= frame.right && y >= frame.top && y + height <= frame.bottom &&
      occupied.every((r) => x + width < r.left || x > r.right || y + height < r.top || y > r.bottom));
    const dx = target ? target[0] - left : 0, dy = target ? target[1] - top : 0;
    label.style.translate = `${dx}px ${dy}px`;
    const line = mapGeometry.querySelector(`[data-leader="${label.dataset.value}"]`);
    const scale = mapLayout.width / 620;
    const region = regionById.get(label.dataset.value);
    line.setAttribute('x2', Number(label.style.getPropertyValue('--map-x')) + (region.offsetX * mapLayout.labelScale + dx) / scale);
    line.setAttribute('y2', Number(label.style.getPropertyValue('--map-y')) + (region.offsetY * mapLayout.labelScale + dy) / scale);
    occupied.push(label.getBoundingClientRect());
  }
}

// Place previews beside their pins without covering another venue or moving the map.
function positionPlacePreviews() {
  const previews = mapScene.querySelectorAll('.place-preview');
  if (!previews.length) return;
  if (state.place || state.landmark) {
    for (const preview of previews) preview.hidden = true;
    return;
  }
  const frame = balloonFrame();
  const bounds = new Map([...mapScene.querySelectorAll('.map-marker.place')].map((pin) => [pin, pin.getBoundingClientRect()]));
  const occupied = [...bounds.values(), mapScene.querySelector('.area-label').getBoundingClientRect()];
  if (!$('focused-region-card').hidden) occupied.push($('focused-region-card').getBoundingClientRect());
  const style = getComputedStyle(previews[0]);
  const size = parseFloat(style.width);
  const gap = parseFloat(style.getPropertyValue('--preview-gap'));
  for (const preview of previews) {
    const pin = bounds.get(preview.parentElement);
    const x = pin.left + pin.width / 2, y = pin.top + pin.height / 2;
    if (x < frame.left || x > frame.right || y < frame.top || y > frame.bottom) {
      preview.hidden = true;
      continue;
    }
    const candidates = [
      ['top', x - size / 2, pin.top - size - gap], ['bottom', x - size / 2, pin.bottom + gap],
      ['right', pin.right + gap, y - size / 2], ['left', pin.left - size - gap, y - size / 2],
    ];
    const slot = candidates.find(([, left, top]) =>
      left >= frame.left && top >= frame.top && left + size <= frame.right && top + size <= frame.bottom &&
      occupied.every((r) => left + size + 2 <= r.left || left >= r.right + 2 || top + size + 2 <= r.top || top >= r.bottom + 2));
    preview.hidden = !slot;
    if (slot) {
      const [side, left, top] = slot;
      preview.dataset.side = side;
      occupied.push({ left, top, right: left + size, bottom: top + size });
    }
  }
}

function positionBalloon() {
  positionPlacePreviews();
  const balloon = mapScene.querySelector('.place-balloon');
  const marker = mapScene.querySelector('.place.active');
  if (!balloon || !marker) return;
  const frame = balloonFrame();
  sizeBalloon(balloon, frame);
  const point = marker.getBoundingClientRect();
  const markerX = point.left + point.width / 2;
  const markerY = point.top + point.height / 2;
  const minX = frame.left + 6 + balloon.offsetWidth / 2;
  const maxX = frame.right - 6 - balloon.offsetWidth / 2;
  const adjustedX = Math.min(Math.max(markerX, minX), maxX);
  balloon.style.setProperty('--balloon-shift', (adjustedX - markerX) + 'px');
  balloon.classList.toggle('below', markerY - frame.top < balloon.offsetHeight + 22);
  let offset = adjustedX - markerX, along = balloon.offsetWidth / 2, across = balloon.offsetHeight / 2;
  if (balloon.classList.contains('beside')) {
    const half = balloon.offsetHeight / 2 + 3;
    const y = Math.max(frame.top + half, Math.min(markerY, frame.bottom - half));
    const onLeft = markerX + 22 + balloon.offsetWidth > frame.right &&
      markerX - frame.left > frame.right - markerX;
    balloon.classList.toggle('to-left', onLeft);
    balloon.style.setProperty('--balloon-rise', (y - markerY) + 'px');
    offset = y - markerY;
    along = balloon.offsetHeight / 2;
    across = balloon.offsetWidth / 2;
  }
  // The join follows the ellipse as the pin approaches a screen edge.
  const side = Math.min(0.68, Math.abs(offset) / along);
  balloon.style.setProperty('--tail-inset', (1 + across * (1 - Math.sqrt(1 - side * side))) + 'px');
  const outsideRoom = markerX < frame.left || markerX > frame.right || markerY < frame.top || markerY > frame.bottom;
  // The pin can sit just beyond its bubble's unobstructed rectangle in landscape.
  const pinVisible = !outsideRoom || mapScene.contains(document.elementFromPoint(markerX, markerY));
  balloon.style.visibility = pinVisible ? '' : 'hidden';
  if (state.zoom <= 1) positionRegionLabels(frame, [point, balloon.getBoundingClientRect()]);
}

function revealPlace() {
  const balloon = mapScene.querySelector('.place-balloon');
  const marker = mapScene.querySelector('.place.active');
  if (!balloon || !marker) return;
  if (state.zoom <= 1) {
    layoutMap();
    positionBalloon();
    return;
  }
  positionBalloon();
  const point = marker.getBoundingClientRect();
  const frame = balloonFrame();
  const x = point.left + point.width / 2;
  const y = point.top + point.height / 2;
  const beside = balloon.classList.contains('beside');
  const center = (point, min, max, extent) => Math.max(min + extent / 2 + 3, Math.min(point, max - extent / 2 - 3));
  const nearestSide = (point, min, max, extent, pin) => {
    const margin = Math.min(pin, Math.max(2, (max - min - extent - 23) / 2));
    const after = Math.max(min + extent + 23, Math.min(point, max - margin));
    const before = Math.min(max - extent - 23, Math.max(point, min + margin));
    return Math.abs(after - point) < Math.abs(before - point) ? after : before;
  };
  const targetX = beside ? nearestSide(x, frame.left, frame.right, balloon.offsetWidth, point.width / 2 + 2)
    : center(x, frame.left, frame.right, balloon.offsetWidth);
  const targetY = beside ? center(y, frame.top, frame.bottom, balloon.offsetHeight)
    : nearestSide(y, frame.top, frame.bottom, balloon.offsetHeight, point.height / 2 + 2);
  mapViewport.scrollLeft += x - targetX;
  mapViewport.scrollTop += y - targetY;
  syncMapProjection();
  positionBalloon();
}

function highlightRegion(id) {
  if (id === highlightedRegion) return;
  mapRegionPaths.get(highlightedRegion)?.classList.remove('highlighted');
  mapScene.querySelector('.region-marker.highlighted')?.classList.remove('highlighted');
  highlightedRegion = id;
  setDistrictOutline($('hover-outline'), id !== state.region ? id : null);
  scaleDistrictOutline($('selection-outline'));
  renderRaisedDistricts();
  if (id) {
    mapRegionPaths.get(id)?.classList.add('highlighted');
    mapScene.querySelector(`.region-marker[data-value="${id}"]`)?.classList.add('highlighted');
  }
}

function regionAt(node) {
  const target = node?.closest?.('[data-action="region"], [data-region]');
  return target?.dataset.region || target?.dataset.value || null;
}

for (const container of [$('region-pane'), mapScene]) {
  for (const [on, off] of [['pointerover', 'pointerout'], ['focusin', 'focusout']]) {
    container.addEventListener(on, (event) => {
      const next = regionAt(event.target);
      if (next !== regionAt(event.relatedTarget)) highlightRegion(next);
    });
    container.addEventListener(off, (event) => {
      const next = regionAt(event.relatedTarget);
      if (next !== regionAt(event.target)) highlightRegion(next);
    });
  }
}

mapGeometry.addEventListener('click', (event) => {
  if (event.detail >= 2) return;
  const path = event.target.closest('[data-region]');
  if (!path || path.dataset.region === state.region) return;
  selectRegion(path.dataset.region, false);
});
mapViewport.addEventListener('dblclick', (event) => {
  if (state.page !== 'map' || suppressPanClick) return;
  if (event.target.closest('.map-marker, .place-balloon, button, a, input, select, details')) return;
  const effectiveZoom = pendingZoom ?? state.zoom;
  if (!state.region && effectiveZoom <= 1.001) return;
  if (state.region && performance.now() - openedFromOverviewAt < 380) return;
  event.preventDefault();
  window.getSelection()?.removeAllRanges();
  if (state.region) {
    deselectRegion(false);
  } else {
    cancelMapAnimation();
    stopPanning();
    const previous = currentMapCamera();
    pendingZoom = 1;
    animateMap(previous, overviewCenter(), 1, fittedMapWidth());
  }
});
function updateAfterPan() {
  syncMapProjection();
  positionBalloon();
  if (!state.region && state.zoom <= 1 && !mapAnimation) positionRegionLabels(visibleMapBounds(), []);
}
mapViewport.addEventListener('scroll', updateAfterPan, { passive: true });
$('map-stage').addEventListener('wheel', (event) => {
  if (!event.ctrlKey) {
    if (state.zoom <= 1) event.preventDefault();
    if (state.zoom > 1 || pendingPhotoId) cancelMapAnimation();
    return;
  }
  event.preventDefault();
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? mapViewport.clientHeight : 1;
  const delta = Math.min(180, Math.max(-180, event.deltaY * unit));
  const frame = mapViewport.getBoundingClientRect();
  zoomMap(Math.exp(-delta * 0.0025), [event.clientX - frame.left, event.clientY - frame.top]);
  positionBalloon();
}, { passive: false });

let panArmed = false;
let panPointer = null;
let suppressPanClick = false;
let pointerOnMap = false;
let keyboardNavigation = true;
function releasePan() {
  const wasActive = panPointer?.active;
  if (panPointer && mapViewport.hasPointerCapture(panPointer.id)) mapViewport.releasePointerCapture(panPointer.id);
  panPointer = null;
  mapViewport.classList.remove('panning');
  if (wasActive) {
    suppressPanClick = true;
    window.setTimeout(() => { suppressPanClick = false; }, 0);
  }
}

function stopPanning() {
  releasePan();
  panArmed = false;
  mapViewport.classList.remove('pan-ready');
}
window.addEventListener('keydown', (event) => {
  if (event.key === 'Tab') keyboardNavigation = true;
  if (state.page !== 'map' || event.code !== 'Space' || !pointerOnMap || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.closest?.('input, textarea, select, [contenteditable="true"]') ||
    (keyboardNavigation && event.target.closest?.('button, a, #region-tourism'))) return;
  event.preventDefault();
  panArmed = true;
  mapViewport.classList.add('pan-ready');
});
window.addEventListener('keyup', (event) => { if (event.code === 'Space') stopPanning(); });
window.addEventListener('pointerdown', () => { keyboardNavigation = false; });
window.addEventListener('blur', () => {
  stopPanning();
  if (peelDrag) {
    peelDrag = null;
    $('focused-region-card').classList.remove('is-peeling');
    $('tourism-body').style.opacity = '';
    animatePeelTo(PEEL_REST, 160);
  }
  if (pendingPhotoId) cancelMapAnimation();
});
window.addEventListener('hashchange', () => {
  stopPanning();
  if (pendingPhotoId) cancelMapAnimation();
  else completeMapAnimation?.();
});
document.addEventListener('pointerdown', () => { if (pendingPhotoId) cancelMapAnimation(); }, true);
document.addEventListener('keydown', (event) => {
  if (pendingPhotoId && event.key === 'Escape') {
    event.preventDefault();
    cancelMapAnimation();
  }
}, true);
mapViewport.addEventListener('pointerdown', (event) => {
  suppressPanClick = false;
  if (!event.isPrimary || event.button !== 0) return;
  if (event.pointerType === 'touch' && state.zoom > 1 && !panArmed) return;
  if (!panArmed && event.target.closest('[data-drag-place], .place-balloon')) return;
  const vpRect = mapViewport.getBoundingClientRect();
  if (event.clientX >= vpRect.left + mapViewport.clientWidth || event.clientY >= vpRect.top + mapViewport.clientHeight) return;
  panPointer = {
    id: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    x: event.clientX,
    y: event.clientY,
    active: panArmed,
  };
  if (panArmed) {
    cancelMapAnimation();
    event.preventDefault();
    event.stopImmediatePropagation();
    mapViewport.setPointerCapture(event.pointerId);
    suppressPanClick = true;
    mapViewport.classList.add('panning');
  }
}, true);
document.addEventListener('click', (event) => {
  if (!suppressPanClick || !event.detail || !event.composedPath().includes(mapViewport)) return;
  suppressPanClick = false;
  event.preventDefault();
  event.stopImmediatePropagation();
}, true);
mapViewport.addEventListener('pointerenter', () => { pointerOnMap = true; });
window.addEventListener('pointermove', (event) => {
  if (!panPointer || panPointer.id !== event.pointerId) return;
  if (event.pointerType === 'mouse' && !(event.buttons & 1)) { releasePan(); return; }
  if (!panPointer.active) {
    if (Math.hypot(event.clientX - panPointer.startX, event.clientY - panPointer.startY) < 5) return;
    panPointer.active = true;
    suppressPanClick = true;
    cancelMapAnimation();
    window.getSelection?.()?.removeAllRanges?.();
    if (!mapViewport.hasPointerCapture(event.pointerId)) mapViewport.setPointerCapture(event.pointerId);
    mapViewport.classList.add('panning');
  }
  const dx = event.clientX - panPointer.x;
  const dy = event.clientY - panPointer.y;
  if (state.zoom <= 1) {
    // The overview has no scrollbars. Move its projected origin with the pointer.
    mapLayout.left += dx;
    mapLayout.top += dy;
    updateAfterPan();
  } else {
    mapViewport.scrollLeft -= dx;
    mapViewport.scrollTop -= dy;
  }
  panPointer.x = event.clientX;
  panPointer.y = event.clientY;
});
mapViewport.addEventListener('pointermove', () => {
  keyboardNavigation = false;
  pointerOnMap = true;
});
for (const type of ['pointerup', 'pointercancel']) {
  window.addEventListener(type, (event) => { if (panPointer?.id === event.pointerId) releasePan(); });
}
mapViewport.addEventListener('lostpointercapture', (event) => {
  if (panPointer?.id === event.pointerId) releasePan();
});
mapViewport.addEventListener('pointerleave', () => { pointerOnMap = false; });
mapViewport.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.place) closeBalloon(true);
});
function refreshMapFrame() {
  if (!mapViewport.clientWidth || !mapViewport.clientHeight) return;
  const hadPlacePins = placePinsVisible();
  updatePlacePinZoom();
  if (state.region && hadPlacePins !== placePinsVisible()) renderMapMarkers();
  if (mapAnimation) return;
  layoutMap();
  revealPlace();
  if (!state.place) positionPlacePreviews();
}
const mapResize = new ResizeObserver(refreshMapFrame);
mapResize.observe(mapViewport);
if ($('national-map-area')) mapResize.observe($('national-map-area'));
// Reposition overlays without changing the visible map or its scroll position.
function refreshDrawerOverlays() {
  if (state.page !== 'map' || !mapViewport.clientWidth) return;
  positionMapControls(state.region && state.zoom > 1 ? regionalFrame(state.region) : null);
  positionBalloon();
}
new ResizeObserver(refreshDrawerOverlays).observe($('trip-panel'));
new MutationObserver(refreshDrawerOverlays).observe($('cart-dock'), { attributes: true, attributeFilter: ['class'] });

function closeBalloon(focusPin) {
  if (!state.place) return;
  const pin = mapScene.querySelector('.place.active');
  cancelPhotoDrag();
  state.place = null;
  mapScene.querySelector('.place-balloon')?.remove();
  pin?.classList.remove('active');
  pin?.setAttribute('aria-expanded', 'false');
  positionPlacePreviews();
  if (focusPin) (pin || mapViewport).focus({ preventScroll: true });
}

function regionCamera(id, fittedWidth) {
  const bounds = mapRegionPaths.get(id).getBBox();
  // A zoomed viewport reserves its scrollbar gutters, even when selection starts at 30%.
  const wasNational = mapViewport.classList.contains('national-view');
  if (wasNational) mapViewport.classList.remove('national-view');
  const { scale } = regionalFrame(id);
  if (wasNational) mapViewport.classList.add('national-view');
  return {
    center: [(bounds.x + bounds.width / 2) / 620, (bounds.y + bounds.height / 2) / 640],
    zoom: Math.max(minMapZoom, Math.min(maxMapZoom, scale * 620 / fittedWidth)),
  };
}

function updatePlacePinZoom() {
  if (!state.region || !mapViewport.clientWidth) return;
  if (!tallestRegionId) {
    let tallestHeight = 0;
    for (const [id, path] of mapRegionPaths) {
      const { height } = path.getBBox();
      if (height > tallestHeight) {
        tallestHeight = height;
        tallestRegionId = id;
      }
    }
  }
  // Share the click-to-fit calculation, including the room available on this screen.
  if (tallestRegionId) placePinZoom = regionCamera(tallestRegionId, fittedMapWidth()).zoom;
}

function placePinsVisible(zoom = state.zoom) {
  // Wheel multiplication can land a fraction of a floating-point step below the fitted zoom.
  return zoom + 1e-9 >= placePinZoom;
}

function setLandmark(photo) {
  state.landmark = photo;
  const marker = $('landmark-location');
  marker.hidden = !photo;
  if (photo) {
    marker.style.cssText = mapPosition(...project(photo.lon, photo.lat));
    marker.querySelector('.landmark-label').textContent = photo.caption;
  }
  for (const button of $('region-tourism-cards').querySelectorAll('[data-action="landmark-location"]')) {
    button.setAttribute('aria-pressed', String(button.dataset.value === photo?.caption));
  }
  positionPlacePreviews();
}

function locateLandmark(caption) {
  const photo = regionPhotos[state.region]?.find((item) => item.caption === caption);
  if (!photo || !Number.isFinite(photo.lat) || !Number.isFinite(photo.lon)) return;
  cancelMapAnimation();
  stopPanning();
  closeBalloon(false);
  setLandmark(photo);
  const [x, y] = project(photo.lon, photo.lat);
  const width = fittedMapWidth();
  const zoom = Math.max(state.zoom, placePinZoom, regionCamera(state.region, width).zoom);
  animateMap(currentMapCamera(), [x / 620, y / 640], zoom, width);
}

function selectPlace(id, fromPin, keyboard) {
  const place = placeById.get(id);
  if (!place || place.region !== state.region) return;
  if (state.landmark) setLandmark(null);
  cancelMapAnimation();
  function showPhoto() {
    if (state.page !== 'map' || state.region !== place.region || !placePinsVisible()) return;
    state.place = id;
    renderMapMarkers();
    document.dispatchEvent(new CustomEvent('localo:place', { detail: { placeId: id } }));
    revealPlace();
    if (fromPin) mapScene.querySelector('.balloon-bubble')?.classList.add('opening');
    if (keyboard) mapScene.querySelector('.balloon-close')?.focus({ preventScroll: true });
  }
  if (placePinsVisible()) {
    showPhoto();
    return;
  }
  // A place requested in the detail list remains reachable at any zoom.
  const region = regionById.get(place.region);
  const [x, y] = project(region.lon, region.lat);
  const width = fittedMapWidth();
  const center = [(x + place.x) / 620, (y + place.y) / 640];
  pendingPhotoId = id;
  if (keyboard) mapViewport.focus({ preventScroll: true });
  animateMap(currentMapCamera(), center, placePinZoom, width, null, showPhoto);
}

// These named sample businesses illustrate the calculation; official eligibility is unverified.
const sampleRefundStatus = {
  'gc-soup': 'eligible', 'gc-coffee': 'eligible', 'gc-stay': 'excluded',
  'gch-soup': 'eligible', 'gch-cafe': 'excluded', 'hy-beef': 'eligible',
};

function tripNights() {
  const time = Date.parse($('end-date').value) - Date.parse($('start-date').value);
  return Number.isFinite(time) ? Math.max(0, Math.round(time / 86400000)) : 0;
}

function itemCost(place, quantity) {
  return place.price * quantity * (place.category === 'stay' ? tripNights() : 1);
}

function visitTimeLabel({ date, start, end }) {
  const day = date ? date.slice(5).replace('-', '.') : '';
  const time = start && end && start !== end ? `${start} – ${end < start ? '다음 날 ' : ''}${end}`
    : start || (end ? `${end}까지` : '');
  return [day, time].filter(Boolean).join(' · ') || '방문 시간 정하기';
}

function basketItem({ place, visit, number, cost, status }, open, index, count) {
  const name = attr(place.name);
  const unit = categories[place.category].unit;
  const label = { eligible: '환급 대상 · 예시', excluded: '환급 제외 · 예시', unknown: '환급 미확인', free: '무료' }[status];
  const priceDetail = `${won(place.price)} × ${place.category === 'stay' ? tripNights() + '박 × ' : ''}${visit.quantity}${unit}`;
  return `<li class="itinerary-stop" data-stop-id="${place.id}" value="${number}">
    <span class="stop-number" aria-hidden="true" ${count > 1 ? 'title="끌어서 순서 바꾸기"' : ''}>${String(number).padStart(2, '0')}</span>
    <details class="stop-editor" data-stop="${place.id}" ${open ? 'open' : ''}>
      <summary>
        <span class="stop-time"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 6v6l4 2"/></svg><span class="visit-time-label">${visitTimeLabel(visit)}</span><span class="stop-chevron" aria-hidden="true"></span></span>
        <span class="stop-title"><strong>${name}</strong><b>${won(cost)}</b></span>
        <span class="stop-meta"><span class="stop-category ${place.category}"><i class="place-dot"></i>${regionById.get(place.region).shortName} · ${categories[place.category].name}</span><span class="refund-status ${status}">${label}</span></span>
      </summary>
      <div class="stop-fields">
        <div class="stop-times">
          ${state.page === 'planner' ? `<label>방문 날짜<input type="date" data-visit-field="date" value="${visit.date || ''}" min="${$('start-date').value}" max="${$('end-date').value}" aria-label="${name} 방문 날짜"></label>` : ''}
          <label>시작 시각<input type="time" data-visit-field="start" value="${visit.start}" aria-label="${name} 방문 시작 시각"></label>
          <label>종료 시각<input type="time" data-visit-field="end" value="${visit.end}" aria-label="${name} 방문 종료 시각"></label>
        </div>
        <div class="stop-quantity"><small>${priceDetail}</small><div class="stepper mini">
          <button type="button" data-action="quantity" data-value="${place.id}" data-delta="-1" aria-label="${name} 수량 줄이기" ${visit.quantity <= 1 ? 'disabled' : ''}>−</button>
          <output>${visit.quantity}${unit}</output>
          <button type="button" data-action="quantity" data-value="${place.id}" data-delta="1" aria-label="${name} 수량 늘리기" ${visit.quantity >= 99 ? 'disabled' : ''}>+</button>
        </div><button type="button" class="delete-item" data-action="remove" data-value="${place.id}" aria-label="${name} 삭제">삭제</button></div>
        ${count > 1 ? `<div class="stop-order-actions" role="group" aria-label="${name} 방문 순서">
          <button type="button" data-move="-1" aria-label="${name} 한 칸 위로" ${index === 0 ? 'disabled' : ''}>↑ 위로</button>
          <button type="button" data-move="1" aria-label="${name} 한 칸 아래로" ${index === count - 1 ? 'disabled' : ''}>↓ 아래로</button>
        </div>` : ''}
      </div>
    </details>
  </li>`;
}

$('trip-items').addEventListener('input', (event) => {
  const field = event.target.dataset.visitField;
  if (!['date', 'start', 'end'].includes(field)) return;
  const editor = event.target.closest('details[data-stop]');
  const visit = state.basket.get(editor.dataset.stop);
  if (!event.target.validity.valid) return;
  visit[field] = event.target.value;
  editor.querySelector('.visit-time-label').textContent = visitTimeLabel(visit);
  myPlans.saveEdits();
});

function renderTrip() {
  const stops = Array.from(state.basket, ([id, visit], index) => {
    const place = placeById.get(id);
    const status = place.price === 0 ? 'free' : sampleRefundStatus[id] || 'unknown';
    return { place, visit, number: index + 1, cost: itemCost(place, visit.quantity), status };
  });
  const regionIds = [...new Set(stops.map(({ place }) => place.region))];
  if (!regionIds.includes(state.basketRegion)) state.basketRegion = 'all';
  const regionFilter = state.page === 'planner' ? state.basketRegion : 'all';
  const shown = stops.filter(({ place }) => regionFilter === 'all' || regionFilter === place.region);
  const total = shown.reduce((sum, { cost }) => sum + cost, 0);
  const eligibleTotal = shown.reduce((sum, { status, cost }) => sum + (status === 'eligible' ? cost : 0), 0);
  const discount = Math.floor(eligibleTotal * sampleRefundRate);
  const share = Math.round((total - discount) / state.people);
  const count = stops.length;

  $('cart-count').hidden = count === 0;
  $('cart-count').textContent = count;
  $('trip-count').textContent = count ? `${regionIds.length}개 지역 · ${count}곳` : '담은 장소 0곳';
  $('cart-toggle').setAttribute('aria-label', `여행 일정표 ${state.drawerOpen ? '닫기' : '열기'}, 담은 장소 ${count}곳`);
  $('people-label').textContent = state.people + '명';
  document.querySelector('[data-action="people"][data-delta="-1"]').disabled = state.people <= 1;
  document.querySelector('[data-action="people"][data-delta="1"]').disabled = state.people >= 99;
  $('support-options').innerHTML = supportTypes.map((type) =>
    `<button type="button" data-action="support" data-value="${type}" aria-pressed="${state.support === type}">${type}</button>`,
  ).join('');

  const tripItems = $('trip-items');
  const openStops = new Set([...tripItems.querySelectorAll('.stop-editor[open]')].map((editor) => editor.dataset.stop));
  const tabs = [['all', '전체'], ...regionIds.map((id) => [id, regionById.get(id).shortName])];
  const regionBanner = stops.length && (state.page === 'map' || regionIds.length === 1)
    ? `<div class="trip-region-banner" aria-label="담은 지역">${regionIds.map((id) => `<span class="trip-region-tag">${attr(regionById.get(id).name)}</span>`).join('')}</div>`
    : '';
  tripItems.innerHTML = stops.length ? `
    ${state.page === 'planner' && regionIds.length > 1 ? `<div class="trip-tabs" aria-label="일정과 경비를 볼 지역">${tabs.map(([key, label]) => chip(label, 'basket-region', key, regionFilter === key)).join('')}</div>` : ''}
    ${regionBanner}
    <ol class="itinerary-list" aria-label="방문 순서로 정리한 여행 일정">${shown.map((stop, i) => basketItem(stop, openStops.has(stop.place.id), i, shown.length)).join('')}</ol>`
    : `<div class="cart-empty">
      <span class="cart-empty-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round">${icons.bag}</svg></span>
      <strong>아직 담은 장소가 없어요</strong>
      ${state.page === 'planner' ? '<a href="#map">지도에서 장소 담기 →</a>' : '<p>지도에서 장소 사진을 여기로 끌어오세요.</p>'}
    </div>`;

  const nights = tripNights();
  const scope = regionFilter === 'all' ? '' : regionById.get(regionFilter).shortName + ' · ';
  $('trip-summary').innerHTML = `<h3>예상 여행 경비</h3><dl>
    <div><dt>여행 기간</dt><dd>${nights ? nights + '박 ' + (nights + 1) + '일' : '당일'} · ${state.people}명</dd></div>
    <div><dt>경비 합계</dt><dd>${won(total)}</dd></div>
    <div><dt>예시 환급 대상 금액</dt><dd>${won(eligibleTotal)}</dd></div>
    <div><dt>예시 환급액 (${state.support} · ${sampleRefundRate * 100}%)</dt><dd class="discount">−${won(discount)}</dd></div>
    <div><dt>예상 부담액 합계</dt><dd>${won(total - discount)}</dd></div></dl>
    <p class="fine-print">요금과 환급 조건은 시안용 예시입니다. 실제 업체별 환급 자격은 미확인입니다.</p>`;
  $('split-count').textContent = `${scope}예시 · ${state.people}명 균등 분할`;
  $('split-estimate').textContent = won(share);
  myPlans.render(regionIds);
}

function renderPage() {
  const name = location.hash.slice(1);
  const page = name === 'route' ? 'planner' : ['calendar', 'planner'].includes(name) ? name : 'map';
  const changedPage = page !== state.page;
  if (changedPage && $('plan-save-dialog').open) $('plan-save-dialog').close();
  if (changedPage && $('basket-confirm').open) $('basket-confirm').close('keep');
  if (changedPage) myPlans.switchPage(state.page, page);
  state.page = page;
  document.title = { map: '지역 지도', planner: '여행 플래너', calendar: '축제 캘린더' }[page] + ' · 로컬로';
  $('workspace').hidden = page !== 'map';
  $('skip-map').hidden = page !== 'map';
  $('secondary').hidden = page !== 'calendar';
  $('planner-page').hidden = page !== 'planner';
  $('secondary').classList.toggle('calendar-page', page === 'calendar');
  const panelParent = page === 'planner' ? $('plan-content') : $('cart-dock');
  if ($('trip-panel').parentNode !== panelParent) panelParent.append($('trip-panel'));
  $('trip-calculator').open = page === 'planner';
  setCartOpen(false);
  if (changedPage && page === 'map') renderMap();
  renderTrip();
  for (const link of document.querySelectorAll('[data-page]')) {
    if (link.dataset.page === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (page === 'calendar') festivalCalendar.mount($('secondary'));
  if (changedPage) {
    window.scrollTo({ top: 0, behavior: 'instant' });
    const main = page === 'map' ? $('workspace') : page === 'planner' ? $('planner-page') : $('secondary');
    const title = main.querySelector('h1');
    if (title && !$('intro')?.open) {
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
    }
  }
}

function deselectRegion(focusCard = false, { peeled = false } = {}) {
  if (!state.region) return;
  const prevId = state.region;
  const focusedCard = $('focused-region-card');
  const fromRect = !peeled && !focusedCard.hidden ? focusedCard.getBoundingClientRect() : null;
  cancelPeelAnimation();
  peelDrag = null;
  peelCompleting = false;
  focusedCard.classList.remove('is-peeling');
  if (!peeled) {
    $('tourism-body').classList.remove('is-peel-hiding');
    $('tourism-body').style.opacity = '';
  }
  cancelMapAnimation();
  stopPanning();
  const previous = currentMapCamera();
  if (state.landmark) setLandmark(null);
  closeBalloon(false);
  state.region = null;
  state.regionListOpen = !compactRegions.matches;
  state.category = 'all';
  state.place = null;
  state.drawerManuallyClosed = false;
  setCartOpen(false);
  renderTrip();
  renderRegionPane();
  renderMap();
  if (peeled) {
    const panel = $('region-tourism');
    panel.hidden = true;
    focusedCard.classList.remove('is-returning');
    focusedCard.hidden = true;
    focusedCard.style.opacity = '';
    focusedCard.style.transform = '';
    $('tourism-body').classList.remove('is-peel-hiding');
    $('tourism-body').style.opacity = '';
    clearFocusedSource();
  } else {
    animateFocusedCardOut(prevId, fromRect);
  }
  const fittedWidth = fittedMapWidth();
  pendingZoom = 1;
  animateMap(previous, overviewCenter(), 1, fittedWidth);
  if (focusCard) {
    const visibleClass = state.filter === 'available' ? '.available' : '';
    const row = $('region-pane').querySelector(`.region-row${visibleClass}[data-value="${prevId}"]`);
    (row || $('region-pane').querySelector('.rail-filter [aria-pressed="true"]') || mapViewport).focus({ preventScroll: true });
  }
}

function selectRegion(regionId, focusHeading, passedRect = null) {
  if (!regionId) {
    deselectRegion(focusHeading);
    return;
  }
  if (!regionById.has(regionId)) return;
  const previousRegion = state.region;
  const repeated = regionId === previousRegion;
  const sourceRect = passedRect || regionCardSourceRect(regionId);
  const currentZoom = pendingZoom ?? state.zoom;
  cancelMapAnimation();
  stopPanning();
  const previous = currentMapCamera();
  if (!repeated) {
    if (!previousRegion) openedFromOverviewAt = performance.now();
    if (state.landmark) setLandmark(null);
    state.region = regionId;
    state.regionListOpen = false;
    state.category = 'all';
    state.place = null;
    state.drawerManuallyClosed = false;
    setCartOpen(true);
    renderTrip();
    renderRegionPane(sourceRect);
    renderMap();
  }
  const fittedWidth = fittedMapWidth();
  const { center, zoom } = regionCamera(regionId, fittedWidth);
  const targetZoom = repeated && currentZoom >= zoom ? Math.min(maxMapZoom, currentZoom * 1.25) : zoom;
  pendingZoom = targetZoom;
  animateMap(previous, center, targetZoom, fittedWidth);
  if (focusHeading) {
    const target = $('peel-handle') || $('region-tourism-scroll');
    (target || mapViewport).focus({ preventScroll: true });
  }
}

function updateBasket() {
  if (state.basket.size === 0) state.drawerManuallyClosed = false;
  myPlans.saveEdits();
  renderTrip();
  if (state.page === 'map' && state.region) {
    renderMap();
  }
}

function setCartOpen(open) {
  state.drawerOpen = open && state.page === 'map';
  $('cart-dock').classList.toggle('is-open', state.drawerOpen);
  $('cart-toggle').setAttribute('aria-expanded', String(state.drawerOpen));
  $('cart-toggle').setAttribute('aria-label', `여행 일정표 ${state.drawerOpen ? '닫기' : '열기'}, 담은 장소 ${state.basket.size}곳`);
  const panelHidden = state.page !== 'planner' && !state.drawerOpen;
  $('trip-panel').inert = panelHidden;
  $('trip-panel').setAttribute('aria-hidden', String(panelHidden));
}

function toggleCart() {
  state.drawerManuallyClosed = state.drawerOpen && state.basket.size > 0;
  setCartOpen(!state.drawerOpen);
}

$('basket-confirm').addEventListener('close', () => {
  if ($('basket-confirm').returnValue === 'clear') {
    state.basket.clear();
    updateBasket();
    $('cart-announcement').textContent = '담은 장소를 모두 삭제했어요.';
  }
  if (state.page === 'map' && !compactRegions.matches) setRegionList(true, true);
});

function addPlace(id) {
  const place = placeById.get(id);
  if (!place || state.basket.has(id)) return;
  state.basket.set(id, { quantity: place.category === 'stay' ? 1 : state.people, start: '', end: '' });
  state.basketRegion = 'all';
  if (!state.drawerManuallyClosed) setCartOpen(true);
  updateBasket();
  $('cart-announcement').textContent = `${place.name} 담기 완료. 총 ${state.basket.size}곳.`;
}

document.addEventListener('localo:place', (event) => {
  if (placeById.has(event.detail?.placeId) && !state.drawerManuallyClosed) setCartOpen(true);
});

document.addEventListener('click', (event) => {
  if (state.drawerOpen && !state.region && !state.basket.size && !$('cart-dock').contains(event.target) &&
      !event.target.closest('dialog, #region-list-panel [data-action="filter"]')) setCartOpen(false);
}, true);

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !state.drawerOpen || !$('cart-dock').contains(event.target)) return;
  toggleCart();
  $('cart-toggle').focus({ preventScroll: true });
});

const cartDock = $('cart-dock');
let photoDrag = null;
let ignoreDragClick = false;

function startPhotoDrag(event) {
  if (photoDrag || panArmed || event.button !== 0 || event.isPrimary === false) return;
  const balloon = event.target.closest('[data-drag-place]');
  const control = event.target.closest('button, a');
  // A preview sits inside its pin button. The full balloon has its own action buttons.
  if (!balloon || (control && balloon.contains(control))) return;
  photoDrag = { balloon, pointerId: event.pointerId, x: event.clientX, y: event.clientY, preview: null };
  // Keep the browser from taking over the pointer when it starts its native drag loop.
  balloon.draggable = false;
  if (!control) event.preventDefault();
}

function overCart(event) {
  return state.page === 'map' && cartDock.contains(document.elementFromPoint(event.clientX, event.clientY));
}

function isDragPointer(event) {
  return photoDrag && (event.pointerId == null || photoDrag.pointerId == null || event.pointerId === photoDrag.pointerId);
}

function movePhotoDrag(event) {
  if (!isDragPointer(event)) return;
  if (event.buttons === 0) { cancelPhotoDrag(); return; }
  if (!photoDrag.preview) {
    if (Math.hypot(event.clientX - photoDrag.x, event.clientY - photoDrag.y) < 6) return;
    const preview = photoDrag.balloon.querySelector('img').cloneNode(false);
    preview.className = 'cart-drag-preview';
    preview.setAttribute('aria-hidden', 'true');
    document.body.append(preview);
    photoDrag.preview = preview;
  }
  photoDrag.preview.style.transform = `translate(${event.clientX + 12}px, ${event.clientY + 12}px)`;
  cartDock.classList.toggle('drop-ready', overCart(event));
}

function cancelPhotoDrag() {
  if (!photoDrag) return;
  photoDrag.balloon.draggable = true;
  photoDrag.preview?.remove();
  cartDock.classList.remove('drop-ready');
  photoDrag = null;
}

function finishPhotoDrag(event) {
  if (!isDragPointer(event)) return;
  const moved = photoDrag.preview || Math.hypot(event.clientX - photoDrag.x, event.clientY - photoDrag.y) >= 6;
  const id = photoDrag.balloon.dataset.dragPlace;
  cancelPhotoDrag();
  if (!moved) return;
  ignoreDragClick = true;
  window.setTimeout(() => { ignoreDragClick = false; }, 0);
  if (overCart(event)) addPlace(id);
}

mapScene.addEventListener('pointerdown', startPhotoDrag);
mapScene.addEventListener('mousedown', startPhotoDrag);
window.addEventListener('pointermove', movePhotoDrag);
window.addEventListener('mousemove', movePhotoDrag);
window.addEventListener('pointerup', finishPhotoDrag);
window.addEventListener('mouseup', finishPhotoDrag);
window.addEventListener('pointercancel', (event) => { if (isDragPointer(event)) cancelPhotoDrag(); });
window.addEventListener('blur', cancelPhotoDrag);
window.addEventListener('hashchange', cancelPhotoDrag);
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') cancelPhotoDrag(); });
document.addEventListener('click', (event) => {
  if (!ignoreDragClick) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}, true);

mapScene.addEventListener('dragstart', (event) => {
  const balloon = event.target.closest('[data-drag-place]');
  if (!balloon) return;
  if (photoDrag) { event.preventDefault(); return; }
  event.dataTransfer.setData('text/plain', balloon.dataset.dragPlace);
  event.dataTransfer.effectAllowed = 'copy';
});
cartDock.addEventListener('dragover', (event) => {
  if (!event.dataTransfer.types.includes('text/plain')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
  cartDock.classList.add('drop-ready');
});
cartDock.addEventListener('dragleave', (event) => {
  if (!cartDock.contains(event.relatedTarget)) cartDock.classList.remove('drop-ready');
});
cartDock.addEventListener('drop', (event) => {
  event.preventDefault();
  cartDock.classList.remove('drop-ready');
  addPlace(event.dataTransfer.getData('text/plain'));
});
document.addEventListener('dragend', () => cartDock.classList.remove('drop-ready'));

document.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button || button.disabled) return;
  const { action, value, delta } = button.dataset;
  const keyboard = event.detail === 0;
  switch (action) {
    case 'filter':
      state.filter = value;
      renderRegionPane();
      renderMap();
      break;
    case 'region': {
      if (value === state.region) {
        deselectRegion(keyboard);
        return;
      }
      const rect = button.closest('#region-list-panel') ? button.getBoundingClientRect() : null;
      selectRegion(value, keyboard, rect);
      return;
    }
    case 'deselect-region':
      deselectRegion(keyboard);
      return;
    case 'zoom-in':
    case 'zoom-out':
      zoomMap(action === 'zoom-in' ? 1.25 : 0.8);
      positionBalloon();
      break;
    case 'category':
      state.category = value;
      state.place = null;
      renderMap();
      break;
    case 'place':
      if (button.classList.contains('tourism-locate') && state.category !== 'all' && state.category !== placeById.get(value)?.category) {
        state.category = 'all';
      }
      selectPlace(value, button.matches('.map-marker.place'), keyboard);
      return;
    case 'photo-category':
      selectPhotoCategory(value);
      return;
    case 'landmark-location':
      locateLandmark(value);
      return;
    case 'close-balloon':
      closeBalloon(keyboard);
      return;
    case 'people':
      state.people += Number(delta);
      myPlans.saveEdits();
      renderTrip();
      break;
    case 'support':
      state.support = value;
      myPlans.saveEdits();
      renderTrip();
      break;
    case 'basket-region':
      state.basketRegion = value;
      renderTrip();
      break;
    case 'toggle-cart':
      toggleCart();
      break;
    case 'add':
      addPlace(value);
      if (keyboard) $('cart-toggle').focus({ preventScroll: true });
      break;
    case 'remove':
      state.basket.delete(value);
      updateBasket();
      $('cart-announcement').textContent = `${placeById.get(value).name} 삭제 완료. 남은 장소 ${state.basket.size}곳.`;
      if (keyboard) {
        const next = $('trip-items').querySelector('.stop-editor summary, a');
        (next || $('cart-toggle')).focus({ preventScroll: true });
      }
      break;
    case 'quantity':
      state.basket.get(value).quantity += Number(delta);
      myPlans.saveEdits();
      renderTrip();
      break;
  }
  if (keyboard && !button.isConnected) {
    [...document.querySelectorAll('button[data-action]')].find((candidate) =>
      candidate.dataset.action === action && candidate.dataset.value === value && candidate.dataset.delta === delta,
    )?.focus({ preventScroll: true });
  }
});

// Let the clicked control finish its own action before dismissing a photo.
// The event path still identifies photo controls replaced when an item is added.
document.addEventListener('click', (event) => {
  if (state.page !== 'map' || (!state.place && !pendingPhotoId) || ignoreDragClick) return;
  const selectingPlace = event.composedPath().some((node) => node.matches?.('.place-balloon, [data-action="place"]'));
  if (!selectingPlace) {
    if (pendingPhotoId) cancelMapAnimation();
    closeBalloon(false);
  }
});

const tripDateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' });
const today = Date.now();
$('start-date').value = tripDateFormat.format(today);
$('end-date').min = $('start-date').value;
$('end-date').value = tripDateFormat.format(today + 86400000);
for (const id of ['start-date', 'end-date']) {
  $(id).addEventListener('change', () => {
    const start = $('start-date');
    const end = $('end-date');
    if (!start.value) start.value = tripDateFormat.format(Date.now());
    if (!end.value) end.value = start.value;
    end.min = start.value;
    if (start.value && end.value && end.value < start.value) end.value = start.value;
    for (const visit of state.basket.values()) {
      if (visit.date && visit.date < start.value) visit.date = start.value;
      if (visit.date && visit.date > end.value) visit.date = end.value;
    }
    myPlans.saveEdits();
    renderTrip();
  });
}

const tourismScroll = $('region-tourism-scroll');
const photoOptions = Object.entries(photoCategories);
$('tourism-filters').innerHTML = photoOptions.map(([value, label]) =>
  `<button type="button" data-action="photo-category" data-value="${value}" aria-controls="region-tourism-cards"><span class="crayon-label">${label}</span></button>`).join('');
$('tourism-select').innerHTML = photoOptions.map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
$('tourism-select').addEventListener('change', (event) => selectPhotoCategory(event.target.value));

function updatePhotoFades() {
  const { scrollTop, scrollHeight, clientHeight } = tourismScroll;
  const edge = Math.min(42, clientHeight * .12);
  const top = Math.max(0, scrollTop);
  const bottom = Math.max(0, scrollHeight - clientHeight - top);
  tourismScroll.style.setProperty('--fade-top', Math.min(edge, top) + 'px');
  tourismScroll.style.setProperty('--fade-bottom', (bottom <= 1 ? 0 : Math.min(edge, bottom)) + 'px');
}
tourismScroll.addEventListener('scroll', updatePhotoFades, { passive: true });
const photoResize = new ResizeObserver(updatePhotoFades);
photoResize.observe(tourismScroll);
photoResize.observe($('region-tourism-cards'));

window.addEventListener('hashchange', renderPage);
myPlans.initialize();
renderRegionPane();
renderMap();
renderPage();
