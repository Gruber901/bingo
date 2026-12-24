// Perspective mapping from the unit square to a quad [topLeft, topRight, bottomRight, bottomLeft].
export function unitToQuad([p0, p1, p2, p3]) {
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  const dx1 = p1.x - p2.x, dy1 = p1.y - p2.y;
  const dx2 = p3.x - p2.x, dy2 = p3.y - p2.y;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  const a = p1.x - p0.x + g * p1.x, b = p3.x - p0.x + h * p3.x;
  const d = p1.y - p0.y + g * p1.y, e = p3.y - p0.y + h * p3.y;
  return (u, v) => {
    const w = g * u + h * v + 1;
    return { x: (a * u + b * v + p0.x) / w, y: (d * u + e * v + p0.y) / w };
  };
}

// True when the corners form a sensible, un-crossed quad in the expected order.
export function isConvex(q) {
  return q.every((p, i) => {
    const n = q[(i + 1) % 4], m = q[(i + 2) % 4];
    return (n.x - p.x) * (m.y - n.y) - (n.y - p.y) * (m.x - n.x) > 1e-4;
  });
}

export function cellCorners(quad, index) {
  const at = unitToQuad(quad);
  const c = index % 5, r = Math.floor(index / 5);
  return [[c, r], [c + 1, r], [c + 1, r + 1], [c, r + 1]].map(([u, v]) => at(u / 5, v / 5));
}
