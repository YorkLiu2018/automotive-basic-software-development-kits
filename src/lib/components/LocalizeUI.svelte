<script lang="ts">
	import { onMount } from 'svelte';

	/**
	 * 培训框架的少量内建 UI 文案是英文的。这里做一层轻量本地化，
	 * 只处理框架外壳的固定文案，不触碰课程正文。
	 */
	const EXACT: Record<string, string> = {
		'Mark Complete': '标记完成',
		Completed: '已完成',
		'On this page': '本页目录',
		Progress: '学习进度',
		'Get Started': '开始学习',
		'Continue Learning': '继续学习',
		Prev: '上一节',
		Next: '下一节',
		Complete: '完成',
		Done: '已完成',
		done: '完成',
		Submit: '提交',
		'Correct!': '回答正确',
		Incorrect: '回答错误',
		'Try Again': '再试一次'
	};

	const ARIA: Record<string, string> = {
		'Expand sidebar': '展开侧边栏',
		'Collapse sidebar': '收起侧边栏',
		'Close sidebar': '关闭侧边栏'
	};

	let scheduled = 0;

	function translateNode(node: Text) {
		const parent = node.parentElement;
		if (!parent) return;
		if (parent.closest('.tf-markdown, .pres-content, .cover, script, style, code, pre, .seal')) {
			return;
		}

		const value = node.nodeValue ?? '';
		const core = value.trim();
		if (!core) return;

		const leading = value.slice(0, value.indexOf(core));
		const trailing = value.slice(value.indexOf(core) + core.length);

		const direct = EXACT[core];
		if (direct) {
			node.nodeValue = `${leading}${direct}${trailing}`;
			return;
		}
		if (/^✓\s*Completed$/.test(core)) {
			node.nodeValue = `${leading}✓ 已完成${trailing}`;
			return;
		}
		const progress = core.match(/^(\d+)\s+of\s+(\d+)\s+modules$/);
		if (progress) {
			node.nodeValue = `${leading}${progress[1]} / ${progress[2]} 个模块${trailing}`;
		}
	}

	function translateAria(root: ParentNode) {
		for (const el of Array.from(root.querySelectorAll('[aria-label]'))) {
			const current = el.getAttribute('aria-label') ?? '';
			const next = ARIA[current];
			if (next) el.setAttribute('aria-label', next);
		}
	}

	function translateAll() {
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		let node: Node | null;
		while ((node = walker.nextNode())) {
			translateNode(node as Text);
		}
		translateAria(document.body);
	}

	onMount(() => {
		translateAll();

		const observer = new MutationObserver(() => {
			cancelAnimationFrame(scheduled);
			scheduled = requestAnimationFrame(translateAll);
		});
		observer.observe(document.body, {
			childList: true,
			subtree: true,
			characterData: true
		});

		return () => {
			cancelAnimationFrame(scheduled);
			observer.disconnect();
		};
	});
</script>
