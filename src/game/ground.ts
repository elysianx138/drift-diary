import { heightAt, type Terrain } from '../world/terrain';
import { ellipseDistance } from '../world/layout';
import { groundClaims, type FlowerField } from '../nature/grass';
import type { WorldHandles } from '../world/world';
import type { Town } from '../town/town';
import type { Rect } from './shapes';
import type { Entity } from './entities';

// ---------------------------------------------------------------------------
// 地面编排：地形一改动，草、花、树、石头、玩家摆的小物件都跟着重新贴地。
// ---------------------------------------------------------------------------

export class Ground {
  /** 扩岛时长出来的花田 */
  readonly extraFlowers: FlowerField[] = [];
  /** 由玩法层提供：把一个不塑形的物件（树、花丛）重新贴到地面 */
  snapEntity: (e: Entity) => void = () => {};
  /** 景物层重建完成后（玩法层顺带重建植物合批） */
  onFlush: () => void = () => {};
  /** 一块地面刷新完（小镇格子要重新判断能不能盖、房子要不要重新找平） */
  onRefresh: (r: Rect) => void = () => {};
  /** 一块地面刷新完（小路要重新贴地、路边点缀避开新房子） */
  onRefreshRoads: (r: Rect, heightChanged?: boolean) => void = () => {};
  /** 升降动画落定后（扩岛装饰此时才长出来） */
  onSettled: (r: Rect) => void = () => {};
  /** 小镇房块：也占地、也让草和花让位 */
  town: Town | null = null;

  constructor(
    private terrain: Terrain,
    private world: WorldHandles,
    private entities: () => Entity[],
  ) {
    groundClaims.test = (x, z) => this.claimed(x, z);
    terrain.onSettled = (r) => {
      this.refresh(r);
      this.flush();
      this.onSettled(r);
    };
  }

  /** 这一点被房块或池塘占着（不长草、花收起）；margin 给有体积的景物多留一点 */
  claimed(x: number, z: number, margin = 0): boolean {
    for (const e of this.entities()) {
      if (!e.attached || e.lifted || !e.pond) continue;
      if (Math.abs(x - e.pond.x) < 3.6 + margin && Math.abs(z - e.pond.z) < 3.6 + margin && ellipseDistance(e.pond, x, z) < 0.25 + margin) return true;
    }
    return this.town !== null && this.town.covers(x, z, margin);
  }

  /** 合并彼此重叠或紧挨着的矩形，避免同一片区域重复重算地表颜色、重刷花草和路块 */
  private coalesce(rects: Rect[]): Rect[] {
    if (rects.length <= 1) return rects;
    const out: Rect[] = rects.map((r) => ({ ...r }));
    let merged = true;
    while (merged && out.length > 1) {
      merged = false;
      for (let i = 0; i < out.length; i++) {
        for (let j = i + 1; j < out.length; j++) {
          const a = out[i];
          const b = out[j];
          if (a.x1 + 1 >= b.x0 && a.x0 - 1 <= b.x1 && a.z1 + 1 >= b.z0 && a.z0 - 1 <= b.z1) {
            a.x0 = Math.min(a.x0, b.x0);
            a.z0 = Math.min(a.z0, b.z0);
            a.x1 = Math.max(a.x1, b.x1);
            a.z1 = Math.max(a.z1, b.z1);
            out.splice(j, 1);
            merged = true;
            break;
          }
        }
        if (merged) break;
      }
    }
    return out;
  }

  /** 重烘地形；animate 为真时由升降动画落定后再刷新地上的一切 */
  commit(rects: Rect[], animate = false): void {
    const list = this.coalesce(rects);
    for (const r of list) this.terrain.rebake(r, animate);
    if (!animate) {
      for (const r of list) this.refresh(r);
      this.flush();
    } else {
      // 目标高度已经变了：小镇格子的锁立即失效，后续点击马上看到新地形
      this.town?.invalidateLocks();
    }
  }

  /** 高度没变、只是地上多了 / 少了房块或小路：重算地表颜色，草花景物跟着让位或长回来（不重贴未变高度的树木合批） */
  recolor(rects: Rect[]): void {
    const list = this.coalesce(rects);
    for (const r of list) this.terrain.recolor(r);
    let any = false;
    for (const r of list) {
      if (this.terrain.animatingIn(r)) continue;
      this.refresh(r, false);
      any = true;
    }
    if (any) this.flush();
  }

  /** 地形已经是新的：让草、花、景物、小物件跟上（heightChanged=false 时跳过树木重贴地与无关路块重建） */
  refresh(r: Rect, heightChanged = true): void {
    const { world } = this;
    world.grass.invalidate(r.x0, r.z0, r.x1, r.z1);
    const hidden = (x: number, z: number) => this.claimed(x, z);
    world.flowers.resnap(r.x0, r.z0, r.x1, r.z1, hidden);
    for (const f of this.extraFlowers) f.resnap(r.x0, r.z0, r.x1, r.z1, hidden);
    // 海滨草、礁石：被建筑或池塘压住就先收起来；海滨草沉进水里也收起来
    const covered = (x: number, z: number) => this.claimed(x, z, 0.35);
    const leafCovered = (x: number, z: number) => covered(x, z) || heightAt(x, z) < 0.35;
    world.planter.woodLayer.resnap(r.x0, r.z0, r.x1, r.z1, covered);
    world.planter.leafLayer.resnap(r.x0, r.z0, r.x1, r.z1, leafCovered);
    world.rocks.resnap(r.x0, r.z0, r.x1, r.z1, covered);
    if (heightChanged) {
      for (const e of this.entities()) {
        if (!e.attached || e.lifted || e.pond) continue;
        const { x, z } = e.state;
        if (x >= r.x0 - 1 && x <= r.x1 + 1 && z >= r.z0 - 1 && z <= r.z1 + 1) this.snapEntity(e);
      }
    }
    this.onRefresh(r);
    this.onRefreshRoads(r, heightChanged);
  }

  flush(): void {
    this.world.planter.woodLayer.flush();
    this.world.planter.leafLayer.flush();
    this.world.rocks.flush();
    this.onFlush();
  }
}
