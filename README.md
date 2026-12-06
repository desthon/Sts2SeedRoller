# 杀戮尖塔 2 种子筛选器（网页版）

按条件批量搜《Slay the Spire 2》种子，纯静态前端，离线跑，不需要开游戏。

核心场景：**第二幕先古之民是佩尔（PAEL），且佩尔给出「佩尔的增生组织」（PAELS_GROWTH）**——这个条件的命中率约 4.6%，扫 1000 个种子能出 45 个左右。

---

## 快速开始

```bash
cd web
npm install
npm run dev        # 开发
npm run build      # 产出 dist/，可直接托管
npm run preview    # 预览构建结果
```

浏览器打开后：选版本 → 选角色/进阶/人数 → 勾条件 → 开始搜索。

---

## 目录

```
sts2-web/
├── web/                         前端项目
│   ├── src/core/engine/         算法层（TypeScript 移植）
│   │   ├── rng.ts               .NET Random 兼容 PRNG + GrabBag
│   │   ├── world.ts             读 acts.json，构建幕/遭遇/遗物池视图
│   │   ├── preview.ts           先古之民链：预热 → 三幕消耗 → 先古之民 → 选项
│   │   └── neow.ts              涅奥三选一
│   ├── src/workers/scan.worker.ts   批量扫描 Worker
│   ├── src/core/searchEngine.ts     Worker 封装
│   └── public/data/<版本>/      各版本数据包
├── extract-root/                从游戏本体提取的 0.114.0 数据（中间产物）
└── src-ref/                     C# 参考实现（Sts2SeedRoller，用于对拍）
```

---

## 数据来源

数据不是猜的，是从**你本机的游戏文件**里提取的：

1. `data_sts2_windows_x86_64/sts2.dll` 用 `ilspycmd` 反编译成 C# 源码树（3899 个文件）
2. 按 `MegaCrit.Sts2.Core.Models.*` → `src/Core/Models/*` 重排目录
3. 从 `SlayTheSpire2.pck` 提取 `localization/{eng,zhs}/*.json`（pck 目录表在文件尾部，条目结构 `pathLen/path/offset/size/md5/flags`，实际数据偏移 = 声明偏移 + file_base(112)）
4. 跑 Sts2SeedRoller 自带的 `DataExtractor --mode extract-source` 生成 `sts2/acts.json`、`ancients/options.json`、`neow/options.json`

复现命令：

```bash
export DOTNET_ROOT="$HOME/.dotnet" PATH="$HOME/.dotnet:$PATH" DOTNET_ROLL_FORWARD=LatestMajor
~/.dotnet/tools/ilspycmd -p -o /tmp/sts2src "<游戏目录>/data_sts2_windows_x86_64/sts2.dll"
# 重排 + 提取 localization 后：
cd src-ref && dotnet run --project src/DataExtractor -c Release -- \
  --mode extract-source --source ../extract-root --version 0.114.0 \
  --output-root ../extract-root/data/0.114.0
```

`0.114.0` 的实测结果：第二幕先古之民池 `[OROBAS, PAEL, TEZCATARA]`，佩尔选项池 72 项中 `PAELS_GROWTH` 位于第 38 位，与 0.107.1 的顺序完全一致。

---

## 算法正确性

RNG 是逐值对拍的，不是"看起来对"：

| 验证项 | 方法 | 结果 |
|---|---|---|
| PRNG | `new Random(seed).Next()` / `Next(100)` / `NextDouble()` 前 5-8 个值，5 个种子 | 全部一致 |
| 先古之民链 | 种子 12345、1000–1011 共 13 个，与 C# `SeedCli --include-all-acts` 对拍 | 二/三幕先古之民与选项全部一致 |
| DARV / TANX 选项 | 种子 1003、1007（共享先古之民 + 洗牌型选项） | 逐项一致 |
| 涅奥 | 种子 12345、1000–1004，正负选项对拍 | 全部一致 |
| 种子文本链路 | `ABCDEFGHIJ` → uint 3108649039 → 完整预测，与 C# 同值对拍 | 涅奥/先古之民/选项全部一致 |
| 涅奥卡牌/药水奖励 | 种子 1005–1030，逐选项对比 `RollCards` / `RollPotions` 的产出 | 25 项全等，0 失败 |
| OROBAS 条件插入 | 种子 1000、1009（`PRISMATIC_GEM` / `SEA_GLASS` 分支） | 逐项一致 |
| 统计分布 | 扫 2000 个种子，统计「第二幕佩尔 + 增生组织」命中率 | 4.55%，理论 1/3 × 1/7 = 4.76% |

关键实现细节（踩过的坑）：

- 游戏用的是 `new System.Random(int seed)`，在 .NET 6+ 走 **Net5CompatSeedImpl**（55 元素减法发生器），不是 xoshiro256**
- `Next(max)` 走的是 `Sample() * max`（截断），不是取模
- 先古之民选项的 RNG 种子是 `runSeed + PlayerNetId(1)`，再叠 `salt = 先古之民 id`
- 佩尔的第二选项池是 `[WING, CLAW, TOOTH] × 2 + [GROWTH]`，增生组织固定在第 7 位，所以概率是 1/7
- 遗物洗牌预热：先洗共享袋（全稀有度），再为每个玩家洗个人袋（仅 Common/Uncommon/Rare/Shop）

---

## 性能

单核 27,789 种子/秒（0.036 ms/种子），Worker 里跑，不卡界面。

扫 10 万个种子约 3.6 秒。

---

## 已知限制

1. **多人模式**只做了 `roomCount - 1` 的近似，团队角色组合未完整处理。
2. **涅奥的变形类选项**（`LEAFY_POULTICE` / `NEW_LEAF`）不算变换后的具体卡牌——变换走 `transformations` 独立 RNG 流，还需要变形规则表。
3. **遗物型奖励**（`LARGE_CAPSULE` 的随机遗物、`NEOWS_BONES`）只算了其中的卡牌部分，遗物抓取袋状态未复现。
4. **涅奥选项的解锁过滤**按「全部已解锁」处理。游戏里 `KALEIDOSCOPE` 要求所有角色的卡池都解锁（0.114.0 起含愚者），`SCROLL_BOXES` 要求牌池能生成卡包；没满足时这两项不进池子，此时实际结果会与本站不同。

---

## 版本兼容

已打包 `0.114.0`、`0.107.1`、`0.106.1`、`0.105.1`、`0.103.2`、`0.99.1`。

第一幕用独立流 `act_selection` 在 `[Overgrowth, Underdocks]` 里抽（顺序由 `ModelDb.Acts` 保证：先默认后非默认），不消耗 `up_front`。

RNG 层按 `sts2.dll` 反编译结果实现：种子文本经 **XXHash64** 得到 64 位 `RunSeed`，各随机流为 `Rng(RunSeed, snake_case(流名))`，核心是 **xoshiro256\*\***（Splitmix64 播种）。洗牌走 `UnstableShuffle`——先用 `NextUnsignedLong()` 重新播种一个子 RNG 再做 Fisher-Yates。

涅奥规则分三档：`< 0.103.2` 用基础池，`>= 0.103.2` 用新版池，`>= 0.106.1` 再换一次（SCROLL_BOXES 进正面池、SILKEN_TRESS 进负面池）。先古之民池在 0.107.1 → 0.114.0 之间顺序未变。
