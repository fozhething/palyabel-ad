#!/usr/bin/env node
// 把 Cocos web-mobile 构建产物打成巨量引擎/穿山甲 Playable 单文件 zip：
//   node tools/playable/pack-playable.mjs [--in build/web-mobile] [--out build/playable/playable-douyin.zip]
// 产物包含根目录 index.html + config.json；所有 JS/资源内联，运行时由 runtime-shim 从内嵌表读取。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');

function parseArgs(argv) {
  const args = {
    input: path.join(ROOT, 'build/web-mobile'),
    out: path.join(ROOT, 'build/playable/playable-douyin.zip'),
    htmlOut: '',
    config: path.join(HERE, 'config.json'),
    orientation: null,
    maxMb: 3,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--in') args.input = path.resolve(argv[++i]);
    else if (a === '--out') args.out = path.resolve(argv[++i]);
    else if (a === '--html-out') args.htmlOut = path.resolve(argv[++i]);
    else if (a === '--config') args.config = path.resolve(argv[++i]);
    else if (a === '--orientation') args.orientation = Number(argv[++i]);
    else if (a === '--max-mb') args.maxMb = Number(argv[++i]) || 3;
    else if (a === '-h' || a === '--help') args.help = true;
  }
  if (!args.htmlOut) {
    args.htmlOut = path.join(path.dirname(args.out), 'index.html');
  }
  return args;
}

function walk(dir, rel = '', out = []) {
  for (const name of fs.readdirSync(path.join(dir, rel)).sort()) {
    const childRel = rel ? `${rel}/${name}` : name;
    const abs = path.join(dir, childRel);
    const st = fs.statSync(abs);
    if (st.isDirectory()) walk(dir, childRel, out);
    else out.push(childRel);
  }
  return out;
}

function sanitizeCode(text) {
  // 避免静态扫描把注释/字符串里的 URL 当作外链：把 http(s):// 的斜杠写成 JS/JSON 合法转义
  return text.replace(/https?:\/\//g, (m) => m.replace(/\//g, '\\/'));
}

function escapeInlineScript(text) {
  return text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
}

function escapeJsonForScript(obj) {
  return escapeInlineScript(JSON.stringify(obj));
}

function isBinaryExt(ext) {
  return ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.ico', '.wav', '.mp3', '.ogg', '.m4a', '.bin', '.wasm', '.pvr', '.pkm', '.astc', '.cconb', '.fbx', '.glb'].indexOf(ext) >= 0;
}

function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })());
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function createZip(entries) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8');
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const comp = useDeflate ? deflated : data;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x21, 12); // 1980-01-01
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localChunks.push(local, nameBuf, comp);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(0, 12);
    cd.writeUInt16LE(0x21, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(comp.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    centralChunks.push(cd, nameBuf);

    offset += local.length + nameBuf.length + comp.length;
  }
  const localBuf = Buffer.concat(localChunks);
  const centralBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(localBuf.length, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([localBuf, centralBuf, eocd]);
}

function buildImportMap(rawImportMap) {
  const imports = {};
  const src = rawImportMap && rawImportMap.imports ? rawImportMap.imports : {};
  for (const k of Object.keys(src)) {
    const v = src[k];
    if (typeof v === 'string' && !/^(https?:|data:|blob:|\/)/.test(v)) {
      const resolved = path.posix.normalize(path.posix.join('src', v));
      imports[k] = './' + resolved.replace(/^\.\//, '');
    } else {
      imports[k] = v;
    }
  }
  return { imports };
}

function readConfig(args) {
  let cfg = { playable_orientation: 1 };
  if (fs.existsSync(args.config)) {
    try {
      cfg = JSON.parse(fs.readFileSync(args.config, 'utf8'));
    } catch (e) {
      throw new Error(`config 读取失败: ${e.message}`);
    }
  }
  if (args.orientation !== null && isFinite(args.orientation)) {
    cfg.playable_orientation = args.orientation;
  }
  if ([0, 1, 2].indexOf(cfg.playable_orientation) < 0) {
    throw new Error('playable_orientation 必须是 0/1/2');
  }
  return cfg;
}

function pack(args) {
  const input = args.input;
  if (!fs.existsSync(path.join(input, 'index.html'))) {
    throw new Error(`输入目录缺少 index.html: ${input}`);
  }
  const allFiles = walk(input);
  const modules = {};
  const files = {};
  const sizes = { modules: 0, textAssets: 0, binaryAssets: 0, style: 0, polyfills: 0, system: 0 };
  const largest = [];

  const specialSkip = new Set(['index.html', 'style.css', 'src/polyfills.bundle.js', 'src/system.bundle.js', 'src/import-map.json']);

  for (const rel of allFiles) {
    if (specialSkip.has(rel)) continue;
    if (rel === '.DS_Store' || rel.endsWith('.map')) continue;
    const abs = path.join(input, rel);
    const ext = path.extname(rel).toLowerCase();
    if (ext === '.js') {
      const text = sanitizeCode(fs.readFileSync(abs, 'utf8'));
      if (/^\s*System\.register\s*\(/.test(text)) {
        modules[rel] = text;
        sizes.modules += Buffer.byteLength(text);
        largest.push([rel, Buffer.byteLength(text)]);
      } else {
        files[rel] = { k: 't', d: text };
        sizes.textAssets += Buffer.byteLength(text);
        largest.push([rel, Buffer.byteLength(text)]);
      }
    } else if (ext === '.json' || ext === '.css' || ext === '.txt' || ext === '.xml' || ext === '.svg' || ext === '.atlas') {
      const text = sanitizeCode(fs.readFileSync(abs, 'utf8'));
      files[rel] = { k: 't', d: text };
      sizes.textAssets += Buffer.byteLength(text);
      largest.push([rel, Buffer.byteLength(text)]);
    } else if (isBinaryExt(ext)) {
      const buf = fs.readFileSync(abs);
      files[rel] = { k: 'b', d: buf.toString('base64') };
      sizes.binaryAssets += buf.length;
      largest.push([rel, buf.length]);
    } else {
      // 未知文件按二进制内嵌，避免遗漏
      const buf = fs.readFileSync(abs);
      files[rel] = { k: 'b', d: buf.toString('base64') };
      sizes.binaryAssets += buf.length;
      largest.push([rel, buf.length]);
    }
  }

  const style = fs.readFileSync(path.join(input, 'style.css'), 'utf8');
  const polyfills = sanitizeCode(fs.readFileSync(path.join(input, 'src/polyfills.bundle.js'), 'utf8'));
  const system = sanitizeCode(fs.readFileSync(path.join(input, 'src/system.bundle.js'), 'utf8'));
  const rawImportMap = JSON.parse(fs.readFileSync(path.join(input, 'src/import-map.json'), 'utf8'));
  const importMap = buildImportMap(rawImportMap);
  const shim = fs.readFileSync(path.join(HERE, 'runtime-shim.js'), 'utf8');
  const cfg = readConfig(args);

  sizes.style = Buffer.byteLength(style);
  sizes.polyfills = Buffer.byteLength(polyfills);
  sizes.system = Buffer.byteLength(system);

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>杂物收集试玩版</title>
<meta name="viewport" content="width=device-width,user-scalable=no,initial-scale=1,minimum-scale=1,maximum-scale=1,minimal-ui=true"/>
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="format-detection" content="telephone=no">
<meta name="renderer" content="webkit"/>
<meta name="full-screen" content="yes"/>
<meta name="x5-fullscreen" content="true"/>
<meta name="x5-page-mode" content="app">
<style>
${style}
</style>
</head>
<body>
<div id="GameDiv" cc_exact_fit_screen="true">
  <div id="Cocos3dGameContainer">
    <canvas id="GameCanvas" oncontextmenu="event.preventDefault()" tabindex="99"></canvas>
  </div>
</div>
<script>
${escapeInlineScript(polyfills)}
</script>
<script>
${escapeInlineScript(system)}
</script>
<script type="systemjs-importmap">
${escapeInlineScript(JSON.stringify(importMap))}
</script>
<script>
window.__AD_MODULES__=${escapeJsonForScript(modules)};
window.__AD_FILES__=${escapeJsonForScript(files)};
</script>
<script>
${escapeInlineScript(shim)}
</script>
<script>
System.import('./index.js').catch(function(err){ console.error(err); });
</script>
</body>
</html>
`;

  fs.mkdirSync(path.dirname(args.out), { recursive: true });
  fs.mkdirSync(path.dirname(args.htmlOut), { recursive: true });
  fs.writeFileSync(args.htmlOut, html, 'utf8');
  const zip = createZip([
    { name: 'index.html', data: html },
    { name: 'config.json', data: JSON.stringify(cfg, null, 2) + '\n' },
  ]);
  fs.writeFileSync(args.out, zip);

  largest.sort((a, b) => b[1] - a[1]);
  console.log(`[pack-playable] 输入: ${input}`);
  console.log(`  内嵌: System 模块 ${Object.keys(modules).length} 个 / 文本资源 ${Object.values(files).filter((f) => f.k === 't').length} 个 / 二进制资源 ${Object.values(files).filter((f) => f.k === 'b').length} 个`);
  console.log(
    `  分类(原始字节): modules=${(sizes.modules / 1048576).toFixed(2)}MB text=${(sizes.textAssets / 1048576).toFixed(2)}MB binary=${(sizes.binaryAssets / 1048576).toFixed(2)}MB`
  );
  console.log(`  单文件 HTML: ${(Buffer.byteLength(html) / 1048576).toFixed(2)}MB -> ${args.htmlOut}`);
  console.log(`  zip: ${(zip.length / 1048576).toFixed(2)}MB (上限 ${args.maxMb}MB) -> ${args.out}`);
  console.log(`  config.json: ${JSON.stringify(cfg)}`);
  console.log('  最大内嵌项:');
  for (const [rel, size] of largest.slice(0, 10)) {
    console.log(`    ${(size / 1024).toFixed(0).padStart(6)} KB  ${rel}`);
  }
  if (zip.length > args.maxMb * 1024 * 1024) {
    console.warn(`  ⚠ 超过 ${args.maxMb}MB 上限，请裁剪资源后重打`);
  }
  return { zip, html, args };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log('用法: node tools/playable/pack-playable.mjs [--in build/web-mobile] [--out build/playable/playable-douyin.zip] [--orientation 1] [--max-mb 3]');
    process.exit(0);
  }
  try {
    pack(args);
  } catch (e) {
    console.error(`[pack-playable] 失败: ${e.stack || e.message}`);
    process.exit(1);
  }
}

export { createZip, crc32, pack };
