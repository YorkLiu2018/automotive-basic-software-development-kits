/**
 * 正文增强动作：代码工具条、Mermaid 渲染、表格横向滚动等。
 * 以 Svelte action 形式挂载，并监听框架重渲染产生的 DOM 变化。
 */

type MermaidApi = typeof import('mermaid')['default'];

let mermaidPromise: Promise<MermaidApi> | null = null;
let diagramSeq = 0;

async function getMermaid(): Promise<MermaidApi> {
	if (!mermaidPromise) {
		mermaidPromise = import('mermaid').then((mod) => {
			const mermaid = mod.default;
			mermaid.initialize({
				startOnLoad: false,
				securityLevel: 'strict',
				theme: 'base',
				fontFamily:
					"'Overpass Variable', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif",
				themeVariables: {
					background: '#0a0f16',
					primaryColor: '#15202c',
					primaryTextColor: '#e6edf3',
					primaryBorderColor: '#3b4a5e',
					lineColor: '#f0a63c',
					secondaryColor: '#11302c',
					secondaryTextColor: '#d9f6f1',
					secondaryBorderColor: '#2f6f68',
					tertiaryColor: '#1a2432',
					tertiaryTextColor: '#dbe6f2',
					tertiaryBorderColor: '#33465c',
					edgeLabelBackground: '#0d141d',
					clusterBkg: '#111925',
					clusterBorder: '#2a3a4d',
					titleColor: '#e6edf3',
					nodeTextColor: '#e6edf3',
					textColor: '#c9d6e3',
					fontSize: '14px',
					actorBkg: '#15202c',
					actorBorder: '#3b4a5e',
					actorTextColor: '#e6edf3',
					actorLineColor: '#3b4a5e',
					signalColor: '#e6edf3',
					signalTextColor: '#e6edf3',
					labelBoxBkgColor: '#15202c',
					labelBoxBorderColor: '#3b4a5e',
					labelTextColor: '#e6edf3',
					loopTextColor: '#e6edf3',
					noteBkgColor: '#1a2432',
					noteBorderColor: '#3b4a5e',
					noteTextColor: '#dbe6f2',
					sequenceNumberColor: '#0a0f16',
					activationBkgColor: '#2a3a4d',
					activationBorderColor: '#f0a63c'
				},
				flowchart: {
					curve: 'basis',
					padding: 14,
					nodeSpacing: 42,
					rankSpacing: 46,
					useMaxWidth: true
				},
				sequence: {
					useMaxWidth: true,
					wrap: false,
					mirrorActors: false,
					messageAlign: 'left'
				},
				state: { useMaxWidth: true },
				class: { useMaxWidth: true },
				er: { useMaxWidth: true }
			});
			return mermaid;
		});
	}
	return mermaidPromise;
}

async function renderDiagrams(root: HTMLElement): Promise<void> {
	const figures = Array.from(
		root.querySelectorAll<HTMLElement>('figure.diagram[data-state="pending"]')
	);
	if (figures.length === 0) return;

	const mermaid = await getMermaid();

	for (const figure of figures) {
		if (figure.dataset.state !== 'pending') continue;
		figure.dataset.state = 'rendering';

		const template = figure.querySelector<HTMLTemplateElement>('template.mermaid-source');
		const target = figure.querySelector<HTMLElement>('.mermaid-render');
		const source = (template?.content?.textContent ?? '').trim();

		if (!template || !target || !source) {
			figure.dataset.state = 'error';
			continue;
		}

		try {
			diagramSeq += 1;
			const id = `mermaid-${diagramSeq}`;
			const { svg } = await mermaid.render(id, source);
			target.innerHTML = svg;
			figure.dataset.state = 'done';
			template.remove();
		} catch {
			figure.dataset.state = 'error';
		}
	}
}

function copyText(text: string): Promise<void> {
	if (navigator.clipboard?.writeText) {
		return navigator.clipboard.writeText(text);
	}
	return new Promise((resolve, reject) => {
		try {
			const area = document.createElement('textarea');
			area.value = text;
			area.style.position = 'fixed';
			area.style.opacity = '0';
			document.body.appendChild(area);
			area.select();
			document.execCommand('copy');
			area.remove();
			resolve();
		} catch (error) {
			reject(error);
		}
	});
}

function buildCodeToolbars(root: HTMLElement): void {
	const pres = Array.from(root.querySelectorAll<HTMLPreElement>('pre')).filter(
		(pre) => !pre.closest('.code-shell') && !pre.classList.contains('mermaid-fallback')
	);

	for (const pre of pres) {
		const meta = pre.previousElementSibling;
		const shell = document.createElement('div');
		shell.className = 'code-shell';

		const head = document.createElement('div');
		head.className = 'code-head';

		const lang = document.createElement('span');
		lang.className = 'code-lang';
		lang.textContent = meta?.getAttribute('data-lang') || 'CODE';

		const title = document.createElement('span');
		title.className = 'code-title';
		title.textContent = meta?.getAttribute('data-title') || '';

		const copy = document.createElement('button');
		copy.type = 'button';
		copy.className = 'code-copy';
		copy.setAttribute('aria-label', '复制代码');
		copy.textContent = '复制';
		copy.addEventListener('click', async () => {
			try {
				await copyText(pre.textContent ?? '');
				copy.dataset.copied = 'true';
				copy.textContent = '已复制';
				window.setTimeout(() => {
					copy.dataset.copied = 'false';
					copy.textContent = '复制';
				}, 1600);
			} catch {
				copy.textContent = '复制失败';
			}
		});

		head.append(lang, title, copy);
		pre.parentNode?.insertBefore(shell, pre);
		shell.append(head, pre);

		if (meta?.classList.contains('code-meta')) meta.remove();
	}
}

function wrapTables(root: HTMLElement): void {
	for (const table of Array.from(root.querySelectorAll('table'))) {
		if (table.parentElement?.classList.contains('table-scroll')) continue;
		const wrapper = document.createElement('div');
		wrapper.className = 'table-scroll';
		table.parentNode?.insertBefore(wrapper, table);
		wrapper.appendChild(table);
	}
}

function secureLinks(root: HTMLElement): void {
	for (const anchor of Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href^="http"]'))) {
		anchor.target = '_blank';
		anchor.rel = 'noopener noreferrer';
	}
}

export function enhanceContent(node: HTMLElement): { destroy: () => void } {
	let frame = 0;
	let active = true;

	const run = () => {
		if (!active) return;
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(async () => {
			if (!active) return;
			buildCodeToolbars(node);
			wrapTables(node);
			secureLinks(node);
			await renderDiagrams(node);
		});
	};

	const observer = new MutationObserver(() => run());
	observer.observe(node, { childList: true, subtree: true });
	run();

	return {
		destroy() {
			active = false;
			cancelAnimationFrame(frame);
			observer.disconnect();
		}
	};
}
