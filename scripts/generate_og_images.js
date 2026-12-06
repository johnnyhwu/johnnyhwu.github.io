#!/usr/bin/env node
/**
 * Generate 1200x630 Open Graph share images (og-zh-tw.png / og-en.png) for Hugo posts
 * using the project-local Playwright + Chromium runtime.
 *
 * Usage:
 *   .agents/skills/hugo-publisher/scripts/node.sh scripts/generate_og_images.js --post paper-intro/skillorchestra
 *   .agents/skills/hugo-publisher/scripts/node.sh scripts/generate_og_images.js --recent 5
 *   .agents/skills/hugo-publisher/scripts/node.sh scripts/generate_og_images.js --all
 *
 * Options:
 *   --post <section>/<slug>   Generate for a single post bundle (repeatable)
 *   --recent <N>              Generate for the N most recently dated post bundles
 *   --all                     Generate for every post bundle under content/posts/
 *   --force                   Overwrite existing og-*.png files
 *   --root <dir>              Override Hugo repo root (defaults to parent of scripts/)
 */

'use strict';

const fs = require('fs');
const path = require('path');

function loadPlaywright(repoRoot) {
  const candidates = [
    'playwright',
    path.join(repoRoot, '.tools', 'node_modules', 'playwright'),
    path.resolve(repoRoot, '..', '..', '.tools', 'node_modules', 'playwright'),
  ];
  for (const mod of candidates) {
    try {
      return require(mod);
    } catch (_) {
      // try next
    }
  }
  throw new Error(
    'Playwright not found. Run via .agents/skills/hugo-publisher/scripts/node.sh scripts/generate_og_images.js ...'
  );
}

const CAT_META = {
  'paper-intro': {
    zh: '論文導讀',
    en: 'Paper Notes',
    accent: '#38bdf8',
    accentBg: 'rgba(56, 189, 248, 0.16)',
    accentBorder: 'rgba(56, 189, 248, 0.42)',
  },
  'ai-concept': {
    zh: 'AI 核心觀念',
    en: 'AI Concepts',
    accent: '#a78bfa',
    accentBg: 'rgba(167, 139, 250, 0.16)',
    accentBorder: 'rgba(167, 139, 250, 0.42)',
  },
  'python-tutorial': {
    zh: 'Python 教學',
    en: 'Python Guide',
    accent: '#34d399',
    accentBg: 'rgba(52, 211, 153, 0.16)',
    accentBorder: 'rgba(52, 211, 153, 0.42)',
  },
  other: {
    zh: '工程筆記',
    en: 'Engineering',
    accent: '#fbbf24',
    accentBg: 'rgba(251, 191, 36, 0.16)',
    accentBorder: 'rgba(251, 191, 36, 0.42)',
  },
};

function parseFrontMatter(mdPath) {
  const text = fs.readFileSync(mdPath, 'utf8');
  if (!text.startsWith('---')) return {};
  const end = text.indexOf('\n---', 3);
  if (end === -1) return {};
  const block = text.slice(3, end);
  const fm = {};
  for (const rawLine of block.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if (val.startsWith('[') && val.endsWith(']')) {
      fm[key] = val
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    } else {
      fm[key] = val.replace(/^["']|["']$/g, '');
    }
  }
  return fm;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toDataUri(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const ext = path.extname(filePath).toLowerCase();
  const mime =
    ext === '.png'
      ? 'image/png'
      : ext === '.webp'
      ? 'image/webp'
      : ext === '.svg'
      ? 'image/svg+xml'
      : 'image/jpeg';
  const buf = fs.readFileSync(filePath);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function pickTitleSize(title, isEn) {
  const len = title.length;
  if (isEn) {
    if (len <= 42) return 54;
    if (len <= 64) return 46;
    if (len <= 88) return 40;
    return 35;
  }
  if (len <= 22) return 54;
  if (len <= 34) return 46;
  if (len <= 46) return 40;
  return 35;
}

function buildHtml({ title, description, category, tags, date, lang, coverDataUri, brandDataUri }) {
  const isEn = lang === 'en';
  const cat = CAT_META[category] || CAT_META['paper-intro'];
  const catLabel = isEn ? cat.en : cat.zh;
  const titleSize = pickTitleSize(title, isEn);
  const cleanDesc = (description || '').replace(/\s+/g, ' ').trim();
  const maxDesc = isEn ? 145 : 72;
  const shortDesc =
    cleanDesc.length > maxDesc ? cleanDesc.slice(0, maxDesc - 1).trim() + '…' : cleanDesc;
  const topTags = (Array.isArray(tags) ? tags : []).slice(0, 3);
  const hasCover = Boolean(coverDataUri);

  return `<!DOCTYPE html>
<html lang="${isEn ? 'en' : 'zh-Hant'}">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1200px;
    height: 630px;
    overflow: hidden;
    font-family: "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: #071324;
    color: #f8fafc;
  }
  .canvas {
    position: relative;
    width: 1200px;
    height: 630px;
    background:
      radial-gradient(circle at 86% 18%, rgba(56, 189, 248, 0.24), transparent 44%),
      radial-gradient(circle at 12% 92%, rgba(99, 102, 241, 0.20), transparent 46%),
      linear-gradient(135deg, #06101f 0%, #0b1b34 52%, #0e2444 100%);
    padding: 52px 58px 46px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .grid-overlay {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgba(148, 163, 184, 0.06) 1px, transparent 1px),
      linear-gradient(90deg, rgba(148, 163, 184, 0.06) 1px, transparent 1px);
    background-size: 44px 44px;
    mask-image: linear-gradient(135deg, rgba(0,0,0,0.85), rgba(0,0,0,0.15));
    pointer-events: none;
  }
  .accent-bar {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 6px;
    background: linear-gradient(90deg, ${cat.accent}, #38bdf8 55%, #818cf8);
  }
  .main {
    position: relative;
    z-index: 2;
    display: flex;
    gap: 44px;
    align-items: center;
    flex: 1;
  }
  .left {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 22px;
  }
  .meta-row {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .badge {
    display: inline-flex;
    align-items: center;
    padding: 7px 16px;
    border-radius: 999px;
    font-size: 18px;
    font-weight: 700;
    letter-spacing: 0.03em;
    color: ${cat.accent};
    background: ${cat.accentBg};
    border: 1.5px solid ${cat.accentBorder};
  }
  .date {
    font-size: 18px;
    font-weight: 500;
    color: #94a3b8;
    font-variant-numeric: tabular-nums;
  }
  .title {
    font-size: ${titleSize}px;
    line-height: ${isEn ? 1.18 : 1.28};
    font-weight: 800;
    letter-spacing: ${isEn ? '-0.02em' : '-0.01em'};
    color: #ffffff;
    display: -webkit-box;
    -webkit-line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
    text-wrap: balance;
  }
  .desc {
    font-size: 21px;
    line-height: 1.5;
    color: #cbd5e1;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .right {
    width: 424px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .cover-frame {
    width: 424px;
    height: 238px;
    border-radius: 18px;
    overflow: hidden;
    border: 1.5px solid rgba(148, 163, 184, 0.28);
    box-shadow: 0 24px 60px rgba(2, 6, 23, 0.58), 0 0 0 1px rgba(255, 255, 255, 0.08) inset;
    background: #0f172a;
    position: relative;
  }
  .cover-frame img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    background: #0b1629;
    display: block;
  }
  .footer {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-top: 22px;
    border-top: 1px solid rgba(148, 163, 184, 0.18);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .brand-logo {
    width: 40px;
    height: 40px;
    border-radius: 10px;
    object-fit: cover;
    border: 1px solid rgba(255, 255, 255, 0.18);
  }
  .brand-name {
    font-size: 23px;
    font-weight: 800;
    letter-spacing: -0.01em;
    color: #f8fafc;
  }
  .brand-url {
    font-size: 18px;
    color: #38bdf8;
    font-weight: 600;
    margin-left: 6px;
  }
  .tags {
    display: flex;
    gap: 10px;
  }
  .tag {
    font-size: 16px;
    font-weight: 600;
    color: #cbd5e1;
    background: rgba(148, 163, 184, 0.12);
    border: 1px solid rgba(148, 163, 184, 0.22);
    padding: 6px 14px;
    border-radius: 999px;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="accent-bar"></div>
    <div class="grid-overlay"></div>
    <div class="main">
      <div class="left">
        <div class="meta-row">
          <span class="badge">${escapeHtml(catLabel)}</span>
          ${date ? `<span class="date">${escapeHtml(date.slice(0, 10))}</span>` : ''}
        </div>
        <h1 class="title">${escapeHtml(title)}</h1>
        ${shortDesc ? `<p class="desc">${escapeHtml(shortDesc)}</p>` : ''}
      </div>
      ${
        hasCover
          ? `<div class="right"><div class="cover-frame"><img src="${coverDataUri}" alt=""></div></div>`
          : ''
      }
    </div>
    <div class="footer">
      <div class="brand">
        ${brandDataUri ? `<img class="brand-logo" src="${brandDataUri}" alt="">` : ''}
        <span class="brand-name">DataSci Ocean</span>
        <span class="brand-url">datasciocean.com</span>
      </div>
      <div class="tags">
        ${topTags.map((t) => `<span class="tag">#${escapeHtml(t)}</span>`).join('')}
      </div>
    </div>
  </div>
</body>
</html>`;
}

function discoverBundles(postsRoot) {
  const bundles = [];
  if (!fs.existsSync(postsRoot)) return bundles;
  for (const section of fs.readdirSync(postsRoot)) {
    const secDir = path.join(postsRoot, section);
    if (!fs.statSync(secDir).isDirectory()) continue;
    for (const slug of fs.readdirSync(secDir)) {
      const bundleDir = path.join(secDir, slug);
      if (!fs.statSync(bundleDir).isDirectory()) continue;
      const zhPath = path.join(bundleDir, 'index.zh-tw.md');
      const enPath = path.join(bundleDir, 'index.en.md');
      if (!fs.existsSync(zhPath) && !fs.existsSync(enPath)) continue;
      const fm = fs.existsSync(zhPath) ? parseFrontMatter(zhPath) : parseFrontMatter(enPath);
      if (String(fm.draft || '').toLowerCase() === 'true') continue;
      bundles.push({
        rel: `${section}/${slug}`,
        section,
        slug,
        dir: bundleDir,
        date: String(fm.date || '1970-01-01'),
      });
    }
  }
  bundles.sort((a, b) => b.date.localeCompare(a.date));
  return bundles;
}

function parseArgs(argv) {
  const opts = { posts: [], recent: 0, all: false, force: false, root: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--post' && argv[i + 1]) opts.posts.push(argv[++i]);
    else if (a === '--recent' && argv[i + 1]) opts.recent = parseInt(argv[++i], 10) || 0;
    else if (a === '--all') opts.all = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--root' && argv[i + 1]) opts.root = path.resolve(argv[++i]);
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const repoRoot = opts.root || path.resolve(__dirname, '..');
  const postsRoot = path.join(repoRoot, 'content', 'posts');
  const brandLogoPath = path.join(repoRoot, 'static', 'images', 'brand-mark.png');
  const brandDataUri = toDataUri(brandLogoPath);

  let targets = [];
  if (opts.posts.length > 0) {
    for (const rel of opts.posts) {
      const [section, slug] = rel.split('/');
      const dir = path.join(postsRoot, section, slug);
      if (!fs.existsSync(dir)) {
        throw new Error(`Post bundle not found: ${dir}`);
      }
      targets.push({ rel, section, slug, dir });
    }
  } else {
    const allBundles = discoverBundles(postsRoot);
    if (opts.all) targets = allBundles;
    else if (opts.recent > 0) targets = allBundles.slice(0, opts.recent);
    else {
      console.log('Usage: generate_og_images.js [--post <section>/<slug>] [--recent N] [--all] [--force]');
      process.exit(0);
    }
  }

  const { chromium } = loadPlaywright(repoRoot);
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });

  let generated = 0;
  let skipped = 0;
  try {
    for (const b of targets) {
      for (const lang of ['zh-tw', 'en']) {
        const mdPath = path.join(b.dir, `index.${lang}.md`);
        if (!fs.existsSync(mdPath)) continue;
        const outPath = path.join(b.dir, `og-${lang}.png`);
        if (fs.existsSync(outPath) && !opts.force) {
          skipped++;
          continue;
        }
        const fm = parseFrontMatter(mdPath);
        if (String(fm.draft || '').toLowerCase() === 'true') continue;
        let coverPath = null;
        if (fm.featuredImage && !fm.featuredImage.startsWith('http') && !fm.featuredImage.startsWith('/')) {
          const cand = path.join(b.dir, fm.featuredImage);
          if (fs.existsSync(cand)) coverPath = cand;
        }
        const html = buildHtml({
          title: fm.title || b.slug,
          description: fm.description || '',
          category: Array.isArray(fm.categories) ? fm.categories[0] : fm.categories || b.section,
          tags: fm.tags || [],
          date: fm.date || '',
          lang,
          coverDataUri: toDataUri(coverPath),
          brandDataUri,
        });
        await page.setContent(html, { waitUntil: 'load' });
        await page.screenshot({ path: outPath, type: 'png' });
        generated++;
        console.log(`Generated ${b.rel}/og-${lang}.png`);
      }
    }
  } finally {
    await browser.close();
  }
  console.log(`Done: generated=${generated}, skipped=${skipped}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
