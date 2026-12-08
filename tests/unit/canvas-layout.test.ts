import { describe, expect, it } from 'vitest';
import { fit, layoutOf, neighbor, reveal, zoomAt } from '../../src/workspace/canvas/layout';

const experiences = [
  {
    name: 'Site', href: './site/', previews: [
      { name: 'One', id: 'one', entry: './site/', links: [
        { label: 'Home', href: './site/' },
        { label: 'Berlin', href: './site/?variant=one&scenario=long#/members?place=Berlin&specialty=Retrieval' },
      ] },
      { name: 'Two', id: 'two', entry: './site/?variant=two', links: [{ label: 'Home', href: './site/?variant=two' }] },
    ],
  },
  { name: 'Email', href: './email/', previews: [{ name: 'News', links: [{ label: 'Issue 1', href: './email/' }] }] },
];
const { frames, tiles, bounds } = layoutOf(experiences, 'phone');
const [home, berlin, two, email] = tiles;

describe('canvas layout', () => {
  it('places one frame per app, one row per variant, and one tile per preview', () => {
    expect(tiles.map(tile => tile.key)).toEqual(['site-one-home', 'site-one-berlin', 'site-two-home', 'email-news-issue-1']);
    expect(berlin.y).toBe(home.y);
    expect(two.x).toBe(home.x);
    expect(two.y).toBeGreaterThan(home.y + home.height);
    for (const frame of frames) for (const tile of frame.rows.flatMap(row => row.tiles)) {
      expect(tile.x).toBeGreaterThan(frame.x);
      expect(tile.x + tile.width).toBeLessThan(frame.x + frame.width);
      expect(tile.y + tile.height).toBeLessThan(frame.height);
    }
    expect(bounds.width).toBe(frames[1].x + frames[1].width);
  });

  it('links a tile to the same variant, route, and scenario on the review board', () => {
    const query = new URL(berlin.review!, 'http://origin/canvas/').searchParams;
    expect(Object.fromEntries(query)).toEqual({
      app: 'Site', variants: 'one', width: '390', path: '/members?place=Berlin&specialty=Retrieval', scenario: 'long',
    });
    expect(email.review).toBeNull();
  });

  it('moves to the closest tile in a direction', () => {
    expect(neighbor(tiles, home, 'right')).toBe(berlin);
    expect(neighbor(tiles, berlin, 'right')).toBe(email);
    expect(neighbor(tiles, home, 'down')).toBe(two);
    expect(neighbor(tiles, two, 'up')).toBe(home);
    expect(neighbor(tiles, home, 'left')).toBeNull();
  });
});

describe('canvas camera', () => {
  const view = { width: 1000, height: 800 };

  it('keeps the point under the pointer when it zooms, and limits the zoom', () => {
    const before = { x: 100, y: 50, zoom: 0.5 };
    const after = zoomAt(before, { x: 300, y: 250 }, 1);
    expect((300 - after.x) / after.zoom).toBeCloseTo((300 - before.x) / before.zoom);
    expect((250 - after.y) / after.zoom).toBeCloseTo((250 - before.y) / before.zoom);
    expect(zoomAt(before, { x: 0, y: 0 }, 100).zoom).toBe(4);
  });

  it('fits a box in the center, up to 100 %', () => {
    expect(fit({ x: 0, y: 0, width: 1872, height: 100 }, view)).toEqual({ x: 32, y: 375, zoom: 0.5 });
    expect(fit({ x: 10, y: 10, width: 100, height: 100 }, view).zoom).toBe(1);
  });

  it('moves only as far as needed to show a box', () => {
    const camera = { x: 0, y: 0, zoom: 1 };
    expect(reveal(camera, { x: 100, y: 100, width: 100, height: 100 }, view)).toEqual(camera);
    expect(reveal(camera, { x: 950, y: -50, width: 100, height: 100 }, view)).toEqual({ x: -82, y: 82, zoom: 1 });
    // A box larger than the view that is already in view stays in place.
    expect(reveal(camera, { x: -500, y: 100, width: 3000, height: 100 }, view)).toEqual(camera);
  });
});
