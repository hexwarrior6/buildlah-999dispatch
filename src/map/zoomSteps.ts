import type { LngLatLike, Map, MapTouchEvent } from 'maplibre-gl';

export const zoomLevels = [10, 11, 12] as const;

export const maxMapZoom = zoomLevels[zoomLevels.length - 1];

export function installZoomSteps(map: Map) {
  const canvas = map.getCanvasContainer();
  const step = (direction: number, around?: LngLatLike) => {
    const level = Math.max(zoomLevels[0], Math.min(maxMapZoom, Math.round(map.getZoom()) + direction));
    if (level !== map.getZoom()) map.easeTo({ zoom: level, around, duration: 0 });
  };

  let lastWheel = -Infinity, total = 0, stepped = false;
  const wheel = (event: WheelEvent) => {
    event.preventDefault();
    if (!event.deltaY) return;
    const now = performance.now();
    if (now - lastWheel > 160 || Math.sign(total) !== Math.sign(event.deltaY)) {
      total = 0;
      stepped = false;
    }
    lastWheel = now;
    const pixels = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    total += event.deltaY * pixels * (event.ctrlKey ? 8 : 1);
    if (stepped || Math.abs(total) < 28) return;
    stepped = true;
    const box = canvas.getBoundingClientRect();
    step(-Math.sign(total), map.unproject([event.clientX - box.left, event.clientY - box.top]));
  };
  const keys = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const direction = ['+', '='].includes(event.key) ? 1 : ['-', '_'].includes(event.key) ? -1 : 0;
    if (!direction) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) step(direction);
  };
  canvas.addEventListener('wheel', wheel, { passive: false });
  canvas.addEventListener('keydown', keys, true);
  const doubleClick = map.on('dblclick', event => step(event.originalEvent.shiftKey ? -1 : 1, event.lngLat));

  let pinchStart = 0, pinchStepped = false;
  function pinch(event: MapTouchEvent) {
    if (event.type === 'touchend' || event.type === 'touchcancel' || event.points.length !== 2) { pinchStart = 0; pinchStepped = false; return; }
    event.preventDefault();
    const [a, b] = event.points;
    const span = a.dist(b);
    if (!pinchStart) { pinchStart = span; return; }
    if (pinchStepped || !span) return;
    const ratio = span / pinchStart;
    if (ratio > 1.23 || ratio < 1 / 1.23) {
      pinchStepped = true;
      step(ratio > 1 ? 1 : -1, map.unproject(a.add(b).div(2)));
    }
  }
  const touchListeners = (['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const)
    .map(type => map.on(type, pinch));
  return () => {
    canvas.removeEventListener('wheel', wheel);
    canvas.removeEventListener('keydown', keys, true);
    doubleClick.unsubscribe();
    touchListeners.forEach(listener => listener.unsubscribe());
  };
}
