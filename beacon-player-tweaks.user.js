// ==UserScript==
// @name         Beacon Player Tweaks
// @namespace    https://github.com/francislavoie/beacon-player-tweaks
// @version      1.2.0
// @description  Remembers your subtitle track and style on beacon.tv, and adds an audio compressor toggle (ported from FrankerFaceZ) to the player.
// @author       Francis Lavoie
// @license      Apache-2.0
// @homepageURL  https://github.com/francislavoie/beacon-player-tweaks
// @supportURL   https://github.com/francislavoie/beacon-player-tweaks/issues
// @match        https://beacon.tv/*
// @run-at       document-start
// @inject-into  page
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        unsafeWindow
// ==/UserScript==

/*
 * Beacon Player Tweaks — https://github.com/francislavoie/beacon-player-tweaks
 * Licensed under the Apache License, Version 2.0. Not affiliated with Beacon or JW Player.
 *
 * Beacon uses JW Player. JW saves caption prefs in localStorage, but:
 *  - Beacon passes its own `captions` style object to setup(), which replaces the saved style;
 *  - JW withholds localStorage writes when cookie consent is rejected.
 * So we keep our own copy and inject it into every setup() call (each video / client-side nav).
 *
 * Note: with @grant, the userscript manager's `window` is a sandbox; hooks must go on `unsafeWindow`.
 *
 * The compressor is a port of FrankerFaceZ's player compressor (src/sites/shared/player.jsx),
 * using FFZ's default settings and icons. FrankerFaceZ is Copyright 2016 Dan Salvato LLC,
 * Apache License 2.0: https://github.com/FrankerFaceZ/FrankerFaceZ
 */
(() => {
	'use strict';

	const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window; // real page window
	const LOG = (...a) => console.debug('[beacon-tweaks]', ...a);

	// ---- storage -----------------------------------------------------------
	const hasGM = typeof GM_getValue === 'function';
	const get = (k, d) => {
		try {
			if (hasGM) return GM_getValue(k, d);
			const v = localStorage.getItem('beacon-tweaks.' + k);
			return v == null ? d : JSON.parse(v);
		} catch { return d; }
	};
	const set = (k, v) => {
		try {
			if (hasGM) GM_setValue(k, v);
			else localStorage.setItem('beacon-tweaks.' + k, JSON.stringify(v));
		} catch {}
	};

	// Keys from JW's "Subtitle Settings" menu. fontSize/fontScale stay Beacon's.
	const STYLE_KEYS = ['color', 'fontOpacity', 'userFontScale', 'fontFamily', 'edgeStyle', 'edgeColor',
		'backgroundColor', 'backgroundOpacity', 'windowColor', 'windowOpacity'];
	const pickStyle = c => {
		const out = {};
		if (c) for (const k of STYLE_KEYS) if (c[k] !== undefined) out[k] = c[k];
		return out;
	};

	// One-time migration from JW's own storage, if it managed to save anything.
	if (get('captions') == null) {
		try {
			const jw = localStorage.getItem('jwplayer.captions');
			if (jw) set('captions', pickStyle(JSON.parse(jw)));
		} catch {}
	}
	if (get('captionLabel') == null) {
		try {
			const jw = localStorage.getItem('jwplayer.captionLabel');
			if (jw) set('captionLabel', jw);
		} catch {}
	}

	// ---- compressor (port of FFZ) -----------------------------------------
	const COMP = { threshold: -50, knee: 40, ratio: 12, attack: 0, release: 0.25 }; // FFZ defaults
	const HAS_COMPRESSOR = !!(window.AudioContext && window.DynamicsCompressorNode);
	const graphs = new WeakMap(); // video -> { ctx, src, comp, on }

	const canCompress = video => {
		if (!HAS_COMPRESSOR || !video) return false;
		if (!video.src && !video.srcObject) return false;
		// Only MSE (hls.js) sources; cross-origin direct sources would be silenced.
		if (video.src && !video.src.startsWith('blob:')) return false;
		return true;
	};

	const buildGraph = (video, ctx) => {
		const src = new MediaElementAudioSourceNode(ctx, { mediaElement: video });
		const comp = new DynamicsCompressorNode(ctx);
		for (const [k, v] of Object.entries(COMP)) comp[k].value = v;
		src.connect(ctx.destination);
		const g = { ctx, src, comp, on: false };
		graphs.set(video, g);
		return g;
	};

	// Like FFZ: never route the video into a context that isn't running (autoplay
	// policy), since that would mute it. Wait for a user gesture and retry instead.
	let actx = null;
	let waiting = false;
	const waitForGesture = () => {
		if (waiting) return;
		waiting = true;
		const done = () => {
			waiting = false;
			document.removeEventListener('pointerdown', gesture, true);
			document.removeEventListener('keydown', gesture, true);
			actx?.removeEventListener('statechange', onState);
			for (const p of players) applyCompressor(videoOf(p));
		};
		const onState = () => { if (actx.state === 'running') done(); };
		const gesture = () => {
			if (!actx) actx = new AudioContext();
			if (actx.state === 'running') return done();
			actx.addEventListener('statechange', onState);
			actx.resume().catch(() => {});
		};
		document.addEventListener('pointerdown', gesture, true);
		document.addEventListener('keydown', gesture, true);
		// Firefox creates contexts "suspended" and flips to "running" shortly after.
		actx?.addEventListener('statechange', onState);
	};

	const applyCompressor = video => {
		const wanted = !!get('compressor', false);
		if (!canCompress(video)) return;
		let g = graphs.get(video);
		if (!g) {
			if (!wanted) return;
			const activated = !navigator.userActivation || navigator.userActivation.hasBeenActive;
			if (!actx && activated) actx = new AudioContext();
			if (!actx || actx.state !== 'running') {
				actx?.resume().catch(() => {});
				return waitForGesture();
			}
			g = buildGraph(video, actx);
		}
		if (wanted === g.on) return syncButtons();
		const { ctx, src, comp } = g;
		src.disconnect();
		comp.disconnect();
		if (wanted) {
			src.connect(comp);
			comp.connect(ctx.destination);
		} else
			src.connect(ctx.destination);
		g.on = wanted;
		syncButtons();
	};

	// ---- button ------------------------------------------------------------
	// FFZ fontello glyphs "comp-on" / "comp-off" (fontello.config.json).
	const ICON_ON = 'M850 200C877.7 200 900 222.3 900 250V750C900 777.7 877.7 800 850 800S800 777.7 800 750V250C800 222.3 822.3 200 850 200ZM570 250C597.7 250 620 272.3 620 300V700C620 727.7 597.7 750 570 750S520 727.7 520 700V300C520 272.3 542.3 250 570 250ZM710 225C737.7 225 760 247.3 760 275V725C760 752.7 737.7 775 710 775S660 752.7 660 725V275C660 247.3 682.3 225 710 225ZM430 250C457.7 250 480 272.3 480 300V700C480 727.7 457.7 750 430 750S380 727.7 380 700V300C380 272.3 402.3 250 430 250ZM290 225C317.7 225 340 247.3 340 275V725C340 752.7 317.7 775 290 775S240 752.7 240 725V275C240 247.3 262.3 225 290 225ZM150 200C177.7 200 200 222.3 200 250V750C200 777.7 177.7 800 150 800S100 777.7 100 750V250C100 222.3 122.3 200 150 200Z';
	const ICON_OFF = 'M850 202.3C877.7 202.3 900 224.6 900 252.3V745.5C900 773.2 877.7 795.5 850 795.5S800 773.2 800 745.5V252.3C800 224.6 822.3 202.3 850 202.3ZM570 167.8C597.7 167.8 620 190.1 620 217.8V780C620 807.7 597.7 830 570 830S520 807.7 520 780V217.8C520 190.1 542.3 167.8 570 167.8ZM710 264.4C737.7 264.4 760 286.7 760 314.4V683.3C760 711 737.7 733.3 710 733.3S660 711 660 683.3V314.4C660 286.7 682.3 264.4 710 264.4ZM430 98.1C457.7 98.1 480 120.4 480 148.1V849.6C480 877.3 457.7 899.6 430 899.6S380 877.3 380 849.6V148.1C380 120.4 402.3 98.1 430 98.1ZM290 217.2C317.7 217.2 340 239.5 340 267.2V730.5C340 758.2 317.7 780.5 290 780.5S240 758.2 240 730.5V267.2C240 239.5 262.3 217.2 290 217.2ZM150 299.6C177.7 299.6 200 321.9 200 349.6V648.1C200 675.8 177.7 698.1 150 698.1S100 675.8 100 648.1V349.6C100 321.9 122.3 299.6 150 299.6Z';
	const SVG_NS = 'http://www.w3.org/2000/svg';
	const players = new Set(); // live JW api instances

	const makeButton = api => {
		const btn = document.createElement('div');
		btn.className = 'jw-icon jw-icon-inline jw-button-color jw-reset bt-comp-button';
		btn.setAttribute('role', 'button');
		btn.tabIndex = 0;
		const svg = document.createElementNS(SVG_NS, 'svg');
		svg.setAttribute('class', 'jw-svg-icon');
		svg.setAttribute('viewBox', '0 0 1000 1000');
		svg.setAttribute('focusable', 'false');
		const path = document.createElementNS(SVG_NS, 'path');
		svg.appendChild(path);
		btn.appendChild(svg);

		const toggle = e => {
			e.preventDefault();
			e.stopPropagation();
			set('compressor', !get('compressor', false));
			for (const p of players) applyCompressor(videoOf(p));
			syncButtons();
		};
		btn.addEventListener('click', toggle);
		btn.addEventListener('keydown', e => {
			if (e.key === 'Enter' || e.key === ' ') toggle(e);
		});
		return btn;
	};

	const syncButton = api => {
		const btn = api._btCompButton;
		if (!btn) return;
		const video = videoOf(api);
		const can = canCompress(video);
		const g = video && graphs.get(video);
		const active = !!(g && g.on);
		btn.querySelector('path').setAttribute('d', active ? ICON_ON : ICON_OFF);
		btn.classList.toggle('bt-comp-active', active);
		btn.style.opacity = can ? '' : '0.4';
		const label = !can ? 'Audio Compressor unavailable for this video'
			: active ? 'Disable Audio Compressor' : 'Audio Compressor';
		btn.setAttribute('aria-label', label);
		btn.title = label;
	};
	const syncButtons = () => players.forEach(syncButton);

	const ensureButton = api => {
		const root = api.getContainer && api.getContainer();
		const bar = root && root.querySelector('.jw-button-container');
		if (!bar || !HAS_COMPRESSOR) return;
		let btn = api._btCompButton;
		if (!btn || !bar.contains(btn)) {
			btn = api._btCompButton = makeButton(api);
			// Right of the mute button (after its slider container), left of the time.
			const anchor = bar.querySelector('.jw-horizontal-volume-container') || bar.querySelector('.jw-icon-volume');
			if (anchor) anchor.after(btn);
			else bar.prepend(btn);
		}
		syncButton(api);
	};

	const videoOf = api => {
		const root = api && api.getContainer && api.getContainer();
		return root && root.querySelector('video.jw-video');
	};

	// ---- captions ----------------------------------------------------------
	const attach = (api, late = false) => {
		if (api._btAttached) return;
		api._btAttached = true;
		players.add(api);

		// Only remember changes made through the CC button / settings menu / "c" key,
		// never JW's own default selection or our restores.
		let lastUserInput = 0;
		let pollTimer = null;
		let lastStyle = null;
		const root = () => api.getContainer && api.getContainer();
		const onPointer = e => {
			if (e.target.closest && e.target.closest('.jw-settings-menu, .jw-icon-cc, .jw-settings-submenu'))
				lastUserInput = Date.now();
		};
		const onKey = e => {
			if (e.key === 'c' || e.key === 'C' || e.target.closest?.('.jw-settings-menu, .jw-icon-cc'))
				lastUserInput = Date.now();
		};
		const userActive = ms => Date.now() - lastUserInput < ms;

		const restoreTrack = () => {
			// Defer: JW selects its default track right after emitting captionsList.
			setTimeout(() => {
				const label = get('captionLabel');
				if (!label) return;
				const list = api.getCaptionsList() || [];
				if (list.length < 2) return;
				const idx = label === 'Off' ? 0 : list.findIndex(t => t.label === label);
				if (idx >= 0 && api.getCurrentCaptions() !== idx) {
					LOG('restoring captions track', label);
					api.setCurrentCaptions(idx);
				}
			}, 0);
		};

		const pollStyle = () => {
			const config = api.getConfig && api.getConfig();
			if (!config) { // player was torn down (client-side navigation)
				clearInterval(pollTimer);
				players.delete(api);
				return;
			}
			const cur = pickStyle(config.captions);
			const curStr = JSON.stringify(cur);
			if (curStr === lastStyle) return;
			if (lastStyle !== null && userActive(10000)) {
				// Save only the keys the user just changed, merged over what we have.
				const prev = JSON.parse(lastStyle);
				const saved = { ...(get('captions') || {}) };
				for (const k of Object.keys(cur)) if (cur[k] !== prev[k]) saved[k] = cur[k];
				LOG('saving captions style', saved);
				set('captions', saved);
				if (late) api.setCaptions({ ...config.captions, ...saved });
			}
			lastStyle = curStr;
		};

		const onReady = () => {
			const r = root();
			if (r) {
				r.addEventListener('pointerdown', onPointer, true);
				r.addEventListener('keydown', onKey, true);
			}
			ensureButton(api);
			restoreTrack();
			clearInterval(pollTimer);
			pollStyle();
			pollTimer = setInterval(pollStyle, 1000);
		};

		api.on('ready', onReady);
		if (late) {
			// Player was set up before we loaded: its model has Beacon's style, so render ours.
			const style = get('captions');
			if (style && Object.keys(style).length) api.setCaptions({ ...api.getConfig().captions, ...style });
			onReady();
			compressNow();
		}

		api.on('captionsList', restoreTrack);
		api.on('captionsChanged', ev => {
			if (!userActive(1500)) return;
			const list = api.getCaptionsList() || [];
			if (list.length < 2) return;
			const t = list[ev.track];
			if (!t) return;
			const label = ev.track === 0 ? 'Off' : t.label;
			LOG('saving captions track', label);
			set('captionLabel', label);
		});

		function compressNow() {
			ensureButton(api);
			applyCompressor(videoOf(api));
			syncButton(api);
		}
		api.on('playlistItem', () => setTimeout(compressNow, 0));
		api.on('play', compressNow);
		api.on('firstFrame', compressNow);

		api.on('remove', () => {
			clearInterval(pollTimer);
			players.delete(api);
		});
	};

	const injectConfig = cfg => {
		if (!cfg || typeof cfg !== 'object') return cfg;
		const style = get('captions');
		if (style && Object.keys(style).length) {
			cfg = { ...cfg, captions: { ...(cfg.captions || {}), ...style } };
		}
		return cfg;
	};

	const patchApi = api => {
		if (!api || typeof api.setup !== 'function' || api._btPatched) return api;
		api._btPatched = true;
		const origSetup = api.setup;
		api.setup = function (cfg) {
			const r = origSetup.call(this, injectConfig(cfg));
			try { attach(this); } catch (e) { console.error('[beacon-tweaks]', e); }
			return r;
		};
		return api;
	};

	// ---- hook window.jwplayer ---------------------------------------------
	const wrap = jw => {
		if (typeof jw !== 'function' || jw._btWrapped) return jw;
		const proxy = new Proxy(jw, {
			apply(target, thisArg, args) {
				return patchApi(Reflect.apply(target, thisArg, args));
			},
			get(target, prop, recv) {
				if (prop === '_btWrapped') return true;
				return Reflect.get(target, prop, recv);
			},
		});
		LOG('hooked jwplayer', jw.version);
		return proxy;
	};

	let current = wrap(W.jwplayer);
	Object.defineProperty(W, 'jwplayer', {
		configurable: true,
		enumerable: true,
		get: () => current,
		set: v => { current = wrap(v); },
	});

	// If the userscript manager injected us after Beacon already created a player
	// (Violentmonkey can, on a cold cache in Firefox), adopt those players as-is.
	const adoptExisting = () => {
		if (typeof W.jwplayer !== 'function') return;
		for (const el of document.querySelectorAll('.jwplayer[id]')) {
			try {
				const api = W.jwplayer(el.id);
				if (api && api.getContainer && api.getContainer() === el && !api._btAttached && api.getConfig()) {
					LOG('adopting existing player', el.id);
					attach(api, true);
				}
			} catch (e) { console.error('[beacon-tweaks]', e); }
		}
	};
	adoptExisting();
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', adoptExisting);
	console.info('[beacon-tweaks] loaded', W.jwplayer ? '(jwplayer already present)' : '');

	// ---- controls idle-hide -----------------------------------------------
	// JW keeps the controls up indefinitely while the pointer is over the control bar,
	// and only restarts its hide timer on a mouseout *to another element*. Leaving the
	// window (relatedTarget null) or alt-tabbing away therefore leaves them stuck.
	// After a short idle (or as soon as the pointer leaves the window), nudge JW with a
	// mousemove over the video so it runs its normal hide timer.
	const IDLE_MS = 1000;
	let idleTimer = 0;
	const nudgeControls = () => {
		for (const api of players) {
			const r = api.getContainer && api.getContainer();
			if (!r || !r.isConnected || r.classList.contains('jw-flag-user-inactive')) continue;
			if (!r.classList.contains('jw-state-playing') && !r.classList.contains('jw-state-buffering')) continue;
			const target = r.querySelector('.jw-media') || r;
			target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true }));
		}
	};
	const onActivity = () => {
		clearTimeout(idleTimer);
		idleTimer = setTimeout(nudgeControls, IDLE_MS);
	};
	for (const type of ['mousemove', 'pointerdown', 'keydown', 'wheel', 'touchstart'])
		document.addEventListener(type, e => { if (e.isTrusted) onActivity(); }, { capture: true, passive: true });
	document.addEventListener('mouseout', e => {
		if (!e.relatedTarget) { clearTimeout(idleTimer); nudgeControls(); }
	}, true);
	W.addEventListener('blur', () => { clearTimeout(idleTimer); nudgeControls(); });

	// Size the compressor icon like JW's own control bar icons.
	// Subtitles: JW shrinks the captions area by 60px (to clear the control bar)
	// whenever the player isn't "playing", including the brief "buffering" after a
	// seek, even though the control bar stays hidden then. Its WebVTT renderer lays
	// cues out in pixels, so a cue rendered during that instant stays 60px too high
	// until the next re-render (~250ms): the "jump" on every seek. While the controls
	// are idle, only shrink in the states where JW actually shows the control bar.
	const css = '.bt-comp-button .jw-svg-icon{width:24px;height:24px}'
		+ '.jwplayer.jw-flag-user-inactive:not(.jw-state-paused):not(.jw-state-idle):not(.jw-state-complete)'
		+ ':not(.jw-state-error):not(.jw-flag-media-audio):not(.jw-flag-audio-player)'
		+ ':not(.jw-flag-ads-vpaid-controls):not(.jw-flag-casting) .jw-captions{max-height:none}';
	const addStyle = () => {
		const s = document.createElement('style');
		s.textContent = css;
		(document.head || document.documentElement).appendChild(s);
	};
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addStyle);
	else addStyle();
})();
