// The map: route, pins, the walker, and a camera that walks along behind them.
import * as maplibre from './vendor/maplibre-gl.mjs';
import { binoculars } from './figure.js';

const dark = matchMedia('(prefers-color-scheme: dark)');
const still = matchMedia('(prefers-reduced-motion: reduce)');
const lngLat = ([lat, lon]) => [lon, lat];
const line = points => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points.map(lngLat) } });

// The site's palette on OpenFreeMap's plain styles.
const COLOURS = {
  light: { land: '#fdfaf3', park: '#c3dca6', building: '#ece5d6', red: '#c0362c', halo: '#ffffff' },
  dark: { land: '#214e63', park: '#2b6656', building: '#285a71', road: '#3d7089', label: '#b9ccd5', red: '#ff8a76', halo: '#123444' },
};

export class WalkMap {
  constructor(el, walk, { onStop, onClip, onFollow, onFail }) {
    this.walk = walk;
    this.following = false;
    this.onFollow = onFollow;
    this.bearing = this.heading(0);
    const bounds = new maplibre.LngLatBounds();
    walk.path.points.forEach(p => bounds.extend(lngLat(p)));
    this.bounds = bounds;
    this.map = new maplibre.Map({
      container: el, style: this.styleURL(), bounds, fitBoundsOptions: { padding: this.margins() },
      attributionControl: { compact: true }, maxPitch: 65, minZoom: 11,
    });
    this.map.on('style.load', () => { this.loaded = true; this.decorate(); });
    this.map.on('resize', () => {
      if (!walk.started) this.map.fitBounds(bounds, { padding: this.margins(), animate: false });
    });
    this.map.on('error', e => { if (!this.loaded) onFail(); else console.warn(e.error?.message ?? e); });
    dark.addEventListener('change', () => this.map.setStyle(this.styleURL(), { diff: false }));
    // Moving the map by hand stops the camera; it takes over again on request.
    for (const type of ['dragstart', 'zoomstart', 'rotatestart', 'pitchstart']) {
      this.map.on(type, e => { if (e.originalEvent) this.follow(false); });
    }

    const pin = (className, label, content, at, action) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className, innerHTML: content });
      b.setAttribute('aria-label', label);
      b.addEventListener('click', e => { e.stopPropagation(); action(); });
      new maplibre.Marker({ element: b }).setLngLat(at).addTo(this.map);
      return b;
    };
    this.pins = new Map();
    walk.stops.forEach((s, i) => {
      for (const c of s.along) this.pins.set(c.id, pin('pin clip', `Along the way: ${c.title}`, binoculars, [c.lon, c.lat], () => onClip(i, c)));
      this.pins.set(s.id, pin('pin', `Stop ${i + 1}: ${s.title}`, i + 1, [s.lon, s.lat], () => onStop(i)));
    });
    const walker = Object.assign(document.createElement('div'), { className: 'walker' });
    this.walker = new maplibre.Marker({ element: walker }).setLngLat(lngLat(walk.position)).addTo(this.map);
  }

  /** Room around the whole route, so the end pins and the map's credit line stay clear. */
  margins() {
    const { width, height } = document.querySelector('.stage').getBoundingClientRect();
    return Math.max(28, Math.min(80, width / 10, height / 7));
  }

  styleURL() { return `https://tiles.openfreemap.org/styles/${dark.matches ? 'dark' : 'positron'}`; }

  /** Colours the base map, stands the buildings up and draws the route. */
  decorate() {
    const { map } = this, c = COLOURS[dark.matches ? 'dark' : 'light'];
    const paint = (id, property, value) => { if (map.getLayer(id)) map.setPaintProperty(id, property, value); };
    paint('background', 'background-color', c.land);
    paint('landuse_residential', 'fill-color', c.land);
    for (const id of ['park', 'landuse_park', 'landcover_wood']) paint(id, 'fill-color', c.park);
    if (map.getLayer('building')) map.removeLayer('building');
    // The route goes above every street and path, and below the street names.
    const layers = map.getStyle().layers;
    const labels = layers[layers.findLastIndex(l => l['source-layer'] === 'transportation') + 1]?.id;
    if (c.road) {
      for (const l of layers) {
        if (l.type === 'line' && l['source-layer'] === 'transportation') paint(l.id, 'line-color', c.road);
        if (l.type === 'symbol') { paint(l.id, 'text-color', c.label); paint(l.id, 'text-halo-color', c.land); }
      }
    }
    const add = (layer, before) => map.addLayer(layer, before);
    const streets = map.getStyle().layers.find(l => l['source-layer'] === 'transportation')?.id;
    const green = { type: 'fill', source: 'openmaptiles', paint: { 'fill-color': c.park } };
    add({ ...green, id: 'greens', 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', ['grass', 'wood']]] }, streets);
    add({ ...green, id: 'parks', 'source-layer': 'park' }, streets);
    map.addSource('route', { type: 'geojson', data: line(this.walk.path.points) });
    map.addSource('walked', { type: 'geojson', data: line(this.walk.path.upTo(this.walk.distance)) });
    const layout = { 'line-cap': 'round', 'line-join': 'round' };
    add({ id: 'route-halo', type: 'line', source: 'route', layout, paint: { 'line-color': c.halo, 'line-width': 9 } }, labels);
    add({ id: 'route', type: 'line', source: 'route', layout, paint: { 'line-color': c.red, 'line-width': 4, 'line-opacity': 0.45 } }, labels);
    add({ id: 'walked', type: 'line', source: 'walked', layout, paint: { 'line-color': c.red, 'line-width': 6 } }, labels);
    add({
      id: 'buildings-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14,
      paint: {
        'fill-extrusion-color': c.building, 'fill-extrusion-opacity': 0.8,
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
      },
    }, labels);
    this.drawn = null;
  }

  follow(on) {
    if (this.following === on) return;
    this.following = on;
    this.arriving = on ? performance.now() : 0;
    if (on) this.from = { center: this.map.getCenter(), zoom: this.map.getZoom(), pitch: this.map.getPitch(), bearing: this.map.getBearing() };
    this.onFollow(on);
    if (on) this.map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
  }

  overview() {
    this.follow(false);
    this.map.resize(); // the finish gives the map more room on a phone
    this.map.fitBounds(this.bounds, { padding: this.margins(), pitch: 0, bearing: 0, animate: !still.matches });
  }

  /** The direction a little further along the route. */
  heading(d) {
    const { path } = this.walk, end = Math.min(path.length, d + 45);
    const a = path.position(Math.max(0, end - 60)), b = path.position(end);
    return Math.atan2((b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180), b[0] - a[0]) * 180 / Math.PI;
  }

  /** Call every frame. */
  frame(seconds) {
    const { walk, map } = this, at = lngLat(walk.position);
    if (this.drawn !== walk.distance) {
      this.drawn = walk.distance;
      this.walker.setLngLat(at);
      map.getSource('walked')?.setData(line(walk.path.upTo(walk.distance)));
    }
    const turn = ((this.heading(walk.distance) - this.bearing + 540) % 360) - 180;
    this.bearing += turn * (1 - Math.exp(-seconds * 1.2));
    if (!this.following) return;
    const goal = { zoom: 16.6, pitch: still.matches ? 0 : 55, bearing: still.matches ? 0 : this.bearing };
    // Glide in from wherever the map was, then stay with the walker.
    const t = still.matches ? 1 : Math.min(1, (performance.now() - this.arriving) / 2200), k = t * t * (3 - 2 * t);
    const mix = (a, b) => a + (b - a) * k, f = this.from;
    const swing = ((goal.bearing - f.bearing + 540) % 360) - 180;
    map.jumpTo({
      center: [mix(f.center.lng, at[0]), mix(f.center.lat, at[1])],
      zoom: mix(f.zoom, goal.zoom), pitch: mix(f.pitch, goal.pitch), bearing: f.bearing + swing * k,
    });
  }

  mark(heard, talking) {
    for (const [id, el] of this.pins) el.classList.toggle('heard', heard(id));
    this.map.getContainer().classList.toggle('talking', talking);
  }
}
