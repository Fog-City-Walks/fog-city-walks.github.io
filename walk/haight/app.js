// Ties the walk to the page: sound, player, transcript, stop list and map.
import { Walk } from './engine.js';
import { figures, binoculars } from './figure.js';

const $ = id => document.getElementById(id);
const still = matchMedia('(prefers-reduced-motion: reduce)');
const tour = await fetch('tour.json').then(r => { if (!r.ok) throw new Error(`tour.json: ${r.status}`); return r.json(); })
  .catch(e => { $('start').textContent = "Couldn't load the walk. Reload to try again"; throw e; });

// One audio element for everything: browsers allow sound after a tap, and that permission stays with the element.
const sound = new Audio();
sound.preload = 'auto';
let failed = false;
const audio = {
  play(narration) { failed = false; sound.src = `audio/${narration.id}.m4a`; begin(); },
  stop() { sound.pause(); },
  pause() { sound.pause(); },
  resume() { if (failed) { failed = false; sound.load(); } begin(); },
};
function begin() {
  sound.play().catch(e => { if (e.name === 'NotAllowedError') walk.pause(); });
}
sound.addEventListener('ended', () => walk.finished());
sound.addEventListener('error', () => { failed = true; walk.pause(); render(); });
// Another app or the headphones can pause the sound: the walk waits too.
sound.addEventListener('pause', () => { if (sound.paused && !sound.ended && walk.current && !walk.paused) walk.pause(); });

const walk = new Walk(tour, audio, () => render());

// The map loads on its own time. Until it's there, and if it never comes, the walk works without it.
let map = null;
import('./map.js').then(({ WalkMap }) => {
  map = new WalkMap($('map'), walk, {
    onStop: i => go(() => walk.goTo(i)), onClip: (i, c) => go(() => walk.goToClip(i, c)),
    onFollow: on => { $('recentre').hidden = on || !walk.started || walk.complete; },
    onFail: () => { $('map-note').hidden = false; },
  });
  if (walk.started && !walk.complete) map.follow(true);
  render();
}).catch(e => {
  console.error('Map unavailable:', e);
  $('map-note').hidden = false;
});

function go(action) { action(); map?.follow(true); }

// Stop list
const rows = new Map();
const row = (id, className, mark, name, action) => {
  const li = document.createElement('li'), b = document.createElement('button');
  const dot = Object.assign(document.createElement('span'), { className: 'dot', innerHTML: mark });
  b.type = 'button'; b.className = className;
  b.append(dot, Object.assign(document.createElement('span'), { className: 'name', textContent: name }));
  b.addEventListener('click', () => go(action));
  li.append(b); $('stops').append(li); rows.set(id, b);
};
tour.stops.forEach((s, i) => {
  row(s.id, 'stop', i + 1, s.title, () => walk.goTo(i));
  for (const c of s.along) row(c.id, 'clip', binoculars, c.title, () => walk.goToClip(i, c));
});

// What's playing
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const distance = m => m > 160 ? `${(m / 1609.34).toFixed(1)} mi` : `${Math.max(10, Math.round(m * 3.281 / 10) * 10)} ft`;
const number = stop => tour.stops.indexOf(stop) + 1;

function describe({ kind, stop, narration }) {
  if (kind === 'intro') return { kind: tour.title, photo: tour.cover };
  if (kind === 'stop') return { kind: `Stop ${number(stop)} of ${tour.stops.length}`, photo: stop.photo };
  if (kind === 'directions') return { kind: 'Directions', photo: stop.photo };
  return { kind: 'Along the way', photo: narration.photo ?? tour.cover, figure: narration.figure };
}

// Keeps a phone's screen on while walking, where the browser allows it.
let awake = null;
async function stayAwake() {
  const wanted = walk.started && !walk.paused && !walk.complete && !document.hidden;
  if (wanted && !awake && navigator.wakeLock) {
    awake = navigator.wakeLock.request('screen').catch(() => null);
    const lock = await awake;
    if (lock) lock.addEventListener('release', () => { awake = null; }); else awake = null;
  } else if (!wanted && awake) {
    (await awake)?.release();
  }
}
document.addEventListener('visibilitychange', stayAwake);

let shown = null;
function show(item) {
  if (shown === item) return;
  shown = item;
  const about = describe(item), { narration } = item, picture = $('picture');
  if (about.figure) {
    picture.innerHTML = figures[about.figure]();
  } else {
    const { src, credit, source, caption } = about.photo;
    const link = Object.assign(document.createElement('a'), { href: source, rel: 'nofollow', textContent: credit });
    const words = document.createElement('figcaption');
    words.append(caption ? `${caption}. Photo: ` : 'Photo: ', link);
    picture.replaceChildren(Object.assign(new Image(), { src, alt: caption ?? (item.stop?.title ?? tour.title), width: 1000, height: 667 }), words);
  }
  $('kind').textContent = about.kind;
  $('title').textContent = narration.title;
  $('script').replaceChildren(...narration.script.split(/\n\n+/).map(t => Object.assign(document.createElement('p'), { textContent: t })));
  $('scroll').scrollTo({ top: 0, behavior: still.matches ? 'auto' : 'smooth' });
  if ('mediaSession' in navigator) {
    const src = new URL(about.photo.src, location.href).href;
    navigator.mediaSession.metadata = new MediaMetadata({ title: narration.title, artist: 'Fog City Walks', album: tour.title, artwork: [{ src, type: 'image/jpeg' }] });
  }
}

function status() {
  if (failed) return "The sound didn't load. Press play to try again";
  if (!walk.started) return 'Ready when you are';
  if (walk.complete) return 'You made it to Hippie Hill';
  if (walk.paused) return 'Paused';
  const next = walk.nextStop;
  if (walk.walking && next) return `Walking to ${next.title}, ${distance(walk.toNext)} to go`;
  return walk.current?.kind === 'intro' ? 'Getting ready to walk' : `At ${(walk.current?.stop ?? next).title}`;
}

function render() {
  document.body.dataset.state = !walk.started ? 'ready' : walk.complete ? 'done' : 'walking';
  $('intro').hidden = walk.started;
  const finished = walk.complete && $('outro').hidden;
  $('outro').hidden = !walk.complete;
  if (finished) { map?.overview(); $('recentre').hidden = true; }
  show(walk.current ?? shown ?? { kind: 'intro', narration: tour.intro });
  const live = walk.started && !walk.complete;
  document.body.classList.toggle('playing', live && !walk.paused);
  $('toggle').setAttribute('aria-label', live && !walk.paused ? 'Pause' : 'Play');
  $('toggle').disabled = $('skip').disabled = !live;
  $('back').disabled = $('seek').disabled = !live || !walk.current;
  $('skip').textContent = walk.current ? 'Skip' : 'Skip ahead';
  const heard = id => walk.visited.has(id) || walk.heard.has(id);
  for (const [id, b] of rows) {
    b.classList.toggle('heard', heard(id));
    const now = walk.current?.narration.id === id;
    now ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current');
  }
  map?.mark(heard, live && !walk.paused && !!walk.current);
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = live && !walk.paused ? 'playing' : 'paused';
  stayAwake();
  progress();
}

let dragging = false;
function progress() {
  const words = status();
  if ($('status').textContent !== words) $('status').textContent = words;
  const length = walk.current && Number.isFinite(sound.duration) ? sound.duration : 0;
  $('time').textContent = length ? `${clock(sound.currentTime)} / ${clock(length)}` : '';
  if (dragging) return;
  $('seek').max = length || 1;
  $('seek').value = length ? sound.currentTime : 0;
  $('seek').setAttribute('aria-valuetext', length ? `${clock(sound.currentTime)} of ${clock(length)}` : 'Nothing playing');
}

// Controls
const toggle = () => walk.paused ? walk.resume() : walk.pause();
const back = () => { sound.currentTime = Math.max(0, sound.currentTime - 15); };
const start = () => { go(() => walk.start()); $('title').focus({ preventScroll: true }); };
$('start').addEventListener('click', start);
$('again').addEventListener('click', start);
$('toggle').addEventListener('click', toggle);
$('back').addEventListener('click', back);
$('skip').addEventListener('click', () => walk.skip());
$('speed').addEventListener('change', e => { walk.speed = Number(e.target.value); });
walk.speed = Number($('speed').value);
$('recentre').addEventListener('click', () => map.follow(true));
$('seek').addEventListener('input', e => { dragging = true; $('time').textContent = `${clock(e.target.value)} / ${clock(sound.duration)}`; });
$('seek').addEventListener('change', e => { dragging = false; sound.currentTime = Number(e.target.value); });
addEventListener('keydown', e => {
  if (e.key !== ' ' || !walk.started || walk.complete || e.target.closest('button,a,select,input')) return;
  e.preventDefault();
  toggle();
});
if ('mediaSession' in navigator) {
  const actions = { play: () => walk.resume(), pause: () => walk.pause(), nexttrack: () => walk.skip(), seekbackward: back };
  for (const [name, action] of Object.entries(actions)) { try { navigator.mediaSession.setActionHandler(name, action); } catch { /* not supported here */ } }
}

// The walk moves with the screen, or once a second while the tab is in the background.
let last = performance.now();
function step() {
  const now = performance.now(), seconds = Math.min(2, (now - last) / 1000);
  last = now;
  walk.tick(seconds);
  progress();
  return seconds;
}
function frame() {
  const seconds = step();
  map?.frame(seconds);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
setInterval(() => { if (document.hidden) step(); }, 1000);

$('start').disabled = false;
render();
