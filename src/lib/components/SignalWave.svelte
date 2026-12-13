<script lang="ts">
	const bits = [0, 1, 0, 0, 1, 1, 0, 1];
	const bitWidth = 52;
	const x0 = 68;

	function level(bit: number, high: boolean): number {
		if (bit === 0) return high ? 3.5 : 1.5;
		return 2.5;
	}

	function y(voltage: number): number {
		return 238 - voltage * 50;
	}

	function trace(high: boolean): string {
		let d = `M 38 ${y(level(bits[0], high))}`;
		for (let i = 0; i < bits.length; i += 1) {
			const xEnd = x0 + (i + 1) * bitWidth;
			if (i < bits.length - 1 && level(bits[i], high) !== level(bits[i + 1], high)) {
				d += ` H ${xEnd - 4} L ${xEnd + 4} ${y(level(bits[i + 1], high))}`;
			} else {
				d += ` H ${xEnd}`;
			}
		}
		return d;
	}

	const canH = trace(true);
	const canL = trace(false);

	const dominantBands = bits
		.map((bit, index) => ({ bit, index }))
		.filter(({ bit }) => bit === 0)
		.map(({ index }) => ({
			x: x0 + index * bitWidth + 4,
			width: bitWidth - 8
		}));
</script>

<figure class="scope">
	<div class="scope-head">
		<span class="scope-name">CAN FD / DIFFERENTIAL</span>
		<span class="scope-readout">500 kbit/s · 采样点 80%</span>
	</div>

	<svg
		viewBox="0 0 560 300"
		role="img"
		aria-label="CAN 差分信号示意图：CAN_H 与 CAN_L 在显性位形成约 2 伏差分，隐性位差分接近 0 伏"
	>
		<defs>
			<pattern id="scope-grid" width="24" height="24" patternUnits="userSpaceOnUse">
				<path d="M 24 0 L 0 0 0 24" fill="none" stroke="#1d2a39" stroke-width="1" />
			</pattern>
			<linearGradient id="scope-glow" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0%" stop-color="#46c5b6" stop-opacity="0.16" />
				<stop offset="100%" stop-color="#46c5b6" stop-opacity="0.02" />
			</linearGradient>
		</defs>

		<rect x="0" y="0" width="560" height="300" fill="#0a0f16" />
		<rect x="0" y="0" width="560" height="300" fill="url(#scope-grid)" />

		<!-- 电压刻度 -->
		{#each [{ v: 3.5, label: '3.5' }, { v: 2.5, label: '2.5' }, { v: 1.5, label: '1.5' }] as tick}
			<line
				x1="38"
				y1={y(tick.v)}
				x2="520"
				y2={y(tick.v)}
				stroke="#22303f"
				stroke-width="1"
				stroke-dasharray={tick.v === 2.5 ? '2 4' : '0'}
			/>
			<text x="30" y={y(tick.v) + 4} text-anchor="end" class="axis-label">{tick.label} V</text>
		{/each}

		<!-- 显性位差分带 -->
		{#each dominantBands as band}
			<rect
				x={band.x}
				y={y(3.5)}
				width={band.width}
				height={y(1.5) - y(3.5)}
				fill="url(#scope-glow)"
			/>
		{/each}

		<!-- 位边界 -->
		{#each bits as _, index}
			<line
				x1={x0 + index * bitWidth}
				y1="56"
				x2={x0 + index * bitWidth}
				y2="252"
				stroke="#263444"
				stroke-width="1"
				stroke-dasharray="3 5"
			/>
		{/each}

		<!-- 波形 -->
		<path d={canH} fill="none" stroke="#f0a63c" stroke-width="2.2" stroke-linejoin="round" />
		<path d={canL} fill="none" stroke="#46c5b6" stroke-width="2.2" stroke-linejoin="round" />

		<!-- 位标签 -->
		{#each bits as bit, index}
			<text
				x={x0 + index * bitWidth + bitWidth / 2}
				y="278"
				text-anchor="middle"
				class="bit-label"
				class:dominant={bit === 0}
			>
				{bit}
			</text>
		{/each}

		<!-- 差分标注 -->
		<line
			x1={x0 + bitWidth + 30}
			y1={y(3.5)}
			x2={x0 + bitWidth + 30}
			y2={y(1.5)}
			stroke="#f0a63c"
			stroke-width="1"
		/>
		<line
			x1={x0 + bitWidth + 25}
			y1={y(3.5)}
			x2={x0 + bitWidth + 35}
			y2={y(3.5)}
			stroke="#f0a63c"
			stroke-width="1"
		/>
		<line
			x1={x0 + bitWidth + 25}
			y1={y(1.5)}
			x2={x0 + bitWidth + 35}
			y2={y(1.5)}
			stroke="#f0a63c"
			stroke-width="1"
		/>
		<text
			x={x0 + bitWidth + 44}
			y={y(2.5) + 4}
			class="measure-label"
			fill="#f0a63c">Vdiff ≈ 2.0 V</text
		>

		<!-- 图例 -->
		<g transform="translate(38 34)">
			<line x1="0" y1="0" x2="18" y2="0" stroke="#f0a63c" stroke-width="2.2" />
			<text x="24" y="4" class="legend-label">CAN_H</text>
			<line x1="96" y1="0" x2="114" y2="0" stroke="#46c5b6" stroke-width="2.2" />
			<text x="120" y="4" class="legend-label">CAN_L</text>
			<text x="196" y="4" class="legend-label dim">0 = 显性位 / 1 = 隐性位</text>
		</g>
	</svg>

	<figcaption>
		CAN_H / CAN_L 差分波形示意：显性位（0）产生约 2 V 差分，隐性位（1）差分接近 0 V。电压与时序仅用于讲解，不代表具体收发器规格。
	</figcaption>
</figure>

<style>
	.scope {
		margin: 0;
		border: 1px solid #223041;
		border-radius: 8px;
		background: #0a0f16;
		overflow: hidden;
		box-shadow:
			0 0 0 1px rgb(240 166 60 / 0.04),
			0 30px 80px rgb(0 0 0 / 0.28);
	}
	.scope-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.55rem 0.85rem;
		border-bottom: 1px solid #1d2a39;
		background: #0d141d;
		font-family: var(--font-mono);
		font-size: 0.6rem;
		letter-spacing: 0.06em;
		color: #72869a;
	}
	.scope-name {
		color: #f0a63c;
	}
	.scope-readout {
		color: #72869a;
	}
	svg {
		display: block;
		width: 100%;
		height: auto;
	}
	.axis-label,
	.bit-label,
	.legend-label,
	.measure-label {
		font-family: var(--font-mono);
	}
	.axis-label {
		fill: #5f7387;
		font-size: 9px;
	}
	.bit-label {
		fill: #5f7387;
		font-size: 10px;
	}
	.bit-label.dominant {
		fill: #46c5b6;
	}
	.legend-label {
		fill: #9fb0c1;
		font-size: 9px;
	}
	.legend-label.dim {
		fill: #5f7387;
	}
	.measure-label {
		font-size: 9px;
	}
	figcaption {
		padding: 0.65rem 0.85rem;
		border-top: 1px solid #1d2a39;
		background: #0d141d;
		font-family: var(--font-mono);
		font-size: 0.62rem;
		line-height: 1.65;
		color: #72869a;
	}
	@media (max-width: 640px) {
		.scope-head {
			flex-direction: column;
			align-items: flex-start;
			gap: 0.25rem;
		}
	}
</style>
