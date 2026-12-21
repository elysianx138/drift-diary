import * as THREE from 'three';
import { GeoBuilder } from '../core/geo';
import { heightAt, buried } from '../world/terrain';

// ---------------------------------------------------------------------------
// 自然景物层：树、灌木、岩石、海滨草这类散落在地上的东西。
// 每件都记下自己的落脚点，按空间分块合并成少量网格；地形被改动后，
// 受影响的景物重新贴地，只重建它们所在的那几块。
// ---------------------------------------------------------------------------

const CHUNK = 16.5;

interface Item {
  geo: THREE.BufferGeometry;
  /** 放置时的完整变换 */
  m: THREE.Matrix4;
  ax: number;
  az: number;
  /** 放置时落脚点的地面高度 */
  baseH: number;
  /** 当前相对放置时的抬升 */
  dy: number;
  /** 被玩家的建筑、池塘压住时先收起来（挪走后再长回来） */
  hidden: boolean;
  owner: number;
  chunk: number;
}

interface Chunk {
  items: Item[];
  mesh: THREE.Mesh | null;
  dirty: boolean;
}

const _t = new THREE.Matrix4();

export class SceneryLayer {
  readonly group = new THREE.Group();
  private chunks = new Map<number, Chunk>();

  constructor(
    private material: THREE.Material,
    private name: string,
    private attrNames: string[] = [],
  ) {
    this.group.name = name;
  }

  private chunkKey(x: number, z: number): number {
    return (Math.floor(x / CHUNK) + 32768) * 65536 + (Math.floor(z / CHUNK) + 32768);
  }

  /** 登记一件景物；ax/az 是它在地面上的落脚点 */
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4, ax: number, az: number, owner = 0): void {
    const key = this.chunkKey(ax, az);
    let ch = this.chunks.get(key);
    if (!ch) this.chunks.set(key, (ch = { items: [], mesh: null, dirty: true }));
    ch.items.push({ geo, m: m.clone(), ax, az, baseH: heightAt(ax, az), dy: 0, hidden: false, owner, chunk: key });
    ch.dirty = true;
  }

  /** 移除某次扩岛自动长出来的景物 */
  removeOwner(owner: number): void {
    for (const ch of this.chunks.values()) {
      const kept = ch.items.filter((it) => it.owner !== owner);
      if (kept.length !== ch.items.length) {
        ch.items = kept;
        ch.dirty = true;
      }
    }
  }

  /** 区域内的景物重新贴地；hidden 判断哪些被压住了 */
  resnap(x0: number, z0: number, x1: number, z1: number, hidden?: (x: number, z: number) => boolean): void {
    for (const ch of this.chunks.values()) {
      for (const it of ch.items) {
        if (it.ax < x0 || it.ax > x1 || it.az < z0 || it.az > z1) continue;
        const hide = buried(it.baseH, it.ax, it.az) || (hidden ? hidden(it.ax, it.az) : false);
        if (hide !== it.hidden) {
          it.hidden = hide;
          ch.dirty = true;
        }
        const dy = heightAt(it.ax, it.az) - it.baseH;
        if (Math.abs(dy - it.dy) < 1e-4) continue;
        it.dy = dy;
        ch.dirty = true;
      }
    }
  }

  /** 遍历区域内的景物落脚点（判断占位、守护用） */
  forEachIn(x0: number, z0: number, x1: number, z1: number, cb: (x: number, z: number, owner: number) => void): void {
    for (const ch of this.chunks.values()) {
      for (const it of ch.items) if (it.ax >= x0 && it.ax <= x1 && it.az >= z0 && it.az <= z1) cb(it.ax, it.az, it.owner);
    }
  }

  /** 重建所有标脏的分块 */
  flush(): void {
    for (const ch of this.chunks.values()) {
      if (!ch.dirty) continue;
      ch.dirty = false;
      if (ch.mesh) {
        this.group.remove(ch.mesh);
        ch.mesh.geometry.dispose();
        ch.mesh = null;
      }
      const shown = ch.items.filter((it) => !it.hidden);
      if (!shown.length) continue;
      const b = new GeoBuilder(this.attrNames);
      for (const it of shown) {
        const m = it.dy === 0 ? it.m : _t.makeTranslation(0, it.dy, 0).multiply(it.m);
        b.add(it.geo, { m, keep: true });
      }
      const mesh = new THREE.Mesh(b.build(), this.material);
      mesh.name = this.name;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      ch.mesh = mesh;
      this.group.add(mesh);
    }
  }
}
