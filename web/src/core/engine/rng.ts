/**
 * 游戏 RNG 的精确移植（按 sts2.dll 反编译结果，不是猜的）。
 *
 * 对应 C# 侧：
 *   MegaCrit.Sts2.Core.Random.MegaRandom  → xoshiro256**（4 个 ulong 状态，Splitmix64 播种）
 *   MegaCrit.Sts2.Core.Random.Rng         → 带 counter 的封装
 *   MegaCrit.Sts2.Core.Helpers.StringHelper.GetDeterministicHashCode → XXHash64(str, seed=0)
 *   MegaCrit.Sts2.Core.Runs.RunRngSet     → Seed = XXHash64(种子文本)，各流 = Rng(Seed, snake_case(枚举名))
 *
 * 三个容易踩错的地方：
 *   1. 哈希是 XXHash64（64 位），不是老的 int 版 GetDeterministicHashCodeOld。
 *      老版本只用于 "old" 前缀的旧存档种子。
 *   2. MegaRandom 是 xoshiro256**，不是 .NET Random 的 CompatPrng。
 *   3. UnstableShuffle 会先用 rng.NextUnsignedLong() 重新播种一个子 RNG 再做 Fisher-Yates，
 *      不是直接用原 RNG 洗。
 *
 * JS 没有原生 64 位整数，这里统一用 BigInt。
 */

const MASK64 = (1n << 64n) - 1n;

function rotl64(x: bigint, r: bigint): bigint {
  return ((x << r) | (x >> (64n - r))) & MASK64;
}

/* ------------------------------------------------------------------ */
/* XXHash64                                                            */
/* ------------------------------------------------------------------ */

const P1 = 11400714785074694791n;
const P2 = 14029467366897019727n;
const P3 = 1609587929392839161n;
const P4 = 9650029242287828579n;
const P5 = 2870177450012600261n;

function readU64LE(buf: Uint8Array, at: number): bigint {
  let v = 0n;
  for (let i = 7; i >= 0; i -= 1) v = (v << 8n) | BigInt(buf[at + i] as number);
  return v;
}

function readU32LE(buf: Uint8Array, at: number): bigint {
  return (
    BigInt(buf[at] as number) |
    (BigInt(buf[at + 1] as number) << 8n) |
    (BigInt(buf[at + 2] as number) << 16n) |
    (BigInt(buf[at + 3] as number) << 24n)
  );
}

function xxhRound(acc: bigint, lane: bigint): bigint {
  const a = (acc + lane * P2) & MASK64;
  return (rotl64(a, 31n) * P1) & MASK64;
}

function xxhMergeRound(acc: bigint, val: bigint): bigint {
  const a = acc ^ xxhRound(0n, val);
  return ((a * P1) + P4) & MASK64;
}

/** XXHash64，与 C# 的 XxHash64.HashToUInt64(span, 0) 一致 */
export function xxhash64(data: Uint8Array, seed = 0n): bigint {
  const len = data.length;
  let i = 0;
  let h: bigint;

  if (len >= 32) {
    let v1 = (seed + P1 + P2) & MASK64;
    let v2 = (seed + P2) & MASK64;
    let v3 = seed & MASK64;
    let v4 = (seed - P1) & MASK64;

    while (i <= len - 32) {
      v1 = xxhRound(v1, readU64LE(data, i));
      v2 = xxhRound(v2, readU64LE(data, i + 8));
      v3 = xxhRound(v3, readU64LE(data, i + 16));
      v4 = xxhRound(v4, readU64LE(data, i + 24));
      i += 32;
    }

    h = (rotl64(v1, 1n) + rotl64(v2, 7n) + rotl64(v3, 12n) + rotl64(v4, 18n)) & MASK64;
    h = xxhMergeRound(h, v1);
    h = xxhMergeRound(h, v2);
    h = xxhMergeRound(h, v3);
    h = xxhMergeRound(h, v4);
  } else {
    h = (seed + P5) & MASK64;
  }

  h = (h + BigInt(len)) & MASK64;

  while (i <= len - 8) {
    const k = xxhRound(0n, readU64LE(data, i));
    h = ((rotl64(h ^ k, 27n) * P1) + P4) & MASK64;
    i += 8;
  }

  if (i <= len - 4) {
    h = ((rotl64(h ^ ((readU32LE(data, i) * P1) & MASK64), 23n) * P2) + P3) & MASK64;
    i += 4;
  }

  while (i < len) {
    h = (rotl64(h ^ ((BigInt(data[i] as number) * P5) & MASK64), 11n) * P1) & MASK64;
    i += 1;
  }

  h ^= h >> 33n;
  h = (h * P2) & MASK64;
  h ^= h >> 29n;
  h = (h * P3) & MASK64;
  h ^= h >> 32n;
  return h & MASK64;
}

const utf8 = new TextEncoder();

/** C# StringHelper.GetDeterministicHashCode：UTF-8 字节的 XXHash64，seed=0 */
export function deterministicHash(text: string): bigint {
  return xxhash64(utf8.encode(text), 0n);
}

/** C# StringHelper.SnakeCase：UpFront → up_front */
export function snakeCase(text: string): string {
  return text.replace(/(?<=[a-z0-9])(?=[A-Z])/g, '_').toLowerCase();
}

/* ------------------------------------------------------------------ */
/* xoshiro256**                                                        */
/* ------------------------------------------------------------------ */

function splitmix64(state: bigint): [bigint, bigint] {
  const next = (state + 11400714819323198485n) & MASK64;
  let z = next;
  z = ((z ^ (z >> 30n)) * 13787848793156543929n) & MASK64;
  z = ((z ^ (z >> 27n)) * 10723151780598845931n) & MASK64;
  return [next, (z ^ (z >> 31n)) & MASK64];
}

/** MegaCrit.Sts2.Core.Random.MegaRandom */
export class MegaRandom {
  private s0 = 0n;
  private s1 = 0n;
  private s2 = 0n;
  private s3 = 0n;

  constructor(seed: bigint) {
    let state = seed & MASK64;
    let v: bigint;
    [state, v] = splitmix64(state);
    this.s0 = v;
    [state, v] = splitmix64(state);
    this.s1 = v;
    [state, v] = splitmix64(state);
    this.s2 = v;
    [state, v] = splitmix64(state);
    this.s3 = v;
  }

  /** 基础采样：xoshiro256** 的一步 */
  nextULongInner(): bigint {
    const s = this.s0;
    const s1 = this.s1;
    const s2 = this.s2;
    const s3 = this.s3;

    const result = (rotl64((s1 * 5n) & MASK64, 7n) * 9n) & MASK64;
    const t = (s1 << 17n) & MASK64;

    const n2 = s2 ^ s;
    const n3 = s3 ^ s1;
    const n1 = s1 ^ n2;
    const n0 = s ^ n3;
    const m2 = n2 ^ t;
    const m3 = rotl64(n3, 45n);

    this.s0 = n0;
    this.s1 = n1;
    this.s2 = m2;
    this.s3 = m3;
    return result;
  }

  /** [0, 1) 的 double，取高 53 位 */
  nextDouble(): number {
    return Number(this.nextULongInner() >> 11n) * 1.1102230246251565e-16;
  }

  /** C# NextInner：向下取整的 double 乘法 */
  nextInner(maxValue: number): number {
    return Math.trunc(this.nextDouble() * maxValue);
  }
}

/* ------------------------------------------------------------------ */
/* Rng：带 counter 的封装                                              */
/* ------------------------------------------------------------------ */

/** C# Math.Round 的默认行为：中点取偶数 */
function roundHalfEven(x: number): number {
  const floor = Math.floor(x);
  const diff = x - floor;
  if (diff > 0.5) return floor + 1;
  if (diff < 0.5) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}

export class GameRng {
  /** 派生后的实际种子（含 salt 偏移） */
  readonly seed: bigint;
  /** 已消耗的采样次数，仅用于调试 */
  counter = 0;

  private readonly random: MegaRandom;

  /**
   * @param seed 种子值（ulong）
   * @param salt 可选的流名，会加上 XXHash64(salt)，对应 C# 的 new Rng(seed, name)
   */
  constructor(seed: bigint | number, salt?: string) {
    let value = typeof seed === 'bigint' ? seed & MASK64 : BigInt(Math.trunc(seed)) & MASK64;
    if (salt !== undefined) {
      value = (value + deterministicHash(salt)) & MASK64;
    }
    this.seed = value;
    this.random = new MegaRandom(value);
  }

  nextULong(): bigint {
    this.counter += 1;
    return this.random.nextULongInner();
  }

  /** C# Rng.NextBool = _random.Next(2) == 0，不是位测试 */
  nextBool(): boolean {
    this.counter += 1;
    return this.random.nextInner(2) === 0;
  }

  /** [0, maxExclusive) */
  nextInt(maxExclusive: number): number {
    this.counter += 1;
    return this.random.nextInner(maxExclusive);
  }

  /** [minInclusive, maxExclusive) */
  nextIntRange(minInclusive: number, maxExclusive: number): number {
    this.counter += 1;
    return this.random.nextInner(maxExclusive - minInclusive) + minInclusive;
  }

  nextDouble(): number {
    this.counter += 1;
    return this.random.nextDouble();
  }

  /** C# Rng.NextFloat：float(NextDouble() * (max-min) + min) */
  nextFloat(max = 1): number {
    this.counter += 1;
    return Math.fround(this.random.nextDouble() * max);
  }

  /**
   * C# Rng.NextGaussianInt：Box-Muller 加拒绝采样。
   * 注意 C# Math.Round 是银行家舍入（四舍六入五成双），JS 的 Math.round 是 0.5 向上，
   * 两者在 .5 处结果不同，必须自己实现。
   */
  nextGaussianInt(mean: number, stdDev: number, min: number, max: number): number {
    let value: number;
    do {
      const a = 1 - this.nextDouble();
      const b = 1 - this.nextDouble();
      const normal = Math.sqrt(-2 * Math.log(a)) * Math.sin(Math.PI * 2 * b);
      value = roundHalfEven(mean + stdDev * normal);
    } while (value < min || value > max);
    return value;
  }

  nextItem<T>(items: readonly T[]): T | undefined {
    if (items.length === 0) return undefined;
    return items[this.nextInt(items.length)];
  }

  /**
   * C# ListExtensions.UnstableShuffle：先用 NextUnsignedLong() 重新播种一个子 RNG，
   * 再用子 RNG 做倒序 Fisher-Yates。直接用原 RNG 洗会得到不同结果。
   */
  shuffle<T>(list: T[]): T[] {
    const sub = new GameRng(this.nextULong());
    let n = list.length;
    while (n > 1) {
      n -= 1;
      const j = sub.nextInt(n + 1);
      const tmp = list[n] as T;
      list[n] = list[j] as T;
      list[j] = tmp;
    }
    return list;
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
