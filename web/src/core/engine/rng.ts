/**
 * 游戏 RNG 的精确移植。
 *
 * 对应 C# 侧：
 *   SeedModel/Rng/GameRng.cs      → GameRng（.NET Framework 兼容 PRNG）
 *   SeedModel/Collections/GrabBag.cs → GrabBag
 *
 * 关键点：游戏用的是 `new System.Random(unchecked((int)seed))`，在 .NET 6+ 上
 * 走的是 Net5CompatSeedImpl（55 元素种子数组的减法发生器），不是 xoshiro。
 * 这里按 System.Private.CoreLib 的 CompatPrng 逐行复刻，已用 C# 参考实现
 * 对拍 5 个种子的 Next()/Next(100)/NextDouble() 序列。
 */

const INT_MAX = 2147483647;
const INT_MIN = -2147483648;

/** C# string.GetHashCode 的确定性替代实现（SeedModel 里的 GetDeterministicHashCode）。 */
export function deterministicHash(text: string): number {
  let hash1 = 352654597;
  let hash2 = hash1;
  for (let i = 0; i < text.length; i += 2) {
    hash1 = (((hash1 << 5) + hash1) ^ text.charCodeAt(i)) | 0;
    if (i === text.length - 1) break;
    hash2 = (((hash2 << 5) + hash2) ^ text.charCodeAt(i + 1)) | 0;
  }
  return (hash1 + Math.imul(hash2, 1566083941)) | 0;
}

export class GameRng {
  /** 派生后的实际种子（含 salt 偏移） */
  readonly seed: number;
  /** 已消耗的采样次数，仅用于调试 */
  counter = 0;

  private readonly state: Int32Array;
  private inext = 0;
  private inextp = 21;

  constructor(seed: number, salt?: string) {
    let value = seed >>> 0;
    if (salt !== undefined) {
      value = (value + (deterministicHash(salt) >>> 0)) >>> 0;
    }
    this.seed = value;
    this.state = new Int32Array(56);
    this.initialize(value | 0);
  }

  private initialize(seed: number): void {
    const a = this.state;
    const num = seed === INT_MIN ? INT_MAX : Math.abs(seed);
    let num2 = (a[55] = (161803398 - num) | 0);
    let num3 = 1;
    let num4 = 0;

    for (let i = 1; i < 55; i += 1) {
      num4 = (num4 + 21) | 0;
      if (num4 >= 55) num4 -= 55;
      a[num4] = num3;
      num3 = (num2 - num3) | 0;
      if (num3 < 0) num3 = (num3 + INT_MAX) | 0;
      num2 = a[num4] as number;
    }

    for (let j = 1; j < 5; j += 1) {
      for (let k = 1; k < 56; k += 1) {
        let n5 = k + 30;
        if (n5 >= 55) n5 -= 55;
        a[k] = ((a[k] as number) - (a[1 + n5] as number)) | 0;
        if ((a[k] as number) < 0) a[k] = ((a[k] as number) + INT_MAX) | 0;
      }
    }
  }

  private internalSample(): number {
    let inext = this.inext;
    if (++inext >= 56) inext = 1;
    let inextp = this.inextp;
    if (++inextp >= 56) inextp = 1;

    let num = ((this.state[inext] as number) - (this.state[inextp] as number)) | 0;
    if (num === INT_MAX) num -= 1;
    if (num < 0) num = (num + INT_MAX) | 0;

    this.state[inext] = num;
    this.inext = inext;
    this.inextp = inextp;
    return num;
  }

  /** Random.Sample()：InternalSample() * (1 / int.MaxValue) */
  sample(): number {
    return this.internalSample() * 4.656612875245797e-10;
  }

  next(): number {
    this.counter += 1;
    return this.internalSample();
  }

  nextInt(maxExclusive: number): number {
    this.counter += 1;
    return Math.trunc(this.sample() * maxExclusive);
  }

  nextDouble(): number {
    this.counter += 1;
    return this.sample();
  }

  /** 对应 C# 的 NextFloat：先取 double 再截成单精度 */
  nextFloat(): number {
    return Math.fround(this.nextDouble());
  }

  nextBool(): boolean {
    this.counter += 1;
    return Math.trunc(this.sample() * 2) === 0;
  }

  nextItem<T>(items: readonly T[]): T | undefined {
    if (items.length === 0) return undefined;
    return items[this.nextInt(items.length)];
  }

  /** Fisher-Yates，从尾向前，与 GameRng.Shuffle 一致 */
  shuffle<T>(list: T[]): void {
    for (let i = list.length - 1; i > 0; i -= 1) {
      const swapIndex = this.nextInt(i + 1);
      const tmp = list[i] as T;
      list[i] = list[swapIndex] as T;
      list[swapIndex] = tmp;
    }
  }
}

/** 带权抓取袋。游戏里遭遇的权重恒为 1，这里保留权重字段以便对齐原实现。 */
export class GrabBag<T> {
  private entries: { item: T; weight: number }[];
  private totalWeight: number;

  constructor(items: readonly T[] = []) {
    this.entries = items.map((item) => ({ item, weight: 1 }));
    this.totalWeight = items.length;
  }

  get size(): number {
    return this.entries.length;
  }

  any(): boolean {
    return this.entries.length > 0;
  }

  private grabIndex(rng: GameRng): number {
    if (this.entries.length === 0 || this.totalWeight <= 0) return -1;
    const roll = rng.nextDouble() * this.totalWeight;
    let cumulative = 0;
    for (let i = 0; i < this.entries.length; i += 1) {
      cumulative += this.entries[i]!.weight;
      if (roll < cumulative) return i;
    }
    return this.entries.length - 1;
  }

  /**
   * 抓一个并移除。带谓词时：若袋中没有任何满足谓词的项，直接返回 undefined
   * 且不消耗 RNG（对应 GrabBag.GrabAndRemove 的前置 Any 检查）。
   */
  grabAndRemove(rng: GameRng, predicate?: (item: T) => boolean): T | undefined {
    if (predicate && !this.entries.some((entry) => predicate(entry.item))) {
      return undefined;
    }

    let index: number;
    do {
      index = this.grabIndex(rng);
    } while (index >= 0 && predicate !== undefined && !predicate(this.entries[index]!.item));

    if (index < 0) return undefined;
    const [entry] = this.entries.splice(index, 1);
    if (!entry) return undefined;
    this.totalWeight -= entry.weight;
    return entry.item;
  }
}
