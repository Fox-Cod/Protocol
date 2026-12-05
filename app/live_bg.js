/*
 * Живой фон Protocol — эксперимент (03.12.2026, просьба автора по образцу его живых обоев).
 *
 * Поле из ~34 тыс. мелких кубиков индиго (WebGL 2, рисует видеокарта): камера смотрит сверху-сбоку,
 * ряды идут наискосок, к краям и вдаль поле тает в черноту. Подогнано по второму видео автора
 * (замер кадров 03.12.2026): кубик меняется примерно за секунду (у каждого свой ритм — хаотично),
 * крупные пятна поднятых и светлых кубиков (8–12 кубиков) разгораются и гаснут за 2–4 с и медленно
 * плывут на экране из левого верхнего угла в правый нижний. Цвета — по пикселям видео: впадина
 * почти чёрная (6,6,20), поднятый кубик (26,20,66), у верха поднятых — тонкая светлая кромка; бока
 * почти чёрные. На событие — круговая волна от центра со вспышкой (window.LiveBg.pulse(): ответ ИИ).
 *
 * Нагрузка: всё считает видеокарта, у процессора — один вызов отрисовки за кадр. Пока окно в
 * фокусе — до 60 кадров/с; без фокуса (поверх игры) анимация стоит совсем — последний кадр
 * остаётся (решение автора). Нет WebGL 2 или он программный (SwiftShader) — фон не включается.
 * «Уменьшить движение» в Windows — один неподвижный кадр. Только тёмная тема. Включается
 * в настройках («Живой фон»), по умолчанию выключен.
 */
(function () {
	var FPS = 60, R = 104;                      // радиус поля в кубиках
	var main = null, prev = null, prevRO = null;   // фон под окном и предпросмотр в настройках
	var on = false, raf = 0, lastDraw = 0, broken = false, support = null;
	var reduce = false;
	try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch (e) {}
	// время фона идёт только пока он рисуется: после возврата фокуса поле продолжается с того же места
	var simT = 0, prevTs = 0;
	function now() { return simT }

	var VS = [
		'#version 300 es',
		'precision highp float;',
		'layout(location=0) in vec3 aPos;',
		'layout(location=1) in vec3 aNrm;',
		'layout(location=2) in vec2 aUV;',
		'layout(location=3) in vec2 aCell;',
		'layout(location=4) in vec4 aRnd;',
		'uniform mat4 uVP; uniform float uT; uniform vec2 uDir; uniform vec3 uEye; uniform float uR;',
		// всплески: (x, z, возраст, сила); след курсора: (x, z, вес); свет под карточкой: (x, z, радиус, сила);
		// «ИИ думает»: (x, z, сила)
		'uniform vec4 uPulse[4]; uniform vec4 uTrail[8]; uniform vec4 uGlow[3]; uniform vec3 uThink;',
		'out vec3 vCol; out vec2 vUV; out float vTop; out float vVis; out float vE;',
		'float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }',
		'float vnoise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);',
		'  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),',
		'             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }',
		'void main(){',
		'  vec2 c = aCell + 0.5;',
		// крупные пятна: шум, медленно плывущий по uDir и меняющийся во времени
		'  vec2 q = c - uDir * uT * 0.6;',
		'  float b = 0.65 * vnoise(vec3(q / 9.0, uT * 0.28)) + 0.35 * vnoise(vec3(q / 4.5 + 7.3, uT * 0.45));',
		'  b = smoothstep(0.38, 0.78, b);',
		// свой ритм кубика: две синусоиды своей частоты и фазы — соседи не связаны
		'  float f1 = 1.1 + aRnd.x * 1.9, f2 = 0.8 + aRnd.y * 1.6;',
		'  float ch = (0.5 + 0.5 * sin(uT * f1 + aRnd.z * 6.283)) * (0.5 + 0.5 * sin(uT * f2 + aRnd.w * 6.283));',
		'  float e = clamp(ch * (0.18 + 1.05 * b) + 0.10 * b, 0.0, 1.0);',
		'  float d = length(c);',
		'  float lit = 0.0, hot = 0.0, hb = 0.0;',
		// всплеск: кольцо от точки (ответ ИИ — от центра, нажатие — от кнопки) и вспышка в ней
		'  for (int k = 0; k < 4; k++) { vec4 P = uPulse[k]; if (P.z < 0.0) continue;',
		'    float dp = distance(c, P.xy), fade = max(0.0, 1.0 - P.z / 4.2), rad = P.z * 24.0;',
		'    float bump = exp(-(dp - rad) * (dp - rad) / 14.0) * fade * P.w; hb += bump; lit += bump;',
		'    hot += exp(-dp * dp / 60.0) * max(0.0, 1.0 - P.z / 1.6) * P.w; }',
		// курсор и его след: кубики приподнимаются и светлеют
		'  float m = 0.0;',
		'  for (int k = 0; k < 8; k++) { vec4 T = uTrail[k]; if (T.z <= 0.001) continue; vec2 dd = c - T.xy; m += T.z * exp(-dot(dd, dd) / 9.0); }',
		'  m = min(m, 1.2);',
		// свет под карточкой: поле под ней чуть ярче, кубики живут своим ритмом
		'  float g = 0.0;',
		// до трёх сразу: прежняя карточка гаснет, новая разгорается — свет не перескакивает
		'  for (int k = 0; k < 3; k++) { vec4 G = uGlow[k]; if (G.w <= 0.001) continue; float dg = distance(c, G.xy) / max(G.z, 1.0); g += G.w * (1.0 - smoothstep(0.55, 1.3, dg)); }',
		'  g = min(g, 1.0);',
		// ИИ думает: центр поля медленно «дышит»
		'  vec2 dt = c - uThink.xy;',
		'  float th = uThink.z * (0.55 + 0.45 * sin(uT * 2.4)) * exp(-dot(dt, dt) / 110.0);',
		'  e = clamp(e + 0.5 * m + g * (0.32 + 0.6 * ch) + 0.45 * th, 0.0, 1.0);',
		'  lit += 0.4 * m + 0.25 * th + 0.28 * g;',
		'  float h = 0.15 + 1.7 * e + 1.8 * hb + 0.7 * m + 0.4 * g;',
		'  vec3 w = vec3(aCell.x + 0.04 + aPos.x * 0.92, aPos.y * h, aCell.y + 0.04 + aPos.z * 0.92);',
		'  gl_Position = uVP * vec4(w, 1.0);',
		'  vec3 C0 = vec3(6.0, 5.0, 27.0) / 255.0, C1 = vec3(30.0, 23.0, 76.0) / 255.0;',
		'  vec3 col = mix(C0, C1, pow(e, 0.75));',
		'  col = mix(col, vec3(120.0, 110.0, 255.0) / 255.0, clamp(lit * 0.7, 0.0, 1.0));',
		'  col = mix(col, vec3(255.0, 208.0, 188.0) / 255.0, clamp(hot * 0.7, 0.0, 1.0));',
		'  float shade = aNrm.y > 0.5 ? 1.0 : (abs(aNrm.x) > 0.5 ? 0.34 : 0.22);',
		'  vCol = col * shade; vUV = aUV; vTop = aNrm.y; vE = max(e, lit);',
		// тает к краю круга и вдаль
		'  float vis = 1.0 - smoothstep(uR * 0.62, uR * 0.98, d);',
		'  vis *= 1.0 - smoothstep(0.55, 1.0, distance(w, uEye) / (uR * 1.75));',
		'  vVis = vis;',
		'}'
	].join('\n');
	var FS = [
		'#version 300 es',
		'precision highp float;',
		'in vec3 vCol; in vec2 vUV; in float vTop; in float vVis; in float vE;',
		'out vec4 o;',
		'void main(){',
		'  vec3 col = vCol;',
		'  if (vTop > 0.5) {',
		// тонкая светлая кромка верха — у поднятых кубиков
		'    float m = min(min(vUV.x, 1.0 - vUV.x), min(vUV.y, 1.0 - vUV.y));',
		'    float fw = max(fwidth(m) * 1.3, 0.02);',
		'    float rim = 1.0 - smoothstep(0.0, fw, m);',
		'    col += vec3(16.0, 18.0, 6.0) / 255.0 * rim * smoothstep(0.2, 0.8, vE);',
		'  }',
		'  o = vec4(col * vVis, vVis);',
		'}'
	].join('\n');

	// Отрисовщик на одном холсте: своя связь с видеокартой и свои всплески. Их бывает два —
	// фон под окном и предпросмотр в настройках («Эксперименты»).
	function softGL(gl) { var rn = String(gl.getParameter(gl.RENDERER) || ''); return /swiftshader|llvmpipe|basic render|software/i.test(rn) ? rn : '' }
	function makeRenderer(cv, bgAlpha, zoom) {
		var gl = null, prog = null, vao = null, nInst = 0, U = {};
		var r = { cv: cv, pulses: [], ok: false, err: '' };
		function sh(type, src) {
			var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
			if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
			return s;
		}
		function build() {
			prog = gl.createProgram();
			gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
			gl.linkProgram(prog);
			if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
			['uVP', 'uT', 'uDir', 'uEye', 'uPulse', 'uR', 'uTrail', 'uGlow', 'uThink'].forEach(function (n) { U[n] = gl.getUniformLocation(prog, n) });
			// кубик: верх и четыре бока (низа не видно); pos, нормаль, uv верха
			var v = [];
			function face(a, b, c, d, n) {
				var uv = function (p) { return n[1] > 0.5 ? [p[0], p[2]] : [0.5, 0.5] };
				[a, b, c, a, c, d].forEach(function (p) { v.push(p[0], p[1], p[2], n[0], n[1], n[2]); var t = uv(p); v.push(t[0], t[1]) });
			}
			face([0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1], [0, 1, 0]);
			face([0, 0, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1], [-1, 0, 0]);
			face([1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0], [1, 0, 0]);
			face([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, -1]);
			face([0, 0, 1], [0, 1, 1], [1, 1, 1], [1, 0, 1], [0, 0, 1]);
			var inst = [];
			for (var gz = -R; gz < R; gz++) for (var gx = -R; gx < R; gx++) {
				var cx = gx + 0.5, cz = gz + 0.5;
				if (cx * cx + cz * cz > R * R) continue;
				inst.push(gx, gz, Math.random(), Math.random(), Math.random(), Math.random());
			}
			nInst = inst.length / 6;
			vao = gl.createVertexArray(); gl.bindVertexArray(vao);
			var vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
			gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
			gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
			gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);
			var ib = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(inst), gl.STATIC_DRAW);
			gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 24, 0); gl.vertexAttribDivisor(3, 1);
			gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 24, 8); gl.vertexAttribDivisor(4, 1);
			gl.bindVertexArray(null);
		}
		try {
			gl = cv.getContext('webgl2', { antialias: true, premultipliedAlpha: true, alpha: true, powerPreference: 'low-power' });
			if (!gl) throw new Error('нет WebGL 2');
			var soft = softGL(gl);
			if (soft) throw new Error('программный WebGL: ' + soft);
			build();
			r.ok = true;
		} catch (e) { r.err = String(e && e.message || e); gl = null; return r }
		cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); r.ok = false });
		cv.addEventListener('webglcontextrestored', function () { try { build(); r.ok = true; r.draw(simT) } catch (e) {} });
		r.fit = function () {
			var dpr = Math.min(2, window.devicePixelRatio || 1);
			var w = Math.max(1, Math.round((cv.clientWidth || window.innerWidth) * dpr)), h = Math.max(1, Math.round((cv.clientHeight || window.innerHeight) * dpr));
			if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h }
		};
		var PA = new Float32Array(16), TR = new Float32Array(32), GW = new Float32Array(12);
		r.draw = function (t, fx) {
			if (!r.ok || !gl || gl.isContextLost()) return;
			gl.viewport(0, 0, cv.width, cv.height);
			gl.clearColor(2 / 255 * bgAlpha, 3 / 255 * bgAlpha, 12 / 255 * bgAlpha, bgAlpha);
			gl.clearDepth(1);
			gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
			gl.enable(gl.DEPTH_TEST);
			gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
			r.pulses = r.pulses.filter(function (p) { return t - p.t < 4.2 && t >= p.t });
			for (var i = 0; i < 4; i++) {
				var p = r.pulses[i];
				PA[i * 4] = p ? p.x : 0; PA[i * 4 + 1] = p ? p.z : 0; PA[i * 4 + 2] = p ? t - p.t : -1; PA[i * 4 + 3] = p ? p.s : 0;
			}
			TR.fill(0);
			var tr = fx && fx.trail || [];
			for (var j = 0; j < tr.length && j < 8; j++) { TR[j * 4] = tr[j].x; TR[j * 4 + 1] = tr[j].z; TR[j * 4 + 2] = tr[j].w }
			var gws = fx && fx.glows || [], tk = fx && fx.think;
			GW.fill(0);
			for (var g = 0; g < gws.length && g < 3; g++) { GW[g * 4] = gws[g].x; GW[g * 4 + 1] = gws[g].z; GW[g * 4 + 2] = gws[g].r; GW[g * 4 + 3] = gws[g].a }
			var cam = r.cam = camera(cv.width / cv.height, zoom || 1);
			gl.useProgram(prog);
			gl.uniformMatrix4fv(U.uVP, false, cam.vp);
			gl.uniform1f(U.uT, t);
			gl.uniform2f(U.uDir, cam.dir[0], cam.dir[1]);
			gl.uniform3f(U.uEye, cam.eye[0], cam.eye[1], cam.eye[2]);
			gl.uniform4fv(U.uPulse, PA);
			gl.uniform4fv(U.uTrail, TR);
			gl.uniform4fv(U.uGlow, GW);
			gl.uniform3f(U.uThink, tk ? tk.x : 0, tk ? tk.z : 0, tk ? tk.a : 0);
			gl.uniform1f(U.uR, R);
			gl.bindVertexArray(vao);
			gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, nInst);
			gl.bindVertexArray(null);
		};
		r.finish = function () { if (gl) gl.finish() };
		// отпустить видеокарту (предпросмотр закрыли)
		r.dispose = function () { r.ok = false; try { var x = gl && gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext() } catch (e) {} gl = null };
		return r;
	}

	// есть ли настоящий (не программный) WebGL 2 — спрашивается один раз
	function supported() {
		if (support !== null) return support;
		support = false;
		try {
			var c = document.createElement('canvas'), g = c.getContext('webgl2');
			if (g && !softGL(g)) support = true;
			var x = g && g.getExtension('WEBGL_lose_context'); if (x) x.loseContext();
		} catch (e) {}
		return support;
	}

	function ensure() {
		if (main || broken) return !broken;
		if (!supported()) { broken = true; return false }
		var cv = document.createElement('canvas');
		cv.id = 'livebg';
		cv.setAttribute('aria-hidden', 'true');
		cv.setAttribute('data-noappear', '');
		var r = makeRenderer(cv, 0.85);
		if (!r.ok) { broken = true; try { console.warn('Живой фон выключен:', r.err) } catch (x) {} return false }
		main = r;
		document.body.insertBefore(cv, document.body.firstChild);
		main.fit();
		window.addEventListener('resize', resize);
		hookWindow();
		window.addEventListener('focus', loop);
		window.addEventListener('blur', loop);
		document.addEventListener('visibilitychange', loop);
		return true;
	}
	function resize() {
		if (!main) return;
		main.fit();
		if (on) drawAll(now());
	}

	// камера: сбоку-сверху, ряды сетки наискосок (азимут AZ), поле уходит вдаль к верху окна
	var AZ = 36 * Math.PI / 180, PITCH = 27 * Math.PI / 180, DIST = 84, FOV = 44 * Math.PI / 180;
	function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
	function norm(a) { var l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l] }
	function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }
	function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
	function mul(a, b) {   // столбцами, как в GL
		var o = new Float32Array(16);
		for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
			var s = 0; for (var k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s;
		}
		return o;
	}
	function camera(aspect, zoom) {
		var target = [0, 0, -16];
		var eye = [target[0] + Math.sin(AZ) * Math.cos(PITCH) * DIST, Math.sin(PITCH) * DIST, target[2] + Math.cos(AZ) * Math.cos(PITCH) * DIST];
		var f = norm(sub(target, eye)), s = norm(cross(f, [0, 1, 0])), u = cross(s, f);
		var V = [s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, -dot(s, eye), -dot(u, eye), dot(f, eye), 1];
		var t = 1 / Math.tan(FOV / 2) * zoom, n = 1, fa = 400;
		var P = [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (fa + n) / (n - fa), -1, 0, 0, 2 * fa * n / (n - fa), 0];
		// направление «из левого верхнего угла в правый нижний» в мире: вправо по экрану + к зрителю
		var d = [s[0] - f[0], s[2] - f[2]], l = Math.hypot(d[0], d[1]);
		return { vp: mul(P, V), eye: eye, dir: [d[0] / l, d[1] / l], s: s, u: u, f: f, t: t, aspect: aspect };
	}

	// ── Отклик на окно: курсор, нажатия, карточка под мышью, «ИИ думает» ──
	var mouse = null, mouseIn = false, curA = 0, trail = [], glowEl = null, thinkOn = false;
	var glows = [], think = { x: 0, z: 0, a: 0 }, fxT = 0;
	// overUi — мышь над кнопкой, полем, карточкой: свет курсора приглушается (uiA — плавно);
	// offT — отложенное «мышь ушла с карточки» (см. hookWindow)
	var overUi = false, uiA = 0, offT = 0;
	var UI_SEL = 'button, a, input, textarea, select, label, [role="button"], [contenteditable="true"], .navitem, .srvitem, .achip';
	// точка окна → клетка поля (луч камеры фона до плоскости y = 0); над горизонтом — null
	function toWorld(cx, cy) {
		var c = (main && main.cam) || camera(window.innerWidth / Math.max(1, window.innerHeight), 1);
		var nx = cx / Math.max(1, window.innerWidth) * 2 - 1, ny = 1 - cy / Math.max(1, window.innerHeight) * 2;
		var kx = nx * c.aspect / c.t, ky = ny / c.t;
		var d = [c.f[0] + c.s[0] * kx + c.u[0] * ky, c.f[1] + c.s[1] * kx + c.u[1] * ky, c.f[2] + c.s[2] * kx + c.u[2] * ky];
		if (d[1] > -0.02) return null;
		var l = -c.eye[1] / d[1];
		return { x: c.eye[0] + d[0] * l, z: c.eye[2] + d[2] * l };
	}
	// то же, но если точка за горизонтом или в тёмной дали поля — ближайшая видимая точка ниже на экране:
	// верх окна (боковая панель, шапка) смотрит в дальнюю, почти невидимую часть поля
	function toWorldNear(cx, cy) {
		var H = Math.max(1, window.innerHeight);
		for (var k = 0; k < 14; k++) {
			var w = toWorld(cx, cy + k * H * 0.04);
			if (w && Math.hypot(w.x, w.z) < R * 0.6) return w;
		}
		return null;
	}
	function toward(v, target, dt, tau) { return v + (target - v) * Math.min(1, dt / tau) }
	function alphaOf(col) { var m = /rgba?\(([^)]+)\)/.exec(col || ''); if (!m) return 0; var p = m[1].split(','); return p.length > 3 ? parseFloat(p[3]) : 1 }
	// карточка под мышью: ближайший предок с фоном или рамкой и скруглением, не огромный
	function findCard(t) {
		for (var el = t, k = 0; el && el.nodeType === 1 && el !== document.body && k < 7; el = el.parentElement, k++) {
			var r = el.getBoundingClientRect();
			if (r.width < 36 || r.height < 22) continue;
			if (r.width * r.height > window.innerWidth * window.innerHeight * 0.35) return null;
			var cs = getComputedStyle(el);
			if (Math.max(parseFloat(cs.borderTopLeftRadius) || 0, parseFloat(cs.borderTopRightRadius) || 0, parseFloat(cs.borderBottomRightRadius) || 0) < 4) continue;
			if (alphaOf(cs.backgroundColor) > 0.03 || (parseFloat(cs.borderTopWidth) > 0 && alphaOf(cs.borderTopColor) > 0.03)) return el;
		}
		return null;
	}
	function fxFor(t) {
		var dt = Math.max(0, Math.min(0.1, t - fxT)); fxT = t;
		var p = mouseIn && mouse ? toWorld(mouse[0], mouse[1]) : null;
		// плавная задержка: кубики тянутся не к самому курсору, а к точке, которая догоняет его
		// (за ~0,12 с проходит две трети пути); вошли в окно заново — точка встаёт сразу на место
		if (p && (!fol || curA < 0.02)) fol = { x: p.x, z: p.z };
		if (p && fol) { var kf = 1 - Math.exp(-dt / FOLLOW); fol.x += (p.x - fol.x) * kf; fol.z += (p.z - fol.z) * kf }
		curA = toward(curA, p ? 1 : 0, dt, p ? 0.15 : 0.45);
		if (p && fol) {
			var last = trail[trail.length - 1];
			if (!last || Math.hypot(last.x - fol.x, last.z - fol.z) > 0.7) { trail.push({ x: fol.x, z: fol.z, w: 0.6 * (1 - 0.7 * uiA) }); if (trail.length > 7) trail.shift() }
		}
		var k = Math.exp(-dt / 0.7);
		trail = trail.filter(function (q) { q.w *= k; return q.w > 0.02 });
		// над интерфейсом курсор светит слабее: свет — у карточки, не точкой под мышью
		uiA = toward(uiA, overUi && p ? 1 : 0, dt, 0.25);
		var head = curA > 0.01 && fol ? [{ x: fol.x, z: fol.z, w: 0.9 * curA * (1 - 0.7 * uiA) }] : [];
		// карточку под мышью перерисовали (тот же вид, новый элемент) — свет переходит на новую
		if (glowEl && !glowEl.isConnected && mouse && mouseIn) {
			var nc = findCard(document.elementFromPoint(mouse[0], mouse[1]));
			glows.forEach(function (g) { if (g.el === glowEl && nc) g.el = nc });
			glowEl = nc;
		}
		var tgt = glowEl && glowEl.isConnected ? glowEl : null;
		if (tgt && !glows.some(function (g) { return g.el === tgt })) glows.push({ el: tgt, x: 0, z: 0, r: 1, a: 0, put: false });
		// у каждой карточки свой свет: новая разгорается, прежняя гаснет — без перескока
		glows.forEach(function (g) {
			if (g.el.isConnected) {
				var r = g.el.getBoundingClientRect(), cy = r.top + r.height / 2;
				var m = toWorldNear(r.left + r.width / 2, cy);
				var a = toWorldNear(r.left, cy), b = toWorldNear(r.right, cy);
				if (a && b && m) { g.x = m.x; g.z = m.z; g.r = Math.max(2, Math.hypot(a.x - b.x, a.z - b.z) / 2 * 1.1); g.put = true }
			}
			var want = g.el === tgt && g.put;
			g.a = toward(g.a, want ? 0.85 : 0, dt, want ? 0.3 : 0.45);
		});
		glows = glows.filter(function (g) { return g.el === tgt || g.a > 0.01 });
		while (glows.length > 3) { var wi = -1; glows.forEach(function (g, i) { if (g.el !== tgt && (wi < 0 || g.a < glows[wi].a)) wi = i }); glows.splice(wi, 1) }
		var tc = toWorld(window.innerWidth * 0.5, window.innerHeight * 0.62);
		if (tc) { think.x = tc.x; think.z = tc.z }
		think.a = toward(think.a, thinkOn ? 1 : 0, dt, thinkOn ? 0.6 : 0.8);
		return { trail: head.concat(trail), glows: glows.filter(function (g) { return g.put }), think: think };
	}
	var fol = null, FOLLOW = 0.12;   // точка, догоняющая курсор, и её запаздывание, с
	function pulseOn(r, x, z, str) {
		r.pulses.push({ x: x, z: z, t: now(), s: str });
		if (r.pulses.length > 4) r.pulses.shift();
		loop();
	}
	function hookWindow() {
		// Окно перерисовало что-то под неподвижной мышью — Chromium сам присылает mousemove и
		// mouseover с теми же координатами. Подсветка от них включалась без движения (жалоба
		// автора 04.12.2026: «мышь стоит, а кубики сами дёргаются вверх»). Поэтому карточка
		// выбирается только по mousemove, в котором мышь правда сдвинулась, и только когда сменился
		// элемент под ней (mouseover не годится: Chromium шлёт его раньше mousemove того же движения).
		var hoverT = null;
		function hover(t) {
			hoverT = t;
			var card = findCard(t), ui = !!card || !!(t && t.closest && t.closest(UI_SEL));
			// зазор между кнопками (0,15 с) не гасит свет: быстрое движение по кнопкам — без мигания
			clearTimeout(offT);
			if (card) glowEl = card;
			if (ui) overUi = true;
			if (!card || !ui) offT = setTimeout(function () { if (!card) glowEl = null; if (!ui) overUi = false }, 150);
		}
		window.addEventListener('mousemove', function (e) {
			var moved = !mouse || e.clientX !== mouse[0] || e.clientY !== mouse[1];
			mouse = [e.clientX, e.clientY]; mouseIn = true;
			if (moved) { if (on && e.target !== hoverT) hover(e.target) }
			if (!raf) loop();
		}, { passive: true });
		document.documentElement.addEventListener('mouseleave', function () { mouseIn = false; hoverT = null });
		window.addEventListener('blur', function () { mouseIn = false });
		// нажали кнопку или пункт меню — мягкая волна из этой точки
		document.addEventListener('pointerdown', function (e) {
			if (!on || !main || !e.target || !e.target.closest) return;
			var el = e.target.closest('button, a, [role="button"], .navitem, .srvitem, .achip');
			if (!el || el.closest('.exppv')) return;
			var w = toWorldNear(e.clientX, e.clientY);
			if (w) pulseOn(main, w.x, w.z, 0.75);
		}, true);
	}

	function drawAll(t) {
		if (on && main) main.draw(t, fxFor(t));
		if (prev) prev.draw(t);
	}
	function busy() { return (main && main.pulses.length > 0) || (prev && prev.pulses.length > 0) }
	// без фокуса не рисуем вовсе (кроме уже начатой волны от ответа ИИ)
	function wantRun() { return ((on && main) || prev) && !reduce && !document.hidden && (document.hasFocus() || busy()) }
	function frame(ts) {
		raf = 0;
		if (!(on && main) && !prev) return;
		simT += prevTs ? Math.min(0.1, (ts - prevTs) / 1000) : 0;
		prevTs = ts;
		if (ts - lastDraw >= 1000 / FPS - 2) { lastDraw = ts; drawAll(simT); }
		if (wantRun()) raf = requestAnimationFrame(frame);
		else prevTs = 0;
	}
	function loop() {
		if (!(on && main) && !prev) return;
		if (!raf && wantRun()) raf = requestAnimationFrame(frame);
		else if (!raf) drawAll(now());   // без фокуса и при «Уменьшить движение» — один неподвижный кадр
	}

	window.LiveBg = {
		set: function (v) {
			v = !!v;
			if (v === on) return;
			if (v && !ensure()) return;   // нет подходящего WebGL — фона нет, окно как обычно
			on = v;
			if (on) { document.body.classList.add('livebg'); main.cv.style.display = ''; drawAll(now()); loop(); }
			else {
				document.body.classList.remove('livebg');
				if (raf && !prev) { cancelAnimationFrame(raf); raf = 0 }
				if (main) main.cv.style.display = 'none';
			}
		},
		// ответ ИИ — всплеск от центра поля
		pulse: function () { if (on && main) pulseOn(main, 0, 0, 1) },
		// ИИ думает: центр поля медленно «дышит», пока не выключат
		think: function (v) { thinkOn = !!v; loop() },
		isOn: function () { return on },
		supported: supported,
		// предпросмотр в настройках: рисует на данном холсте, пока не вызвана возвращённая функция
		preview: function (cv) {
			if (!cv || !supported()) return null;
			if (prev) { prev.dispose(); prev = null }
			var r = makeRenderer(cv, 1, 2.3);   // окошко маленькое: ближе, как кусок фона окна
			if (!r.ok) return null;
			prev = r; r.fit(); r.draw(now());
			try { prevRO = new ResizeObserver(function () { if (prev === r) { r.fit(); r.draw(now()) } }); prevRO.observe(cv) } catch (e) {}
			loop();
			return function () {
				if (prev !== r) return;
				prev = null; r.dispose();
				if (prevRO) { prevRO.disconnect(); prevRO = null }
				if (raf && !(on && main)) { cancelAnimationFrame(raf); raf = 0; prevTs = 0 }
			};
		},
		// щелчок по предпросмотру — всплеск, как от ответа ИИ
		previewPulse: function () { if (prev) pulseOn(prev, 0, 0, 1) },
		// замер стенда: сколько мс занимает один кадр (с ожиданием видеокарты)
		_cost: function () { if (!main) return -1; var a = performance.now(); main.draw(now(), fxFor(now())); main.finish(); return performance.now() - a },
		_state: function () { var ga = 0, gr = 1; glows.forEach(function (g) { if (g.a > ga) { ga = g.a; gr = g.r } }); return { glow: +ga.toFixed(2), glowR: +gr.toFixed(1), glows: glows.length, gl: glows.map(function (g) { return [+g.x.toFixed(1), +g.z.toFixed(1), +g.a.toFixed(2)] }), ui: +uiA.toFixed(2), card: glowEl ? String(glowEl.className) : '', cursor: +curA.toFixed(2), follow: fol ? [+fol.x.toFixed(1), +fol.z.toFixed(1)] : null, think: +think.a.toFixed(2), pulses: main ? main.pulses.length : 0 } },
		_fx: function (o) { if (o.mouse !== undefined) { mouse = o.mouse; mouseIn = !!o.mouse } if (o.card !== undefined) glowEl = o.card; if (o.click) { var w = toWorldNear(o.click[0], o.click[1]); if (w) pulseOn(main, w.x, w.z, 0.5) } },
		_t: function (v) { if (v != null) { simT = v; drawAll(simT) } return simT }
	};
})();
