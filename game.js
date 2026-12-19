const byId = (id) => document.getElementById(id);
const screens = ['start', 'game', 'result', 'share', 'coupon'];
const progress = document.querySelector('.progress');
const confirmShare = byId('confirm-share');
// Timing and scoring follow the supplied catch game.
const fallTimes = [820, 760, 700, 640, 580];
const waitRange = [500, 1800];
const wrongLaneMs = 600;
const headroom = 0.15;
const grades = [
  { end: 0.2, points: 100, label: '번개 손' },
  { end: 0.45, points: 70, label: '빠름' },
  { end: 0.7, points: 40, label: '좋아요' },
  { end: 1, points: 10, label: '아슬아슬' },
];
const miss = { points: 0, label: '놓침' };
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const lanes = fallTimes.map((_, index) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'lane';
  button.setAttribute('aria-label', `${index + 1}번 줄 잡기`);
  button.innerHTML = '<span class="stick" aria-hidden="true"><img alt=""></span><span class="lane-number">' + (index + 1) + '</span>';
  button.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    pressLane(index);
  });
  button.addEventListener('click', (event) => {
    if (event.detail === 0) pressLane(index);
  });
  byId('lanes').append(button);
  const indicator = document.createElement('span');
  indicator.setAttribute('aria-hidden', 'true');
  byId('round-indicators').append(indicator);
  return { button, stick: button.querySelector('.stick'), number: button.querySelector('.lane-number'), indicator };
});
let selectedBread;
let screen = 'start';
let phase = 'idle';
let timer;
let frame;
let order;
let records;
let live;
let stunnedUntil;
let combo;
let score;
let couponCode;
let gameRunId;
let shareCode;
const onWeb = location.protocol === 'https:' || location.protocol === 'http:';
const newId = () => globalThis.crypto?.randomUUID?.();
const visitId = onWeb ? newId() : undefined;
const trackingParams = new URLSearchParams(location.search);
const incomingShare = trackingParams.get('ref');
let visitorId = visitId;

if (visitId) {
  try {
    visitorId = localStorage.getItem('bbang-visitor-id') || visitId;
    localStorage.setItem('bbang-visitor-id', visitorId);
  } catch {
    // If storage is unavailable, this page visit can still be counted.
  }
}

function track(event, details = {}) {
  if (!visitId) return;
  fetch('/api/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify({ event, visitorId, visitId, ...details }),
  }).catch(() => {});
}

track('visit', { referredBy: incomingShare });

if (visitId) {
  fetch('/api/track').then((response) => response.json()).then(({ adUrl }) => {
    if (!adUrl) return;
    const ad = byId('campaign-ad');
    ad.href = adUrl;
    ad.hidden = false;
    ad.addEventListener('click', () => track('ad_click', { gameRunId, adId: 'bakery-campaign' }));
  }).catch(() => {});
}

function show(next) {
  screen = next;
  for (const name of screens) byId(name).hidden = name !== next;
  const step = screens.indexOf(next) + 1;
  progress.setAttribute('aria-valuenow', step);
  Array.from(progress.children).forEach((segment, index) => {
    segment.classList.toggle('active', index < step);
  });
  byId(next).querySelector('h1, h2').focus();
}

function stopRound() {
  clearTimeout(timer);
  cancelAnimationFrame(frame);
  live = null;
  phase = 'idle';
}

function beginRound() {
  if (!selectedBread) return;
  stopRound();
  order = lanes.map((_, index) => index);
  for (let index = order.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    [order[index], order[other]] = [order[other], order[index]];
  }
  records = [];
  score = 0;
  combo = 0;
  stunnedUntil = 0;
  byId('live-score').textContent = '0';
  byId('best-time').textContent = '–';
  byId('round-indicators').setAttribute('aria-label', '0 / 5개 진행');
  for (const { button, stick, indicator } of lanes) {
    delete button.dataset.state;
    delete indicator.dataset.state;
    stick.style.transform = '';
    stick.querySelector('img').src = selectedBread.image;
  }
  show('game');
  paintZones();
  countdown(3);
}

function paintZones() {
  const { stick, number } = lanes[0];
  const start = stick.offsetTop + stick.offsetHeight;
  const distance = Math.max(0, number.offsetTop - 8 - start);
  const zones = byId('score-zones');
  zones.style.top = `${start + distance * headroom}px`;
  zones.style.height = `${distance * (1 - headroom)}px`;
  zones.replaceChildren(...grades.map((grade, index) => {
    const zone = document.createElement('div');
    zone.style.flexGrow = grade.end - (grades[index - 1]?.end ?? 0);
    zone.textContent = `+${grade.points}`;
    return zone;
  }));
  return distance;
}

function countdown(count) {
  phase = 'countdown';
  const banner = byId('game-banner');
  banner.textContent = count || '시작!';
  banner.hidden = false;
  byId('game-status').textContent = count ? `준비 · ${count}` : '시작!';
  timer = setTimeout(() => {
    if (count) return countdown(count - 1);
    banner.hidden = true;
    queueDrop();
  }, count ? 650 : 500);
}

function queueDrop() {
  if (records.length === lanes.length) {
    phase = 'finished';
    timer = setTimeout(showResult, 1000);
    return;
  }
  phase = 'waiting';
  const [min, max] = waitRange;
  timer = setTimeout(dropStick, min + Math.random() * (max - min));
}

function dropStick() {
  const index = order[records.length];
  const distance = paintZones();
  live = { index, distance, started: performance.now(), duration: fallTimes[records.length] };
  phase = 'falling';
  lanes[index].button.dataset.state = 'falling';
  byId('game-status').textContent = `${index + 1}번 줄, 지금!`;
  frame = requestAnimationFrame(tick);
}

function tick(now) {
  const progress = Math.max(0, (now - live.started) / live.duration);
  if (progress >= 1) return finishDrop(null);
  if (!reducedMotion.matches) {
    lanes[live.index].stick.style.transform = `translateY(${progress ** 2 * live.distance}px)`;
  }
  frame = requestAnimationFrame(tick);
}

function pressLane(index) {
  if (phase !== 'waiting' && phase !== 'falling') return;
  const now = performance.now();
  if (now < stunnedUntil) return;
  if (live?.index === index) {
    const elapsed = now - live.started;
    finishDrop(elapsed < live.duration ? elapsed : null);
    return;
  }
  combo = 0;
  stunnedUntil = now + wrongLaneMs;
  byId('game-status').textContent = '헛손질! 0.6초 뒤에 다시 잡을 수 있어.';
}

function seconds(ms) {
  return `${(ms / 1000).toFixed(2)}초`;
}

function finishDrop(elapsed) {
  cancelAnimationFrame(frame);
  const { index, duration, distance } = live;
  live = null;
  const fallen = elapsed === null ? 1 : (elapsed / duration) ** 2;
  const zone = Math.max(0, (fallen - headroom) / (1 - headroom));
  const grade = elapsed === null ? miss : grades.find(({ end }) => zone <= end);
  const { button, stick } = lanes[index];
  button.dataset.state = elapsed === null ? 'missed' : 'caught';
  if (!reducedMotion.matches) stick.style.transform = `translateY(${fallen * distance}px)`;
  lanes[records.length].indicator.dataset.state = button.dataset.state;
  records.push({ grade, elapsed });
  const catches = records.filter((attempt) => attempt.elapsed !== null);
  score += grade.points;
  combo = elapsed === null ? 0 : combo + 1;
  byId('live-score').textContent = score;
  byId('round-indicators').setAttribute('aria-label', `${records.length} / ${lanes.length}개 진행`);
  if (catches.length) byId('best-time').textContent = seconds(Math.min(...catches.map((attempt) => attempt.elapsed)));
  const feedback = elapsed === null ? grade.label : `+${grade.points} ${grade.label} · ${seconds(elapsed)}`;
  byId('game-status').textContent = combo >= 2 ? `${feedback} · ${combo}연속` : feedback;
  queueDrop();
}

function showResult() {
  gameRunId = newId();
  shareCode = undefined;
  byId('record').textContent = score;
  byId('result-bread').src = selectedBread.image;
  byId('result-title').textContent = `${selectedBread.name} 기록`;
  const caught = records.filter((attempt) => attempt.elapsed !== null).length;
  byId('result-summary').textContent = `막대 ${lanes.length}개 중 ${caught}개를 잡았어!`;
  byId('round-results').replaceChildren(...records.map(({ grade, elapsed }) => {
    const row = document.createElement('li');
    row.textContent = elapsed === null ? '놓침' : `${grade.points}점 · ${seconds(elapsed)}`;
    return row;
  }));
  show('result');
  track('game_complete', { gameRunId, bread: selectedBread.id, score, caught });
}

document.querySelectorAll('[name="bread"]').forEach((input) => {
  input.addEventListener('change', () => {
    const card = input.closest('label');
    selectedBread = { id: input.value, name: card.querySelector('b').textContent, image: card.querySelector('img').src };
    byId('start-game').disabled = false;
  });
  if (input.checked) input.dispatchEvent(new Event('change'));
});

for (const id of ['start-game', 'play-again']) byId(id).addEventListener('click', beginRound);
document.querySelectorAll('[data-home]').forEach((button) => button.addEventListener('click', () => {
  stopRound();
  show('start');
}));

document.addEventListener('keydown', (event) => {
  if (screen !== 'game' || event.repeat || !/^[1-5]$/.test(event.key)) return;
  pressLane(Number(event.key) - 1);
});
window.addEventListener('resize', () => {
  if (screen !== 'game') return;
  const distance = paintZones();
  if (live) live.distance = distance;
});

const sharedRecord = /^([a-z-]+):(\d{1,3})$/.exec(new URLSearchParams(location.search).get('r'));
if (sharedRecord) {
  const product = Array.from(document.querySelectorAll('[name="bread"]')).find((input) => input.value === sharedRecord[1]);
  const sharedScore = Number(sharedRecord[2]);
  const possible = fallTimes.reduce((totals) => new Set(
    Array.from(totals).flatMap((total) => [...grades, miss].map(({ points }) => total + points)),
  ), new Set([0]));
  if (product && possible.has(sharedScore)) {
    byId('friend-score').textContent = `친구의 기록 · ${product.closest('label').querySelector('b').textContent} ${sharedScore}점`;
    byId('friend-score').hidden = false;
  }
}

function shareUrl() {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('r', `${selectedBread.id}:${score}`);
  if (!shareCode && visitId) {
    shareCode = newId();
    track('share_link_created', { gameRunId, shareCode });
  }
  if (shareCode) url.searchParams.set('ref', shareCode);
  return url.href;
}

byId('open-share').addEventListener('click', () => {
  byId('share-message').textContent = `나 ${selectedBread.name} 막대 잡기 ${score}점 ㅋㅋ 넌 몇 점?`;
  confirmShare.checked = false;
  byId('issue-coupon').disabled = true;
  byId('native-share').hidden = typeof navigator.share !== 'function';
  byId('manual-copy').hidden = true;
  byId('share-status').textContent = location.protocol === 'file:' ? '친구에게 보낼 링크는 사이트가 배포된 뒤 사용할 수 있어요.' : '';
  show('share');
});

byId('native-share').addEventListener('click', async () => {
  if (location.protocol === 'file:') return;
  try {
    const url = shareUrl();
    const details = { gameRunId, shareCode };
    await navigator.share({ text: byId('share-message').textContent, url });
    track('share_action', { ...details, method: 'native' });
  } catch (error) {
    if (error.name !== 'AbortError') byId('share-status').textContent = '공유 메뉴를 열 수 없어요. 링크 복사를 이용해 주세요.';
  }
});

byId('copy-link').addEventListener('click', async () => {
  if (location.protocol === 'file:') return;
  const url = shareUrl();
  const details = { gameRunId, shareCode };
  try {
    await navigator.clipboard.writeText(url);
    track('share_action', { ...details, method: 'clipboard' });
    byId('share-status').textContent = '게임 링크를 복사했어요!';
  } catch {
    byId('manual-copy').hidden = false;
    const field = byId('share-link');
    field.value = url;
    field.focus();
    field.select();
    byId('share-status').textContent = '선택된 링크를 복사해 주세요.';
  }
});

byId('back-result').addEventListener('click', () => show('result'));
confirmShare.addEventListener('change', () => {
  byId('issue-coupon').disabled = !confirmShare.checked;
});
byId('issue-coupon').addEventListener('click', () => {
  if (!confirmShare.checked) return;
  try {
    couponCode ||= localStorage.getItem('bbang-demo-coupon');
  } catch {
    // Some browser privacy settings block local storage.
  }
  couponCode ||= `DEMO-${Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, '0')}`;
  try {
    localStorage.setItem('bbang-demo-coupon', couponCode);
  } catch {
    // The current page can still display its demo coupon.
  }
  byId('coupon-code').textContent = couponCode;
  show('coupon');
});
