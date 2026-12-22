// Steps, heading and trail from motion and orientation rows, as pure code.
// Rows are [t, ax, ay, az, gx, gy, gz] (a linear acceleration, g with gravity; extra columns are ignored) and
// [t, alpha, beta, gamma]. Live sensors and a replayed capture both feed Walk.motion(row) and Walk.orientation(row).

// steps
const STEP_MIN = 0.7;            // m/s2 band-passed vertical acceleration; the calibration knob
const STEP_REFRACTORY_S = 0.3;
const STEP_RUN_MAX_S = 1.2;      // a step counts only with a neighbour this close
const BAND_HI_HZ = 3;
const BAND_LO_HZ = 0.7;
const TILT_MAX_DEG = 20;
const TILT_LAG_S = 0.5;
const TILT_HOLD_S = 1.0;
const HEADING_WINDOW_S = 0.6;
const ALPHA_KEEP_S = 5;
// screen
const NO_DATA_MS = 2000;         // no motion sample for this long: say so
const PHONE_MAX_W = 600;
const MAX_UNIT_PX = 28;
const MARGIN = 0.1;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const RAD = Math.PI / 180;
const wrap180 = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
// exact one-pole at the corner frequency for any row spacing (the simple dt/(RC+dt) form shifts the corner at 60 Hz and loses steps)
const lowpass = (hz, dt) => 1 - Math.exp(-2 * Math.PI * hz * dt);

export class Walk {
  constructor() {
    this.pt = null;                     // previous motion row time
    this.lp3 = 0;
    this.lp07 = 0;
    this.hist = [];                     // {t, u}: gravity direction, for the tilt guard
    this.lastTilt = null;
    this.cand = null;
    this.lastStart = null;
    this.prev = null;                   // last accepted candidate {t, emitted}
    this.alphas = [];
    this.ang0 = null;
    this.lastStepT = null;
    this.lastHeading = 0;
    this.n = 0;
    this.x = 0;
    this.y = 0;
  }

  orientation(row) {
    if (isNum(row[1])) {
      this.alphas.push({ t: row[0], a: row[1] });
      while (this.alphas.length && this.alphas[0].t < row[0] - ALPHA_KEEP_S) this.alphas.shift();
    }
    return [];
  }

  motion(row) {
    const out = [];
    this.stepsFrom(row, out);
    return out;
  }

  stepsFrom(row, out) {
    const [t, ax, ay, az, gx, gy, gz] = row;
    if (![ax, ay, az, gx, gy, gz].every(isNum)) return;
    // gravity direction is g minus a; linear acceleration along it is the vertical part
    const ux = gx - ax, uy = gy - ay, uz = gz - az;
    const len = Math.hypot(ux, uy, uz);
    if (len < 1) return;
    const u = [ux / len, uy / len, uz / len];
    const v = ax * u[0] + ay * u[1] + az * u[2];

    const h = this.hist;
    h.push({ t, u });
    while (h.length > 1 && h[1].t <= t - TILT_LAG_S) h.shift();
    if (h[0].t <= t - TILT_LAG_S) {
      const dot = Math.min(1, Math.max(-1, h[0].u[0] * u[0] + h[0].u[1] * u[1] + h[0].u[2] * u[2]));
      if (Math.acos(dot) / RAD > TILT_MAX_DEG) this.lastTilt = t;
    }

    if (this.pt === null) { this.lp3 = v; this.lp07 = v; }
    else if (t > this.pt) {
      const dt = t - this.pt;
      this.lp3 += lowpass(BAND_HI_HZ, dt) * (v - this.lp3);
      this.lp07 += lowpass(BAND_LO_HZ, dt) * (this.lp3 - this.lp07);
    }
    this.pt = t;
    const band = this.lp3 - this.lp07;

    const c = this.cand;
    if (c) {
      if (band > c.peak) { c.peak = band; c.t = t; }
      if (band < STEP_MIN / 2) { this.cand = null; this.finish(c, t, out); }
    } else if (band > STEP_MIN && (this.lastStart === null || t - this.lastStart >= STEP_REFRACTORY_S)) {
      this.cand = { peak: band, t };
      this.lastStart = t;
    }
  }

  finish(c, now, out) {
    if (this.lastTilt !== null && now - this.lastTilt < TILT_HOLD_S) return;
    const cur = { t: c.t, emitted: false };
    const p = this.prev;
    if (p && cur.t - p.t <= STEP_RUN_MAX_S) {
      if (!p.emitted) this.emit(p, out);
      this.emit(cur, out);
    }
    this.prev = cur;
  }

  emit(c, out) {
    c.emitted = true;
    const lo = Math.max(this.lastStepT ?? -Infinity, c.t - HEADING_WINDOW_S);
    let rows = this.alphas.filter((r) => r.t > lo && r.t <= c.t);
    if (!rows.length) rows = this.alphas.filter((r) => r.t <= c.t).slice(-1);
    let heading = this.lastHeading;
    if (rows.length) {
      const s = rows.reduce((a, r) => a + Math.sin(r.a * RAD), 0);
      const k = rows.reduce((a, r) => a + Math.cos(r.a * RAD), 0);
      const mean = Math.atan2(s, k) / RAD;
      if (this.ang0 === null) this.ang0 = mean;
      heading = wrap180(this.ang0 - mean);       // alpha grows anticlockwise: a left turn is negative
    }
    this.lastHeading = heading;
    this.lastStepT = c.t;
    this.n++;
    this.x += Math.sin(heading * RAD);
    this.y += Math.cos(heading * RAD);
    out.push({ type: 'step', t: c.t, heading, x: this.x, y: this.y, n: this.n });
  }
}

// ---- geometry and words, for the page ----

export const insetFor = (width) => (width <= PHONE_MAX_W ? 16 : 24);

// no sample yet, or none for NO_DATA_MS; a finished replay keeps its last frame
export const hasData = (lastWall, wall, ended) => lastWall !== null && (ended || wall - lastWall <= NO_DATA_MS);

export const clockText = (t) => `${Math.max(0, t).toFixed(1)} s`;

// the trail square, as large as fits between the readout and the two-line legend
export function layout(W, H) {
  const inset = insetFor(W);
  const top = W <= PHONE_MAX_W ? 150 : 170;
  const room = H - 64 - top;
  const side = Math.max(0, Math.min(W - 2 * inset, room));
  return { left: Math.round((W - side) / 2), top: top + Math.max(0, Math.floor((room - side) / 2)), side };
}

// points {x, y} in trail units, y up; returns screen points {px, py} fitted into box {left, top, side}, y down
export function fitTrail(points, box) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const span = Math.max(x1 - x0, y1 - y0);
  const scale = span > 0 ? Math.min((box.side * (1 - 2 * MARGIN)) / span, MAX_UNIT_PX) : MAX_UNIT_PX;
  const cx = box.left + box.side / 2;
  const cy = box.top + box.side / 2;
  return { scale, points: points.map((p) => ({ px: cx + (p.x - (x0 + x1) / 2) * scale, py: cy - (p.y - (y0 + y1) / 2) * scale })) };
}

export const stepsText = (n) => `${n} ${n === 1 ? 'STEP' : 'STEPS'}`;

export const walkReadout = ({ data, steps }) => (data ? { label: '', value: stepsText(steps) } : { label: 'NO MOTION DATA', value: '—' });
