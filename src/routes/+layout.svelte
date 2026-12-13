<script lang="ts">
	import '../app.css';
	import LocalizeUI from '../lib/components/LocalizeUI.svelte';
	import { installContentPreprocessor } from '../lib/markdown-preprocess';

	let { children } = $props();

	// 在 TrainingShell 的 onMount 预加载目录之前安装 Markdown 预处理。
	installContentPreprocessor();
</script>

{@render children()}
<LocalizeUI />
