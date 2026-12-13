<script lang="ts">
	interface Props {
		size?: 'sm' | 'md' | 'lg';
		label?: string;
	}

	let { size = 'md', label = '开发者印签：刘昌元' }: Props = $props();
</script>

<span
	class="seal {size === 'sm' ? 'seal-sm' : size === 'lg' ? 'seal-lg' : ''}"
	role="img"
	aria-label={label}
	title="刘昌元 · 讲义编制"
>刘昌元</span>
