import type { WhiteboardPoint, WhiteboardShape, WhiteboardStroke } from './index';

export interface BoardPoint { x: number; y: number }
const zero = { x: 0, y: 0 };

export function strokePath(points: readonly WhiteboardPoint[]): string {
  const [first, ...rest] = points;
  const start = `M ${first[0]} ${first[1]}`;
  return rest.length ? `${start} L${rest.map(point => point.join(' ')).join(' ')}` : `${start} h0.01`;
}

function shapeEdge(shape: WhiteboardShape, direction: BoardPoint, shift: BoardPoint): BoardPoint {
  const radiusX = shape.width / 2, radiusY = shape.height / 2;
  const distance = shape.kind === 'ellipse'
    ? Math.hypot(direction.x / radiusX, direction.y / radiusY)
    : Math.max(Math.abs(direction.x) / radiusX, Math.abs(direction.y) / radiusY);
  return { x: shape.x + radiusX + shift.x + (distance ? direction.x / distance : 0),
    y: shape.y + radiusY + shift.y + (distance ? direction.y / distance : 0) };
}

export function connectorPath(from: WhiteboardShape, to: WhiteboardShape, offsetFrom = zero, offsetTo = zero): string {
  const direction = { x: to.x + to.width / 2 + offsetTo.x - from.x - from.width / 2 - offsetFrom.x,
    y: to.y + to.height / 2 + offsetTo.y - from.y - from.height / 2 - offsetFrom.y };
  const start = shapeEdge(from, direction, offsetFrom);
  const end = shapeEdge(to, { x: -direction.x, y: -direction.y }, offsetTo);
  const angle = Math.atan2(direction.y, direction.x), cos = Math.cos(angle), sin = Math.sin(angle);
  return `M ${start.x} ${start.y} L ${end.x} ${end.y} M ${end.x - 11 * cos + 5 * sin} ${end.y - 11 * sin - 5 * cos} L ${end.x} ${end.y} L ${end.x - 11 * cos - 5 * sin} ${end.y - 11 * sin + 5 * cos}`;
}

export function boardBounds(shapes: Iterable<WhiteboardShape>, strokes: Iterable<WhiteboardStroke>) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  function include(x: number, y: number, width: number, height: number) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + width);
    bottom = Math.max(bottom, y + height);
  }
  for (const shape of shapes) include(shape.x, shape.y, shape.width, shape.height);
  for (const stroke of strokes) for (const [x, y] of stroke.points) {
    include(x - stroke.width / 2, y - stroke.width / 2, stroke.width, stroke.width);
  }
  return left === Infinity ? undefined : { left, top, width: right - left, height: bottom - top };
}
