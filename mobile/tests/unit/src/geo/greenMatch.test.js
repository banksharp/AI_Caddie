import { greenAtPoint, suggestGreen } from '../../../../src/geo/greenMatch';
import { toLocal } from '../../../../src/geo/distance';

const L = toLocal([32.62, -85.44]);
const at = (x, y) => L.unproject({ x, y });
const box = (x0, y0, x1, y1) => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1), at(x0, y0)];
const green = (id, x, y) => ({ id, center: at(x, y), polygon: box(x - 12, y - 12, x + 12, y + 12) });
const A = green('a', 0, 300);
const B = green('b', 200, 100);
const C = green('c', 0, 900); // ~980 yds away from the origin

describe('greenAtPoint', () => {
  it('a tap inside a green, or within 15 m of its edge, picks it', () => {
    expect(greenAtPoint(at(5, 305), [A, B])).toBe(A);
    expect(greenAtPoint(at(0, 320), [A, B])).toBe(A); // 8 m past the edge
    expect(greenAtPoint(at(213, 100), [A, B])).toBe(B); // 1 m outside the edge
  });

  it('nearest edge wins when two are close; nothing when too far or no greens', () => {
    const A2 = green('a2', 0, 340);
    expect(greenAtPoint(at(0, 317), [A2, A])).toBe(A);
    expect(greenAtPoint(at(0, 340), [A, A2])).toBe(A2); // inside A2
    expect(greenAtPoint(at(100, 100), [A, B])).toBeNull();
    expect(greenAtPoint(at(0, 0), [])).toBeNull();
    expect(greenAtPoint(at(0, 0), undefined)).toBeNull();
    expect(greenAtPoint(null, [A])).toBeNull();
  });

  it('greens with too few points are skipped', () => {
    expect(greenAtPoint(at(0, 300), [{ id: 'x', center: at(0, 300), polygon: [at(0, 300)] }, { id: 'y', center: at(0, 300) }])).toBeNull();
  });
});

describe('suggestGreen', () => {
  it('the nearest green to the golfer', () => {
    expect(suggestGreen(at(0, 0), [A, B, C], [])).toBe(B); // B is ~224 m, A 300 m
    expect(suggestGreen(at(0, 250), [A, B, C], [])).toBe(A);
  });

  it('skips greens already used by another hole (within 15 m of their centre)', () => {
    expect(suggestGreen(at(0, 0), [A, B, C], [at(205, 100)])).toBe(A);
    expect(suggestGreen(at(0, 0), [A, B], [A.center, B.center])).toBeNull();
  });

  it('ignores greens more than 650 yds away, and needs a golfer and greens', () => {
    expect(suggestGreen(at(0, 0), [C], [])).toBeNull();
    expect(suggestGreen(null, [A], [])).toBeNull();
    expect(suggestGreen(at(0, 0), [], [])).toBeNull();
    expect(suggestGreen(at(0, 0), undefined, undefined)).toBeNull();
  });

  it('greens without a usable centre are skipped', () => {
    expect(suggestGreen(at(0, 0), [{ id: 'x', center: null, polygon: [] }, { id: 'y', center: [32.62, NaN] }, A], [])).toBe(A);
  });
});
