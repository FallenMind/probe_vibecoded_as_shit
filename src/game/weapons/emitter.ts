import type { WeaponContext, WeaponResult } from '../core/contracts';
import type { DeepReadonly, TileState } from '../core/model';
import { BaseWeapon } from './base';

export class Emitter extends BaseWeapon {
  readonly id = 'emitter';
  readonly control = 'autonomous' as const;
  protected readonly delivery = 'beam' as const;
  private targetId: string | undefined;
  private targetClock = 0;
  tick(context: WeaponContext): WeaponResult {
    const runtime = { ...context.runtime };
    const result: WeaponResult = { runtime, movement: null, attacks: [] };
    if (!this.config.enabled || !runtime.enabled || !context.character.enabled || context.seconds <= 0) return result;
    this.targetClock -= context.seconds;
    let target = context.tiles.find(tile => tile.id === this.targetId && tile.health > 0 && tile.mapId === context.character.mapId);
    if (!target || this.targetClock <= 0) {
      target = this.selectTarget(context);
      this.targetId = target?.id;
      this.targetClock = Math.max(0.1, this.config.beam.retargetSeconds);
    }
    if (!target) return result;
    const speed = context.resolveStat?.(context.character.attackSpeed, ['character.attackSpeed', 'weapon.attackSpeed', 'weapon.emitter.attackSpeed']) ?? context.character.attackSpeed;
    const plan = this.createPlan(context, target, false, speed);
    const factor = context.seconds * Math.max(0, speed) / this.config.attackIntervalSeconds;
    plan.direct.damage *= factor;
    for (const area of plan.splash) area.damage *= factor;
    result.attacks.push(plan);
    return result;
  }
  protected selectTarget(context: WeaponContext): DeepReadonly<TileState> | undefined {
    const tiles = context.tiles.filter(tile => tile.mapId === context.character.mapId && tile.health > 0);
    if (!tiles.length) return undefined;
    const rearY = Math.max(...tiles.map(tile => tile.position.y));
    const search = this.config.area.radius * this.config.beam.searchRadiusMultiplier;
    const grid = new Map(tiles.map(tile => [`${tile.position.x}:${tile.position.y}`, tile]));
    let best: DeepReadonly<TileState> | undefined;
    let bestScore = -1;
    const radius = Math.ceil(this.config.area.radius);
    for (const tile of tiles) {
      if (rearY - tile.position.y > search) continue;
      let score = 0;
      for (let y = -radius; y <= radius; y++) for (let x = -radius; x <= radius; x++) {
        if (Math.hypot(x, y) > this.config.area.radius) continue;
        score += grid.get(`${tile.position.x + x}:${tile.position.y + y}`)?.health ?? 0;
      }
      if (score > bestScore || (score === bestScore && best && tile.position.y > best.position.y)) { best = tile; bestScore = score; }
    }
    return best;
  }
}
