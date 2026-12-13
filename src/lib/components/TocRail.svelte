<script lang="ts">
	import { currentModuleId, moduleContent } from '@training-framework/core';

	let activeId = $state('');
	let entries = $derived($moduleContent?.toc ?? []);

	let h2Index = $derived.by(() => {
		const map = new Map<string, string>();
		let count = 0;
		for (const entry of entries) {
			if (entry.level === 2) {
				count += 1;
				map.set(entry.id, String(count).padStart(2, '0'));
			}
		}
		return map;
	});

	function scrollTo(id: string) {
		document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	$effect(() => {
		// 依赖当前模块与目录内容，模块切换后重建观察器。
		void $currentModuleId;
		const toc = entries;
		if (toc.length === 0 || typeof IntersectionObserver === 'undefined') return;

		let cleanup = () => {};
		let frame = requestAnimationFrame(() => {
			const headings = toc
				.map((entry) => document.getElementById(entry.id))
				.filter((el): el is HTMLElement => Boolean(el));

			if (headings.length === 0) return;

			const observer = new IntersectionObserver(
				(records) => {
					for (const record of records) {
						if (record.isIntersecting) activeId = record.target.id;
					}
				},
				{ rootMargin: '-96px 0px -64% 0px', threshold: 0 }
			);

			headings.forEach((heading) => observer.observe(heading));
			cleanup = () => observer.disconnect();
		});

		return () => {
			cancelAnimationFrame(frame);
			cleanup();
		};
	});
</script>

{#if entries.length > 0}
	<aside class="toc-rail" aria-label="本页目录">
		<p class="toc-label">本页目录</p>
		<ol>
			{#each entries as entry (entry.id)}
				<li class:sub={entry.level === 3}>
					<button
						type="button"
						class:active={activeId === entry.id}
						onclick={() => scrollTo(entry.id)}
						title={entry.text}
					>
						<span class="toc-index">{entry.level === 3 ? '─' : (h2Index.get(entry.id) ?? '')}</span>
						<span class="toc-text">{entry.text}</span>
					</button>
				</li>
			{/each}
		</ol>
		<p class="toc-hint"><kbd>F</kbd> 全屏讲授</p>
	</aside>
{/if}

<style>
	.toc-rail {
		position: fixed;
		top: 6.2rem;
		right: 1.6rem;
		z-index: 8;
		display: none;
		width: var(--tf-toc-width);
		max-height: calc(100dvh - 9rem);
		overflow-y: auto;
		padding-left: 0.9rem;
		border-left: 1px solid var(--hairline);
	}
	@media (min-width: 1660px) {
		.toc-rail {
			display: block;
		}
	}
	.toc-label {
		margin: 0 0 0.7rem;
		font-family: var(--font-mono);
		font-size: 0.6rem;
		letter-spacing: 0.04em;
		color: var(--ink-faint);
	}
	ol {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		margin: 0;
	}
	li button {
		display: flex;
		gap: 0.45rem;
		width: 100%;
		padding: 0.24rem 0.25rem;
		border: 0;
		border-radius: 3px;
		background: transparent;
		color: var(--ink-faint);
		text-align: left;
		cursor: pointer;
	}
	li button:hover {
		color: var(--color-base-content);
		background: color-mix(in oklab, var(--color-base-content) 4%, transparent);
	}
	li button.active {
		color: var(--color-primary);
		background: var(--signal-wash);
	}
	li.sub button {
		padding-left: 0.75rem;
		font-size: 0.68rem;
	}
	.toc-index {
		flex: none;
		width: 1.05rem;
		padding-top: 0.05rem;
		font-family: var(--font-mono);
		font-size: 0.58rem;
		text-align: right;
		color: var(--ink-faint);
	}
	li button.active .toc-index {
		color: var(--color-primary);
	}
	.toc-text {
		font-size: 0.72rem;
		line-height: 1.55;
		display: -webkit-box;
		line-clamp: 2;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.toc-hint {
		margin: 1rem 0 0;
		padding-top: 0.7rem;
		border-top: 1px solid var(--hairline);
		font-family: var(--font-mono);
		font-size: 0.6rem;
		color: var(--ink-faint);
	}
	kbd {
		padding: 0 0.22rem;
		border: 1px solid var(--hairline);
		border-radius: 2px;
		font-family: var(--font-mono);
	}
</style>
