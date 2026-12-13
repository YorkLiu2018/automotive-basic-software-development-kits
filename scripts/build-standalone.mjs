#!/usr/bin/env node
/**
 * 生成可双击打开的单文件离线课程。
 *
 * 前置：npm run build 已生成 build/，并且本机有 Edge 或 Chrome。
 * 运行：npm run standalone
 * 输出：ECU-BSW-全栈讲义.html
 *
 * 生成过程会启动 preview（如未运行），逐个打开 45 个模块，把已渲染的
 * Markdown、Shiki 代码块与 Mermaid SVG 提取出来，连同 CSS/JS 内嵌到一个 HTML。
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'ECU-BSW-全栈讲义.html');
const BASE = process.env.STANDALONE_URL || 'http://localhost:4175';
const EDGE = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

function read(rel) {
	return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseCourse() {
	const source = read('src/lib/course.ts');
	const start = source.indexOf('parts: [');
	const end = source.indexOf('\n\t]\n};', start);
	if (start < 0 || end < 0) throw new Error('无法定位 course.ts 的 parts 数组');

	const partsSource = source.slice(start, end);
	const partRegex = /id:\s*(\d+),\s*\n\s*name:\s*'([^']+)',\s*\n\s*modules:\s*\[([\s\S]*?)\n\s*\]/g;
	const moduleRegex = /\{\s*id:\s*'([^']+)',\s*name:\s*'([^']+)',\s*contentPath:\s*'([^']+)'\s*\}/g;
	const parts = [];
	let partMatch;

	while ((partMatch = partRegex.exec(partsSource)) !== null) {
		const id = Number(partMatch[1]);
		const fullName = partMatch[2];
		const nameMatch = fullName.match(/^(P\d+)\s*·\s*(.*)$/);
		const modules = [];
		let moduleMatch;
		moduleRegex.lastIndex = 0;
		while ((moduleMatch = moduleRegex.exec(partMatch[3])) !== null) {
			modules.push({
				id: moduleMatch[1],
				name: moduleMatch[2],
				contentPath: moduleMatch[3],
				partId: id,
				partName: fullName
			});
		}
		parts.push({
			id,
			code: nameMatch ? nameMatch[1] : `P${String(id).padStart(2, '0')}`,
			title: nameMatch ? nameMatch[2] : fullName,
			name: fullName,
			modules
		});
	}

	if (parts.length !== 10) throw new Error(`解析到 ${parts.length} 个 Part，预期 10 个`);
	const modules = parts.flatMap((part) => part.modules);
	if (modules.length !== 45) throw new Error(`解析到 ${modules.length} 个模块，预期 45 个`);
	return { parts, modules };
}

async function urlOk() {
	try {
		const response = await fetch(BASE, { signal: AbortSignal.timeout(1500) });
		return response.ok;
	} catch {
		return false;
	}
}

async function ensureServer() {
	if (await urlOk()) return null;
	if (!fs.existsSync(path.join(ROOT, 'build/index.html'))) {
		throw new Error('build/index.html 不存在，请先运行 npm run build');
	}
	console.log('→ 启动 preview 服务器…');
	const child = spawn(
		'npm',
		['run', 'preview', '--', '--port', '4175', '--strictPort'],
		{ cwd: ROOT, shell: true, stdio: 'ignore', windowsHide: true }
	);
	for (let i = 0; i < 60; i += 1) {
		await sleep(500);
		if (await urlOk()) return child;
	}
	try { child.kill(); } catch { /* ignore */ }
	throw new Error('preview 服务器启动超时');
}

async function extractModules(modules) {
	const server = await ensureServer();
	const browser = await chromium.launch({ executablePath: EDGE, headless: true });
	const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
	const errors = [];
	page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(`console: ${message.text()}`);
	});

	const extracted = [];
	try {
		await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
		await page.waitForTimeout(1200);

		for (let index = 0; index < modules.length; index += 1) {
			const mod = modules[index];
			process.stdout.write(`  [${String(index + 1).padStart(2, '0')}/${modules.length}] ${mod.id}\n`);
			await page.evaluate((id) => { window.location.hash = id; }, mod.id);
			await page.waitForFunction(
				(name) => {
					const el = document.querySelector('.tf-content > .navbar .font-semibold');
					return Boolean(el && el.textContent.trim() === name);
				},
				mod.name,
				{ timeout: 25000 }
			);
			await page.waitForFunction(
				() => {
					const loading = document.querySelector('.tf-content .loading');
					const root = document.querySelector('.tf-markdown');
					if (!root || loading) return false;
					const figures = Array.from(root.querySelectorAll('figure.diagram'));
					return figures.every((figure) => figure.dataset.state === 'done' || figure.dataset.state === 'error');
				},
				null,
				{ timeout: 25000 }
			);
			await page.waitForTimeout(120);

			const data = await page.evaluate((moduleId) => {
				const root = document.querySelector('.tf-markdown');
				if (!root) return null;
				const clone = root.cloneNode(true);
				clone.querySelectorAll('[id^="sec-"]').forEach((element) => {
					element.id = `${moduleId}-${element.id}`;
				});
				const toc = Array.from(clone.querySelectorAll('h2, h3')).map((heading) => ({
					id: heading.id,
					level: heading.tagName === 'H2' ? 2 : 3,
					text: heading.textContent.trim()
				}));
				return {
					html: clone.innerHTML,
					toc,
					searchText: root.textContent.replace(/\s+/g, ' ').trim(),
					qa: clone.querySelectorAll('details.qa').length,
					diagrams: clone.querySelectorAll('figure.diagram svg').length,
					diagramErrors: clone.querySelectorAll('figure.diagram[data-state="error"]').length,
					code: clone.querySelectorAll('.code-shell').length
				};
			}, mod.id);

			if (!data) throw new Error(`模块 ${mod.id} 未渲染出 .tf-markdown`);
			if (data.diagramErrors > 0) {
				console.warn(`  ! ${mod.id} 有 ${data.diagramErrors} 张图示渲染失败`);
			}
			extracted.push({
				id: mod.id,
				name: mod.name,
				partId: mod.partId,
				partName: mod.partName,
				...data
			});
		}
	} finally {
		await browser.close();
		if (server) {
			try { server.kill(); } catch { /* ignore */ }
		}
	}

	if (errors.length) {
		console.warn(`⚠ 提取期间出现 ${errors.length} 条浏览器告警：`);
		console.warn(errors.slice(0, 8).join('\n'));
	}
	return extracted;
}

function buildCss() {
	const appCss = read('src/app.css');
	const themeCss = [];
	const themeRegex = /@plugin 'daisyui\/theme' \{([\s\S]*?)\n\}/g;
	let match;
	while ((match = themeRegex.exec(appCss)) !== null) {
		const body = match[1];
		const name = /name:\s*'([^']+)'/.exec(body)?.[1];
		if (!name) continue;
		const scheme = /color-scheme:\s*([^;]+);/.exec(body)?.[1]?.trim() || 'dark';
		const vars = Array.from(body.matchAll(/(--[\w-]+:\s*[^;]+;)/g)).map((m) => m[1]);
		themeCss.push(`[data-theme="${name}"]{color-scheme:${scheme};${vars.join('')}}`);
	}
	if (!themeCss.length) throw new Error('未解析到 daisyUI 主题变量');

	let base = appCss
		.replace(/@import[^;]+;/g, '')
		.replace(/@source[^;]+;/g, '')
		.replace(/@plugin\s+'daisyui\/theme'\s*\{[\s\S]*?\n\}/g, '')
		.replace(/@plugin\s+'daisyui'\s*\{[\s\S]*?\n\}/g, '');
	if (base.includes('@plugin') || base.includes('@import')) {
		console.warn('⚠ CSS 中仍有未处理的 @plugin / @import');
	}

	const uiFont = fs.readFileSync(
		path.join(ROOT, 'node_modules/@fontsource-variable/overpass/files/overpass-latin-wght-normal.woff2')
	).toString('base64');
	const monoFont = fs.readFileSync(
		path.join(ROOT, 'node_modules/@fontsource-variable/overpass-mono/files/overpass-mono-latin-wght-normal.woff2')
	).toString('base64');
	const fontCss = `@font-face{font-family:'Overpass Variable';font-style:normal;font-display:swap;font-weight:100 900;src:url(data:font/woff2;base64,${uiFont}) format('woff2-variations');}` +
		`@font-face{font-family:'Overpass Mono Variable';font-style:normal;font-display:swap;font-weight:300 700;src:url(data:font/woff2;base64,${monoFont}) format('woff2-variations');}`;

	return `${themeCss.join('')}\n${fontCss}\n${base}\n${read('scripts/standalone-shell.css')}`;
}

function buildScopeSvg() {
	const bits = [0, 1, 0, 0, 1, 1, 0, 1];
	const bitWidth = 52;
	const x0 = 68;
	const y = (voltage) => 238 - voltage * 50;
	const level = (bit, high) => (bit === 0 ? (high ? 3.5 : 1.5) : 2.5);

	function trace(high) {
		let d = `M 38 ${y(level(bits[0], high))}`;
		for (let i = 0; i < bits.length; i += 1) {
			const end = x0 + (i + 1) * bitWidth;
			if (i < bits.length - 1 && level(bits[i], high) !== level(bits[i + 1], high)) {
				d += ` H ${end - 4} L ${end + 4} ${y(level(bits[i + 1], high))}`;
			} else {
				d += ` H ${end}`;
			}
		}
		return d;
	}

	const bands = bits.map((bit, index) => ({ bit, index }))
		.filter((item) => item.bit === 0)
		.map((item) => ({ x: x0 + item.index * bitWidth + 4, width: bitWidth - 8 }))
		.map((item) => `<rect x="${item.x}" y="${y(3.5)}" width="${item.width}" height="${y(1.5) - y(3.5)}" fill="#46c5b6" fill-opacity="0.08"/>`)
		.join('');

	const bitLabels = bits.map((bit, index) =>
		`<text x="${x0 + index * bitWidth + bitWidth / 2}" y="278" text-anchor="middle" fill="${bit === 0 ? '#46c5b6' : '#5f7387'}" font-family="monospace" font-size="10">${bit}</text>`
	).join('');

	const boundaries = bits.map((_, index) =>
		`<line x1="${x0 + index * bitWidth}" y1="56" x2="${x0 + index * bitWidth}" y2="252" stroke="#263444" stroke-dasharray="3 5"/>`
	).join('');

	return `<figure class="sb-scope">
	<div class="sb-scope-head"><b>CAN FD / DIFFERENTIAL</b><span>500 kbit/s · 采样点 80%</span></div>
	<svg viewBox="0 0 560 300" role="img" aria-label="CAN 差分波形示意图">
		<defs><pattern id="sb-grid" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M 24 0 L 0 0 0 24" fill="none" stroke="#1d2a39"/></pattern></defs>
		<rect width="560" height="300" fill="#0a0f16"/>
		<rect width="560" height="300" fill="url(#sb-grid)"/>
		<line x1="38" y1="${y(3.5)}" x2="520" y2="${y(3.5)}" stroke="#22303f"/>
		<line x1="38" y1="${y(2.5)}" x2="520" y2="${y(2.5)}" stroke="#22303f" stroke-dasharray="2 4"/>
		<line x1="38" y1="${y(1.5)}" x2="520" y2="${y(1.5)}" stroke="#22303f"/>
		<text x="30" y="${y(3.5) + 4}" text-anchor="end" fill="#5f7387" font-family="monospace" font-size="9">3.5 V</text>
		<text x="30" y="${y(2.5) + 4}" text-anchor="end" fill="#5f7387" font-family="monospace" font-size="9">2.5 V</text>
		<text x="30" y="${y(1.5) + 4}" text-anchor="end" fill="#5f7387" font-family="monospace" font-size="9">1.5 V</text>
		${bands}
		${boundaries}
		<path d="${trace(true)}" fill="none" stroke="#f0a63c" stroke-width="2.2" stroke-linejoin="round"/>
		<path d="${trace(false)}" fill="none" stroke="#46c5b6" stroke-width="2.2" stroke-linejoin="round"/>
		${bitLabels}
		<g transform="translate(38 34)">
			<line x1="0" y1="0" x2="18" y2="0" stroke="#f0a63c" stroke-width="2.2"/><text x="24" y="4" fill="#9fb0c1" font-family="monospace" font-size="9">CAN_H</text>
			<line x1="96" y1="0" x2="114" y2="0" stroke="#46c5b6" stroke-width="2.2"/><text x="120" y="4" fill="#9fb0c1" font-family="monospace" font-size="9">CAN_L</text>
			<text x="196" y="4" fill="#5f7387" font-family="monospace" font-size="9">显性位 = 0 · 隐性位 = 1</text>
		</g>
	</svg>
	<figcaption>CAN_H / CAN_L 差分波形示意：显性位产生约 2 V 差分，隐性位差分接近 0 V。电压与时序仅用于讲解。</figcaption>
</figure>`;
}

function buildHtml(parts, modules, extracted, css, clientJs) {
	const stats = {
		qa: extracted.reduce((sum, module) => sum + module.qa, 0),
		diagrams: extracted.reduce((sum, module) => sum + module.diagrams, 0),
		code: extracted.reduce((sum, module) => sum + module.code, 0)
	};
	const data = {
		parts: parts.map((part) => ({
			id: part.id,
			code: part.code,
			title: part.title,
			name: part.name,
			modules: part.modules.map((module) => ({
				id: module.id,
				name: module.name,
				partId: module.partId,
				partName: module.partName
			}))
		})),
		modules: extracted,
		stats
	};
	const dataJson = JSON.stringify(data)
		.replace(/</g, '\\u003c')
		.replace(/\u2028/g, '\\u2028')
		.replace(/\u2029/g, '\\u2029');

	return `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<meta name="description" content="车载 ECU 基础软件全栈讲义离线版：10 个 Part、45 个模块，覆盖 MCU、CAN、AUTOSAR、诊断、传感器、电机控制、Bootloader 与安全。">
<meta name="author" content="刘昌元">
<title>ECU // BSW · 车载 ECU 基础软件全栈讲义（离线版）</title>
<style>${css}</style>
</head>
<body>
<div class="sb-app">
	<header class="sb-mobile-bar">
		<button id="sb-menu" aria-label="打开课程目录">☰</button>
		<span class="sb-mobile-brand">ECU <span>//</span> BSW</span>
		<button id="sb-mobile-overview" class="sb-mobile-overview">总览</button>
	</header>

	<aside class="sb-sidebar" id="sb-sidebar">
		<div class="sb-brand">
			<p class="sb-kicker">TRAINING MANUAL · OFFLINE EDITION</p>
			<h1>ECU <span>//</span> BSW</h1>
			<p>车载基础软件全栈讲义 · CP R25-11</p>
		</div>
		<div class="sb-progress">
			<div class="sb-progress-top"><span>学习进度</span><span id="sb-progress-text">0 / 45 (0%)</span></div>
			<div class="sb-progress-bar"><span id="sb-progress-fill"></span></div>
		</div>
		<div class="sb-search">
			<input id="sb-search" type="search" placeholder="搜索模块名或内容…" aria-label="搜索课程">
		</div>
		<div class="sb-nav" id="sb-nav"></div>
		<p class="sb-search-empty" id="sb-search-empty" hidden>没有匹配的模块</p>
		<div class="sb-side-footer">
			<div class="sb-theme-wrap">
				<label for="sb-theme">主题</label>
				<select id="sb-theme" aria-label="界面主题">
					<option value="dark">Dark</option>
					<option value="light">Light</option>
					<option value="nord">Nord</option>
					<option value="dracula">Dracula</option>
				</select>
			</div>
		</div>
	</aside>
	<div class="sb-scrim" id="sb-scrim"></div>

	<main class="sb-main">
		<section class="sb-welcome" id="sb-welcome">
			<div class="sb-welcome-top">
				<span>车载 ECU 基础软件全栈讲义 · 离线单文件版</span>
				<span class="sb-seal-line"><span class="seal seal-sm" role="img" aria-label="开发者印签：刘昌元">刘昌元</span><span>REV 25-11 / 2026</span></span>
			</div>
			<div class="sb-hero">
				<div>
					<p class="sb-eyebrow">AUTOSAR CP R25-11 · AURIX TC3xx / S32K3</p>
					<h1>车载 ECU<span>基础软件全栈</span></h1>
					<p class="sb-lede">从 GPIO 的一次翻转，到 ASIL-D 的安全目标。沿着 MCU、CAN / CAN FD、AUTOSAR 协议栈、诊断、传感器、无刷电机控制、Bootloader / OTA、功能安全与网络安全的完整信号链，建立可落地的工程判断力。</p>
					<div class="sb-actions">
						<button class="sb-btn-primary" id="sb-start" type="button">开始学习 →</button>
						<span style="font-family:var(--font-mono);font-size:0.64rem;color:var(--ink-faint)">已内嵌全部内容，可离线双击打开</span>
					</div>
					<dl class="sb-stats">
						<div><dt>PARTS</dt><dd id="sb-stat-parts">10<span>个 Part</span></dd></div>
						<div><dt>MODULES</dt><dd id="sb-stat-modules">45<span>个模块</span></dd></div>
						<div><dt>SELF-CHECK</dt><dd id="sb-stat-qa">0<span>折叠自检</span></dd></div>
						<div><dt>DIAGRAMS</dt><dd id="sb-stat-diagrams">0<span>张图示</span></dd></div>
					</dl>
				</div>
				<div>
					${buildScopeSvg()}
					<p style="margin:0.75rem 0 0;font-size:0.78rem;line-height:1.8;color:var(--ink-faint)">信号链的第一课，从一条差分总线开始。后续章节会把它一路拆到 CanIf / PduR、诊断与电机控制。</p>
				</div>
			</div>
			<section class="sb-roadmap">
				<div class="sb-roadmap-head">
					<div><h2>课程总图</h2><p>10 个 Part / 45 个模块，按“原理 → 配置 → 工程陷阱”递进。点击任一 Part 进入其首个模块。</p></div>
					<p class="sb-roadmap-legend">45 个模块 · 全部交付</p>
				</div>
				<ol class="sb-roadmap-list" id="sb-roadmap"></ol>
			</section>
			<footer class="sb-welcome-footer">
				<div class="sb-author">
					<span class="seal seal-lg" role="img" aria-label="开发者印签：刘昌元">刘昌元</span>
					<div><strong>刘昌元</strong><p>讲义编制 · 开发者印签<br>车载 ECU 基础软件全栈讲义 · AUTOSAR CP R25-11 基线</p></div>
				</div>
				<p class="sb-foot-note">ECU // BSW · 离线单文件版<br>无需服务器 / 无需 npm / 双击打开</p>
			</footer>
		</section>

		<section class="sb-module-view" id="sb-module-view" hidden>
			<header class="sb-module-header">
				<div class="sb-crumb">
					<span class="sb-crumb-part" id="sb-crumb-part"></span>
					<span class="sb-crumb-sep">/</span>
					<span class="sb-crumb-current" id="sb-crumb-current"></span>
				</div>
				<div class="sb-header-actions">
					<button class="sb-btn-small" id="sb-overview" type="button">总览</button>
					<button class="sb-btn-small" id="sb-mark" type="button"><span class="sb-label">标记完成</span></button>
					<button class="sb-btn-small" id="sb-focus" type="button">全屏</button>
				</div>
			</header>
			<div class="sb-module-layout">
				<div class="sb-module-page">
					<div class="sb-module-title">
						<p class="sb-module-part" id="sb-module-part"></p>
						<h1 id="sb-module-title"></h1>
						<p class="sb-module-sub" id="sb-module-sub"></p>
					</div>
					<details class="sb-toc-inline"><summary>本页目录</summary><ol id="sb-toc-inline-list"></ol></details>
					<div id="sb-content"></div>
					<nav class="sb-module-nav"><button id="sb-prev" type="button"></button><button id="sb-next" type="button"></button></nav>
				</div>
				<aside class="sb-toc-rail"><p>本页目录</p><ol id="sb-toc-rail-list"></ol></aside>
			</div>
		</section>
	</main>

	<div class="sb-focus-bar" id="sb-focus-bar" hidden>
		<button id="sb-focus-exit" type="button">退出全屏 Esc</button>
		<button id="sb-focus-prev" type="button" aria-label="上一节">←</button>
		<span class="sb-focus-count" id="sb-focus-count">-- / --</span>
		<button id="sb-focus-next" type="button" aria-label="下一节">→</button>
	</div>
</div>
<noscript><p style="padding:2rem;font-family:sans-serif">本页需要启用 JavaScript 才能切换模块；课程正文已全部内嵌。</p></noscript>
<script id="sb-data" type="application/json">${dataJson}</script>
<script>${clientJs}</script>
</body>
</html>`;
}

async function main() {
	console.log('→ 解析课程结构…');
	const { parts, modules } = parseCourse();
	console.log(`  ${parts.length} 个 Part / ${modules.length} 个模块`);

	console.log('→ 从已构建站点提取渲染内容…');
	const extracted = await extractModules(modules);

	console.log('→ 组装单文件 CSS / HTML…');
	const css = buildCss();
	const clientJs = read('scripts/standalone-client.js');
	const html = buildHtml(parts, modules, extracted, css, clientJs);
	fs.writeFileSync(OUT, html, 'utf8');
	const size = (Buffer.byteLength(html) / 1024 / 1024).toFixed(2);
	const qa = extracted.reduce((sum, module) => sum + module.qa, 0);
	const diagrams = extracted.reduce((sum, module) => sum + module.diagrams, 0);
	console.log(`✓ 已生成 ${path.basename(OUT)}（${size} MB，${qa} 个自检，${diagrams} 张图示）`);
}

main().catch((error) => {
	console.error('✖ 生成失败：', error.message);
	process.exit(1);
});
