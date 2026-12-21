// 可复现的随机数：同一个种子永远生成同一座小岛。
export class Rng {
  private s: number;

  constructor(seed = 1) {
    this.s = seed >>> 0 || 1;
  }

  next(): number {
    // mulberry32
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }

  int(a: number, b: number): number {
    return Math.floor(this.range(a, b + 1));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length) % arr.length];
  }

  /** 近似正态分布，均值 0，标准差 1 */
  gauss(): number {
    let u = 0;
    for (let i = 0; i < 4; i++) u += this.next();
    return (u - 2) * 1.732;
  }

  /** 以 ±amount 抖动 */
  jitter(amount: number): number {
    return (this.next() * 2 - 1) * amount;
  }

  fork(salt: number): Rng {
    return new Rng(Math.floor(this.next() * 1e9) ^ (salt * 2654435761));
  }
}
