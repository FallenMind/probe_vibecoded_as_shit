import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
after(() => server.close());
const { serializeGameState, parseGameState } = await server.ssrLoadModule('/src/game/runtime/saveCodec.ts');

test('карты и резервная карта сохраняются без потери повреждений, тегов и особых клеток', () => {
  const tiles = {};
  for (let y = 0; y < 25; y++) for (let x = 0; x < 25; x++) {
    const id = `layer:4:${x}:${y}`;
    tiles[id] = { id, mapId: 'layer:4', position: { x, y }, kind: 'stone', health: x === 0 ? 1.23456789 : 100, maxHealth: 100, armor: 0, tags: x === 0 ? ['burning', 'earth-marked'] : [] };
  }
  tiles.custom = { id: 'custom', mapId: 'layer:4', position: { x: 1, y: 2 }, kind: 'boundary', health: 4, maxHealth: 9, armor: 0, tags: ['boundary-gate'], custom: 'keep' };
  const state = { version: 1, tiles, moduleData: { run: { backup: { tiles: structuredClone(tiles) } } } };
  const raw = JSON.stringify(state), packed = serializeGameState(state);
  assert.deepEqual(parseGameState(packed), state);
  assert.deepEqual(parseGameState(raw), state);
  assert.ok(packed.length < raw.length * 0.4, `${packed.length} / ${raw.length}`);
});

test('повреждённый формат карты отклоняется', () => {
  assert.throws(() => parseGameState(JSON.stringify({ tiles: { format: 'tiles-v1', presets: [], cells: [[0, 0, 7, null]] } })));
});
