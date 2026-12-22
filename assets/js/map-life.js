/* Map life: whisper-subtle traffic dots on real road paths + river flow.
   All screens including phone, off for reduced motion.
   Undo: revert the commit that added this file. */
(function () {
  'use strict';
  var backdrop = document.querySelector('.map-backdrop');
  if (!backdrop) return;
  var svg = backdrop.querySelector('svg');
  if (!svg) return;

  var desktop = window.matchMedia('(min-width: 0px)'); // all screens, phone included
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  var canvas = document.createElement('canvas');
  canvas.className = 'map-life';
  canvas.setAttribute('aria-hidden', 'true');
  backdrop.appendChild(canvas);
  var ctx = canvas.getContext('2d');

  var VB_W = 9645, VB_H = 11654, TX = 108.1, TY = 521.1;
  var W = 0, H = 0, scale = 1, ox = 0, oy = 0, dpr = 1;

  var visibleRoads = [];
  function computeVisible() {
    visibleRoads = roads.filter(function (road) {
      for (var t = 0; t <= 1.0001; t += 0.1) {
        var pt = toScreen(road.el.getPointAtLength(road.len * t));
        if (pt.x > -60 && pt.x < W + 60 && pt.y > -60 && pt.y < H + 60) return true;
      }
      return false;
    });
    if (!visibleRoads.length) visibleRoads = roads;
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    scale = Math.max(W / VB_W, H / VB_H); // preserveAspectRatio slice
    ox = (W - VB_W * scale) / 2;
    oy = (H - VB_H * scale) / 2;
    if (roads.length) computeVisible();
    buildContours();
  }

  function toScreen(pt) {
    return { x: ox + (pt.x + TX) * scale, y: oy + (pt.y + TY) * scale };
  }

  // Collect long road paths (arterials + interstates) and the river path.
  var roads = [];
  svg.querySelectorAll('.br-arterial path, .br-interstate path').forEach(function (p) {
    var len = p.getTotalLength();
    if (len > 650) roads.push({ el: p, len: len });
  });
  var riverEl = svg.querySelector('.br-river path');
  var riverLen = riverEl ? riverEl.getTotalLength() : 0;
  if (!roads.length) return;

  function rand(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  // Traffic dots: travel a road, sometimes wait, fade at the ends.
  var dots = [];
  function spawnDot(anywhere) {
    var road = pick(visibleRoads.length ? visibleRoads : roads);
    return {
      road: road,
      d: anywhere ? rand(0, road.len) : (Math.random() < 0.5 ? 0 : road.len),
      dir: Math.random() < 0.5 ? 1 : -1,
      speed: rand(60, 150),          // SVG units/sec, slow and calm
      vel: 0,                         // current velocity, eases in/out
      wait: 0,                        // seconds remaining stopped
      nextWait: rand(4, 14),          // countdown to a possible stop
      r: rand(1.1, 1.9),              // screen px core radius
      warm: Math.random() < 0.22,     // a few warm-white headlights
      x: -99, y: -99, alpha: 0
    };
  }
  for (var i = 0; i < 24; i++) dots.push(spawnDot(true));

  // River flow particles: soft motes drifting downstream.
  var motes = [];
  for (var j = 0; j < 44; j++) {
    motes.push({
      d: rand(0, riverLen),
      speed: rand(45, 95),
      r: rand(7, 16),                 // screen px, very soft
      off: rand(-26, 26),             // lateral offset in SVG units
      a: rand(0.03, 0.075)
    });
  }

  function makeSprite(rgb) {
    var c = document.createElement('canvas');
    c.width = c.height = 64;
    var g = c.getContext('2d');
    var grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(' + rgb + ',1)');
    grad.addColorStop(0.25, 'rgba(' + rgb + ',0.55)');
    grad.addColorStop(1, 'rgba(' + rgb + ',0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return c;
  }
  var sprites = {
    emeraldLight: makeSprite('5,150,105'),
    emeraldDark: makeSprite('52,211,153'),
    warm: makeSprite('245,197,120'),
    riverLight: makeSprite('124,151,173'),
    riverDark: makeSprite('110,135,160')
  };


  // Contour breathing: topographic loops in the lower-right whitespace.
  var contourRings = [];
  function buildContours() {
    contourRings = [];
    var hills = [
      { cx: W * 0.80, cy: H * 0.74, maxR: Math.min(W, H) * 0.34, seed: 1.7 },
      { cx: W * 0.63, cy: H * 0.88, maxR: Math.min(W, H) * 0.20, seed: 4.3 }
    ];
    hills.forEach(function (hill) {
      for (var r = 26; r < hill.maxR; r += 27) {
        var pts = [];
        var steps = 90;
        for (var i = 0; i <= steps; i++) {
          var a = (i / steps) * Math.PI * 2;
          var wobble = 1
            + 0.16 * Math.sin(a * 3 + hill.seed + r * 0.012)
            + 0.09 * Math.sin(a * 5 - hill.seed * 2 + r * 0.02)
            + 0.05 * Math.sin(a * 8 + hill.seed);
          pts.push({
            x: hill.cx + Math.cos(a) * r * 1.25 * wobble,
            y: hill.cy + Math.sin(a) * r * 0.82 * wobble
          });
        }
        contourRings.push(pts);
      }
    });
  }

  function drawContours(now, dark) {
    if (!contourRings.length) return;
    var breath = 0.5 + 0.5 * Math.sin(now / 1000 * (Math.PI * 2 / 7)); // 7s cycle
    var base = dark ? 0.04 + breath * 0.07 : 0.03 + breath * 0.055;
    ctx.lineWidth = 1;
    for (var i = 0; i < contourRings.length; i++) {
      var pts = contourRings[i];
      // Inner rings breathe a touch stronger, like elevation emphasis.
      var a = base * (1 - (i % 9) * 0.045);
      ctx.strokeStyle = dark
        ? 'rgba(157,179,166,' + a.toFixed(3) + ')'
        : 'rgba(100,116,139,' + a.toFixed(3) + ')';
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (var j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
      ctx.closePath();
      ctx.stroke();
    }
  }

  function theme() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  var running = false, raf = 0, last = 0, frame = 0;

  function step(now) {
    if (!running) return;
    raf = requestAnimationFrame(step);
    frame++;
    if (frame % 2) return; // ~30fps is plenty for this
    var dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (dt <= 0) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    var dark = theme() === 'dark';
    drawContours(now, dark);

    // River first, underneath everything.
    if (riverEl) {
      var riverSprite = dark ? sprites.riverDark : sprites.riverLight;
      for (var m = 0; m < motes.length; m++) {
        var mote = motes[m];
        mote.d += mote.speed * dt;
        if (mote.d > riverLen) { mote.d = 0; mote.off = rand(-26, 26); }
        var rp = riverEl.getPointAtLength(mote.d);
        var rs = toScreen({ x: rp.x + mote.off, y: rp.y });
        if (rs.x < -40 || rs.y < -40 || rs.x > W + 40 || rs.y > H + 40) continue;
        ctx.globalAlpha = mote.a;
        ctx.drawImage(riverSprite, rs.x - mote.r, rs.y - mote.r, mote.r * 2, mote.r * 2);
      }
    }

    // Update traffic.
    for (var k = 0; k < dots.length; k++) {
      var dot = dots[k];
      // Ease velocity toward target: brake gently before a stop, pull away gently after.
      var target = dot.wait > 0 ? 0 : dot.speed;
      if (dot.wait > 0) dot.wait -= dt;
      dot.vel += (target - dot.vel) * Math.min(1, dt * 2.2);
      if (Math.abs(target - dot.vel) < 1) dot.vel = target;
      dot.d += dot.dir * dot.vel * dt;
      if (dot.wait <= 0) {
        dot.nextWait -= dt;
        if (dot.nextWait <= 0) {
          if (Math.random() < 0.55) dot.wait = rand(1.6, 4.0); // waiting its turn
          dot.nextWait = rand(5, 15);
        }
      }
      if (dot.d < 0 || dot.d > dot.road.len) {
        dots[k] = spawnDot(false);
        continue;
      }
      var p = dot.road.el.getPointAtLength(dot.d);
      var s = toScreen(p);
      dot.x = s.x; dot.y = s.y;
      var edge = Math.min(dot.d, dot.road.len - dot.d) / 220;
      dot.alpha = Math.max(0, Math.min(1, edge));
    }

    // Faint connections between nearby dots, like a living network.
    ctx.lineWidth = 1;
    for (var a = 0; a < dots.length; a++) {
      for (var b = a + 1; b < dots.length; b++) {
        var dx = dots[a].x - dots[b].x, dy = dots[a].y - dots[b].y;
        var dist2 = dx * dx + dy * dy;
        if (dist2 > 110 * 110) continue;
        var fade = (1 - Math.sqrt(dist2) / 110) * Math.min(dots[a].alpha, dots[b].alpha);
        if (fade <= 0.01) continue;
        ctx.strokeStyle = dark
          ? 'rgba(52,211,153,' + (fade * 0.10).toFixed(3) + ')'
          : 'rgba(5,150,105,' + (fade * 0.08).toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(dots[a].x, dots[a].y);
        ctx.lineTo(dots[b].x, dots[b].y);
        ctx.stroke();
      }
    }

    // Dots on top: soft glow + tiny bright core.
    for (var n = 0; n < dots.length; n++) {
      var d2 = dots[n];
      if (d2.alpha <= 0.01 || d2.x < -20 || d2.y < -20 || d2.x > W + 20 || d2.y > H + 20) continue;
      var sprite = d2.warm ? sprites.warm : (dark ? sprites.emeraldDark : sprites.emeraldLight);
      // Light trail: three fading ghosts along the road behind the dot.
      for (var tr = 1; tr <= 3; tr++) {
        var td = d2.d - d2.dir * tr * 26;
        if (td < 0 || td > d2.road.len) continue;
        var tp = toScreen(d2.road.el.getPointAtLength(td));
        var trGlow = d2.r * (5 - tr * 0.9);
        ctx.globalAlpha = d2.alpha * (dark ? 0.16 : 0.12) / tr;
        ctx.drawImage(sprite, tp.x - trGlow, tp.y - trGlow, trGlow * 2, trGlow * 2);
      }
      var glow = d2.r * 5;
      ctx.globalAlpha = d2.alpha * (dark ? 0.5 : 0.38);
      ctx.drawImage(sprite, d2.x - glow, d2.y - glow, glow * 2, glow * 2);
      ctx.globalAlpha = d2.alpha * (dark ? 0.85 : 0.7);
      ctx.fillStyle = d2.warm ? '#F5C578' : (dark ? '#A7F3D0' : '#047857');
      ctx.beginPath();
      ctx.arc(d2.x, d2.y, d2.r * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function start() {
    if (running || !desktop.matches || reduced.matches || document.hidden) return;
    resize();
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(step);
  }
  function stop() {
    running = false;
    cancelAnimationFrame(raf);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  function sync() {
    if (desktop.matches && !reduced.matches && !document.hidden) start();
    else stop();
  }

  window.addEventListener('resize', function () { if (running) resize(); });
  document.addEventListener('visibilitychange', sync);
  if (desktop.addEventListener) desktop.addEventListener('change', sync);
  if (reduced.addEventListener) reduced.addEventListener('change', sync);
  sync();
})();
