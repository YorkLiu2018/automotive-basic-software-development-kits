<script lang="ts">
	import { tick } from 'svelte';
	import {
		contentLoading,
		currentModule,
		currentModuleId,
		currentPart,
		moduleContent,
		navigateToModule,
		nextModule,
		prevModule
	} from '@training-framework/core';
	import { closePresentation, presentationOpen } from '../stores/presentation';
	import Seal from './Seal.svelte';

	let scroller = $state<HTMLElement | null>(null);
	let contentEl = $state<HTMLElement | null>(null);
	let exitButton = $state<HTMLButtonElement | null>(null);
	let previousFocus: HTMLElement | null = null;
	let activeIndex = $state(0);

	let open = $derived($presentationOpen);
	let html = $derived(
		($moduleContent?.html ?? '').replace(/\sid="sec-/g, ' data-sec="sec-')
	);
	let sections = $derived(($moduleContent?.toc ?? []).filter((entry) => entry.level === 2));
	let sectionLabel = $derived(
		sections.length > 0
			? `${String(Math.min(activeIndex + 1, sections.length)).padStart(2, '0')} / ${String(sections.length).padStart(2, '0')}`
			: '-- / --'
	);

	function h2Nodes(): HTMLElement[] {
		if (!contentEl) return [];
		return Array.from(contentEl.querySelectorAll<HTMLElement>('h2[data-sec]'));
	}

	function gotoSection(index: number, smooth = true) {
		const nodes = h2Nodes();
		if (nodes.length === 0) return;
		const clamped = Math.max(0, Math.min(index, nodes.length - 1));
		nodes[clamped].scrollIntoView({
			behavior: smooth ? 'smooth' : 'auto',
			block: 'start'
		});
		activeIndex = clamped;
	}

	function handleScroll() {
		if (!open || !scroller) return;
		const nodes = h2Nodes();
		if (nodes.length === 0) return;
		const scrollerTop = scroller.getBoundingClientRect().top;
		let next = 0;
		nodes.forEach((node, index) => {
			const relative = node.getBoundingClientRect().top - scrollerTop;
			if (relative <= 150) next = index;
		});
		activeIndex = next;
	}

	function goModule(offset: -1 | 1) {
		const target = offset === -1 ? $prevModule : $nextModule;
		if (target) navigateToModule(target.id);
	}

	function close() {
		closePresentation();
	}

	async function toggleNativeFullscreen() {
		try {
			if (document.fullscreenElement) {
				await document.exitFullscreen();
			} else {
				await document.documentElement.requestFullscreen();
			}
		} catch {
			/* 浏览器拒绝时保留覆盖层模式 */
		}
	}

	function handleKeydown(event: KeyboardEvent) {
		if (!open) return;

		switch (event.key) {
			case 'Escape':
				event.preventDefault();
				close();
				break;
			case 'ArrowRight':
			case 'PageDown':
				event.preventDefault();
				gotoSection(activeIndex + 1);
				break;
			case 'ArrowLeft':
			case 'PageUp':
				event.preventDefault();
				gotoSection(activeIndex - 1);
				break;
			case 'Home':
				event.preventDefault();
				gotoSection(0);
				break;
			case 'End':
				event.preventDefault();
				gotoSection(sections.length - 1);
				break;
			case 'f':
			case 'F':
				event.preventDefault();
				void toggleNativeFullscreen();
				break;
			default:
				break;
		}
	}

	$effect(() => {
		if (typeof document === 'undefined') return;

		if (open) {
			previousFocus = document.activeElement as HTMLElement | null;
			document.documentElement.classList.add('presentation-active');
			document.body.style.overflow = 'hidden';
			const app = document.querySelector('.tf-app');
			if (app instanceof HTMLElement) app.inert = true;

			if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
				document.documentElement.requestFullscreen().catch(() => {
					/* 覆盖层本身就是全屏布局，原生全屏失败可接受 */
				});
			}

			void tick().then(() => {
				activeIndex = 0;
				if (scroller) scroller.scrollTop = 0;
				exitButton?.focus({ preventScroll: true });
			});
		} else {
			document.documentElement.classList.remove('presentation-active');
			document.body.style.overflow = '';
			const app = document.querySelector('.tf-app');
			if (app instanceof HTMLElement) app.inert = false;

			if (document.fullscreenElement && document.exitFullscreen) {
				document.exitFullscreen().catch(() => {});
			}
			previousFocus?.focus?.({ preventScroll: true });
		}
	});

	$effect(() => {
		// 模块切换时回到页首，并刷新章节计数。
		void $currentModuleId;
		void $moduleContent;
		if (!open) return;
		activeIndex = 0;
		void tick().then(() => {
			if (scroller) scroller.scrollTop = 0;
		});
	});
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
	<div
		class="presentation"
		role="dialog"
		aria-modal="true"
		aria-label="全屏讲授模式"
	>
		<header class="pres-bar">
			<div class="pres-ident">
				<span class="pres-part">{$currentPart?.name ?? 'ECU // BSW'}</span>
				<span class="pres-module">{$currentModule?.name ?? ''}</span>
			</div>

			<div class="pres-dots" aria-label="章节导航">
				{#each sections as section, index (section.id)}
					<button
						type="button"
						class:active={index === activeIndex}
						aria-label={`第 ${index + 1} 节：${section.text}`}
						title={section.text}
						onclick={() => gotoSection(index)}
					></button>
				{/each}
			</div>

			<div class="pres-tools">
				<button
					class="pres-icon-btn"
					type="button"
					onclick={toggleNativeFullscreen}
					aria-label="切换浏览器全屏"
					title="切换浏览器全屏（F）"
				>
					<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
						<path
							d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"
							fill="none"
							stroke="currentColor"
							stroke-width="1.6"
						/>
					</svg>
				</button>
				<button class="pres-exit" type="button" onclick={close} bind:this={exitButton}>
					退出全屏 <kbd>Esc</kbd>
				</button>
			</div>
		</header>

		{#if $contentLoading}
			<div class="pres-state">
				<span class="pres-loader" aria-hidden="true"></span>
				<p>正在载入讲义…</p>
			</div>
		{:else if !$moduleContent}
			<div class="pres-state">
				<p>当前模块还没有可展示的内容。</p>
				<button class="pres-exit" type="button" onclick={close}>返回课程</button>
			</div>
		{:else}
			<div class="pres-scroll" bind:this={scroller} onscroll={handleScroll}>
				<div class="pres-page">
					<div class="pres-title">
						<p class="pres-eyebrow">
							{$currentPart?.name ?? ''}
							<span>/</span>
							全屏讲授
						</p>
						<h1>{$currentModule?.name ?? ''}</h1>
					</div>

					{#key $currentModuleId}
						<div class="pres-content tf-markdown" bind:this={contentEl}>
							{@html html}
						</div>
					{/key}
				</div>
			</div>

			<button
				class="side-nav prev"
				type="button"
				disabled={activeIndex <= 0}
				onclick={() => gotoSection(activeIndex - 1)}
				aria-label="上一节"
			>
				←
			</button>
			<button
				class="side-nav next"
				type="button"
				disabled={activeIndex >= sections.length - 1}
				onclick={() => gotoSection(activeIndex + 1)}
				aria-label="下一节"
			>
				→
			</button>

			<footer class="pres-foot">
				<button
					class="module-step"
					type="button"
					disabled={!$prevModule}
					onclick={() => goModule(-1)}
				>
					<span class="step-arrow">←</span>
					<span class="step-body">
						<span class="step-label">上一模块</span>
						<span class="step-name">{$prevModule?.name ?? '—'}</span>
					</span>
				</button>

				<div class="pres-status">
					<Seal size="sm" />
					<div>
						<p class="status-count">{sectionLabel}</p>
						<p class="status-hint">← → 切换章节 · Esc 退出</p>
					</div>
				</div>

				<button
					class="module-step next"
					type="button"
					disabled={!$nextModule}
					onclick={() => goModule(1)}
				>
					<span class="step-body">
						<span class="step-label">下一模块</span>
						<span class="step-name">{$nextModule?.name ?? '—'}</span>
					</span>
					<span class="step-arrow">→</span>
				</button>
			</footer>
		{/if}
	</div>
{/if}

<style>
	.presentation {
		position: fixed;
		inset: 0;
		z-index: 100;
		display: flex;
		flex-direction: column;
		background: var(--color-base-100);
		color: var(--color-base-content);
	}
	.pres-bar {
		position: relative;
		z-index: 3;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
		align-items: center;
		gap: 1rem;
		min-height: 3.2rem;
		padding: 0.55rem 1.1rem;
		padding-top: calc(0.55rem + var(--tf-safe-area-top, 0px));
		border-bottom: 1px solid var(--hairline);
		background: color-mix(in oklab, var(--color-base-100) 92%, transparent);
		backdrop-filter: blur(12px);
	}
	.pres-ident {
		display: flex;
		flex-direction: column;
		gap: 0.08rem;
		min-width: 0;
	}
	.pres-part,
	.pres-module {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.pres-part {
		font-family: var(--font-mono);
		font-size: 0.6rem;
		letter-spacing: 0.03em;
		color: var(--ink-faint);
	}
	.pres-module {
		font-size: 0.78rem;
		font-weight: 600;
	}
	.pres-dots {
		display: flex;
		align-items: center;
		gap: 3px;
	}
	.pres-dots button {
		width: 24px;
		height: 3px;
		padding: 0;
		border: 0;
		border-radius: 1px;
		background: var(--hairline-strong);
		cursor: pointer;
	}
	.pres-dots button:hover {
		background: var(--ink-faint);
	}
	.pres-dots button.active {
		background: var(--color-primary);
	}
	.pres-tools {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 0.45rem;
	}
	.pres-icon-btn,
	.pres-exit {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		height: 1.9rem;
		padding: 0 0.55rem;
		border: 1px solid var(--hairline-strong);
		border-radius: 3px;
		background: transparent;
		color: var(--ink-soft);
		font-family: var(--font-mono);
		font-size: 0.64rem;
		cursor: pointer;
	}
	.pres-icon-btn:hover,
	.pres-exit:hover {
		border-color: var(--color-primary);
		color: var(--color-primary);
		background: var(--signal-wash);
	}
	.pres-exit kbd {
		padding: 0 0.2rem;
		border: 1px solid var(--hairline);
		border-radius: 2px;
		font-size: 0.56rem;
		color: var(--ink-faint);
	}
	.pres-scroll {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		scroll-behavior: smooth;
	}
	.pres-page {
		width: 100%;
		max-width: 76rem;
		margin: 0 auto;
		padding: clamp(2.5rem, 6vw, 5rem) clamp(1.4rem, 6vw, 5rem) 9rem;
	}
	.pres-title {
		margin-bottom: 2.5rem;
		padding-bottom: 1.3rem;
		border-bottom: 1px solid var(--hairline);
	}
	.pres-eyebrow {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin: 0 0 0.65rem;
		font-family: var(--font-mono);
		font-size: 0.66rem;
		color: var(--ink-faint);
	}
	.pres-eyebrow span {
		color: var(--color-primary);
	}
	.pres-title h1 {
		margin: 0;
		font-size: clamp(2rem, 4.4vw, 3.6rem);
		font-weight: 700;
		line-height: 1.14;
		letter-spacing: -0.03em;
	}
	.pres-content {
		font-size: 1.04rem;
		line-height: 2;
	}
	.pres-content :global(h2) {
		scroll-margin-top: 5.5rem;
		font-size: clamp(1.45rem, 2.2vw, 1.85rem);
		margin-top: 3.6rem;
	}
	.pres-content :global(h3) {
		scroll-margin-top: 5.5rem;
		font-size: 1.15rem;
		margin-top: 2.2rem;
	}
	.pres-content :global(pre.shiki) {
		font-size: 14.5px;
		line-height: 1.75;
	}
	.pres-content :global(.diagram .mermaid-render) {
		padding: 2rem 1.25rem;
	}
	.pres-content :global(p),
	.pres-content :global(li) {
		max-width: 66rem;
	}
	.side-nav {
		position: fixed;
		top: 50%;
		z-index: 2;
		width: 2.5rem;
		height: 2.5rem;
		border: 1px solid var(--hairline-strong);
		border-radius: 4px;
		background: color-mix(in oklab, var(--color-base-200) 84%, transparent);
		backdrop-filter: blur(8px);
		color: var(--ink-soft);
		font-family: var(--font-mono);
		font-size: 0.9rem;
		cursor: pointer;
		transform: translateY(-50%);
	}
	.side-nav.prev {
		left: 0.8rem;
	}
	.side-nav.next {
		right: 0.8rem;
	}
	.side-nav:hover:not(:disabled) {
		border-color: var(--color-primary);
		color: var(--color-primary);
	}
	.side-nav:disabled {
		opacity: 0.25;
		cursor: default;
	}
	.pres-foot {
		position: relative;
		z-index: 3;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
		align-items: center;
		gap: 1rem;
		min-height: 3.6rem;
		padding: 0.5rem 1.1rem;
		padding-bottom: calc(0.5rem + var(--tf-safe-area-bottom, 0px));
		border-top: 1px solid var(--hairline);
		background: color-mix(in oklab, var(--color-base-100) 92%, transparent);
		backdrop-filter: blur(12px);
	}
	.module-step {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		justify-self: start;
		width: fit-content;
		max-width: 100%;
		min-width: 0;
		padding: 0.3rem 0.4rem;
		border: 1px solid transparent;
		border-radius: 3px;
		background: transparent;
		color: var(--ink-soft);
		text-align: left;
		cursor: pointer;
	}
	.module-step.next {
		justify-self: end;
		justify-content: flex-end;
		text-align: right;
	}
	.module-step:hover:not(:disabled) {
		border-color: var(--hairline-strong);
		background: transparent;
		color: var(--color-primary);
	}
	.module-step:disabled {
		opacity: 0.3;
		cursor: default;
	}
	.step-arrow {
		font-family: var(--font-mono);
		font-size: 0.9rem;
	}
	.step-body {
		display: flex;
		flex-direction: column;
		gap: 0.05rem;
		min-width: 0;
	}
	.step-label {
		font-family: var(--font-mono);
		font-size: 0.56rem;
		color: var(--ink-faint);
	}
	.step-name {
		font-size: 0.72rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.pres-status {
		display: flex;
		align-items: center;
		gap: 0.6rem;
	}
	.status-count {
		margin: 0;
		font-family: var(--font-mono);
		font-size: 0.68rem;
		color: var(--color-primary);
	}
	.status-hint {
		margin: 0.1rem 0 0;
		font-family: var(--font-mono);
		font-size: 0.56rem;
		color: var(--ink-faint);
		white-space: nowrap;
	}
	.pres-state {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 1rem;
		font-family: var(--font-mono);
		font-size: 0.72rem;
		color: var(--ink-faint);
	}
	.pres-loader {
		width: 0.8rem;
		height: 0.8rem;
		background: var(--color-primary);
		box-shadow: 0 0 0 4px var(--signal-wash);
	}
	@media (max-width: 1199px) {
		.side-nav {
			display: none;
		}
	}
	@media (max-width: 767px) {
		.pres-bar {
			grid-template-columns: minmax(0, 1fr) auto;
			gap: 0.5rem;
		}
		.pres-dots {
			display: none;
		}
		.pres-part {
			display: none;
		}
		.pres-exit kbd {
			display: none;
		}
		.pres-page {
			padding-top: 2rem;
		}
		.pres-foot {
			grid-template-columns: auto 1fr auto;
			gap: 0.5rem;
		}
		.step-body {
			display: none;
		}
		.pres-status {
			justify-content: center;
		}
		.status-hint {
			display: none;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.pres-scroll {
			scroll-behavior: auto;
		}
	}
</style>
