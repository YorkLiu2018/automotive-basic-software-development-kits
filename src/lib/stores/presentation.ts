import { writable } from 'svelte/store';

/** 全屏讲授模式的开关。 */
export const presentationOpen = writable(false);

export function openPresentation(): void {
	presentationOpen.set(true);
}

export function closePresentation(): void {
	presentationOpen.set(false);
}

export function togglePresentation(): void {
	presentationOpen.update((open) => !open);
}
