import { tr } from '../core/i18n';
import { heightAt, normalAt, withPond, pondReach, buried, type PondDef } from '../world/terrain';
import { land } from '../world/land';
import { pathDistance, forEachBlocker } from '../world/layout';
import { POND_SIZE, isBeachLamp, isBeachTree, isWaterProp, shapesTerrain, type Entity } from './entities';
import { footprintSDF, footprintSamples, footprintGrid, footprintAABB, rectsOverlap, circleRect, type Pose, type Rect, type Shape } from './shapes';

// ---------------------------------------------------------------------------
// 能不能放在这里：不下海、不太陡、不压小路、不和别的东西挤在一起，
// 池塘挖地不能把旁边已经摆好的池塘或房块带歪。
// ---------------------------------------------------------------------------

export interface Verdict {
  ok: boolean;
  reason?: string;
}

const OK: Verdict = { ok: true };
const no = (reason: string): Verdict => ({ ok: false, reason });

/** 房块（小镇格子）的占地：由玩法层注册 */
export const townHooks = {
  /** 这一点离房块多近算占着：margin 对房子本身，flat 对门口台阶与踏脚石 */
  covers: (_x: number, _z: number, _margin: number, _flat?: number): boolean => false,
  /** 房块与门口台阶脚下的地面采样点：[x, z, 地面最多能涨到的高度] */
  samples: (_area: Rect): [number, number, number][] => [],
};

/** 只看房块：树、花丛放在这里会不会顶到房子（让位用） */
export function townConflict(e: Entity, p: Pose): Verdict {
  if (e.kind === 'tree') {
    // 树冠不伸进屋檐（屋檐比墙多出 0.4 米）
    if (townHooks.covers(p.x, p.z, 0.4 + Math.max(0.6, e.canopy * 0.8), 0.35)) return no(tr('树冠会碰到房子', 'Too close to a building'));
  } else if (e.kind === 'flowers') {
    if (townHooks.covers(p.x, p.z, 0.75, 0.45)) return no(tr('和房子挤在一起了', 'Too close to a building'));
  } else {
    for (const [x, z] of footprintGrid(p, e.shapes, 0.5)) if (townHooks.covers(x, z, 0.45)) return no(tr('离房子太近了', 'Too close to a building'));
  }
  return OK;
}

export function pondFor(e: Entity, p: Pose): PondDef {
  return { id: e.id, x: p.x, z: p.z, rx: POND_SIZE.rx, rz: POND_SIZE.rz, rot: p.rot, level: heightAt(p.x, p.z) - 0.32 };
}

/** 池塘改动地形的影响范围 */
export function pondRect(q: PondDef): Rect {
  return circleRect(q.x, q.z, pondReach(q));
}

/** 玩家已摆好的、会塑形地形的物件：它们的边界也要护着 */
function dynamicGuards(others: Entity[], area: Rect, cb: (x: number, z: number) => boolean): boolean {
  for (const o of others) {
    if (!o.attached || o.lifted || !shapesTerrain(o)) continue;
    const pose = o.state;
    if (!rectsOverlap(footprintAABB(pose, o.shapes, 0.3), area)) continue;
    for (const [x, z] of footprintSamples(pose, o.shapes, 0.45)) if (!cb(x, z)) return false;
  }
  return true;
}

export function checkPlacement(e: Entity, p: Pose, all: Entity[]): Verdict {
  const kind = e.kind;
  const waterProp = isWaterProp(e);
  const shapes: Shape[] = e.shapes;
  const box = footprintAABB(p, shapes, 0.4);

  if (waterProp) {
    // 水上奇观（水中鸟居 / 湖心小亭 / 游湖天鹅船 / 许愿河灯群）：放在人工湖、运河、温泉或浅海里！
    const inPaintedWater = land.waterWeight(p.x, p.z) > 0.28 || land.waterLevelAt(p.x, p.z) !== null;
    const h = heightAt(p.x, p.z);
    const inSea = h <= 0.35 && h >= -4.2;
    if (!inPaintedWater && !inSea) return no(tr('要放在人工湖、运河或浅海里哦', 'Place on a pond, canal, or shallow sea'));
    const samples = footprintSamples(p, shapes, 0.35);
    for (const [x, z] of samples) {
      if (pathDistance(x, z) < 0.05) return no(tr('会挡住桥面和小路', 'Blocks a bridge or path'));
    }
    for (const o of all) {
      if (o === e || !o.attached || o.lifted) continue;
      const ob = footprintAABB(o.state, o.shapes, 0.4);
      if (!rectsOverlap(ob, box)) continue;
      for (const [x, z] of samples) if (footprintSDF(o.state, o.shapes, x, z) < 0.08) return no(tr('和旁边的东西挤在一起了', 'Overlaps another object'));
    }
    return OK;
  }

  // 陆地与坡度：树、花、池塘要长在草地里（海边椰子树与沙滩遮阳伞躺椅专门允许放在金色沙滩上！）
  let hmin = Infinity;
  let hmax = -Infinity;
  const beachOk = isBeachTree(e) || isBeachLamp(e);
  for (const [x, z] of footprintGrid(p, shapes, 0.5)) {
    const h = heightAt(x, z);
    const minH = beachOk ? 0.14 : kind === 'lamp' ? 0.22 : 0.42;
    if (h < minH) return no(kind === 'pond' ? tr('池塘要挖在草地上', 'Ponds must be placed on land') : tr('离海水太近啦', 'Too close to the sea'));
    if (land.waterWeight(x, z) > 0.32) return no(tr('这里已经是一片水域啦', 'Already water here'));
    hmin = Math.min(hmin, h);
    hmax = Math.max(hmax, h);
  }
  if (kind === 'pond') {
    if (hmax - hmin > 1.0) return no(tr('这里太陡了，池塘会漏水的', 'Too steep for a pond'));
  } else if (normalAt(p.x, p.z).y < 0.8) return no(tr('这里太陡了', 'Ground is too steep'));

  // 小路（路灯可以贴着路边放，其余物件不压路面）
  const samples = footprintSamples(p, shapes, 0.3);
  const pathGap = kind === 'lamp' ? 0.0 : kind === 'tree' || kind === 'flowers' ? 0.12 : 0.3;
  for (const [x, z] of samples) {
    if (pathDistance(x, z) < pathGap) return no(tr('会挡住小路', 'Blocks a path'));
  }

  // 岛上的石头、海滨草
  let hit: Verdict | null = null;
  const reach = Math.max(e.canopy, 0.5);
  const shaping = kind === 'pond';
  forEachBlocker(box.x0 - reach, box.z0 - reach, box.x1 + reach, box.z1 + reach, (b) => {
    if (hit) return;
    if (!b.soft) {
      // 海滨草、小卵石会让位（被压住时自动收起）
      if (shaping && b.r <= 0.26) return;
      // 被新土埋住的沙滩礁石、海滨草
      if (buried(b.h0, b.x, b.z)) return;
      if (footprintSDF(p, shapes, b.x, b.z) < b.r * 0.8 + 0.08) hit = no(tr('和旁边的东西挤在一起了', 'Overlaps another object'));
    } else if (kind === 'tree' && Math.hypot(b.x - p.x, b.z - p.z) < Math.max(1.1, (b.r + e.canopy) * 0.42)) {
      hit = no(tr('离别的树太近了', 'Too close to another tree'));
    }
  });
  if (hit) return hit;

  // 玩家与岛上已经有的树、花丛、池塘
  for (const o of all) {
    if (o === e || !o.attached || o.lifted) continue;
    const ob = footprintAABB(o.state, o.shapes, 0.4 + o.canopy);
    if (!rectsOverlap(ob, { x0: box.x0 - e.canopy, z0: box.z0 - e.canopy, x1: box.x1 + e.canopy, z1: box.z1 + e.canopy })) continue;
    for (const [x, z] of samples) if (footprintSDF(o.state, o.shapes, x, z) < 0.12) return no(tr('和旁边的东西挤在一起了', 'Overlaps another object'));
    for (const [x, z] of footprintSamples(o.state, o.shapes, 0.3)) if (footprintSDF(p, shapes, x, z) < 0.12) return no(tr('和旁边的东西挤在一起了', 'Overlaps another object'));
    if (kind === 'tree' && o.kind === 'tree' && Math.hypot(o.state.x - p.x, o.state.z - p.z) < Math.max(1.1, (e.canopy + o.canopy) * 0.42)) return no(tr('离别的树太近了', 'Too close to another tree'));
  }

  // 房块
  const t = townConflict(e, p);
  if (!t.ok) return t;

  // 挖池塘：不能带动旁边的池塘和房块
  if (kind === 'pond') {
    const def = pondFor(e, p);
    const area = pondRect(def);
    const shaped = (x: number, z: number) => withPond(def, x, z, heightAt(x, z));
    const okDyn = dynamicGuards(
      all.filter((o) => o !== e),
      area,
      (x, z) => Math.abs(shaped(x, z) - heightAt(x, z)) < 0.02,
    );
    if (!okDyn) return no(tr('离别的池塘太近了', 'Too close to another pond'));
    // 池塘会把地面压低：房块脚下的地面一点都不能动
    for (const [x, z] of townHooks.samples(area)) if (Math.abs(shaped(x, z) - heightAt(x, z)) > 0.02) return no(tr('离房子太近了', 'Too close to a building'));
  }
  return OK;
}
