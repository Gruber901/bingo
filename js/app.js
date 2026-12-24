import { LETTERS, FREE, columnOf, winningLines, badSquares } from './game.js';
import { cellCorners, unitToQuad, isConvex } from './geometry.js';
import { callName } from './calls.js';
import { Listener, canListen } from './listener.js';
import { flatten, readCard, warmUp } from './scan.js';

const $ = (id) => document.getElementById(id);
const video = $('video'), stage = $('stage'), view = $('view'), overlay = $('overlay');
const handles = [...document.querySelectorAll('.handle')];
const GLOW_MS = 8000;
const START_QUAD = [{ x: 0.15, y: 0.25 }, { x: 0.85, y: 0.25 }, { x: 0.85, y: 0.75 }, { x: 0.15, y: 0.75 }];

const saved = (() => {
  try { return JSON.parse(localStorage.getItem('bingo')) ?? {}; } catch { return {}; }
})();
const state = {
  screen: 'start',
  card: saved.card ?? null,
  called: saved.called ?? [], // in the order called
  quad: saved.quad ?? structuredClone(START_QUAD), // corners as fractions of the video
  glowing: null,
  asks: [],
  announced: 0, // how many winning lines the player has already been told about
};
function save() {
  const { card, called, quad } = state;
  try { localStorage.setItem('bingo', JSON.stringify({ card, called, quad })); } catch { /* private mode */ }
}

function show(screen) {
  state.screen = document.body.dataset.screen = screen;
  scrollTo(0, 0);
  layout();
}

/* ---------- Camera ---------- */

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('insecure');
  video.srcObject?.getTracks().forEach((t) => t.stop());
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
  });
  video.srcObject = stream;
  await video.play();
  keepAwake();
}

let wakeLock;
async function keepAwake() {
  try {
    if (!wakeLock || wakeLock.released) wakeLock = await navigator.wakeLock?.request('screen');
  } catch { /* the phone's own auto-lock setting applies */ }
}

function cameraProblem(err) {
  if (err.message === 'insecure') return 'The camera only works when this page is opened with an https:// address.';
  if (err.name === 'NotAllowedError') return 'Camera access is blocked. In Safari, tap the page menu beside the address, open Website Settings, set Camera to Allow, then reload.';
  if (err.name === 'NotFoundError') return 'No camera was found on this device.';
  return 'The camera could not start. Close other apps that use it, then try again.';
}

// Safari can pause or end the video when the app is hidden or the microphone starts.
async function reviveCamera() {
  if (!video.srcObject || document.hidden) return;
  keepAwake();
  try {
    if (video.srcObject.getVideoTracks().some((t) => t.readyState === 'ended')) await startCamera();
    else if (video.paused) await video.play();
  } catch { /* tried again on the next tick */ }
}
setInterval(reviveCamera, 3000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  reviveCamera();
  if (state.screen === 'play' && listener.wanted) listener.start();
});

/* ---------- Video layout, corners and highlights ---------- */

const videoSize = () => ({ W: video.videoWidth || 3, H: video.videoHeight || 4 });

// Setup shows the whole picture; play zooms in on the card.
function layout() {
  const sw = stage.clientWidth, sh = stage.clientHeight;
  if (!sw || !sh) return;
  const { W, H } = videoSize();
  let box = { x: 0, y: 0, w: 1, h: 1 };
  if (state.screen === 'play') {
    const xs = state.quad.map((p) => p.x), ys = state.quad.map((p) => p.y);
    const x = Math.min(...xs), y = Math.min(...ys);
    box = { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  const margin = state.screen === 'play' ? 0.92 : 1;
  const scale = Math.min(sw / (box.w * W), sh / (box.h * H)) * margin;
  const w = W * scale, h = H * scale;
  Object.assign(view.style, {
    width: `${w}px`, height: `${h}px`,
    left: `${sw / 2 - (box.x + box.w / 2) * w}px`, top: `${sh / 2 - (box.y + box.h / 2) * h}px`,
  });
  draw();
}
addEventListener('resize', layout);

let shape = 0;
video.addEventListener('resize', () => {
  const { W, H } = videoSize();
  const next = W / H;
  const turned = shape && Math.abs(next - shape) > 0.05;
  shape = next;
  layout();
  if (turned && state.screen === 'play') realign('The picture turned. Drag the dots back to the corners of the number squares.');
});

const path = (points) => {
  const { W, H } = videoSize();
  return `M${points.map((p) => `${p.x * W} ${p.y * H}`).join('L')}Z`;
};

function draw() {
  const { W, H } = videoSize();
  overlay.setAttribute('viewBox', `0 0 ${W} ${H}`);
  overlay.setAttribute('preserveAspectRatio', 'none');
  let svg = '';
  if (state.screen === 'align') {
    const at = unitToQuad(state.quad);
    if (isConvex(state.quad)) {
      let d = '';
      for (let i = 0; i <= 5; i++) {
        for (const [a, b] of [[at(i / 5, 0), at(i / 5, 1)], [at(0, i / 5), at(1, i / 5)]]) {
          d += `M${a.x * W} ${a.y * H}L${b.x * W} ${b.y * H}`;
        }
      }
      svg = `<path class="guide" d="${d}"/>`;
    } else svg = `<path class="guide" d="${path(state.quad)}"/>`;
    handles.forEach((h, i) => {
      h.style.left = `${state.quad[i].x * 100}%`;
      h.style.top = `${state.quad[i].y * 100}%`;
    });
    $('btn-read').disabled = $('btn-aligned').disabled = !isConvex(state.quad);
  } else if (state.screen === 'play' && state.glowing !== null) {
    svg = `<path class="hit" d="${path(cellCorners(state.quad, state.glowing))}"/>`;
  }
  overlay.innerHTML = svg;
}

function moveCorner(i, x, y) {
  state.quad[i] = { x: Math.min(Math.max(x, 0), 1), y: Math.min(Math.max(y, 0), 1) };
  draw();
}

const loupe = $('loupe');
function drawLoupe(i) {
  const { W, H } = videoSize();
  const p = state.quad[i], r = Math.max(W, H) * 0.04;
  const ctx = loupe.getContext('2d');
  ctx.fillStyle = '#083438';
  ctx.fillRect(0, 0, 240, 240);
  ctx.drawImage(video, p.x * W - r, p.y * H - r, r * 2, r * 2, 0, 0, 240, 240);
  ctx.strokeStyle = '#ffe04a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(120, 90); ctx.lineTo(120, 150); ctx.moveTo(90, 120); ctx.lineTo(150, 120);
  ctx.stroke();
  // Stay on the side away from the finger.
  const right = p.x < 0.5;
  loupe.style.left = right ? 'auto' : '10px';
  loupe.style.right = right ? '10px' : 'auto';
}

handles.forEach((h, i) => {
  let grab = null;
  h.addEventListener('pointerdown', (e) => {
    const r = view.getBoundingClientRect();
    grab = { dx: state.quad[i].x - (e.clientX - r.left) / r.width, dy: state.quad[i].y - (e.clientY - r.top) / r.height };
    h.setPointerCapture(e.pointerId);
    loupe.hidden = false;
    drawLoupe(i);
  });
  h.addEventListener('pointermove', (e) => {
    if (!grab) return;
    const r = view.getBoundingClientRect();
    moveCorner(i, (e.clientX - r.left) / r.width + grab.dx, (e.clientY - r.top) / r.height + grab.dy);
    drawLoupe(i);
  });
  const drop = () => { grab = null; loupe.hidden = true; };
  h.addEventListener('pointerup', drop);
  h.addEventListener('pointercancel', drop);
  h.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    moveCorner(i, state.quad[i].x + step[0] * 0.004, state.quad[i].y + step[1] * 0.004);
  });
});

/* ---------- Scan and review ---------- */

const ALIGN_HELP = $('align-help').textContent;
function goAlign() {
  delete document.body.dataset.realign;
  $('align-help').textContent = ALIGN_HELP;
  show('align');
  warmUp().catch(() => {});
}
function realign(message = 'Drag the four dots back to the outer corners of the number squares.') {
  document.body.dataset.realign = '';
  $('align-help').textContent = message;
  show('align');
}

async function scan() {
  const button = $('btn-read');
  button.disabled = true;
  button.textContent = 'Reading';
  try {
    const { W, H } = videoSize();
    const frame = document.createElement('canvas');
    frame.width = W;
    frame.height = H;
    frame.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0, W, H);
    const flat = flatten(frame, state.quad);
    const result = await readCard(flat, (p) => (button.textContent = `Reading ${Math.round(p * 100)}%`));
    $('photo').getContext('2d').drawImage(flat, 0, 0, 800, 800);
    review(result);
  } catch (err) {
    console.error(err);
    $('align-help').textContent = 'The card reader could not load. Check your connection, then tap Read card again.';
  } finally {
    button.disabled = false;
    button.textContent = 'Read card';
  }
}

const heads = () => LETTERS.map((l) => {
  const el = document.createElement('span');
  el.className = `head ${l.toLowerCase()}`;
  el.textContent = l;
  return el;
});
const freeSquare = () => Object.assign(document.createElement('span'), { className: 'free', textContent: 'Free' });

let fields = [];
function review({ card, doubtful }) {
  fields = card.map((n, i) => {
    if (i === FREE) return freeSquare();
    const input = document.createElement('input');
    Object.assign(input, { value: n ?? '', inputMode: 'numeric', maxLength: 2, autocomplete: 'off' });
    input.setAttribute('aria-label', `${LETTERS[i % 5]} column, row ${Math.floor(i / 5) + 1}`);
    input.classList.toggle('doubt', doubtful.has(i));
    input.addEventListener('focus', () => input.select());
    input.addEventListener('input', () => { input.classList.remove('doubt'); checkFields(); });
    return input;
  });
  $('fields').replaceChildren(...heads(), ...fields);
  checkFields();
  show('review');
}
const fieldCard = () => fields.map((f, i) => (i === FREE ? 0 : /^\d+$/.test(f.value.trim()) ? +f.value : null));
function checkFields() {
  const bad = badSquares(fieldCard());
  fields.forEach((f, i) => i !== FREE && f.classList.toggle('bad', bad.has(i)));
  $('btn-play').disabled = bad.size > 0;
  $('review-help').textContent = bad.size
    ? 'Fix the red squares. Each number must fit its column and appear once.'
    : fields.some((f) => f.classList.contains('doubt'))
      ? 'Compare with your card. Yellow squares were hard to read.'
      : 'Compare with your card and tap any number to change it.';
}

/* ---------- Play ---------- */

const listener = new Listener({
  onCall: (n, id) => addCall(n, id),
  onReplace: (n, id) => {
    // Only take back a number this same phrase added.
    if (state.source?.get(n) === id) removeCall(n);
  },
  onAsk: (options, id) => {
    const numbers = options.filter((n) => !state.called.includes(n));
    if (!numbers.length) return;
    state.asks.push({ numbers, id });
    state.asks = state.asks.slice(-3);
    renderAsk();
  },
  onDropAsk: (id) => {
    state.asks = state.asks.filter((a) => a.id !== id);
    renderAsk();
  },
  onHeard: (text) => ($('heard').textContent = `\u200E${text.trim().slice(-60)}`),
  onStatus: (s) => {
    $('listening').dataset.status = s;
    $('listening-text').textContent = { listening: 'Listening', restarting: 'Reconnecting', off: 'Not listening. Tap to start' }[s];
  },
  onBlocked: (reason) => {
    $('heard').textContent = '';
    $('card-help').textContent = reason === 'service-not-allowed'
      ? 'Speech is turned off. In Settings, open General, Keyboard, and turn on Dictation. Then tap Not listening. Until then, tap squares as they are called.'
      : 'The microphone is blocked. Allow Microphone for this page in Safari\'s Website Settings, then tap Not listening. Until then, tap squares as they are called.';
  },
});

function play() {
  state.source = new Map();
  delete document.body.dataset.realign;
  show('play');
  state.announced = winningLines(state.card, state.called).length;
  render();
  startListening();
}
function startListening() {
  if (canListen()) listener.start();
  else $('card-help').textContent = 'This browser can\'t recognise speech. Open the page in Safari, or tap squares as they are called.';
}

let glowTimer;
function glow(n) {
  const i = state.card.indexOf(n);
  clearTimeout(glowTimer);
  state.glowing = i >= 0 ? i : null;
  glowTimer = setTimeout(() => { state.glowing = null; draw(); }, GLOW_MS);
}

function addCall(n, source) {
  if (state.called.includes(n)) return;
  state.called.push(n);
  state.source.set(n, source);
  state.asks = state.asks.filter((a) => !a.numbers.includes(n));
  glow(n);
  update();
}
function removeCall(n) {
  state.called = state.called.filter((c) => c !== n);
  if (state.glowing === state.card.indexOf(n)) state.glowing = null;
  update();
}

function update() {
  save();
  render();
  const lines = winningLines(state.card, state.called);
  if (lines.length > state.announced) {
    $('bingo-line').textContent = lines.at(-1).map((i) => (i === FREE ? 'Free' : state.card[i])).join('  ');
    if (!$('bingo').open) $('bingo').showModal();
  } else if (!lines.length && $('bingo').open) {
    $('bingo').close(); // the winning call was corrected
  }
  state.announced = lines.length;
}

function ballFor(n, el = document.createElement('span')) {
  el.className = `ball ${LETTERS[columnOf(n)].toLowerCase()}`;
  el.textContent = n;
  return el;
}

function render() {
  const last = state.called.at(-1);
  const mine = state.card.includes(last);
  $('now-ball').hidden = !last;
  if (last) ballFor(last, $('now-ball'));
  $('now').classList.toggle('miss', Boolean(last) && !mine);
  $('now-text').textContent = !last ? 'Waiting for the first call' : mine ? `Mark ${callName(last)}` : `${callName(last)} is not on your card`;

  $('card').replaceChildren(...heads(), ...state.card.map((n, i) => {
    if (i === FREE) return freeSquare();
    const b = document.createElement('button');
    const on = state.called.includes(n);
    b.textContent = n;
    b.className = on ? 'called' : '';
    b.classList.toggle('latest', n === last);
    b.setAttribute('aria-pressed', on);
    b.onclick = () => (state.called.includes(n) ? removeCall(n) : addCall(n, 'tap'));
    return b;
  }));
  $('history').replaceChildren(...state.called.toReversed().map((n) => {
    const li = document.createElement('li');
    li.append(ballFor(n));
    return li;
  }));
  $('btn-undo').disabled = !last;
  renderAsk();
  draw();
}

function renderAsk() {
  const ask = state.asks[0];
  $('ask').hidden = !ask;
  if (!ask) return;
  $('ask-text').textContent = ask.numbers.length > 1 ? 'Which number was called?' : `Was ${callName(ask.numbers[0])} called?`;
  const option = (text, act) => {
    const b = document.createElement('button');
    b.textContent = text;
    b.onclick = () => {
      state.asks = state.asks.filter((a) => a !== ask);
      act?.();
      renderAsk();
    };
    return b;
  };
  $('ask-options').replaceChildren(
    ...ask.numbers.map((n) => option(callName(n), () => addCall(n, 'tap'))),
    option(ask.numbers.length > 1 ? 'None of these' : 'No'),
  );
}

function restart() {
  Object.assign(state, { called: [], asks: [], glowing: null, announced: 0 });
  save();
}

/* ---------- Buttons ---------- */

async function openCamera(next) {
  const buttons = [$('btn-camera'), $('btn-resume')];
  buttons.forEach((b) => (b.disabled = true));
  $('start-error').hidden = true;
  try {
    await startCamera();
    next();
  } catch (err) {
    $('start-error').textContent = cameraProblem(err);
    $('start-error').hidden = false;
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}
$('btn-camera').onclick = () => openCamera(goAlign);
// The phone has probably moved since, so line the card up again first.
$('btn-resume').onclick = () => openCamera(() => realign());
$('btn-read').onclick = scan;
$('btn-aligned').onclick = () => { save(); play(); };
$('btn-rescan').onclick = goAlign;
$('btn-play').onclick = () => {
  state.card = fieldCard();
  restart();
  play();
};
$('listening').onclick = () => (listener.wanted ? listener.stop() : startListening());
$('btn-undo').onclick = () => removeCall(state.called.at(-1));
$('btn-realign').onclick = () => realign();
$('btn-new').onclick = () => $('newgame').showModal();
$('btn-cancel').onclick = () => $('newgame').close();
$('btn-same').onclick = () => { $('newgame').close(); restart(); render(); };
$('btn-other').onclick = () => { $('newgame').close(); listener.stop(); goAlign(); };
$('btn-again').onclick = () => { $('bingo').close(); restart(); render(); };
$('btn-keep').onclick = () => $('bingo').close();

$('btn-resume').hidden = !(Array.isArray(state.card) && state.card.length === 25 && !badSquares(state.card).size);
