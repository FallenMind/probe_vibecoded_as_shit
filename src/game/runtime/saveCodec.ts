import type { GameState, TileState } from '../core/model';

// Only the repeated per-tile data is packed. Coordinates, health and tags are lossless.
type TilePreset = [string, string, number, number, string[]];
type TileRow = [number, number, number, number | null] | TileState;
interface PackedTiles { format: 'tiles-v1'; presets: TilePreset[]; cells: TileRow[] }

export function packTiles(tiles: Record<string, TileState>): PackedTiles {
  const presets: TilePreset[] = [], cells: TileRow[] = [];
  const presetIndex = new Map<string, number>();
  for (const tile of Object.values(tiles)) {
    const { id, mapId, position, kind, health, maxHealth, armor, tags } = tile;
    if (Object.keys(tile).some(key => !['id', 'mapId', 'position', 'kind', 'health', 'maxHealth', 'armor', 'tags'].includes(key)) ||
        Object.keys(position).some(key => key !== 'x' && key !== 'y') || id !== `${mapId}:${position.x}:${position.y}` ||
        !Number.isFinite(position.x) || !Number.isFinite(position.y) || !Number.isFinite(health) || !Number.isFinite(maxHealth) || !Number.isFinite(armor)) {
      cells.push(tile); continue;
    }
    const preset: TilePreset = [mapId, kind, maxHealth, armor, tags];
    const key = JSON.stringify(preset);
    let index = presetIndex.get(key);
    if (index === undefined) { index = presets.length; presets.push(preset); presetIndex.set(key, index); }
    cells.push([position.x, position.y, index, health === maxHealth ? null : health]);
  }
  return { format: 'tiles-v1', presets, cells };
}

export function unpackTiles(packed: PackedTiles): Record<string, TileState> {
  if (!Array.isArray(packed.presets) || !Array.isArray(packed.cells)) throw new Error('Неверный формат карты');
  const tiles: Record<string, TileState> = {};
  for (const row of packed.cells) {
    let tile: TileState;
    if (Array.isArray(row)) {
      const [x, y, index, health] = row, preset = packed.presets[index];
      if (!preset || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isInteger(index) ||
          typeof preset[0] !== 'string' || typeof preset[1] !== 'string' || !Number.isFinite(preset[2]) ||
          !Number.isFinite(preset[3]) || !Array.isArray(preset[4]) || !preset[4].every(tag => typeof tag === 'string') ||
          (health !== null && !Number.isFinite(health))) throw new Error('Повреждённые данные камня');
      const [mapId, kind, maxHealth, armor, tags] = preset;
      tile = { id: `${mapId}:${x}:${y}`, mapId, position: { x, y }, kind, health: health ?? maxHealth, maxHealth, armor, tags: [...tags] };
    } else {
      if (!row || typeof row.id !== 'string') throw new Error('Повреждённые данные камня');
      tile = row;
    }
    if (Object.hasOwn(tiles, tile.id)) throw new Error('Повторяющаяся клетка');
    tiles[tile.id] = tile;
  }
  return tiles;
}

function convertTiles(container: Record<string, unknown>, compact: boolean): void {
  const value = container.tiles;
  if (!value || typeof value !== 'object') throw new Error('Отсутствует карта');
  if (compact) container.tiles = packTiles(value as Record<string, TileState>);
  else if ((value as { format?: unknown }).format === 'tiles-v1') container.tiles = unpackTiles(value as PackedTiles);
  else if (Object.hasOwn(value, 'format')) throw new Error('Неизвестный формат карты');
}

export function serializeGameState(state: GameState): string {
  const copy = structuredClone(state) as unknown as Record<string, unknown>;
  convertTiles(copy, true);
  const run = (copy.moduleData as Record<string, unknown>)?.run as Record<string, unknown> | undefined;
  if (run?.backup && typeof run.backup === 'object') convertTiles(run.backup as Record<string, unknown>, true);
  return JSON.stringify(copy);
}

export function parseGameState(raw: string): GameState {
  const data: unknown = JSON.parse(raw);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Неверное сохранение');
  const copy = data as Record<string, unknown>;
  convertTiles(copy, false);
  const run = (copy.moduleData as Record<string, unknown> | undefined)?.run as Record<string, unknown> | undefined;
  if (run?.backup && typeof run.backup === 'object') convertTiles(run.backup as Record<string, unknown>, false);
  return copy as unknown as GameState;
}
