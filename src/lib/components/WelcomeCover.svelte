<script lang="ts">
	import { completedCount, desktopSidebarOpen, navigateToModule } from '@training-framework/core';
	import { deliveredModules, firstModuleId, roadmap, totalPlannedModules } from '../course';
	import Seal from './Seal.svelte';
	import SignalWave from './SignalWave.svelte';

	let roadmapEl = $state<HTMLElement | null>(null);

	function start() {
		if (firstModuleId) navigateToModule(firstModuleId);
	}

	function startPart(part: (typeof roadmap)[number]) {
		if (part.status === 'ready') navigateToModule(part.firstModule);
	}

	function scrollToRoadmap() {
		roadmapEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

</script>

<div
	class="cover"
	style="--cover-left: {$desktopSidebarOpen ? 'var(--tf-sidebar-width)' : '0px'}"
>
	<div class="cover-grid" aria-hidden="true"></div>

	<header class="cover-top">
		<div class="cover-brand">
			<span class="brand-mark">全栈技术培训</span>
			<span class="brand-sub">车载 ECU 基础软件 · 从寄存器到 ASIL-D</span>
		</div>
		<div class="cover-top-right">
			<Seal size="sm" />
			<span class="rev">REV 25-11 / 2026</span>
		</div>
	</header>

	<div class="cover-inner">
		<div class="cover-hero">
			<section class="cover-copy">
				<p class="cover-kicker">
					<span class="kicker-rule" aria-hidden="true"></span>
					AUTOSAR CP R25-11 · AURIX TC3xx / S32K3
				</p>
				<h1>
					<span class="line">车载 ECU</span>
					<span class="line line-soft">基础软件全栈</span>
				</h1>
				<p class="cover-lede">
					从 GPIO 的一次翻转，到 ASIL-D 的安全目标。沿着 MCU、CAN / CAN FD、AUTOSAR
					协议栈、诊断、传感器、无刷电机控制、Bootloader / OTA、功能安全与网络安全的完整信号链，
					建立可落地的工程判断力。
				</p>

				<div class="cover-actions">
					<button class="btn-start" type="button" onclick={start}>
						进入 Part 01
						<span aria-hidden="true">→</span>
					</button>
					<button class="btn-ghost" type="button" onclick={scrollToRoadmap}>查看课程总图</button>
					<span class="start-note">{$completedCount} / {deliveredModules} 已完成</span>
				</div>

				<dl class="cover-specs">
					<div>
						<dt>PARTS</dt>
						<dd>10 <span>个 Part</span></dd>
					</div>
					<div>
						<dt>MODULES</dt>
						<dd>{totalPlannedModules} <span>个模块</span></dd>
					</div>
					<div>
						<dt>DELIVERED</dt>
						<dd>{deliveredModules} <span>已交付</span></dd>
					</div>
					<div>
						<dt>BASELINE</dt>
						<dd class="text">R25-11 <span>AUTOSAR CP</span></dd>
					</div>
				</dl>
			</section>

			<div class="cover-scope">
				<p class="scope-caption">信号链的第一课，从一条差分总线开始。</p>
				<SignalWave />
				<p class="scope-note">
					本页波形为教学示意；后续 Part 02 将从终端电阻、共模范围、位定时一路拆到
					CanIf / PduR 的收发路径。
				</p>
			</div>
		</div>

		<section class="cover-roadmap" bind:this={roadmapEl} aria-labelledby="roadmap-title">
			<div class="roadmap-head">
				<div>
					<h2 id="roadmap-title">课程总图</h2>
					<p>10 个 Part / 45 个模块，按“原理 → 配置 → 工程陷阱”递进。点击任一 Part 进入其首个模块。</p>
				</div>
				<p class="roadmap-legend">
					<span class="dot ready"></span>45 个模块 · 全部交付
				</p>
			</div>

			<ol class="roadmap-list">
				{#each roadmap as part (part.code)}
					<li class:ready={part.status === 'ready'} class:planned={part.status !== 'ready'}>
						{#if part.status === 'ready'}
							<button class="roadmap-row" type="button" onclick={() => startPart(part)}>
								<span class="part-code">{part.code}</span>
								<span class="part-body">
									<span class="part-title">{part.title}</span>
									<span class="part-scope">{part.scope}</span>
								</span>
								<span class="part-meta">
									<span>{part.modules} 模块</span>
									<span class="status ready">已交付</span>
								</span>
							</button>
						{:else}
							<div class="roadmap-row">
								<span class="part-code">{part.code}</span>
								<span class="part-body">
									<span class="part-title">{part.title}</span>
									<span class="part-scope">{part.scope}</span>
								</span>
								<span class="part-meta">
									<span>{part.modules} 模块</span>
									<span class="status">排产中</span>
								</span>
							</div>
						{/if}
					</li>
				{/each}
			</ol>
		</section>

		<footer class="cover-footer">
			<div class="author-block">
				<Seal size="lg" />
				<div>
					<p class="author-name">刘昌元</p>
					<p class="author-role">讲义编制 · 开发者印签</p>
					<p class="author-note">
						本讲义以 AUTOSAR CP R25-11 为版本基线，MCAL 参考英飞凌 AURIX TC3xx / NXP
						S32K3，CAN 收发器参考 TI TCAN 系列。
					</p>
				</div>
			</div>
			<p class="footer-meta">
				<span>ECU // BSW</span>
				<span>进入模块后 · F 全屏讲授</span>
				<span>45 个模块 · 全栈知识链</span>
			</p>
		</footer>
	</div>
</div>

<style>
	.cover {
		position: fixed;
		inset: 0;
		z-index: 15;
		overflow-y: auto;
		padding-left: var(--cover-left, 0px);
		background:
			radial-gradient(
				90rem 40rem at 72% -8%,
				color-mix(in oklab, var(--color-primary) 9%, transparent),
				transparent 60%
			),
			var(--color-base-100);
	}
	.cover-grid {
		position: fixed;
		inset: 0;
		pointer-events: none;
		background-image:
			linear-gradient(
				to right,
				color-mix(in oklab, var(--color-base-content) 4%, transparent) 1px,
				transparent 1px
			),
			linear-gradient(
				to bottom,
				color-mix(in oklab, var(--color-base-content) 4%, transparent) 1px,
				transparent 1px
			);
		background-size: 32px 32px;
		mask-image: linear-gradient(to bottom, black, transparent 78%);
		opacity: 0.55;
	}
	.cover-top {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 1.1rem clamp(1.25rem, 3vw, 3rem);
		border-bottom: 1px solid var(--hairline);
		font-family: var(--font-mono);
		font-size: 0.64rem;
		letter-spacing: 0.03em;
		color: var(--ink-faint);
	}
	.cover-brand {
		display: flex;
		align-items: baseline;
		gap: 0.9rem;
		min-width: 0;
	}
	.brand-mark {
		font-family: var(--font-ui);
		font-size: 0.98rem;
		font-weight: 700;
		letter-spacing: -0.01em;
		color: var(--color-base-content);
	}
	.brand-sub {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.cover-top-right {
		display: flex;
		align-items: center;
		gap: 1rem;
		white-space: nowrap;
	}
	.rev {
		color: var(--ink-faint);
	}
	.cover-inner {
		position: relative;
		width: 100%;
		max-width: 1340px;
		margin: 0 auto;
		padding: 0 clamp(1.25rem, 3vw, 3rem);
	}
	.cover-hero {
		display: grid;
		grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr);
		gap: clamp(2.5rem, 6vw, 5.5rem);
		align-items: center;
		padding: clamp(3.5rem, 8vw, 7rem) 0 clamp(3rem, 6vw, 5rem);
	}
	.cover-kicker {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		margin-bottom: 1.6rem;
		font-family: var(--font-mono);
		font-size: 0.68rem;
		letter-spacing: 0.04em;
		color: var(--ink-faint);
	}
	.kicker-rule {
		display: inline-block;
		width: 2.2rem;
		height: 1px;
		background: var(--color-primary);
	}
	h1 {
		margin: 0 0 1.6rem;
		font-family: var(--font-ui);
		font-size: clamp(3rem, 5.6vw, 5.4rem);
		font-weight: 700;
		line-height: 1.02;
		letter-spacing: -0.035em;
		color: var(--color-base-content);
	}
	h1 .line {
		display: block;
	}
	h1 .line-soft {
		font-weight: 450;
		color: color-mix(in oklab, var(--color-base-content) 82%, transparent);
	}
	.cover-lede {
		max-width: 35rem;
		margin: 0 0 2rem;
		font-size: 1rem;
		line-height: 1.95;
		color: var(--ink-soft);
	}
	.cover-actions {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.7rem;
		margin-bottom: 2.4rem;
	}
	.btn-start,
	.btn-ghost {
		display: inline-flex;
		align-items: center;
		gap: 0.55rem;
		height: 2.8rem;
		padding: 0 1.05rem;
		border-radius: 4px;
		font-family: var(--font-ui);
		font-size: 0.86rem;
		font-weight: 600;
		letter-spacing: 0.01em;
		cursor: pointer;
	}
	.btn-start {
		border: 1px solid var(--color-primary);
		background: var(--color-primary);
		color: var(--color-primary-content);
	}
	.btn-start:hover {
		background: color-mix(in oklab, var(--color-primary) 86%, white);
		border-color: color-mix(in oklab, var(--color-primary) 86%, white);
	}
	.btn-start span {
		font-family: var(--font-mono);
		font-size: 0.9rem;
	}
	.btn-ghost {
		border: 1px solid var(--hairline-strong);
		background: transparent;
		color: var(--ink-soft);
	}
	.btn-ghost:hover {
		border-color: var(--color-primary);
		color: var(--color-primary);
		background: var(--signal-wash);
	}
	.start-note {
		font-family: var(--font-mono);
		font-size: 0.64rem;
		color: var(--ink-faint);
	}
	.cover-specs {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		margin: 0;
		border-top: 1px solid var(--hairline);
		border-bottom: 1px solid var(--hairline);
	}
	.cover-specs > div {
		padding: 0.8rem 0.9rem 0.85rem 0;
	}
	.cover-specs > div + div {
		padding-left: 0.9rem;
		border-left: 1px solid var(--hairline);
	}
	.cover-specs dt {
		margin-bottom: 0.35rem;
		font-family: var(--font-mono);
		font-size: 0.58rem;
		letter-spacing: 0.1em;
		color: var(--ink-faint);
	}
	.cover-specs dd {
		margin: 0;
		font-family: var(--font-mono);
		font-size: 1rem;
		font-weight: 500;
		color: var(--color-base-content);
		white-space: nowrap;
	}
	.cover-specs dd span {
		display: block;
		margin-top: 0.15rem;
		font-family: var(--font-ui);
		font-size: 0.62rem;
		font-weight: 400;
		color: var(--ink-faint);
	}
	.cover-specs dd.text {
		font-size: 0.9rem;
	}
	.cover-scope {
		min-width: 0;
	}
	.scope-caption {
		margin-bottom: 0.8rem;
		font-family: var(--font-mono);
		font-size: 0.66rem;
		color: var(--ink-faint);
	}
	.scope-note {
		margin-top: 0.85rem;
		font-size: 0.78rem;
		line-height: 1.8;
		color: var(--ink-faint);
	}
	.cover-roadmap {
		padding: 2.5rem 0 1rem;
		scroll-margin-top: 1rem;
	}
	.roadmap-head {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 2rem;
		padding-bottom: 1rem;
		border-bottom: 1px solid var(--hairline-strong);
	}
	.roadmap-head h2 {
		margin: 0 0 0.35rem;
		font-size: 1.35rem;
		font-weight: 700;
		letter-spacing: -0.02em;
	}
	.roadmap-head p {
		margin: 0;
		font-size: 0.8rem;
		line-height: 1.75;
		color: var(--ink-faint);
	}
	.roadmap-legend {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		white-space: nowrap;
		font-family: var(--font-mono);
		font-size: 0.62rem;
	}
	.dot {
		display: inline-block;
		width: 6px;
		height: 6px;
		border-radius: 50%;
	}
	.dot.ready {
		background: var(--color-primary);
	}
	.roadmap-list {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		column-gap: 2.5rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.roadmap-list li {
		border-bottom: 1px solid var(--hairline);
	}
	.roadmap-row {
		display: grid;
		grid-template-columns: 3.1rem minmax(0, 1fr) auto;
		gap: 0.9rem;
		width: 100%;
		padding: 0.85rem 0;
		text-align: left;
		background: transparent;
		border: 0;
		color: inherit;
	}
	button.roadmap-row {
		cursor: pointer;
	}
	button.roadmap-row:hover .part-title {
		color: var(--color-primary);
	}
	button.roadmap-row:hover .part-code {
		color: var(--color-primary);
	}
	.part-code {
		padding-top: 0.1rem;
		font-family: var(--font-mono);
		font-size: 0.7rem;
		color: var(--ink-faint);
	}
	.ready .part-code {
		color: var(--color-primary);
	}
	.part-body {
		display: flex;
		flex-direction: column;
		gap: 0.18rem;
		min-width: 0;
	}
	.part-title {
		font-size: 0.9rem;
		font-weight: 600;
		letter-spacing: 0.01em;
		color: var(--color-base-content);
	}
	.planned .part-title {
		color: var(--ink-soft);
		font-weight: 500;
	}
	.part-scope {
		font-size: 0.72rem;
		line-height: 1.65;
		color: var(--ink-faint);
	}
	.part-meta {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0.2rem;
		font-family: var(--font-mono);
		font-size: 0.6rem;
		color: var(--ink-faint);
		white-space: nowrap;
	}
	.status {
		color: var(--ink-faint);
	}
	.status.ready {
		color: var(--color-primary);
	}
	.cover-footer {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 2rem;
		margin-top: 2.5rem;
		padding: 2rem 0 2.5rem;
		border-top: 1px solid var(--hairline-strong);
	}
	.author-block {
		display: flex;
		align-items: center;
		gap: 1.1rem;
	}
	.author-name {
		margin: 0 0 0.15rem;
		font-size: 1rem;
		font-weight: 650;
		letter-spacing: 0.02em;
	}
	.author-role {
		margin: 0 0 0.4rem;
		font-family: var(--font-mono);
		font-size: 0.62rem;
		color: var(--ink-faint);
	}
	.author-note {
		max-width: 34rem;
		margin: 0;
		font-size: 0.72rem;
		line-height: 1.75;
		color: var(--ink-faint);
	}
	.footer-meta {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0.3rem;
		margin: 0;
		font-family: var(--font-mono);
		font-size: 0.6rem;
		color: var(--ink-faint);
		white-space: nowrap;
	}
	@media (max-width: 1120px) {
		.cover-hero {
			grid-template-columns: 1fr;
			gap: 2.8rem;
			padding-top: 4rem;
		}
		.cover-scope {
			max-width: 44rem;
		}
		.roadmap-list {
			grid-template-columns: 1fr;
		}
	}
	@media (max-width: 1023px) {
		.cover {
			padding-top: 3.1rem;
			padding-left: 0;
		}
		.cover-top {
			display: none;
		}
		.cover-top {
			padding-inline: 1.15rem;
		}
		.brand-sub {
			display: none;
		}
	}
	@media (max-width: 640px) {
		h1 {
			font-size: clamp(2.65rem, 12vw, 3.6rem);
		}
		.cover-specs {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.cover-specs > div:nth-child(3) {
			border-left: none;
			padding-left: 0;
			border-top: 1px solid var(--hairline);
		}
		.cover-specs > div:nth-child(4) {
			border-top: 1px solid var(--hairline);
		}
		.roadmap-head {
			flex-direction: column;
			align-items: flex-start;
			gap: 0.7rem;
		}
		.roadmap-row {
			grid-template-columns: 2.6rem minmax(0, 1fr);
		}
		.part-meta {
			grid-column: 2;
			flex-direction: row;
			align-items: center;
			justify-content: flex-start;
			gap: 0.7rem;
			margin-top: 0.25rem;
		}
		.cover-footer {
			flex-direction: column;
			align-items: flex-start;
		}
		.footer-meta {
			align-items: flex-start;
		}
		.author-block {
			align-items: flex-start;
		}
	}
</style>
