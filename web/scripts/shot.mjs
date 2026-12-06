#!/usr/bin/env node
/**
 * 用 Chrome DevTools Protocol 驱动无头 Chromium 做真实交互 + 截图。
 * 只依赖 Node 22 自带的 fetch / WebSocket，不引第三方包。
 *
 * 用法：node scripts/shot.mjs <baseUrl> <outDir>
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const BASE_URL = process.argv[2] ?? 'http://127.0.0.1:4173/';
const OUT_DIR = process.argv[3] ?? 'screenshots';
const PORT = 9333;

const CHROME =
  process.env.CHROME_PATH ??
  join(homedir(), '.cache/ms-playwright/chromium-1124/chrome-linux/chrome');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForDevtools() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      if (res.ok) return await res.json();
    } catch {
      /* 还没起来 */
    }
    await sleep(200);
  }
  throw new Error('DevTools 端口未就绪');
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.seq = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.onopen = () => resolve();
      this.ws.onerror = (event) => reject(new Error(`WS 错误 ${String(event)}`));
    });
    this.ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const resolve = this.pending.get(message.id);
        this.pending.delete(message.id);
        resolve(message);
      }
    };
  }

  async send(method, params = {}) {
    await this.ready;
    const id = (this.seq += 1);
    const result = new Promise((resolve) => this.pending.set(id, resolve));
    this.ws.send(JSON.stringify({ id, method, params }));
    const message = await result;
    if (message.error) {
      throw new Error(`${method} 失败：${JSON.stringify(message.error)}`);
    }
    return message.result;
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(`JS 异常：${result.exceptionDetails.text} ${JSON.stringify(result.exceptionDetails.exception?.description ?? '')}`);
    }
    return result.result.value;
  }

  async shot(path) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    writeFileSync(path, Buffer.from(data, 'base64'));
    console.log(`[shot] ${path}`);
  }
}

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=/tmp/sts2-shot-profile`,
    '--window-size=1280,800',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let cdp;
try {
  const targets = await waitForDevtools();
  const page = targets.find((target) => target.type === 'page');
  if (!page) throw new Error('找不到 page target');

  cdp = new Cdp(page.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });

  mkdirSync(OUT_DIR, { recursive: true });

  // 1) 首屏（0.114.0 默认）
  await cdp.send('Page.navigate', { url: BASE_URL });
  await sleep(1500);

  const metrics = await cdp.evaluate(`(() => ({
    viewport: [window.innerWidth, window.innerHeight],
    docScrollWidth: document.documentElement.scrollWidth,
    docScrollHeight: document.documentElement.scrollHeight,
    bodyOverflowX: document.documentElement.scrollWidth > window.innerWidth,
    neowRows: document.querySelectorAll('.group-card .option-list li').length,
    hasDowsingRod: document.body.innerText.includes('寻龙尺'),
    hasFishingRod: document.body.innerText.includes('钓鱼竿'),
    ancientChips: [...document.querySelectorAll('.radio-chip')].map((el) => el.textContent.trim()),
    startDisabled: document.querySelector('.btn--primary')?.disabled,
    versionValue: document.querySelector('#version-select')?.value,
  }))()`);
  console.log('[metrics 0.114.0]', JSON.stringify(metrics));
  await cdp.shot(join(OUT_DIR, '01-idle-0.114.0-1280x800.png'));

  // 2) 选第二幕先古之民 = 佩尔，看选项过滤
  await cdp.evaluate(`(() => {
    const chip = [...document.querySelectorAll('.radio-chip')].find((el) => el.textContent.trim().startsWith('佩尔'));
    if (!chip) throw new Error('找不到佩尔按钮');
    chip.click();
  })()`);
  await sleep(250);
  const pailState = await cdp.evaluate(`(() => {
    const groups = [...document.querySelectorAll('.group-card')];
    const act2 = groups.find((g) => g.textContent.includes('第二幕 · 先古之民'));
    const titles = [...act2.querySelectorAll('.option-row__title')].map((el) => el.textContent.trim());
    return { optionCount: titles.length, titles };
  })()`);
  console.log('[佩尔选项]', JSON.stringify(pailState));

  // 3) 勾选「佩尔的增生组织」+ 第一幕一个遗物
  await cdp.evaluate(`(() => {
    const rows = [...document.querySelectorAll('.option-row')];
    const growth = rows.find((el) => el.textContent.includes('佩尔的增生组织'));
    if (!growth) throw new Error('找不到 PAELS_GROWTH 行');
    growth.click();
    const firstNeow = document.querySelector('.group-card .option-row');
    firstNeow?.click();
  })()`);
  await sleep(200);
  const beforeStart = await cdp.evaluate(`(() => ({
    startDisabled: document.querySelector('.btn--primary')?.disabled,
    chips: [...document.querySelectorAll('.chip')].map((el) => el.textContent.trim()),
  }))()`);
  console.log('[开始前]', JSON.stringify(beforeStart));

  // 4) 开始搜索 → 结果表
  await cdp.evaluate(`document.querySelector('.btn--primary').click()`);
  await sleep(1200);
  const resultState = await cdp.evaluate(`(() => ({
    rows: document.querySelectorAll('.result-table tbody tr').length,
    scanned: document.querySelectorAll('.status-metric__value')[0]?.textContent,
    hits: document.querySelectorAll('.status-metric__value')[1]?.textContent,
    elapsed: document.querySelectorAll('.status-metric__value')[2]?.textContent,
    status: document.querySelector('.status-pill')?.textContent,
    firstRow: [...document.querySelectorAll('.result-table tbody tr')[0].cells].map((c) => c.innerText.trim()),
  }))()`);
  console.log('[结果]', JSON.stringify(resultState));
  await cdp.shot(join(OUT_DIR, '02-results-0.114.0-1280x800.png'));

  // 5) 点第一行 → 种子详情抽屉
  await cdp.evaluate(`document.querySelector('.result-table tbody tr').click()`);
  await sleep(400);
  const detailState = await cdp.evaluate(`(() => ({
    hasDetail: !!document.querySelector('.detail'),
    seed: document.querySelector('.detail .seed-text--lg')?.textContent,
    acts: [...document.querySelectorAll('.act-block__label')].map((el) => el.textContent),
    options: [...document.querySelectorAll('.option-detail__title')].map((el) => el.textContent),
    matched: [...document.querySelectorAll('.detail__matched .tag')].map((el) => el.textContent),
  }))()`);
  console.log('[详情]', JSON.stringify(detailState));
  await cdp.shot(join(OUT_DIR, '03-seed-detail-1280x800.png'));

  // 6) 复制种子
  const copyResult = await cdp.evaluate(`(async () => {
    const btn = [...document.querySelectorAll('.detail .btn')].find((b) => b.textContent.includes('复制'));
    btn.click();
    await new Promise((r) => setTimeout(r, 120));
    return btn.textContent.trim();
  })()`);
  console.log('[复制按钮状态]', copyResult);

  // 7) 关闭详情，切换版本 0.114.0 -> 0.107.1，验证列表变化
  await cdp.evaluate(`document.querySelector('.detail .icon-btn').click()`);
  await sleep(200);
  await cdp.evaluate(`(() => {
    const select = document.querySelector('#version-select');
    select.value = '0.107.1';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(900);
  const switched = await cdp.evaluate(`(() => {
    const groups = [...document.querySelectorAll('.group-card')];
    const neow = groups.find((g) => g.textContent.includes('第一幕'));
    return {
      version: document.querySelector('#version-select')?.value,
      neowCount: neow.querySelectorAll('.option-row').length,
      hasDowsingRod: document.body.innerText.includes('寻龙尺'),
      hasNeowsSacrifice: document.body.innerText.includes('涅奥的牺牲'),
      stats: document.querySelector('.data-stats')?.innerText.replace(/\\n/g, ' '),
      resetResults: document.querySelectorAll('.result-table tbody tr').length,
      selectedChips: [...document.querySelectorAll('.chip')].map((el) => el.textContent.trim()),
    };
  })()`);
  console.log('[切到 0.107.1]', JSON.stringify(switched));
  await cdp.shot(join(OUT_DIR, '04-version-0.107.1-1280x800.png'));

  // 8) 极旧版本 0.99.1（无 Underdocks 幕）
  await cdp.evaluate(`(() => {
    const select = document.querySelector('#version-select');
    select.value = '0.99.1';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(900);
  const oldest = await cdp.evaluate(`(() => ({
    version: document.querySelector('#version-select')?.value,
    workspaceSub: document.querySelector('.workspace__sub')?.textContent,
    neowCount: [...document.querySelectorAll('.group-card')].find((g) => g.textContent.includes('第一幕'))?.querySelectorAll('.option-row').length,
  }))()`);
  console.log('[切到 0.99.1]', JSON.stringify(oldest));

  // 9) 溢出检查：三个版本下都不应出现横向滚动
  const overflow = await cdp.evaluate(`(() => {
    const cfg = document.querySelector('.config-panel');
    return {
      docScrollWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      configScrollWidth: cfg.scrollWidth,
      configClientWidth: cfg.clientWidth,
      horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  })()`);
  console.log('[溢出检查]', JSON.stringify(overflow));
} finally {
  try {
    cdp?.ws?.close();
  } catch {
    /* ignore */
  }
  chrome.kill('SIGKILL');
}
