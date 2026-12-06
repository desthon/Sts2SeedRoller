#!/usr/bin/env node
/**
 * 把各版本需要的游戏数据复制到 public/data/<version>/，运行时由前端 fetch。
 * 源目录（只读）：
 *   0.114.0            -> ../extract-root/data/0.114.0
 *   0.107.1 / 0.106.1 / 0.105.1 / 0.103.2 / 0.99.1 -> ../src-ref/data/<version>
 * 额外产出 public/data/manifest.json 供 UI 读取版本列表与数据完整性标记。
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(webRoot, '..');
const outRoot = join(webRoot, 'public', 'data');

// 优先用仓库内的 data/<version>（随仓库分发），缺失时回退到本地提取产物
const bundledRoot = join(repoRoot, 'data');
const pickSource = (version, fallback) =>
  existsSync(join(bundledRoot, version)) ? join(bundledRoot, version) : fallback;

const VERSION_SOURCES = {
  '0.114.0': pickSource('0.114.0', join(repoRoot, 'extract-root', 'data', '0.114.0')),
  '0.107.1': pickSource('0.107.1', join(repoRoot, 'src-ref', 'data', '0.107.1')),
  '0.106.1': pickSource('0.106.1', join(repoRoot, 'src-ref', 'data', '0.106.1')),
  '0.105.1': pickSource('0.105.1', join(repoRoot, 'src-ref', 'data', '0.105.1')),
  '0.103.2': pickSource('0.103.2', join(repoRoot, 'src-ref', 'data', '0.103.2')),
  '0.99.1': pickSource('0.99.1', join(repoRoot, 'src-ref', 'data', '0.99.1')),
};

// required = 缺失即视为该版本数据不完整；optional = 允许缺失（UI 会降级）
const FILES = [
  { rel: 'sts2/acts.json', required: true },
  { rel: 'ancients/options.json', required: true },
  { rel: 'ancients/options.zhs.json', required: true },
  { rel: 'neow/options.json', required: true },
  { rel: 'sts2/localization/zhs/acts.json', required: true },
  { rel: 'sts2/localization/zhs/relics.json', required: true },
  { rel: 'sts2/localization/zhs/cards.json', required: true },
  { rel: 'sts2/localization/zhs/potions.json', required: false },
];

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

rmSync(outRoot, { recursive: true, force: true });
mkdirSync(outRoot, { recursive: true });

const manifest = { generatedAt: new Date().toISOString(), versions: [] };

for (const [version, srcRoot] of Object.entries(VERSION_SOURCES)) {
  if (!existsSync(srcRoot)) {
    console.warn(`[copy-data] 跳过 ${version}：源目录不存在 ${srcRoot}`);
    continue;
  }

  const copied = [];
  const missing = [];

  for (const file of FILES) {
    const from = join(srcRoot, file.rel);
    if (!existsSync(from)) {
      if (file.required) missing.push(file.rel);
      continue;
    }
    const to = join(outRoot, version, file.rel);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
    copied.push(file.rel);
  }

  const entry = {
    version,
    files: copied,
    missingRequired: missing,
    hasPotionData: copied.includes('sts2/localization/zhs/potions.json'),
  };

  // 汇总计数，便于 UI 显示数据规模、也便于人工核对
  try {
    const acts = readJson(join(outRoot, version, 'sts2/acts.json'));
    const ancients = readJson(join(outRoot, version, 'ancients/options.zhs.json'));
    const neow = readJson(join(outRoot, version, 'neow/options.json'));
    entry.actNumbers = [...new Set(acts.acts.map((a) => a.number))].sort();
    entry.ancientOptionCount = ancients.options.length;
    entry.neowOptionCount = neow.options.length;
    entry.sharedAncients = acts.sharedAncients ?? [];
  } catch (error) {
    entry.countError = String(error);
  }

  manifest.versions.push(entry);
  const flag = missing.length ? `  ⚠ 缺失必需文件: ${missing.join(', ')}` : '';
  console.log(
    `[copy-data] ${version}: ${copied.length} 个文件` +
      ` | neow=${entry.neowOptionCount ?? '?'} ancients=${entry.ancientOptionCount ?? '?'}` +
      ` | potions=${entry.hasPotionData ? 'yes' : 'no'}${flag}`,
  );
}

// 版本下拉按语义化版本降序排列，最新版排在最前
manifest.versions.sort((a, b) =>
  b.version.localeCompare(a.version, undefined, { numeric: true }),
);

writeFileSync(join(outRoot, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
console.log(`[copy-data] manifest.json 写入完成，共 ${manifest.versions.length} 个版本`);
