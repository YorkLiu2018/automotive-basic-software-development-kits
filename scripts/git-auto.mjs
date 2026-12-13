#!/usr/bin/env node
/**
 * 一键提交：git add -A → commit → push origin <当前分支>。
 *
 * 用法：
 *   npm run git:auto
 *   npm run git:auto -- "feat: 更新 CAN FD 讲义"
 *
 * 没有变更时不会产生空提交；node_modules / build / .svelte-kit 等由 .gitignore 排除。
 */

import { execFileSync } from 'node:child_process';

function git(args, options = {}) {
	return execFileSync('git', args, {
		encoding: 'utf8',
		stdio: options.inherit ? 'inherit' : 'pipe'
	});
}

function main() {
	let branch;
	let remote;

	try {
		git(['rev-parse', '--git-dir']);
		branch = git(['branch', '--show-current']).trim();
		remote = git(['remote', 'get-url', 'origin']).trim();
	} catch {
		console.error('✖ 当前目录不是有效的 git 仓库，或没有配置 origin。');
		process.exit(1);
	}

	if (!branch) {
		console.error('✖ 当前处于 detached HEAD，请先切换到分支再提交。');
		process.exit(1);
	}

	const changed = git(['status', '--porcelain']).trim().length > 0;
	if (!changed) {
		console.log('✓ 工作区没有未提交的变更，跳过 commit。');
		return;
	}

	const customMessage = process.argv.slice(2).join(' ').trim();
	const message = customMessage || `chore: auto commit ${new Date().toISOString()}`;

	console.log(`→ 暂存全部变更（${branch}）…`);
	git(['add', '-A'], { inherit: true });

	console.log(`→ 提交：${message}`);
	git(['commit', '-m', message], { inherit: true });

	console.log(`→ 推送到 ${remote} / ${branch} …`);
	try {
		git(['push', '-u', 'origin', branch], { inherit: true });
	} catch {
		console.error('✖ 提交已完成，但推送失败。请检查网络、凭据或先拉取远端变更。');
		process.exit(1);
	}

	console.log(`✓ 已提交并推送到 origin/${branch}`);
}

main();
