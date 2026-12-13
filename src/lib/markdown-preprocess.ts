/**
 * 课程 Markdown 预处理。
 *
 * 培训框架内置的 marked 渲染器会把中文标题 slug 成空字符串，也不会给代码块
 * 加语言标签、不会渲染 Mermaid。这里在 fetch 层做一次确定性的文本变换：
 *
 *  1. 为 h2 / h3 生成稳定的 ASCII 锚点（sec-1, sec-2…），保证 TOC 可用；
 *  2. 在围栏代码块前插入隐藏的 .code-meta，供前端增强器加“语言 + 复制”工具条；
 *  3. 把 ```mermaid 围栏转换为 <figure><template>，由前端按需渲染 SVG；
 *  4. 把 :::qa 转换为原生 <details>，实现答案折叠；
 *  5. 解析文首 frontmatter，生成模块参数铭牌；
 *  6. 在文末附加作者署名与印签。
 *
 * 所有变换都在原始 Markdown 上完成，不改动 framework 包本身。
 */

const LANGUAGE_LABELS: Record<string, string> = {
	c: 'C',
	cpp: 'C++',
	json: 'JSON',
	xml: 'XML',
	arxml: 'ARXML',
	python: 'Python',
	bash: 'Shell',
	shell: 'Shell',
	sh: 'Shell',
	text: 'TXT',
	makefile: 'Makefile',
	yaml: 'YAML',
	ini: 'INI'
};

interface Frontmatter {
	code?: string;
	platform?: string;
	time?: string;
	prereq?: string;
	[key: string]: string | undefined;
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function escapeAttr(value: string): string {
	return escapeHtml(value).replace(/'/g, '&#39;');
}

function stripFrontmatter(source: string): { body: string; meta: Frontmatter } {
	const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
	if (!match) return { body: source, meta: {} };

	const meta: Frontmatter = {};
	for (const line of match[1].split(/\r?\n/)) {
		const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.+)$/);
		if (kv) meta[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, '');
	}
	return { body: source.slice(match[0].length), meta };
}

function modulePlate(meta: Frontmatter): string {
	const rows: string[] = [];
	if (meta.code) rows.push(`<span class="module-spec-code">${escapeHtml(meta.code)}</span>`);
	if (meta.platform) rows.push(`<span>平台 <b>${escapeHtml(meta.platform)}</b></span>`);
	if (meta.time) rows.push(`<span>建议 <b>${escapeHtml(meta.time)}</b></span>`);
	if (meta.prereq) rows.push(`<span>前置 <b>${escapeHtml(meta.prereq)}</b></span>`);
	if (rows.length === 0) return '';
	return `<div class="module-spec">${rows.join('')}</div>\n\n`;
}

const AUTHOR_FOOTER = `
<footer class="author-sign">
	<div class="author-meta">
		<strong>刘昌元</strong>
		<span>车载 ECU 基础软件全栈讲义 · AUTOSAR CP R25-11 基线</span>
		<span>原理 → 配置 → 工程陷阱 · 按 Part 分批交付</span>
	</div>
	<span class="seal" role="img" aria-label="开发者印签：刘昌元">刘昌元</span>
</footer>
`;

/** 解析围栏信息串：```c title="Adc 初始化" */
function parseFenceInfo(info: string): { lang: string; title: string } {
	const trimmed = info.trim();
	const titleMatch = trimmed.match(/(?:title|file)\s*=\s*"([^"]*)"/);
	const withoutMeta = trimmed.replace(/(?:title|file)\s*=\s*"[^"]*"/g, '').trim();
	const lang = (withoutMeta.split(/\s+/)[0] ?? '').toLowerCase();
	return { lang, title: titleMatch?.[1]?.trim() ?? '' };
}

function renderMermaid(code: string, title: string, figureNumber: number): string {
	const label = title || `图 ${figureNumber}`;
	return `<figure class="diagram" data-figure="${figureNumber}" data-state="pending">
<template class="mermaid-source">${escapeHtml(code)}</template>
<div class="mermaid-render"></div>
<pre class="mermaid-fallback">${escapeHtml(code)}</pre>
<figcaption><span>${escapeHtml(label)}</span></figcaption>
</figure>

`;
}

function transformHeadings(text: string, counter: { value: number }): string {
	return text.replace(/^(#{2,3})[ \t]+(.+?)[ \t]*#*[ \t]*$/gm, (_line, hashes: string, raw: string) => {
		counter.value += 1;
		const id = `sec-${counter.value}`;
		const level = hashes.length;
		const plain = raw.replace(/`/g, '').trim();
		return `<h${level} id="${id}">${escapeHtml(plain)}</h${level}>`;
	});
}

function transformQa(text: string, counter: { value: number }): string {
	return text.replace(
		/^:::qa[ \t]+(.+?)\r?\n([\s\S]*?)^:::[ \t]*$/gm,
		(_block, question: string, answer: string) => {
			counter.value += 1;
			return `<details class="qa">
<summary><span class="qa-mark">Q${counter.value}</span>${escapeHtml(question.trim())}</summary>

${answer.trim()}

</details>`;
		}
	);
}

/**
 * 纯函数：输入课程 Markdown，输出可交给 marked 的增强版 Markdown。
 * 不依赖浏览器 API，便于测试与复用。
 */
export function enhanceMarkdown(source: string): string {
	const { body, meta } = stripFrontmatter(source);
	const headingCounter = { value: 0 };
	const qaCounter = { value: 0 };
	let figureNumber = 0;

	const fenceRe = /^```([^\n`]*)\r?\n([\s\S]*?)^```[ \t]*$/gm;
	let lastIndex = 0;
	let match: RegExpExecArray | null;
	let output = '';

	const transformText = (text: string): string => {
		let transformed = transformQa(text, qaCounter);
		transformed = transformHeadings(transformed, headingCounter);
		return transformed;
	};

	while ((match = fenceRe.exec(body)) !== null) {
		const before = body.slice(lastIndex, match.index);
		output += transformText(before);

		const info = match[1] ?? '';
		const code = match[2] ?? '';
		const { lang, title } = parseFenceInfo(info);

		if (lang === 'mermaid') {
			figureNumber += 1;
			output += renderMermaid(code.replace(/\r?\n$/, ''), title, figureNumber);
		} else {
			const label = LANGUAGE_LABELS[lang] ?? (lang ? lang.toUpperCase() : 'TXT');
			output += `<p class="code-meta" data-lang="${escapeAttr(label)}" data-title="${escapeAttr(title)}" hidden></p>\n\n`;
			// 只把纯语言名交给 Shiki；title 等元信息已经写入 .code-meta，
			// 否则 marked 会把整段 info string 当成语言名，导致高亮退化为纯文本。
			const cleanCode = code.replace(/\r?\n$/, '');
			output += `\`\`\`${lang}\n${cleanCode}\n\`\`\`\n\n`;
		}

		lastIndex = fenceRe.lastIndex;
	}

	output += transformText(body.slice(lastIndex));

	return `${modulePlate(meta)}${output.trimEnd()}\n\n${AUTHOR_FOOTER}`;
}

let installed = false;

/** 在浏览器中安装 fetch 拦截器；重复调用安全。 */
export function installContentPreprocessor(): void {
	if (typeof window === 'undefined' || installed) return;
	installed = true;

	const nativeFetch = window.fetch.bind(window);

	window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		const response = await nativeFetch(input, init);

		try {
			const rawUrl =
				typeof input === 'string'
					? input
					: input instanceof URL
						? input.href
						: (input as Request).url;
			const url = new URL(rawUrl, window.location.href);

			if (!url.pathname.startsWith('/curriculum/') || !url.pathname.endsWith('.md')) {
				return response;
			}
			if (!response.ok) return response;

			const source = await response.clone().text();
			const enhanced = enhanceMarkdown(source);
			const headers = new Headers(response.headers);
			headers.set('content-type', 'text/markdown; charset=utf-8');
			headers.delete('content-length');

			return new Response(enhanced, {
				status: response.status,
				statusText: response.statusText,
				headers
			});
		} catch {
			return response;
		}
	};
}
