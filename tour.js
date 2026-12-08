/* 첫 실행 사용법 안내. 이 기기에서 처음 들어왔고 로그인하지 않은 사람에게 한 번만 보여 준다.
   로그인하면 다시 뜨지 않고, 보고 있던 안내도 닫힌다. 발표 전 확인용으로 주소 끝에 ?tour 를 붙이면 강제로 연다. */
(() => {
  const KEY = 'localo-tour-v1';
  const mobile = () => matchMedia('(max-width:1023px)').matches;
  const STEPS = [
    { title: '로컬로에 오신 걸 환영해요', body: '반값여행 지역과 장소를 지도에서 둘러보고, 가고 싶은 곳을 장바구니에 담아 예상 경비를 미리 계산해 볼 수 있어요.' },
    { target: '#maptop', title: '지역 상태 고르기', body: '신청접수중 · 준비중 · 마감 지역을 골라서 볼 수 있어요.' },
    { target: ['#sheet', '#mapwrap'], title: '지역 고르기', body: () => (mobile() ? '지도에서 지역을 누르면 아래에' : '왼쪽 목록이나 지도에서 지역을 누르면') + ' 신청·여행 기간과 장소 목록이 나와요.' },
    { target: ['#cart-fab', '.top-actions [data-tab="trip"]'], title: '장소를 담고 경비 보기', body: '장소의 가방 버튼이나 ‘장바구니에 담기’로 담은 곳은 이 가방에서 모아 봐요. 날짜 · 인원 · 지원 유형을 넣으면 1인당 예상 부담금이 나와요.' },
  ];

  const css = `
  .tour{position:fixed;inset:0;z-index:1000}
  .tour-block{position:absolute;inset:0}
  .tour-hole{position:absolute;border-radius:14px;box-shadow:0 0 0 9999px rgba(29,25,22,.62);transition:all 260ms ease;pointer-events:none}
  .tour-hole.none{left:50%!important;top:45%!important;width:0!important;height:0!important}
  .tour-card{position:absolute;width:min(340px,calc(100vw - 32px));background:#fffdfa;color:#2a2622;border-radius:16px;padding:18px 18px 14px;box-shadow:0 14px 40px rgba(0,0,0,.25);font-family:"IBM Plex Sans KR","Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif;transition:top 260ms ease,left 260ms ease}
  .tour-card h2{margin:0 0 6px;font-size:17px;line-height:1.4;font-weight:700}
  .tour-card p{margin:0 0 14px;font-size:14.5px;line-height:1.6;color:#4a423c}
  .tour-foot{display:flex;align-items:center;gap:8px}
  .tour-dots{display:flex;gap:5px;flex:1}
  .tour-dots i{width:6px;height:6px;border-radius:50%;background:#ece3da}
  .tour-dots i.on{background:#2f5d50}
  .tour-card button{font:inherit;font-size:14px;border-radius:10px;padding:8px 14px;cursor:pointer;min-height:40px}
  .tour-skip{background:none;border:0;color:#6e645c}
  .tour-next{background:#2f5d50;border:1px solid #2f5d50;color:#fff;font-weight:600}`;

  let i = 0, root, hole, card;

  // 화면 크기에 따라 숨는 요소가 있어서, 후보 중 지금 보이는 첫 요소를 가리킨다
  function targetOf(step) {
    for (const sel of [].concat(step.target || [])) {
      const el = document.querySelector(sel);
      const r = el && el.getBoundingClientRect();
      if (r && r.width && r.height) return r;
    }
    return null;
  }

  function place() {
    const step = STEPS[i];
    const r = targetOf(step);
    const vw = innerWidth, vh = innerHeight, pad = 6, gap = 12;
    hole.classList.toggle('none', !r);
    if (r) Object.assign(hole.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
    const cw = card.offsetWidth, ch = card.offsetHeight;
    let left, top;
    if (!r) { left = (vw - cw) / 2; top = (vh - ch) / 2; }
    else {
      left = Math.min(Math.max(16, r.left + r.width / 2 - cw / 2), vw - cw - 16);
      const below = r.bottom + pad + gap, above = r.top - pad - gap - ch;
      if (below + ch <= vh - 16) top = below;
      else if (above >= 16) top = above;
      else { top = Math.max(16, (vh - ch) / 2); left = r.right + gap + cw <= vw - 16 ? r.right + gap : Math.max(16, r.left - gap - cw); }
    }
    card.style.left = left + 'px';
    card.style.top = top + 'px';
  }

  function show() {
    const step = STEPS[i];
    const body = typeof step.body === 'function' ? step.body() : step.body;
    card.innerHTML = `<h2 id="tour-title">${step.title}</h2><p>${body}</p>
      <div class="tour-foot"><div class="tour-dots" aria-label="${STEPS.length}단계 중 ${i + 1}단계">${STEPS.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div>
      ${i < STEPS.length - 1 ? '<button type="button" class="tour-skip" data-tour-skip>건너뛰기</button>' : ''}
      <button type="button" class="tour-next" data-tour-next>${i === 0 ? '시작하기' : i === STEPS.length - 1 ? '시작해 볼게요' : '다음'}</button></div>`;
    place();
    card.querySelector('[data-tour-next]').focus();
  }

  const markSeen = () => { try { localStorage.setItem(KEY, '1'); } catch (e) {} };

  function close() {
    markSeen();
    if (!root) return;
    removeEventListener('resize', place);
    removeEventListener('keydown', onKey);
    root.remove();
    root = null;
  }

  function onKey(e) {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight' && i < STEPS.length - 1) { i++; show(); }
    else if (e.key === 'ArrowLeft' && i > 0) { i--; show(); }
  }

  function open() {
    if (root) return;
    document.querySelector('.page-dim')?.click();
    i = 0;
    root = document.createElement('div');
    root.className = 'tour';
    root.innerHTML = '<div class="tour-block"></div><div class="tour-hole none"></div><div class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-title"></div>';
    document.body.appendChild(root);
    hole = root.querySelector('.tour-hole');
    card = root.querySelector('.tour-card');
    card.addEventListener('click', (e) => {
      if (e.target.closest('[data-tour-skip]')) close();
      else if (e.target.closest('[data-tour-next]')) { if (i === STEPS.length - 1) close(); else { i++; show(); } }
    });
    addEventListener('resize', place);
    addEventListener('keydown', onKey);
    show();
  }

  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  const cloud = window.LocaloCloud;
  // 로그인하면 안내를 끝난 것으로 치고, 떠 있으면 닫는다
  if (cloud) cloud.onAuth((user) => { if (user) close(); });

  let seen = false;
  try { seen = localStorage.getItem(KEY) === '1'; } catch (e) {}
  const forced = new URLSearchParams(location.search).has('tour');
  if (!seen || forced) {
    const start = () => setTimeout(async () => {
      if (!forced && cloud) {
        try { if (await cloud.session()) { markSeen(); return; } } catch (e) {}
      }
      open();
    }, 600);
    if (document.readyState === 'complete') start(); else addEventListener('load', start, { once: true });
  }
})();
