import * as THREE from 'three';
import { GeoBuilder } from '../core/geo';
import { M } from '../render/materials';
import type { Entity } from './entities';

// ---------------------------------------------------------------------------
// 静态合批：没人碰的树和灌木按区块并成少量网格（和最初的小岛一样），
// 选中、拖动、删除时再把那一株单独拿出来。整座岛几十株植物也只要十来次绘制。
// ---------------------------------------------------------------------------

const CHUNK = 8;

interface Chunk {
  ents: Set<Entity>;
  meshes: THREE.Mesh[];
  dirty: boolean;
}

/** 能并进批次的网格：普通网格、木头、实心叶冠或叶片卡片材质 */
function batchable(e: Entity): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  e.body.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh) return;
    if (m.material === M.wood || m.material === M.foliage || m.material === M.leafCard) out.push(m);
  });
  return out;
}

export class Batcher {
  readonly group = new THREE.Group();
  private chunks = new Map<number, Chunk>();
  private where = new Map<Entity, number>();

  constructor(private scene: THREE.Scene) {
    this.group.name = 'plant-batches';
    scene.add(this.group);
  }

  private key(x: number, z: number): number {
    return (Math.floor(x / CHUNK) + 128) * 256 + (Math.floor(z / CHUNK) + 128);
  }

  has(e: Entity): boolean {
    return this.where.has(e);
  }

  /** 并进批次：它自己的这些网格隐藏起来（只剩实例化的花之类的留在场景里） */
  add(e: Entity): void {
    if (this.where.has(e)) return;
    const meshes = batchable(e);
    if (!meshes.length) return;
    const k = this.key(e.state.x, e.state.z);
    let ch = this.chunks.get(k);
    if (!ch) this.chunks.set(k, (ch = { ents: new Set(), meshes: [], dirty: true }));
    ch.ents.add(e);
    ch.dirty = true;
    this.where.set(e, k);
    for (const m of meshes) m.visible = false;
    // 整株都并进去了，就把根节点也拿出场景（少一点遍历）
    let rest = false;
    e.body.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.visible) rest = true;
    });
    if (!rest && e.root.parent) this.scene.remove(e.root);
  }

  /** 拿出来单独显示 */
  remove(e: Entity): void {
    const k = this.where.get(e);
    if (k === undefined) return;
    this.where.delete(e);
    const ch = this.chunks.get(k)!;
    ch.ents.delete(e);
    ch.dirty = true;
    for (const m of batchable(e)) m.visible = true;
    if (e.attached && !e.root.parent) this.scene.add(e.root);
  }

  /** 位置变了（重新贴地）：所在批次要重建 */
  touch(e: Entity): void {
    const k = this.where.get(e);
    if (k === undefined) return;
    const nk = this.key(e.state.x, e.state.z);
    if (nk !== k) {
      this.remove(e);
      this.add(e);
    } else this.chunks.get(k)!.dirty = true;
  }

  flush(): void {
    for (const ch of this.chunks.values()) {
      if (!ch.dirty) continue;
      ch.dirty = false;
      for (const m of ch.meshes) {
        this.group.remove(m);
        m.geometry.dispose();
      }
      ch.meshes = [];
      if (!ch.ents.size) continue;
      const wood = new GeoBuilder();
      const leaves = new GeoBuilder(['wind']);
      const cards = new GeoBuilder(['wind'], true);
      for (const e of ch.ents) {
        e.root.updateMatrixWorld(true);
        for (const m of batchable(e)) {
          const dst = m.material === M.wood ? wood : m.material === M.leafCard ? cards : leaves;
          dst.add(m.geometry, { m: m.matrixWorld, keep: true });
        }
      }
      for (const [b, mat, name, bakeAO] of [
        [wood, M.wood, 'tree-wood', true],
        [leaves, M.foliage, 'tree-leaves', true],
        [cards, M.leafCard, 'tree-leaf-cards', false],
      ] as const) {
        if (!b.count) continue;
        const mesh = new THREE.Mesh(b.build(bakeAO), mat);
        mesh.name = name;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        ch.meshes.push(mesh);
        this.group.add(mesh);
      }
    }
  }
}
