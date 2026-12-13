/* 单文件离线版交互：导航、搜索、进度、主题、全屏阅读、代码复制。 */
(function () {
	'use strict';

	var dataElement = document.getElementById('sb-data');
	var DATA = null;
	try {
		DATA = dataElement ? JSON.parse(dataElement.textContent) : null;
	} catch (e) {
		DATA = null;
	}
	if (!DATA) return;

	var modules = DATA.modules;
	var moduleMap = Object.create(null);
	modules.forEach(function (m) { moduleMap[m.id] = m; });

	var state = {
		current: null,
		query: '',
		observer: null,
		completed: loadCompleted(),
		theme: loadTheme()
	};

	function qs(id) { return document.getElementById(id); }
	function qsa(selector, root) { return Array.prototype.slice.call((root || document).querySelectorAll(selector)); }
	function escapeHtml(value) {
		return String(value == null ? '' : value)
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;');
	}

	function loadCompleted() {
		try {
			var raw = window.localStorage.getItem('ecu-bsw-standalone-completed');
			var parsed = raw ? JSON.parse(raw) : [];
			return new Set(Array.isArray(parsed) ? parsed : []);
		} catch (e) {
			return new Set();
		}
	}

	function saveCompleted() {
		try {
			window.localStorage.setItem(
				'ecu-bsw-standalone-completed',
				JSON.stringify(Array.from(state.completed))
			);
		} catch (e) {
			/* file:// 或隐私模式下不可用，保留内存状态 */
		}
	}

	function loadTheme() {
		try {
			var stored = window.localStorage.getItem('ecu-bsw-standalone-theme');
			if (stored) return stored;
		} catch (e) { /* ignore */ }
		return 'dark';
	}

	function saveTheme(theme) {
		try {
			window.localStorage.setItem('ecu-bsw-standalone-theme', theme);
		} catch (e) { /* ignore */ }
	}

	function applyTheme(theme) {
		document.documentElement.setAttribute('data-theme', theme);
		var select = qs('sb-theme');
		if (select) select.value = theme;
		saveTheme(theme);
	}

	function updateProgress() {
		var total = modules.length;
		var done = state.completed.size;
		var pct = total ? Math.round((done / total) * 100) : 0;
		var text = qs('sb-progress-text');
		var fill = qs('sb-progress-fill');
		if (text) text.textContent = done + ' / ' + total + ' (' + pct + '%)';
		if (fill) fill.style.width = pct + '%';
		var mark = qs('sb-mark');
		if (mark && state.current) {
			var isDone = state.completed.has(state.current);
			mark.classList.toggle('done', isDone);
			mark.innerHTML = isDone ? '✓ <span class="sb-label">已完成</span>' : '<span class="sb-label">标记完成</span>';
		}
	}

	function renderNav() {
		var nav = qs('sb-nav');
		if (!nav) return;
		var currentPart = state.current ? moduleMap[state.current].partId : null;
		nav.innerHTML = DATA.parts.map(function (part, index) {
			var isOpen = currentPart ? part.id === currentPart : index === 0;
			var items = part.modules.map(function (mod) {
				return '<li><button class="sb-module" data-id="' + escapeHtml(mod.id) + '">' +
					'<span class="sb-check" aria-hidden="true">✓</span>' +
					'<span class="sb-module-name">' + escapeHtml(mod.name) + '</span>' +
					'</button></li>';
			}).join('');
			return '<details class="sb-part" data-part="' + escapeHtml(part.id) + '"' + (isOpen ? ' open' : '') + '>' +
				'<summary><span>' + escapeHtml(part.name) + '</span>' +
				'<span class="sb-part-count">' + part.modules.length + '</span></summary>' +
				'<ul>' + items + '</ul></details>';
		}).join('');
		updateNavState();
	}

	function updateNavState() {
		qsa('.sb-module').forEach(function (button) {
			var id = button.getAttribute('data-id');
			button.classList.toggle('active', state.current === id);
			button.classList.toggle('done', state.completed.has(id));
		});
		updateProgress();
	}

	function openPart(partId) {
		qsa('.sb-part').forEach(function (part) {
			part.open = part.getAttribute('data-part') === String(partId);
		});
	}

	function closeMobileNav() {
		document.body.classList.remove('nav-open');
	}

	function buildToc(target, toc) {
		if (!target) return;
		var h2Index = 0;
		target.innerHTML = toc.map(function (entry) {
			var indexLabel = '';
			if (entry.level === 2) {
				h2Index += 1;
				indexLabel = String(h2Index).padStart(2, '0');
			} else {
				indexLabel = '─';
			}
			return '<li class="' + (entry.level === 3 ? 'sub' : '') + '">' +
				'<button data-target="' + escapeHtml(entry.id) + '">' +
				'<span class="sb-toc-index">' + indexLabel + '</span>' +
				'<span>' + escapeHtml(entry.text) + '</span></button></li>';
		}).join('');
	}

	function readScrollTopForSection() {
		var body = qs('sb-content');
		if (!body) return null;
		var headings = qsa('h2, h3', body);
		if (!headings.length) return null;
		var offset = 120;
		var index = 0;
		headings.forEach(function (heading, i) {
			if (heading.getBoundingClientRect().top <= offset) index = i;
		});
		return { headings: headings, index: index };
	}

	function updateFocusCount() {
		var info = readScrollTopForSection();
		var count = qs('sb-focus-count');
		if (!count) return;
		if (!info) {
			count.textContent = '-- / --';
			return;
		}
		count.textContent = String(info.index + 1).padStart(2, '0') + ' / ' + String(info.headings.length).padStart(2, '0');
	}

	function gotoSection(delta) {
		var info = readScrollTopForSection();
		if (!info) return;
		var next = Math.max(0, Math.min(info.headings.length - 1, info.index + delta));
		info.headings[next].scrollIntoView({ behavior: 'smooth', block: 'start' });
		window.setTimeout(updateFocusCount, 350);
	}

	function setActiveToc(id) {
		qsa('.sb-toc-rail button, .sb-toc-inline button').forEach(function (button) {
			button.classList.toggle('active', button.getAttribute('data-target') === id);
		});
	}

	function setupTocSpy() {
		if (state.observer) {
			state.observer.disconnect();
			state.observer = null;
		}
		if (typeof IntersectionObserver === 'undefined') return;
		var body = qs('sb-content');
		if (!body) return;
		var headings = qsa('h2, h3', body);
		if (!headings.length) return;
		state.observer = new IntersectionObserver(function (entries) {
			entries.forEach(function (entry) {
				if (entry.isIntersecting) setActiveToc(entry.target.id);
			});
		}, { rootMargin: '-100px 0px -65% 0px', threshold: 0 });
		headings.forEach(function (heading) { state.observer.observe(heading); });
	}

	function openModule(id, updateHistory) {
		var mod = moduleMap[id];
		if (!mod) {
			showWelcome(updateHistory);
			return;
		}
		state.current = id;
		qs('sb-welcome').hidden = true;
		qs('sb-module-view').hidden = false;
		qs('sb-module-title').textContent = mod.name;
		qs('sb-module-part').textContent = mod.partName;
		qs('sb-crumb-part').textContent = mod.partName;
		qs('sb-crumb-current').textContent = mod.name;
		qs('sb-module-sub').textContent = '模块 ' + (modules.findIndex(function (m) { return m.id === id; }) + 1) + ' / ' + modules.length +
			' · AUTOSAR CP R25-11 基线';
		qs('sb-content').innerHTML = '<div class="tf-markdown">' + mod.html + '</div>';
		buildToc(qs('sb-toc-rail-list'), mod.toc);
		buildToc(qs('sb-toc-inline-list'), mod.toc);

		var index = modules.findIndex(function (m) { return m.id === id; });
		var prev = index > 0 ? modules[index - 1] : null;
		var next = index >= 0 && index < modules.length - 1 ? modules[index + 1] : null;
		var prevButton = qs('sb-prev');
		var nextButton = qs('sb-next');
		prevButton.disabled = !prev;
		nextButton.disabled = !next;
		prevButton.textContent = prev ? '← ' + prev.name : '← 已是第一个模块';
		nextButton.textContent = next ? next.name + ' →' : '已是最后一个模块 →';
		prevButton.setAttribute('data-target-id', prev ? prev.id : '');
		nextButton.setAttribute('data-target-id', next ? next.id : '');

		document.title = mod.name + ' · ECU // BSW 车载基础软件全栈讲义';
		openPart(mod.partId);
		updateNavState();
		setupTocSpy();
		updateFocusCount();
		closeMobileNav();
		window.scrollTo(0, 0);
		if (updateHistory) {
			updateUrl(id);
		}
	}

	function showWelcome(updateHistory) {
		state.current = null;
		qs('sb-module-view').hidden = true;
		qs('sb-welcome').hidden = false;
		qs('sb-toc-rail-list').innerHTML = '';
		qs('sb-toc-inline-list').innerHTML = '';
		if (state.observer) {
			state.observer.disconnect();
			state.observer = null;
		}
		document.title = 'ECU // BSW · 车载 ECU 基础软件全栈讲义（离线版） | 刘昌元';
		updateNavState();
		closeMobileNav();
		window.scrollTo(0, 0);
		if (updateHistory) {
			updateUrl(null);
		}
	}

	function updateUrl(id) {
		try {
			if (id) history.pushState({ module: id }, '', '#' + encodeURIComponent(id));
			else history.pushState({}, '', location.pathname + location.search);
		} catch (e) {
			/* 某些浏览器限制 file:// 的 pushState，退回 hash */
			location.hash = id ? encodeURIComponent(id) : '';
		}
	}

	function route() {
		var hash = location.hash ? decodeURIComponent(location.hash.slice(1)) : '';
		if (hash && moduleMap[hash]) openModule(hash, false);
		else showWelcome(false);
	}

	function toggleComplete() {
		if (!state.current) return;
		if (state.completed.has(state.current)) state.completed.delete(state.current);
		else state.completed.add(state.current);
		saveCompleted();
		updateNavState();
	}

	function toggleFocus(force) {
		var active = typeof force === 'boolean' ? force : !document.body.classList.contains('focus-mode');
		document.body.classList.toggle('focus-mode', active);
		qs('sb-focus-bar').hidden = !active;
		updateFocusCount();
		if (active) {
			window.scrollTo(0, 0);
			if (document.documentElement.requestFullscreen) {
				document.documentElement.requestFullscreen().catch(function () { /* 覆盖层仍生效 */ });
			}
		} else if (document.fullscreenElement && document.exitFullscreen) {
			document.exitFullscreen().catch(function () { /* ignore */ });
		}
	}

	function legacyCopy(text) {
		return new Promise(function (resolve, reject) {
			try {
				var area = document.createElement('textarea');
				area.value = text;
				area.style.position = 'fixed';
				area.style.opacity = '0';
				document.body.appendChild(area);
				area.select();
				document.execCommand('copy');
				area.remove();
				resolve();
			} catch (e) { reject(e); }
		});
	}

	function copyText(text) {
		if (navigator.clipboard && navigator.clipboard.writeText) {
			return navigator.clipboard.writeText(text).catch(function () {
				return legacyCopy(text);
			});
		}
		return legacyCopy(text);
	}

	function applySearch() {
		var query = state.query.trim().toLowerCase();
		var visible = 0;
		qsa('.sb-part').forEach(function (part) {
			var any = false;
			qsa('.sb-module', part).forEach(function (button) {
				var mod = moduleMap[button.getAttribute('data-id')];
				var hit = !query || (mod && (
					mod.name.toLowerCase().indexOf(query) >= 0 ||
					mod.partName.toLowerCase().indexOf(query) >= 0 ||
					mod.searchText.toLowerCase().indexOf(query) >= 0
				));
				button.parentElement.hidden = !hit;
				if (hit) { any = true; visible += 1; }
			});
			part.hidden = !any;
			if (query && any) part.open = true;
		});
		var empty = qs('sb-search-empty');
		if (empty) empty.hidden = visible > 0;
	}

	function bindEvents() {
		qs('sb-nav').addEventListener('click', function (event) {
			var button = event.target.closest('.sb-module');
			if (!button) return;
			openModule(button.getAttribute('data-id'), true);
		});

		qs('sb-search').addEventListener('input', function (event) {
			state.query = event.target.value;
			applySearch();
		});
		qs('sb-search').addEventListener('keydown', function (event) {
			if (event.key !== 'Enter') return;
			var query = state.query.trim().toLowerCase();
			var candidates = qsa('.sb-module').filter(function (button) {
				return !button.parentElement.hidden && !button.closest('.sb-part').hidden;
			});
			var first = candidates.find(function (button) {
				var mod = moduleMap[button.getAttribute('data-id')];
				return mod && mod.name.toLowerCase().indexOf(query) >= 0;
			}) || candidates[0];
			if (first) openModule(first.getAttribute('data-id'), true);
		});

		qs('sb-theme').addEventListener('change', function (event) {
			state.theme = event.target.value;
			applyTheme(state.theme);
		});

		qs('sb-mark').addEventListener('click', toggleComplete);
		qs('sb-prev').addEventListener('click', function () {
			var id = this.getAttribute('data-target-id');
			if (id) openModule(id, true);
		});
		qs('sb-next').addEventListener('click', function () {
			var id = this.getAttribute('data-target-id');
			if (id) openModule(id, true);
		});
		qs('sb-overview').addEventListener('click', function () { showWelcome(true); });
		qs('sb-mobile-overview').addEventListener('click', function () { showWelcome(true); });
		qs('sb-menu').addEventListener('click', function () {
			document.body.classList.toggle('nav-open');
		});
		qs('sb-scrim').addEventListener('click', closeMobileNav);

		qs('sb-start').addEventListener('click', function () {
			if (modules.length) openModule(modules[0].id, true);
		});

		qs('sb-focus').addEventListener('click', function () { toggleFocus(true); });
		qs('sb-focus-exit').addEventListener('click', function () { toggleFocus(false); });
		qs('sb-focus-prev').addEventListener('click', function () { gotoSection(-1); });
		qs('sb-focus-next').addEventListener('click', function () { gotoSection(1); });

		document.addEventListener('click', function (event) {
			var tocButton = event.target.closest('[data-target]');
			if (tocButton) {
				var heading = document.getElementById(tocButton.getAttribute('data-target'));
				if (heading) {
					heading.scrollIntoView({ behavior: 'smooth', block: 'start' });
					updateFocusCount();
				}
				return;
			}
			var copyButton = event.target.closest('.code-copy');
			if (copyButton) {
				var shell = copyButton.closest('.code-shell');
				var pre = shell ? shell.querySelector('pre') : null;
				if (!pre) return;
				copyText(pre.textContent || '').then(function () {
					copyButton.dataset.copied = 'true';
					copyButton.textContent = '已复制';
					window.setTimeout(function () {
						copyButton.dataset.copied = 'false';
						copyButton.textContent = '复制';
					}, 1600);
				}).catch(function () {
					copyButton.textContent = '复制失败';
				});
			}
		});

		document.addEventListener('click', function (event) {
			var anchor = event.target.closest('a[href^="http"]');
			if (anchor) {
				anchor.target = '_blank';
				anchor.rel = 'noopener noreferrer';
			}
		});

		window.addEventListener('keydown', function (event) {
			var target = event.target;
			var typing = target && target.closest && target.closest('input, textarea, select, [contenteditable="true"]');
			if (event.key === 'Escape') {
				if (document.body.classList.contains('focus-mode')) {
					event.preventDefault();
					toggleFocus(false);
				}
				if (document.body.classList.contains('nav-open')) {
					event.preventDefault();
					closeMobileNav();
				}
				return;
			}
			if (typing) return;
			if ((event.key === 'f' || event.key === 'F') && state.current) {
				event.preventDefault();
				toggleFocus();
				return;
			}
			if (document.body.classList.contains('focus-mode')) {
				if (event.key === 'ArrowRight' || event.key === 'PageDown') {
					event.preventDefault();
					gotoSection(1);
				} else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
					event.preventDefault();
					gotoSection(-1);
				}
			}
		});

		window.addEventListener('scroll', function () {
			if (document.body.classList.contains('focus-mode')) updateFocusCount();
		}, { passive: true });

		window.addEventListener('fullscreenchange', function () {
			if (!document.fullscreenElement && document.body.classList.contains('focus-mode')) {
				document.body.classList.remove('focus-mode');
				qs('sb-focus-bar').hidden = true;
			}
		});

		window.addEventListener('hashchange', route);
		window.addEventListener('popstate', route);
	}

	function renderWelcome() {
		var stats = DATA.stats;
		qs('sb-stat-parts').textContent = DATA.parts.length;
		qs('sb-stat-modules').textContent = modules.length;
		qs('sb-stat-qa').textContent = stats.qa;
		qs('sb-stat-diagrams').textContent = stats.diagrams;
		qs('sb-roadmap').innerHTML = DATA.parts.map(function (part) {
			var first = part.modules[0];
			return '<li><button class="sb-road-row" data-first="' + escapeHtml(first ? first.id : '') + '">' +
				'<span class="sb-road-code">' + escapeHtml(part.code) + '</span>' +
				'<span class="sb-road-body"><span class="sb-road-title">' + escapeHtml(part.title) + '</span>' +
				'<span class="sb-road-meta">' + part.modules.length + ' 个模块 · 点击进入</span></span>' +
				'<span class="sb-road-meta">→</span></button></li>';
		}).join('');
		qs('sb-roadmap').addEventListener('click', function (event) {
			var row = event.target.closest('[data-first]');
			if (row && row.getAttribute('data-first')) openModule(row.getAttribute('data-first'), true);
		});
	}

	function init() {
		applyTheme(state.theme);
		renderNav();
		renderWelcome();
		bindEvents();
		route();
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', init);
	} else {
		init();
	}
})();
