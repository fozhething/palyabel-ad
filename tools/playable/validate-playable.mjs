#!/usr/bin/env node
// 巨量引擎/穿山甲 Playable 素材静态校验：
//   node tools/playable/validate-playable.mjs <playable.zip | 目录> [--max-mb 3]
// 检查：zip 体积、一级目录 index.html + config.json、命名、空文件、
// 外链/HTTP 引用、mraid.js、JS 重定向、CTA openAppStore。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const DEFAULT_MAX_MB = 3;
const NAME_RE = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)?$/;
const TEXT_EXT = ['.html', '.js', '.json', '.css', '.txt', '.xml', '.svg'];

function parseArgs(argv) {
  const args = { input: '', maxMb: DEFAULT_MAX_MB, json: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--max-mb') args.maxMb = Number(argv[++i]) || DEFAULT_MAX_MB;
    else if (a === '--preview') args.preview = true;
    else if (a === '--json') args.json = true;
    else if (a === '-h' || a === '--help') args.help = true;
    else if (!args.input) args.input = a;
  }
  return args;
}

function readZip(file) {
  const buf = fs.readFileSync(file);
  // 从尾部查找 End of Central Directory (0x06054b50)
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('不是有效的 zip：找不到 EOCD');
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const entries = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip 中央目录损坏');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const rawSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;

    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const comp = buf.slice(dataStart, dataStart + compSize);
    let data;
    if (method === 0) data = comp;
    else if (method === 8) data = zlib.inflateRawSync(comp);
    else throw new Error(`不支持的 zip 压缩方式 ${method}: ${name}`);
    entries.push({ name, data, rawSize, compSize });
  }
  return { buf, entries };
}

function readDir(dir) {
  const entries = [];
  const walk = (rel) => {
    const abs = path.join(dir, rel);
    for (const name of fs.readdirSync(abs)) {
      const childRel = rel ? `${rel}/${name}` : name;
      const childAbs = path.join(dir, childRel);
      const st = fs.statSync(childAbs);
      if (st.isDirectory()) walk(childRel);
      else entries.push({ name: childRel, data: fs.readFileSync(childAbs), rawSize: st.size, compSize: st.size });
    }
  };
  walk('');
  return { buf: null, entries };
}

function isText(name) {
  const ext = path.extname(name).toLowerCase();
  return TEXT_EXT.indexOf(ext) >= 0;
}

export function validatePlayable(input, opts = {}) {
  const maxBytes = Math.round((opts.maxMb || DEFAULT_MAX_MB) * 1024 * 1024);
  const errors = [];
  const warnings = [];
  const info = {};

  const st = fs.statSync(input);
  const isZip = st.isFile();
  const { buf, entries } = isZip ? readZip(input) : readDir(input);
  info.mode = isZip ? 'zip' : 'dir';
  info.fileCount = entries.length;
  if (isZip) {
    info.zipBytes = buf.length;
    info.zipMB = +(buf.length / 1048576).toFixed(3);
    if (buf.length > maxBytes) {
      errors.push(`包体超限：${info.zipMB}MB > ${opts.maxMb || DEFAULT_MAX_MB}MB`);
    }
  }
  info.rawBytes = entries.reduce((s, e) => s + e.rawSize, 0);

  const names = new Set(entries.map((e) => e.name));
  info.names = entries.map((e) => e.name);

  // 1. 入口与配置
  if (!names.has('index.html')) errors.push('一级目录缺少 index.html');
  if (!names.has('config.json')) errors.push('一级目录缺少 config.json');
  for (const required of ['index.html', 'config.json']) {
    const e = entries.find((x) => x.name === required);
    if (e && e.rawSize === 0) errors.push(`${required} 为空文件`);
  }

  let cfg = null;
  const cfgEntry = entries.find((e) => e.name === 'config.json');
  if (cfgEntry) {
    try {
      cfg = JSON.parse(cfgEntry.data.toString('utf8'));
      if (!cfg || typeof cfg !== 'object') errors.push('config.json 不是合法对象');
      else if ([0, 1, 2].indexOf(cfg.playable_orientation) < 0) {
        errors.push('config.json 缺少合法 playable_orientation（0/1/2）');
      }
    } catch (e) {
      errors.push(`config.json JSON 解析失败：${e.message}`);
    }
  }

  // 2. 文件名、空文件
  for (const e of entries) {
    const base = path.posix.basename(e.name);
    if (!NAME_RE.test(base)) errors.push(`文件名不符合规范：${e.name}`);
    if (e.rawSize === 0) errors.push(`空文件：${e.name}`);
  }

  // 3. 文本内容检查
  let hasOpenAppStore = false;
  const externalUrlHits = [];
  const mraidHits = [];
  const redirectHits = [];
  let hasScriptSrc = false;
  let hasExternalLink = false;
  for (const e of entries) {
    if (!isText(e.name)) continue;
    const text = e.data.toString('utf8');
    if (text.indexOf('openAppStore') >= 0) hasOpenAppStore = true;
    const urls = text.match(/https?:\/\/[^\s"'<>)]+/g);
    if (urls) externalUrlHits.push({ name: e.name, urls: urls.slice(0, 5) });
    if (/mraid\.js/i.test(text)) mraidHits.push(e.name);
    if (/(^|[^.\w])window\.location\s*=|(^|[^.\w])location\.href\s*=|location\.replace\s*\(|location\.assign\s*\(/.test(text)) {
      // 允许只读 location.href 计算 base URL，仅拦截赋值/跳转
      const bad = /window\.location\s*=|(^|[^.\w])location\.href\s*=|location\.replace\s*\(|location\.assign\s*\(/.exec(text);
      if (bad) redirectHits.push({ name: e.name, match: bad[0] });
    }
    if (e.name.toLowerCase().endsWith('.html')) {
      if (/<script[^>]+\bsrc\s*=/i.test(text)) hasScriptSrc = true;
      if (/<link[^>]+\bhref\s*=\s*["']https?:/i.test(text)) hasExternalLink = true;
    }
  }
  if (externalUrlHits.length) {
    errors.push(
      `发现外部 HTTP(S) 引用：${externalUrlHits.map((h) => `${h.name}(${h.urls[0]})`).join(', ')}`
    );
  }
  if (mraidHits.length) errors.push(`发现 mraid.js 引用：${mraidHits.join(', ')}`);
  if (redirectHits.length) {
    errors.push(`发现 JS 重定向/写入 location：${redirectHits.map((h) => `${h.name}(${h.match})`).join(', ')}`);
  }
  if (hasScriptSrc) errors.push('index.html 存在外部 <script src>（应全部内联）');
  if (hasExternalLink) errors.push('index.html 存在外部 <link href>');
  if (!hasOpenAppStore && !opts.preview) errors.push('未发现 window.openAppStore() CTA 桥接调用');

  info.hasOpenAppStore = hasOpenAppStore;
  info.config = cfg;
  info.warnings = warnings;
  info.errors = errors;
  return { ok: errors.length === 0, info, errors, warnings };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv);
  if (args.help || !args.input) {
    console.log('用法: node tools/playable/validate-playable.mjs <playable.zip | 目录> [--max-mb 3] [--preview] [--json]');
    process.exit(args.help ? 0 : 2);
  }
  try {
    const res = validatePlayable(args.input, { maxMb: args.maxMb, preview: args.preview });
    if (args.json) console.log(JSON.stringify(res, null, 2));
    else {
      console.log(`[validate-playable] 输入: ${path.resolve(args.input)}`);
      console.log(
        `  模式=${res.info.mode} 文件数=${res.info.fileCount}` +
          (res.info.zipMB !== undefined ? ` zip=${res.info.zipMB}MB` : '') +
          ` 原始=${(res.info.rawBytes / 1048576).toFixed(2)}MB`
      );
      console.log(`  config: ${JSON.stringify(res.info.config)}  openAppStore=${res.info.hasOpenAppStore}`);
      for (const w of res.warnings) console.log(`  ⚠ ${w}`);
      for (const e of res.errors) console.log(`  ✘ ${e}`);
      console.log(res.ok ? '  ✔ PASS' : `  ✘ FAIL（${res.errors.length} 项）`);
    }
    process.exit(res.ok ? 0 : 1);
  } catch (e) {
    console.error(`[validate-playable] 校验异常: ${e.message}`);
    process.exit(2);
  }
}
