// The virtual walk: a walker moves along the tour's route, and stories start as they arrive.
// Follows the iOS app's rules (TourSession.swift): stops queue behind whatever is playing,
// directions follow a story, along-the-way clips only fill quiet moments and play once.
// No DOM in here, so it can be tested on its own.

const WALK = 1.35; // metres per second
const STEP = 3;    // metres between position checks, so fast walking can't jump over a trigger

export function metres(a, b) {
  const lat = ((a[0] + b[0]) / 2) * Math.PI / 180;
  return Math.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * 111195 * Math.cos(lat));
}

/** A line of [lat, lon] points that can be asked for the position at a distance along it. */
export class Path {
  constructor(points) {
    this.points = points.filter((p, i) => !i || metres(p, points[i - 1]) > 0.01);
    this.at = [0];
    for (let i = 1; i < this.points.length; i++) this.at.push(this.at[i - 1] + metres(this.points[i - 1], this.points[i]));
    this.length = this.at[this.at.length - 1];
  }
  index(d) {
    let lo = 0, hi = this.at.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (this.at[mid] <= d) lo = mid; else hi = mid; }
    return lo;
  }
  position(d) {
    d = Math.max(0, Math.min(this.length, d));
    const i = this.index(d), a = this.points[i], b = this.points[i + 1] ?? a;
    const t = (d - this.at[i]) / ((this.at[i + 1] ?? this.at[i]) - this.at[i] || 1);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
  /** The part already walked, ending exactly at `d`. */
  upTo(d) { return [...this.points.slice(0, this.index(d) + 1), this.position(d)]; }
  /** Distance along the line of the place nearest to `point`, looking only between `from` and `to`. */
  nearest(point, from = 0, to = this.length) {
    let best = from, gap = Infinity;
    for (let d = from; d <= to; d += 2) {
      const g = metres(this.position(d), point);
      if (g < gap) { gap = g; best = d; }
    }
    return best;
  }
}

export class Walk {
  /**
   * tour: { intro, stops: [{ id, lat, lon, radius, story, directions?, along: [clip], leg: [[lat, lon]] }] }
   *       where story, directions and intro are narrations ({ id, … }), clips are narrations with a place,
   *       and leg is the route from this stop to the next.
   * audio: { play(narration), stop(), pause(), resume() }; call finished() when a narration ends.
   */
  constructor(tour, audio, onChange = () => {}) {
    this.tour = tour; this.audio = audio; this.onChange = onChange;
    this.stops = tour.stops;
    const points = [], starts = [];
    for (const s of this.stops) { starts.push(points.length); if (s.leg) points.push(...s.leg); }
    this.path = new Path(points.length ? points : [[this.stops[0].lat, this.stops[0].lon]]);
    // Where each stop sits on the route: the start of its own leg, or the route's end.
    let d = 0;
    this.stopAt = this.stops.map((s, i) => {
      const at = d;
      const next = this.stops[i + 1];
      if (next) {
        const joined = new Path([...(i ? [this.stops[i - 1].leg.at(-1)] : []), ...s.leg]);
        d += joined.length;
      }
      return at;
    });
    this.stopAt[this.stops.length - 1] = this.path.length;
    this.clipAt = new Map();
    this.stops.forEach((s, i) => (s.along ?? []).forEach(c =>
      this.clipAt.set(c.id, this.path.nearest([c.lat, c.lon], this.stopAt[i], this.stopAt[i + 1]))));
    this.speed = 20;
    this.reset();
  }

  reset() {
    this.distance = 0;
    this.visited = new Set(); // stories started
    this.done = new Set();    // stories over, so the walker may move on
    this.heard = new Set();   // along-the-way clips
    this.queue = [];
    this.current = null;      // { kind: intro|stop|directions|along, stop?, narration }
    this.started = this.paused = this.complete = false;
  }

  get position() { return this.path.position(this.distance); }
  get nextStop() { return this.stops.find(s => !this.visited.has(s.id)) ?? null; }
  /** The walker waits at a stop until its story is over. */
  get limit() {
    const i = this.stops.findIndex(s => !this.done.has(s.id));
    return i < 0 ? this.path.length : this.stopAt[i];
  }
  get walking() { return this.started && !this.paused && !this.complete && this.distance < this.limit - 0.01; }
  get toNext() {
    const next = this.nextStop;
    return next ? Math.max(0, this.stopAt[this.stops.indexOf(next)] - this.distance) : 0;
  }

  // Controls

  start() {
    this.reset();
    this.started = true;
    this.play({ kind: 'intro', narration: this.tour.intro });
    this.check();
    this.onChange();
  }

  pause() {
    if (!this.started || this.paused || this.complete) return;
    this.paused = true;
    if (this.current) this.audio.pause();
    this.onChange();
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    if (this.current) this.audio.resume();
    this.onChange();
  }

  /** Ends what's playing; in a quiet stretch, walks straight to the next thing to hear. */
  skip() {
    if (!this.started || this.complete) return;
    this.paused = false;
    if (this.current) {
      this.audio.stop();
      this.finished();
    } else {
      while (!this.current && this.distance < this.limit) this.move(STEP);
    }
    this.onChange();
  }

  /** Jumps to a stop and carries on from there. */
  goTo(index) {
    this.leap(index, this.stopAt[index]);
    this.playStop(this.stops[index]);
    this.onChange();
  }

  goToClip(index, clip) {
    this.leap(index + 1, this.clipAt.get(clip.id));
    this.playClip(this.stops[index], clip);
    this.onChange();
  }

  /** Moves the walker, with every stop before `index` heard and everything after still ahead. */
  leap(index, distance) {
    if (this.current) this.audio.stop();
    this.started = true;
    this.paused = this.complete = false;
    this.current = null;
    this.queue = [];
    const before = this.stops.slice(0, index).map(s => s.id);
    this.visited = new Set(before);
    this.done = new Set(before);
    this.distance = distance;
    this.heard = new Set([...this.clipAt].filter(([, at]) => at < distance).map(([id]) => id));
  }

  // Walking

  /** Call often with the seconds that went by. Quiet stretches go by `speed` times faster. */
  tick(seconds) {
    if (!this.walking) return;
    let left = WALK * seconds * (this.current ? 1 : this.speed);
    const before = this.current;
    while (left > 0 && this.distance < this.limit) {
      this.move(Math.min(left, STEP));
      left -= STEP;
      if (this.current !== before) { this.onChange(); return; }
    }
  }

  move(by) {
    this.distance = Math.min(this.limit, this.distance + by);
    this.check();
  }

  /** What the app does with every GPS fix. */
  check() {
    const here = this.position;
    const inRange = p => metres(here, [p.lat, p.lon]) <= p.radius;
    // Standing at a stop always counts as arriving, even if its pin is set back from the path.
    const arrived = this.stops.filter((s, i) => !this.visited.has(s.id) && !this.queue.includes(s)
      && (inRange(s) || (this.distance >= this.stopAt[i] && this.limit === this.stopAt[i])));
    for (const stop of arrived) this.current ? this.queue.push(stop) : this.playStop(stop);
    if (this.current) return;
    const next = this.stops.indexOf(this.nextStop);
    const clip = next > 0 && (this.stops[next - 1].along ?? []).find(c => !this.heard.has(c.id) && inRange(c));
    if (clip) this.playClip(this.stops[next - 1], clip);
  }

  // Playback

  play(item) { this.current = item; this.audio.play(item.narration); }
  playStop(stop) { this.visited.add(stop.id); this.play({ kind: 'stop', stop, narration: stop.story }); }
  playClip(stop, clip) { this.heard.add(clip.id); this.play({ kind: 'along', stop, narration: clip }); }

  /** The current narration ended. */
  finished() {
    const over = this.current;
    if (!over) return;
    this.current = null;
    if (over.kind === 'stop') this.done.add(over.stop.id);
    if (this.queue.length) {
      this.playStop(this.queue.shift());
    } else if (over.kind === 'stop' && over.stop.directions) {
      const next = this.stops[this.stops.indexOf(over.stop) + 1];
      if (next && !this.visited.has(next.id)) this.play({ kind: 'directions', stop: over.stop, narration: over.stop.directions });
    }
    if (!this.current && this.done.size === this.stops.length) this.complete = true;
    this.onChange();
  }
}
