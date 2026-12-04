(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const body = document.body;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  body.classList.add('js');

  // ------------------------------------------------------------------ particles
  const fx = (() => {
    const cv = $('#fx');
    const ctx = cv.getContext('2d');
    let parts = [];
    let raf = 0;
    let dpr = 1;
    const size = () => {
      dpr = Math.min(2, devicePixelRatio || 1);
      cv.width = innerWidth * dpr;
      cv.height = innerHeight * dpr;
    };
    size();
    addEventListener('resize', size);
    const rnd = (a, b) => a + Math.random() * (b - a);
    const pick = (a) => a[(Math.random() * a.length) | 0];
    const ROSE = ['#ff4d73', '#ff7a8f', '#ffb3c1', '#ffd0d9'];
    const GOLD = ['#ffe7a8', '#ffd36b', '#fff5d6', '#ffb36b'];
    const heart = (s) => {
      ctx.beginPath();
      ctx.moveTo(0, s * 0.35);
      ctx.bezierCurveTo(-s * 1.1, -s * 0.35, -s * 0.55, -s * 1.05, 0, -s * 0.45);
      ctx.bezierCurveTo(s * 0.55, -s * 1.05, s * 1.1, -s * 0.35, 0, s * 0.35);
      ctx.fill();
    };
    const star = (s) => {
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.quadraticCurveTo(s * 0.18, -s * 0.18, s, 0);
      ctx.quadraticCurveTo(s * 0.18, s * 0.18, 0, s);
      ctx.quadraticCurveTo(-s * 0.18, s * 0.18, -s, 0);
      ctx.quadraticCurveTo(-s * 0.18, -s * 0.18, 0, -s);
      ctx.fill();
    };
    let last = 0;
    const step = (t) => {
      const dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016;
      last = t;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      parts = parts.filter((p) => p.life < p.max);
      for (const p of parts) {
        p.life += dt;
        if (p.life < 0) continue;
        const k = dt * 60;
        p.vy += p.g * k;
        p.vx *= 0.985;
        p.x += p.vx * k;
        p.y += p.vy * k;
        p.rot += p.vr * k;
        if (p.grow) p.size += p.grow * k;
        const a = 1 - p.life / p.max;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = Math.max(0, Math.min(1, a * 1.4));
        ctx.fillStyle = ctx.strokeStyle = ctx.shadowColor = p.color;
        ctx.shadowBlur = 10;
        if (p.kind === 'heart') heart(p.size);
        else if (p.kind === 'star') star(p.size);
        else {
          ctx.lineWidth = 1.4;
          ctx.globalAlpha = a * 0.8;
          ctx.beginPath();
          ctx.arc(0, 0, p.size, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
      if (parts.length) raf = requestAnimationFrame(step);
      else {
        raf = 0;
        last = 0;
        ctx.clearRect(0, 0, innerWidth, innerHeight);
      }
    };
    const add = (p) => {
      parts.push(Object.assign({ vx: 0, vy: 0, g: 0, life: 0, max: 1.4, size: 8, rot: 0, vr: 0, color: '#fff' }, p));
      if (!raf) raf = requestAnimationFrame(step);
    };
    return {
      burst(x, y, power = 1, mood = 'rose') {
        if (reduce) return;
        const n = Math.round(30 * power);
        for (let i = 0; i < n; i++) {
          const a = rnd(-Math.PI, Math.PI * 0.05);
          const s = rnd(2, 7.5) * power;
          add({ kind: i % 3 ? 'heart' : 'star', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1.5, g: 0.06, max: rnd(1.1, 2.1), size: rnd(5, 12) * Math.min(1.2, power + 0.2), rot: rnd(-0.4, 0.4), vr: rnd(-0.04, 0.04), color: pick(mood === 'gold' || i % 4 === 0 ? GOLD : ROSE) });
        }
        for (let i = 0; i < 2; i++) add({ kind: 'ring', x, y, life: -i * 0.15, max: 1, size: 8, grow: 2.6 * Math.min(1, power), color: i ? '#ffd0a0' : '#ff8aa0' });
      },
    };
  })();

  // ------------------------------------------------------------------ hero: one thread from each side, tied into the knot
  // Each side is a single path — the thread and its half of the knot — so it draws in one stroke with no seam.
  const hero = $('.hero');
  const tie = $('#tie');
  const knot = $('#knot');
  const mark = $('#mark');
  const P = { lp: $('#tlp'), rp: $('#trp'), lg: $('#tlg'), rg: $('#trg'), lb: $('#tlb'), rb: $('#trb') };
  for (const el of Object.values(P)) el.setAttribute('pathLength', '1');
  for (const el of [P.lp, P.rp, P.lg, P.rg]) el.style.strokeDasharray = '1';
  for (const el of [P.lb, P.rb]) {
    el.style.strokeDasharray = '0.035 2';
    el.style.strokeDashoffset = '0.035';
  }
  const nums = (d) => d.match(/-?\d+(?:\.\d+)?/g).map(Number);
  const HALF = {
    L: nums('M80 204 C104 172 126 152 128 124 C130 86 100 60 76 74 C50 90 58 126 96 140 C122 150 152 150 178 132'),
    R: nums('M176 204 C152 172 130 152 128 124 C126 86 156 60 180 74 C206 90 198 126 160 140 C134 150 104 150 78 132'),
  };
  let W = 0;
  let H = 0;
  let box = { x: 0, y: 0, s: 1 };
  let pulseAt = -1e9;
  const layoutTie = () => {
    const hr = hero.getBoundingClientRect();
    const kr = knot.getBoundingClientRect();
    if (hr.width !== W || hr.height !== H) {
      W = hr.width;
      H = hr.height;
      tie.setAttribute('viewBox', `0 0 ${W} ${H}`);
    }
    box = { x: kr.left - hr.left, y: kr.top - hr.top, s: kr.width / 176 };
  };
  // Knot coordinates → hero coordinates, breathing and pulsing around the crossing point (128, 124).
  const knotMap = (now) => {
    const k = Math.min(1, (now - pulseAt) / 700);
    const scale = 1 + (reduce ? 0 : 0.012 * Math.sin(now / 900)) + 0.13 * Math.sin(Math.PI * k) * (1 - k);
    return (x, y) => [box.x + (128 + (x - 128) * scale - 40) * box.s, box.y + (124 + (y - 124) * scale - 40) * box.s];
  };
  const f = (n) => n.toFixed(1);
  const side = (which, t, map) => {
    const n = HALF[which];
    const left = which === 'L';
    const [ex, ey] = map(n[0], n[1]);
    const sx = left ? -30 : W + 30;
    const sy = Math.min(H * 0.92, ey + H * 0.24);
    const s1 = reduce ? 0 : Math.sin(t * 0.8 + (left ? 0 : 2)) * 16;
    const s2 = reduce ? 0 : Math.cos(t * 0.6 + (left ? 1 : 3)) * 10;
    const dx = ex - sx;
    const L = H * 0.15 + s2;
    // The last handle points back along the knot's own tail, so the thread flows straight into it.
    let d = `M${f(sx)} ${f(sy)} C${f(sx + dx * 0.34)} ${f(sy - H * 0.3 + s1)} ${f(ex + (left ? -0.6 : 0.6) * L)} ${f(ey + 0.8 * L)} ${f(ex)} ${f(ey)}`;
    for (let i = 2; i < n.length; i += 6) {
      const a = map(n[i], n[i + 1]);
      const b = map(n[i + 2], n[i + 3]);
      const c = map(n[i + 4], n[i + 5]);
      d += ` C${f(a[0])} ${f(a[1])} ${f(b[0])} ${f(b[1])} ${f(c[0])} ${f(c[1])}`;
    }
    return d;
  };
  let drawn = reduce ? 1 : 0;
  const beads = [];
  let tieFrame = 0;
  let heroVisible = true;
  const wakeTie = () => {
    if (!tieFrame && !document.hidden) tieFrame = requestAnimationFrame(frame);
  };
  const runBead = (s, dur = 1700) => new Promise((done) => {
    beads.push({ side: s, t0: performance.now(), dur, done });
    wakeTie();
  });
  const frame = (now) => {
    tieFrame = 0;
    if (!heroVisible && !beads.length && drawn >= 1) return;
    layoutTie();
    const t = now / 1000;
    const map = knotMap(now);
    const dl = side('L', t, map);
    const dr = side('R', t, map);
    for (const el of [P.lp, P.lg, P.lb]) el.setAttribute('d', dl);
    for (const el of [P.rp, P.rg, P.rb]) el.setAttribute('d', dr);
    const off = String(1 - drawn);
    P.lp.style.strokeDashoffset = P.lg.style.strokeDashoffset = P.rp.style.strokeDashoffset = P.rg.style.strokeDashoffset = off;
    tie.style.opacity = drawn > 0.002 ? '1' : '0';
    for (const b of beads.slice()) {
      const k = Math.min(1, (now - b.t0) / b.dur);
      const el = b.side < 0 ? P.lb : P.rb;
      el.style.opacity = k < 0.04 ? k * 25 : k > 0.92 ? (1 - k) * 12 : 1;
      el.style.strokeDashoffset = String(0.035 - ease(k) * 1.035);
      if (k >= 1) {
        el.style.opacity = '0';
        beads.splice(beads.indexOf(b), 1);
        b.done();
      }
    }
    if ((!reduce && heroVisible) || beads.length || drawn < 1) wakeTie();
  };
  new IntersectionObserver(([entry]) => {
    heroVisible = entry.isIntersecting;
    if (heroVisible) wakeTie();
  }).observe(hero);
  addEventListener('resize', wakeTie, { passive: true });
  document.addEventListener('visibilitychange', wakeTie);

  const knotCenter = () => {
    const r = knot.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height * 0.45];
  };
  const pulse = () => {
    pulseAt = performance.now();
    mark.classList.remove('pulse');
    void mark.offsetWidth;
    mark.classList.add('pulse');
  };

  const intro = async () => {
    layoutTie();
    wakeTie();
    if (reduce) {
      body.classList.add('tied', 'ready');
      return;
    }
    await sleep(250);
    const t0 = performance.now();
    await new Promise((done) => {
      const grow = (now) => {
        const k = Math.min(1, (now - t0) / 2600);
        // Quick across the screen, slower as it loops into the knot.
        drawn = 1 - Math.pow(1 - k, 2.4);
        if (k < 1) requestAnimationFrame(grow);
        else done();
      };
      requestAnimationFrame(grow);
    });
    body.classList.add('tied');
    pulse();
    const [x, y] = knotCenter();
    fx.burst(x, y, 0.9);
    await sleep(650);
    body.classList.add('ready');
    let s = -1;
    for (;;) {
      await sleep(6500 + Math.random() * 3000);
      if (document.hidden || scrollY > innerHeight) continue;
      await runBead((s = -s));
      pulse();
    }
  };
  intro();

  // ------------------------------------------------------------------ press and hold to 念
  (() => {
    const btn = $('#hold');
    const ring = $('#holdp');
    const label = $('#holdl');
    const whisper = $('#whisper');
    const HOLD = 720;
    let t0 = 0;
    let raf = 0;
    let busy = false;
    const say = (s) => {
      whisper.textContent = s;
      whisper.classList.remove('show');
      void whisper.offsetWidth;
      whisper.classList.add('show');
    };
    const set = (k) => {
      ring.style.strokeDashoffset = String(1 - k);
      ring.style.opacity = k > 0.01 ? '1' : '0';
    };
    const tick = (now) => {
      const k = Math.min(1, (now - t0) / HOLD);
      set(k);
      if (k < 1) raf = requestAnimationFrame(tick);
      else fire();
    };
    const fire = async () => {
      t0 = 0;
      busy = true;
      btn.classList.remove('on');
      set(0);
      navigator.vibrate?.(18);
      await Promise.all([runBead(-1, 1100), runBead(1, 1100)]);
      pulse();
      const [x, y] = knotCenter();
      fx.burst(x, y, 1.15);
      say('松开了。正式使用时，对方会收到一念。');
      label.textContent = '再念一下';
      busy = false;
    };
    const down = (e) => {
      if (busy || (e.button !== undefined && e.button !== 0)) return;
      btn.setPointerCapture?.(e.pointerId);
      btn.classList.add('on');
      t0 = performance.now();
      raf = requestAnimationFrame(tick);
    };
    const up = () => {
      if (!t0) return;
      const short = performance.now() - t0 < 220;
      cancelAnimationFrame(raf);
      t0 = 0;
      btn.classList.remove('on');
      set(0);
      if (short) say('再按久一点，等圆环合上。');
    };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('pointerleave', up);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    btn.addEventListener('keydown', (e) => {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && !t0) {
        e.preventDefault();
        down({});
      }
    });
    btn.addEventListener('keyup', (e) => (e.key === ' ' || e.key === 'Enter') && up());
  })();

  // ------------------------------------------------------------------ a single thread runs down the page
  const spine = (() => {
    const host = $('.spine-host');
    const svg = $('#spine');
    const path = $('#spinep');
    const glow = $('#spineg');
    const knots = $('#spinek');
    let samples = [];
    let nodes = [];
    let shown = 0;
    let target = 0;
    const build = () => {
      const w = host.clientWidth;
      const h = host.scrollHeight;
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      svg.style.height = h + 'px';
      const narrow = w < 980;
      const gutter = narrow ? 14 : Math.max(28, (w - 1160) / 2 - 34);
      const pts = [[w / 2, 0]];
      nodes = [];
      // Leave the knot, settle into the left margin, and run beside every section.
      $$('[data-knot]', host).forEach((s) => {
        const head = $('h2', s) || s;
        const y = s.offsetTop + head.offsetTop + head.offsetHeight / 2;
        pts.push([gutter, y]);
        nodes.push([gutter, y]);
      });
      pts.push([w / 2, h]);
      let d = `M${pts[0][0]} ${pts[0][1]}`;
      for (let i = 0; i < pts.length - 1; i++) {
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const dy = p2[1] - p1[1];
        // Crossings leave and arrive vertically (a long S); runs beside a section sway a little.
        const sway = Math.abs(p2[0] - p1[0]) > 40 ? 0 : (i % 2 ? 1 : -1) * Math.min(22, dy * 0.08);
        const k = sway ? 0.5 : 1;
        const c1 = [p1[0] + sway, p1[1] + dy * k];
        const c2 = [p2[0] - sway, p2[1] - dy * k];
        d += ` C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
      }
      path.setAttribute('d', d);
      glow.setAttribute('d', d);
      const len = path.getTotalLength();
      samples = [];
      for (let i = 0; i <= 400; i++) samples.push(path.getPointAtLength((len * i) / 400).y);
      for (const el of [path, glow]) {
        el.setAttribute('pathLength', '1');
        el.style.strokeDasharray = '1';
      }
      knots.replaceChildren(...nodes.map(([x, y]) => {
        const node = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        node.setAttribute('class', 'node');
        node.setAttribute('cx', x.toFixed(1));
        node.setAttribute('cy', y.toFixed(1));
        node.setAttribute('r', '5');
        return node;
      }));
      onScroll();
    };
    const fracAt = (y) => {
      let lo = 0;
      for (let i = 0; i < samples.length; i++) if (samples[i] <= y) lo = i;
      return lo / (samples.length - 1);
    };
    const onScroll = () => {
      const top = host.getBoundingClientRect().top + scrollY;
      const y = scrollY + innerHeight * 0.66 - top;
      target = reduce ? 1 : fracAt(y);
      $$('.node', knots).forEach((n, i) => n.classList.toggle('lit', nodes[i][1] <= y));
    };
    const loop = () => {
      shown += (target - shown) * 0.12;
      const off = String(1 - shown);
      path.style.strokeDashoffset = glow.style.strokeDashoffset = off;
      requestAnimationFrame(loop);
    };
    addEventListener('scroll', onScroll, { passive: true });
    let rt = 0;
    addEventListener('resize', () => {
      clearTimeout(rt);
      rt = setTimeout(build, 150);
    });
    addEventListener('load', build);
    build();
    requestAnimationFrame(loop);
    return { build };
  })();
  $$('img').forEach((im) => im.complete || im.addEventListener('load', () => spine.build(), { once: true }));

  // ------------------------------------------------------------------ depth on the product composition
  (() => {
    const art = $('#formart');
    const layers = $$('[data-depth]', art);
    if (reduce) return;
    let ticking = false;
    const apply = () => {
      ticking = false;
      const r = art.getBoundingClientRect();
      const d = r.top + r.height / 2 - innerHeight / 2;
      for (const el of layers) el.style.transform = `translate3d(0, ${(-d * Number(el.dataset.depth)).toFixed(1)}px, 0)`;
    };
    addEventListener('scroll', () => ticking || ((ticking = true), requestAnimationFrame(apply)), { passive: true });
    apply();
  })();

  // ------------------------------------------------------------------ the desktop corner, playing by itself
  (() => {
    const box = $('#desklive');
    const cursor = $('#dlcursor');
    const orb = $('#dlorb');
    const tip = $('#dltip');
    const card = $('#dlcard');
    const panel = $('#dlpanel');
    const toast = $('#dltoast');
    const msg = $('#dlmsg');
    const go = $('#dlgo');
    const hug = $('#dlhug');
    const clock = $('#dlclock');
    let visible = false;
    new IntersectionObserver((es) => (visible = es[0].isIntersecting), { threshold: 0.35 }).observe(box);
    const until = async () => {
      while (!visible || document.hidden) await sleep(400);
    };
    const center = (el) => {
      const b = box.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return [r.left - b.left + r.width / 2, r.top - b.top + r.height / 2];
    };
    const moveTo = async (el, ms = 950) => {
      const [x, y] = center(el);
      cursor.style.left = x - 3 + 'px';
      cursor.style.top = y - 2 + 'px';
      await sleep(ms);
    };
    const click = async () => {
      cursor.classList.add('down');
      await sleep(140);
      cursor.classList.remove('down');
    };
    const bump = () => {
      orb.classList.remove('pulse');
      void orb.offsetWidth;
      orb.classList.add('pulse');
    };
    const burstAt = (el, power = 0.45) => {
      const r = el.getBoundingClientRect();
      fx.burst(r.left + r.width / 2, r.top + r.height / 2, power);
    };
    const lines = ['刚开完会，想你了', '今天降温了，记得穿外套 🧣', '到家了，你呢？'];
    let n = 0;
    const show = (el, on) => el.classList.toggle('show', on);
    const run = async () => {
      if (reduce) {
        show(card, true);
        return;
      }
      for (;;) {
        await until();
        const d = new Date();
        clock.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        await moveTo(orb);
        show(tip, true);
        await sleep(1500);
        show(tip, false);
        await until();
        msg.textContent = lines[n++ % lines.length];
        bump();
        show(card, true);
        burstAt(orb);
        await sleep(1700);
        await moveTo(go, 900);
        await click();
        go.classList.add('press');
        await sleep(220);
        go.classList.remove('press');
        show(card, false);
        bump();
        burstAt(orb, 0.55);
        await sleep(1200);
        await until();
        await moveTo(orb, 800);
        await click();
        show(panel, true);
        await sleep(1700);
        await moveTo(hug, 850);
        await click();
        hug.classList.add('press');
        await sleep(220);
        hug.classList.remove('press');
        show(panel, false);
        bump();
        burstAt(orb, 0.4);
        show(toast, true);
        await sleep(1700);
        show(toast, false);
        await moveTo($('.dk-window'), 1400);
        await sleep(900);
      }
    };
    run();
  })();

  // ------------------------------------------------------------------ download metadata
  const RELEASES = 'https://github.com/Odinbaba/nian/releases';
  function recommend() {
    const ua = navigator.userAgent;
    const appleMobile = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    if (appleMobile) {
      $('#cta').textContent = '查看设备支持';
      return;
    }
    const platform = /Android/i.test(ua) ? ['apk', 'Android'] :
      /Windows/i.test(ua) ? ['exe', 'Windows'] : /Macintosh/i.test(ua) ? ['mac', 'macOS'] :
        /Linux.*(?:aarch64|arm64)/i.test(ua) ? ['linux-arm64', 'Linux'] :
          /Linux.*(?:x86_64|amd64)/i.test(ua) ? ['linux-x64', 'Linux'] : null;
    if (platform?.[0] === 'exe' && !$('#windows-warning').hidden) {
      $('#cta').textContent = '查看 Windows 预览版';
      $('#cta').href = '#platform-windows';
      $('#platform-windows').classList.add('suggest');
      return;
    }
    const link = platform && document.getElementById('dl-' + platform[0]);
    if (!link?.getAttribute('href') || link.hidden) {
      $('#cta').textContent = $('#download-status').classList.contains('failed') ? '去 GitHub 下载' : '查看设备支持';
      return;
    }
    link.closest('.dl-card').classList.add('suggest');
    $('#cta').textContent = '下载 ' + platform[1] + ' 版';
    $('#cta').href = link.href;
  }

  (async () => {
    const list = $('#sha-list');
    const status = $('#download-status');
    const version = $('#download-version');
    try {
      const response = await fetch('download/release.json', { cache: 'no-store' });
      if (!response.ok) throw new Error('Download manifest unavailable');
      const r = await response.json();
      const semver = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
      if (typeof r.version !== 'string' || !semver.test(r.version)) throw new Error('Invalid release version');
      const v = r.version;
      const names = { apk: `Nian-${v}.apk`, exe: `Nian-Setup-${v}.exe`, portable: `Nian-Portable-${v}.exe`,
        mac: `Nian-mac-${v}-universal.dmg`, 'linux-x64': `Nian-linux-${v}-x86_64.AppImage`, 'linux-arm64': `Nian-linux-${v}-arm64.AppImage`,
        'deb-x64': `Nian-linux-${v}-amd64.deb`, 'deb-arm64': `Nian-linux-${v}-arm64.deb` };
      list.textContent = '';
      const valid = (k, f, expected = names) => Object.hasOwn(expected, k) && f && f.name === expected[k] &&
        typeof f.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(f.sha256) && Number.isSafeInteger(f.size) && f.size > 0 && f.size <= 2 ** 31;
      function addFile(k, f, base) {
        const link = document.getElementById('dl-' + k);
        link.href = base + f.name;
        link.hidden = link.closest('.dl-card').hidden = false;
        const size = document.createElement('small');
        size.textContent = (f.size / 1048576).toFixed(f.size > 50 * 1048576 ? 0 : 1) + ' MiB';
        link.append(size);
        if (f.sha256) {
          const li = document.createElement('li');
          const name = document.createElement('b');
          name.textContent = f.name;
          const digest = document.createElement('code');
          digest.textContent = f.sha256;
          const copy = document.createElement('button');
          copy.type = 'button';
          copy.textContent = '复制';
          copy.setAttribute('aria-label', `复制 ${f.name} 的 SHA-256`);
          copy.addEventListener('click', async () => {
            try {
              await navigator.clipboard.writeText(f.sha256);
              $('#copy-status').textContent = `已复制 ${f.name} 的文件指纹。`;
            } catch {
              const selection = getSelection();
              const range = document.createRange();
              range.selectNodeContents(digest);
              selection?.removeAllRanges();
              selection?.addRange(range);
              $('#copy-status').textContent = '浏览器未允许复制，请手动复制选中的文件指纹。';
            }
          });
          li.append(name, copy, digest);
          list.appendChild(li);
        }
      }
      for (const [k, f] of Object.entries(r.files || {})) {
        if (valid(k, f)) addFile(k, f, 'download/');
      }
      if (!list.children.length) throw new Error('Download manifest is empty');
      if ($('#dl-exe').hidden && $('#dl-portable').hidden && r.windowsPreview === true) {
        const channel = 'download/preview/windows/';
        $('#platform-windows').hidden = $('#windows-warning').hidden = false;
        const fallback = $('#windows-preview-link');
        fallback.href = RELEASES;
        fallback.hidden = false;
        try {
          const res = await fetch(channel + 'latest.json', { cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8000) });
          if (!res.ok) throw new Error('Preview unavailable');
          const preview = await res.json();
          const p = preview.version;
          if (preview.channel !== 'windows-preview' || typeof p !== 'string' || !semver.test(p) ||
              p.localeCompare(v, 'en', { numeric: true }) < 0) throw new Error('Invalid preview version');
          const expected = { exe: `Nian-Setup-${p}.exe`, portable: `Nian-Portable-${p}.exe` };
          if (!['exe', 'portable'].every(k => valid(k, preview.files?.[k], expected))) throw new Error('Invalid preview files');
          const base = `${channel}${p}/`;
          for (const k of ['exe', 'portable']) addFile(k, preview.files[k], base);
          $('#windows-preview-version').textContent = `${p} 预览版`;
          $('#preview-sums').href = base + 'SHA256SUMS.txt';
          $('#preview-sums').hidden = false;
          fallback.hidden = true;
        } catch { /* The independent GitHub preview remains available. */ }
      } else if (!$('#dl-exe').hidden || !$('#dl-portable').hidden) {
        const signing = $('#windows-signing');
        signing.textContent = typeof r.windowsPublisher === 'string' && r.windowsPublisher.length > 0
          ? '安装时请核对证书主体：' + r.windowsPublisher : '此清单未核验 Windows 发布者签名。不要绕过系统的安全提示。';
        signing.hidden = false;
      }
      if (version) {
        version.textContent = `稳定版 · ${r.version}`;
        version.hidden = false;
      }
      status.hidden = true;
    } catch {
      list.textContent = '暂时无法读取校验值。下载前请核对 SHA256SUMS.txt。';
      status.textContent = '本站的下载列表暂时没取到。';
      const mirror = document.createElement('a');
      mirror.href = RELEASES;
      mirror.rel = 'noopener';
      mirror.textContent = '去 GitHub Releases 下载';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'retry';
      retry.textContent = '再试一次';
      retry.addEventListener('click', () => location.reload());
      status.append(document.createElement('br'), mirror, retry);
      status.classList.add('failed');
      $('#cta').href = RELEASES;
    }
    recommend();
  })();
  $('#verify-link').addEventListener('click', () => ($('#verify').open = true));

  // ------------------------------------------------------------------ nav + reveals
  const nav = $('.nav');
  const onScroll = () => nav.classList.toggle('scrolled', scrollY > 10);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  const io = new IntersectionObserver(
    (es) =>
      es.forEach((e) => {
        if (!e.isIntersecting) return;
        e.target.classList.add('in');
        io.unobserve(e.target);
      }),
    { threshold: 0.18 },
  );
  $$('.spine-host h2, .spine-host .eyebrow, .form-copy p, .timeline li, .f-copy p, .shot, .desk-copy p, .gestures, .desk-live, .play article, .trio, .dl-card, .steps li, .faq details, .quiet .sub, .oss-card').forEach((el, i) => {
    el.classList.add('reveal');
    el.style.transitionDelay = (i % 5) * 70 + 'ms';
    io.observe(el);
  });
  $$('.timeline, footer').forEach((el) => io.observe(el));
})();
