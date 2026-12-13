<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { allModules, closeSidebar, currentModuleId, navigateToModule } from '@training-framework/core';

	/**
	 * 框架自带的 ModuleItem 在已缓存目录时，点击模块名只会展开章节列表、不导航。
	 * 本站把章节导航放在正文右侧（宽屏）与内容页本身，因此这里让模块行恢复为
	 * “点击即进入模块”，同时保留复选框的完成状态切换。
	 */
	// 45 个模块全部展开会让侧栏过长：按当前模块所在 Part 做手风琴折叠。
	function syncAccordion(attempt = 0) {
		const sections = Array.from(
			document.querySelectorAll<HTMLElement>('.tf-sidebar .space-y-2 > div')
		);
		if (sections.length === 0) {
			if (attempt < 20) window.setTimeout(() => syncAccordion(attempt + 1), 50);
			return;
		}

		const activeSection = sections.find((section) =>
			section.querySelector('li[class*="bg-primary"]')
		);
		const openSection = activeSection ?? sections[0];

		for (const section of sections) {
			const header = section.querySelector<HTMLElement>(':scope > button');
			const list = section.querySelector<HTMLElement>(':scope > ul');
			if (!header || !list) continue;
			const isOpen = !list.classList.contains('hidden');
			if (section === openSection && !isOpen) header.click();
			if (section !== openSection && isOpen) header.click();
		}
	}

	$effect(() => {
		void $currentModuleId;
		void tick().then(() => requestAnimationFrame(() => syncAccordion()));
	});

	onMount(() => {
		function handleClick(event: MouseEvent) {
			const target = event.target as HTMLElement | null;
			if (!target) return;

			if (target.closest('.tf-sidebar li input[type="checkbox"]')) return;

			const button = target.closest<HTMLElement>('.tf-sidebar li > div > button');
			if (!button) return;

			const name = button.querySelector('.flex-1')?.textContent?.trim();
			const module = $allModules.find((item) => item.name === name);
			if (!module) return;

			event.preventDefault();
			event.stopPropagation();
			navigateToModule(module.id);
			closeSidebar();
		}

		document.addEventListener('click', handleClick, true);
		return () => document.removeEventListener('click', handleClick, true);
	});
</script>
