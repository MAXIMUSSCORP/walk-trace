import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Walk, fitTrail, stepsText, walkReadout, layout, insetFor, hasData, clockText } from './walk.js';

const DT = 1 / 60;
const G = 9.8;

// motion row: linear a, then a with gravity added
const mrow = (t, a = [0, 0, 0], g = [0, 0, G]) => [t, ...a, a[0] + g[0], a[1] + g[1], a[2] + g[2]];

// feed motion and orientation rows in time order (orientation first on a tie); events carry the row time they came out at
function run(motion, orientation = [], walk = new Walk()) {
  const all = [...orientation.map((r) => ['o', r]), ...motion.map((r) => ['m', r])].sort((x, y) => x[1][0] - y[1][0] || (x[0] === 'o' ? -1 : 1));
  const ev = [];
  for (const [k, row] of all) for (const e of k === 'o' ? walk.orientation(row) : walk.motion(row)) ev.push({ ...e, at: row[0] });
  return ev;
}

const ticks = (secs) => Array.from({ length: Math.round(secs / DT) }, (_, i) => i * DT);
const steps = (ev) => ev.filter((e) => e.type === 'step');

// bounce: vertical linear acceleration 1.5 m/s2 at 2 Hz for `secs`, then `tail` s of quiet so the last candidate can finish
// Edge handling: a candidate counts when it falls back under half STEP_MIN, so a bounce needs a quiet tail to count its last step.
function bounce(secs, tail = 2, t0 = 0) {
  return ticks(secs + tail).map((t) => mrow(t0 + t, [0, 0, t < secs ? 1.5 * Math.sin(2 * Math.PI * 2 * t) : 0]));
}

test('a clean 2 Hz bounce of 1.5 m/s2 for 10 steps gives 10 steps, each one unit on', () => {
  const ev = steps(run(bounce(5)));
  assert.equal(ev.length, 10);
  assert.deepEqual([ev[0].n, ev[9].n], [1, 10]);
  assert.deepEqual([ev[0].x, ev[0].y, ev[0].heading], [0, 1, 0]);
});

test('one isolated bump gives no step', () => {
  const rows = ticks(6).map((t) => mrow(t, [0, 0, t >= 2 && t < 2.25 ? 1.5 * Math.sin(2 * Math.PI * 2 * (t - 2)) : 0]));
  assert.equal(steps(run(rows)).length, 0);
});

test('a bounce while the phone tilts 60 degrees gives no step', () => {
  const rows = ticks(6).map((t) => {
    const ang = (Math.min(Math.max(t - 1, 0), 0.5) / 0.5) * (Math.PI / 3);        // 60 degrees over 0.5 s from 1.0 s
    const v = t >= 1 && t < 2 ? 1.5 * Math.sin(2 * Math.PI * 2 * (t - 1)) : 0;
    return mrow(t, [0, 0, v], [0, G * Math.sin(ang), G * Math.cos(ang)]);
  });
  assert.equal(steps(run(rows)).length, 0);
});

test('alpha stepping by +90 turns the trail left', () => {
  const rows = bounce(6, 2);
  const ori = ticks(8).map((t) => [t, t < 3.0 ? 10 : 100, 0, 0]);
  const ev = steps(run(rows, ori));
  assert.ok(ev.length >= 10);
  const first = ev[0];
  const last = ev[ev.length - 1];
  assert.equal(first.heading, 0);
  assert.ok(Math.abs(last.heading + 90) < 1e-6, `heading ${last.heading}`);
  assert.ok(last.x < -2, `x ${last.x}`);                         // left of where the first leg went
  assert.ok(last.y > 3);
});

test('heading wraps through 360: alpha 350 to 10 is a 20 degree left turn, reads -20', () => {
  const ori = ticks(8).map((t) => [t, t < 3.0 ? 350 : 10, 0, 0]);
  const ev = steps(run(bounce(6, 2), ori));
  assert.ok(Math.abs(ev[ev.length - 1].heading + 20) < 1e-6);
});

test('rows with nulls do not throw and give no step', () => {
  const w = new Walk();
  assert.deepEqual(w.motion([0, null, null, null, null, null, null]), []);
  assert.deepEqual(w.orientation([0, null, null, null]), []);
});

test('fitTrail keeps every point, and the start, inside the box with the 10% margin and at most 28 px a step', () => {
  const pts = [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: -3, y: 4 }, { x: -8, y: 6 }];
  const box = { left: 20, top: 100, side: 300 };
  const out = fitTrail(pts, box);
  for (const p of out.points) {
    assert.ok(p.px >= 20 + 30 - 1e-9 && p.px <= 320 - 30 + 1e-9, `px ${p.px}`);
    assert.ok(p.py >= 100 + 30 - 1e-9 && p.py <= 400 - 30 + 1e-9, `py ${p.py}`);
  }
  assert.ok(out.scale <= 28);
  const one = fitTrail([{ x: 0, y: 0 }, { x: 0, y: 1 }], box);
  assert.equal(one.scale, 28);                                  // short trail: capped, not blown up
  assert.ok(one.points[1].py < one.points[0].py);               // forward is up the screen
  const left = fitTrail([{ x: 0, y: 0 }, { x: -1, y: 0 }], box);
  assert.ok(left.points[1].px < left.points[0].px);             // left is left
});

test('words: the count, and a label only when there is no data', () => {
  assert.equal(stepsText(13), '13 STEPS');
  assert.equal(stepsText(1), '1 STEP');
  assert.deepEqual(walkReadout({ data: true, steps: 13 }), { label: '', value: '13 STEPS' });
  assert.deepEqual(walkReadout({ data: false, steps: 13 }), { label: 'NO MOTION DATA', value: '—' });
});

test('layout: the trail square sits between the readout and the legend, inside the insets', () => {
  for (const [W, H] of [[375, 812], [390, 700], [1280, 800]]) {
    const s = layout(W, H);
    assert.ok(s.side > 100, `${W}x${H} side ${s.side}`);
    assert.ok(s.left >= insetFor(W) && s.left + s.side <= W - insetFor(W));
    assert.ok(s.top >= 150 && s.top + s.side <= H - 64);
  }
  assert.equal(layout(1280, 800).top + layout(1280, 800).side, 736);     // short screen: the square reaches the legend
});

test('inset is 24 px, 16 on a phone', () => {
  assert.equal(insetFor(1280), 24);
  assert.equal(insetFor(390), 16);
});

test('no data before the first sample or after 2 s without one', () => {
  assert.equal(hasData(null, 5000, false), false);
  assert.equal(hasData(4000, 5000, false), true);
  assert.equal(hasData(2999, 5000, false), false);
  assert.equal(hasData(1000, 9000, true), true);   // a finished replay keeps its last frame
});

test('clock text', () => {
  assert.equal(clockText(26.44), '26.4 s');
  assert.equal(clockText(-1), '0.0 s');
});
