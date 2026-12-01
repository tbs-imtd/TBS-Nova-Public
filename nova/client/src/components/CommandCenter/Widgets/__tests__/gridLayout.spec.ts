import { defaultCommandCenterPreferences } from 'librechat-data-provider';
import {
  deriveResponsiveLayout,
  gridItemsOverlap,
  resolveGridLayout,
  toCanonicalLayout,
} from '../gridLayout';

describe('Command Center grid layout', () => {
  it('pushes collisions downward without overlapping other widgets', () => {
    const layout = defaultCommandCenterPreferences.layout.map((item) =>
      item.id === 'calendar' ? { ...item, x: 0, y: 0 } : { ...item },
    );

    const resolved = resolveGridLayout(layout, 'calendar');
    const calendar = resolved.find(({ id }) => id === 'calendar')!;
    const yesterday = resolved.find(({ id }) => id === 'yesterday')!;

    expect(calendar).toMatchObject({ x: 0, y: 0 });
    expect(yesterday.y).toBe(calendar.h);
    for (let first = 0; first < resolved.length; first += 1) {
      for (let second = first + 1; second < resolved.length; second += 1) {
        expect(gridItemsOverlap(resolved[first], resolved[second])).toBe(false);
      }
    }
  });

  it('derives bounded tablet and ordered mobile layouts from the canonical grid', () => {
    const tablet = deriveResponsiveLayout(defaultCommandCenterPreferences.layout, 6);
    const mobile = deriveResponsiveLayout(defaultCommandCenterPreferences.layout, 1);

    expect(tablet.every((item) => item.x >= 0 && item.x + item.w <= 6)).toBe(true);
    for (let first = 0; first < tablet.length; first += 1) {
      for (let second = first + 1; second < tablet.length; second += 1) {
        expect(gridItemsOverlap(tablet[first], tablet[second])).toBe(false);
      }
    }
    expect(mobile.every((item) => item.x === 0 && item.w === 1)).toBe(true);
    expect(mobile.map(({ y }) => y)).toEqual([0, 5, 19, 28, 36]);
  });

  it('maps tablet edits back to pairs of canonical columns', () => {
    const tablet = deriveResponsiveLayout(defaultCommandCenterPreferences.layout, 6).map((item) =>
      item.id === 'yesterday' ? { ...item, x: 1, w: 3 } : item,
    );
    const canonical = toCanonicalLayout(tablet, defaultCommandCenterPreferences.layout, 6);

    expect(canonical.find(({ id }) => id === 'yesterday')).toMatchObject({ x: 2, w: 6 });
  });
});
