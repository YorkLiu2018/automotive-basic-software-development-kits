<script lang="ts">
	import { onMount } from 'svelte';
	import { TrainingShell, configureMarkdown, currentModuleId } from '@training-framework/core';
	import Presentation from '../lib/components/Presentation.svelte';
	import SidebarUX from '../lib/components/SidebarUX.svelte';
	import TocRail from '../lib/components/TocRail.svelte';
	import WelcomeCover from '../lib/components/WelcomeCover.svelte';
	import { course } from '../lib/course';
	import { enhanceContent } from '../lib/enhance-content';
	import { openPresentation, presentationOpen } from '../lib/stores/presentation';

	// 先完成 Shiki 语言注册，再挂载 TrainingShell，避免首屏内容在注册完成前
	// 被渲染成纯文本（框架内部存在 initHashRouting → loadModuleContent 的竞态）。
	let shikiReady = $state(false);

	onMount(() => {
		configureMarkdown(course.languages)
			.catch(() => {
				/* 语言注册失败时仍允许课程以降级样式运行 */
			})
			.finally(() => {
				shikiReady = true;
			});
	});

	function handleGlobalKeydown(event: KeyboardEvent) {
		if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
		if (!$currentModuleId || $presentationOpen) return;

		const target = event.target as HTMLElement | null;
		if (
			target?.closest('input, textarea, select, [contenteditable="true"]') ||
			event.key.toLowerCase() !== 'f'
		) {
			return;
		}

		event.preventDefault();
		openPresentation();
	}
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<div class="site-frame" use:enhanceContent>
	{#if shikiReady}
		<TrainingShell config={course} />
		<SidebarUX />
	{/if}

	{#if !$currentModuleId}
		<WelcomeCover />
	{/if}

	{#if $currentModuleId}
		<TocRail />

		<button
			class="present-trigger"
			type="button"
			onclick={openPresentation}
			aria-label="全屏讲授模式，快捷键 F"
		>
			<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
				<path
					d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"
					fill="none"
					stroke="currentColor"
					stroke-width="1.6"
				/>
			</svg>
			<span class="present-label">全屏讲授</span>
			<kbd>F</kbd>
		</button>
	{/if}

	<Presentation />
</div>

<style>
	.site-frame {
		min-height: 100dvh;
	}
</style>
