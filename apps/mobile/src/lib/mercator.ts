export const TILE_SIZE = 256;
export const MAX_ZOOM = 17;
export const MIN_ZOOM = 1;
const MAX_LAT = 85.05112878;

export interface LatLon {
  lat: number;
  lon: number;
}

export interface Pixel {
  x: number;
  y: number;
}

export interface MapView {
  z: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface TileRef {
  z: number;
  x: number;
  y: number;
  left: number;
  top: number;
}

export function worldPx(p: LatLon, z: number): Pixel {
  const size = TILE_SIZE * 2 ** z;
  const lat = Math.max(-MAX_LAT, Math.min(MAX_LAT, p.lat)) * (Math.PI / 180);
  return {
    x: ((p.lon + 180) / 360) * size,
    y: ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * size,
  };
}

export function fitView(points: readonly LatLon[], width: number, height: number, pad: number): MapView | null {
  if (points.length === 0 || width <= 2 * pad || height <= 2 * pad) return null;
  for (let z = MAX_ZOOM; z >= MIN_ZOOM; z--) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of points) {
      const px = worldPx(p, z);
      minX = Math.min(minX, px.x);
      maxX = Math.max(maxX, px.x);
      minY = Math.min(minY, px.y);
      maxY = Math.max(maxY, px.y);
    }
    if (maxX - minX <= width - 2 * pad && maxY - minY <= height - 2 * pad) {
      return { z, left: (minX + maxX) / 2 - width / 2, top: (minY + maxY) / 2 - height / 2, width, height };
    }
  }
  return null;
}

export function followView(prev: MapView | null, points: readonly LatLon[], width: number, height: number, pad: number): MapView | null {
  if (prev !== null && points.length > 0 && prev.width === width && prev.height === height) {
    const inside = points.every((p) => {
      const px = project(prev, p);
      return px.x >= pad && px.x <= width - pad && px.y >= pad && px.y <= height - pad;
    });
    if (inside) return prev;
  }
  const fit = fitView(points, width, height, pad);
  if (fit === null || fit.z <= MIN_ZOOM) return fit;
  const centreX = (fit.left + width / 2) / 2;
  const centreY = (fit.top + height / 2) / 2;
  return { z: fit.z - 1, left: centreX - width / 2, top: centreY - height / 2, width, height };
}

export function project(view: MapView, p: LatLon): Pixel {
  const w = worldPx(p, view.z);
  return { x: w.x - view.left, y: w.y - view.top };
}

export function visibleTiles(view: MapView): TileRef[] {
  const count = 2 ** view.z;
  const out: TileRef[] = [];
  const x0 = Math.floor(view.left / TILE_SIZE);
  const x1 = Math.floor((view.left + view.width - 1) / TILE_SIZE);
  const y0 = Math.max(0, Math.floor(view.top / TILE_SIZE));
  const y1 = Math.min(count - 1, Math.floor((view.top + view.height - 1) / TILE_SIZE));
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      out.push({ z: view.z, x: ((tx % count) + count) % count, y: ty, left: tx * TILE_SIZE - view.left, top: ty * TILE_SIZE - view.top });
    }
  }
  return out;
}
