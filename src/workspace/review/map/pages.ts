// Opens and closes a page of the Map on the board.
import { clearSelection, type Board } from '../board-state';
import type { Change } from '../change-set';
import { fitted, layouts, tileOf } from './map-state';

/** The open page, while the board shows the Map. */
export const openTile = (model: Board) => model.view === 'map' && !model.compare ? tileOf(model.width, model.map.open) : null;

export function closePage(model: Board): Board {
  const { map } = model;
  if (!map.open) return model;
  return {
    ...clearSelection(model),
    map: {
      ...map, open: null, play: false, used: false, camera: map.returnTo ?? map.camera, returnTo: null,
      reloads: map.used ? { ...map.reloads, [map.open]: (map.reloads[map.open] ?? 0) + 1 } : map.reloads,
    },
  };
}

/** Opens the tile's page in place. A page without a variant ID opens in Play and leaves the board's app as it is. */
export function openPage(model: Board, key: string): Board {
  const tile = tileOf(model.width, key);
  if (!tile) return model;
  const closed = clearSelection(closePage(model));
  const editable = tile.id !== null;
  return {
    ...closed,
    ...(tile.id !== null && {
      app: tile.app, variants: [tile.id], lead: tile.id, path: tile.path, lastShared: tile.path, scenario: tile.scenario, missing: [],
    }),
    view: 'map', picking: false,
    map: {
      ...closed.map, open: key, current: key, play: !editable, used: !editable,
      returnTo: model.map.returnTo ?? model.map.camera, camera: fitted(model.map, model.width, tile),
    },
  };
}

/** The tile that shows the page of a change. */
export const tileFor = (model: Board, change: Change) => layouts[model.width].tiles.find(tile => tile.app === change.app
  && tile.id === change.variant && tile.path === change.path && tile.scenario === (change.scenario ?? '')) ?? null;
