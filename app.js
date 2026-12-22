import { Walk, clockText, fitTrail, hasData, layout, walkReadout } from './walk.js';

const canvas = document.getElementById('field');
const ctx = canvas.getContext('2d');
const el = {
  tag: document.getElementById('tag'),
  label: document.getElementById('r-label'),
  value: document.getElementById('r-value'),
  clock: document.getElementById('clock'),
};

const walk = new Walk();
const steps = [];                       // detected steps {x, y, heading}: nothing else is drawn on the trail
let lastWall = null;
let ended = false;
let axis = 0;                           // seconds on the clock

function feedMotion(row) {
  lastWall = performance.now();
  steps.push(...walk.motion(row));
}

// readings are objects with prototype getters: read them by name
const pick = (o, k) => (o && typeof o[k] === 'number' ? o[k] : null);

function startLive() {
  document.body.dataset.source = 'live';
  let t0 = null;
  const rel = () => {
    const p = performance.now() / 1000;
    if (t0 === null) t0 = p;
    return p - t0;
  };
  window.addEventListener('devicemotion', (e) => {
    const a = e.acceleration, g = e.accelerationIncludingGravity;
    const t = rel();
    feedMotion([t, pick(a, 'x'), pick(a, 'y'), pick(a, 'z'), pick(g, 'x'), pick(g, 'y'), pick(g, 'z')]);
    axis = t;
  });
  window.addEventListener('deviceorientation', (e) => walk.orientation([rel(), e.alpha, e.beta, e.gamma]));
  setInterval(() => { if (t0 !== null) axis = Math.max(axis, performance.now() / 1000 - t0); }, 50);
}

function startReplay(cap) {
  document.body.dataset.source = 'replay';
  el.tag.hidden = false;
  const start = Math.max(0, Number(new URLSearchParams(location.search).get('start')) || 0);
  const rows = [...cap.orientation.map((r) => ['o', r]), ...cap.motion.map((r) => ['m', r])]
    .sort((a, b) => a[1][0] - b[1][0] || (a[0] === 'o' ? -1 : 1));
  const endT = cap.motion[cap.motion.length - 1][0];
  let i = 0;
  const feed = () => {
    const [k, row] = rows[i++];
    if (k === 'o') walk.orientation(row);
    else feedMotion(row);
  };
  while (i < rows.length && rows[i][1][0] < start) feed();
  const wall0 = performance.now();
  axis = start;
  setInterval(() => {
    const clock = start + (performance.now() - wall0) / 1000;
    while (i < rows.length && rows[i][1][0] <= clock) feed();
    if (i >= rows.length) ended = true;
    axis = ended ? Math.max(axis, Math.min(clock, endT)) : clock;
  }, 8);
}

const isCapture = (c) => c && ['motion', 'orientation'].every((k) => Array.isArray(c[k])) && c.motion.length > 0;

// no ?replay: live sensors and no network request at all
async function begin() {
  if (!new URLSearchParams(location.search).has('replay')) return startLive();
  let cap = null;
  try {
    const r = await fetch('./capture.json');
    if (r.ok) cap = await r.json();
  } catch { /* stays null */ }
  if (isCapture(cap)) return startReplay(cap);
  // tagged replay with nothing to replay: the readout says NO MOTION DATA, sensors are not used
  document.body.dataset.source = 'replay';
  el.tag.hidden = false;
}
begin();

// wake lock: taken on load and on return to the front; a refusal is silent
async function keepOn() {
  try { if (navigator.wakeLock) await navigator.wakeLock.request('screen'); } catch { /* silent */ }
}
keepOn();
document.addEventListener('visibilitychange', () => { if (!document.hidden) keepOn(); });

function fit() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(canvas.clientWidth * dpr);
  const h = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function setText(node, text) { if (node.textContent !== text) node.textContent = text; }
function setAttr(name, value) { if (document.body.dataset[name] !== value) document.body.dataset[name] = value; }
function dot(x, y, r) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fill(); }
function ring(x, y, r) { ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.stroke(); }

function frame() {
  const W = canvas.clientWidth;
  const H = canvas.clientHeight;
  fit();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);

  const data = hasData(lastWall, performance.now(), ended);
  const r = walkReadout({ data, steps: steps.length });
  setText(el.label, r.label);
  setText(el.value, r.value);
  setAttr('steps', String(steps.length));
  const last = steps[steps.length - 1];
  setAttr('heading', last ? last.heading.toFixed(1) : '0.0');

  if (data) {
    // trail: the start, then one dot per detected step
    const fitted = fitTrail([{ x: 0, y: 0 }, ...steps], layout(W, H)).points;
    ctx.strokeStyle = 'rgba(255,255,255,.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    fitted.forEach((p, k) => (k ? ctx.lineTo(p.px, p.py) : ctx.moveTo(p.px, p.py)));
    ctx.stroke();
    ring(fitted[0].px, fitted[0].py, 5);
    fitted.slice(1).forEach((p, k, a) => dot(p.px, p.py, k === a.length - 1 ? 4.5 : 2.5));
  }
  setText(el.clock, data ? clockText(axis) : '');
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
