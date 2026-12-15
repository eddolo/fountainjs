import { expect, it } from 'vitest';
import { inkContours } from '../examples/react-app/src/pdf-workspace/trace-signature';

function trace(...rows: string[]) {
  const pixels = Array.from(rows.join(''), c => c === '#' ? [0, 0, 0, 255] :
    c === '.' ? [255, 255, 255, 255] : [0, 0, 0, 0]);
  return inkContours(new Uint8ClampedArray(pixels.flat()), rows[0].length, rows.length).curves;
}

it('preserves the counter of a loop and traces disconnected ink against transparency', () => {
  const curves = trace('###  ..', '# #  ..', '###  .#', '   ....');
  expect(curves).toHaveLength(3);
  const areas = curves.map(({ points }) => {
    expect(points.slice(-2)).toEqual(points.slice(0, 2));
    let area = 0;
    for (let i = 2; i < points.length; i += 2)
      area += (points[i] - points[i - 2]) * -points[i + 1];
    return area;
  });
  expect(areas).toEqual([9, -1, 1]);
});

it('keeps diagonally touching ink separate and rejects blank or dark scans', () => {
  expect(trace('##...', '##...', '..##.', '..##.')).toHaveLength(2);
  expect(() => trace('....', '    ')).toThrow(/dark ink/);
  expect(() => trace('####', '####')).toThrow(/dark ink/);
});
