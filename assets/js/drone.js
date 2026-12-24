/* Drone companion (homepage, PC only). Self-contained: this file and drone.css.
   1. The page opens: the drone takes off from the H pad beside the name, comes up
      close, then sinks to its normal size.
   2. It trails the mouse for as long as the page is open. When the mouse rests, it
      waits in the closest empty spot, so it never covers text. It takes one survey
      photo of the "plots surveyed" number and of each project card the mouse rests on.
   3. "Land drone" sends it home, "Fly drone" brings it back.
   The close-up plays once per browser session; after that it only takes off.

   Flight model: like a real quadcopter it can only accelerate by tilting. The
   controller asks for a speed, the speed needs a tilt, the tilt takes time to build
   up, and wind keeps pushing. Leaning into a start, flaring to brake, drifting and
   correcting while it hovers all come out of that, nothing is scripted. */
(function () {
  "use strict";
  var hero = document.querySelector(".hero"), root = document.documentElement;
  if (!hero || !document.createElement("canvas").getContext) return;
  var pc = window.matchMedia("(min-width: 1024px) and (pointer: fine)"), calmer = window.matchMedia("(prefers-reduced-motion: reduce)");
  function on() { return pc.matches && !calmer.matches; }
  var SMALL = 240, LARGE = 660, REST = 420, ROOM = 54;   /* canvas sizes in px, ms without movement that counts as reading, space the drone needs */
  var SPIN = 1.2, CLIMB = 2, STAY = 2.3;               /* opening, in seconds */
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  function make(tag, name, parent) { var e = document.createElement(tag); e.className = name; e.setAttribute("aria-hidden", "true"); parent.appendChild(e); return e; }
  var base = make("canvas", "drone-pad", hero), shot = make("div", "drone-shot", document.body), cv = make("canvas", "drone-fly", document.body), land = make("button", "drone-land", document.body);
  var view = cv.getContext("2d"), b = base.getContext("2d"), size = 0;
  shot.innerHTML = "<i></i><i></i><i></i><i></i>"; shot.hidden = cv.hidden = land.hidden = true;
  land.type = "button"; land.textContent = "Land drone"; land.removeAttribute("aria-hidden");
  base.width = base.height = 130 * dpr;

  var mode = "wait", raf = 0, last = 0, t0 = 0, scroll = window.scrollY, moved = 0;
  var x = 0, y = 0, vx = 0, vy = 0, side = 1, flash = 0, photo = null, card = null, done = [], close = 6, away = false;
  var mouse = { x: innerWidth * 0.5, y: innerHeight * 0.5, moved: 0, ax: 0, ay: 0 };
  var spot = null, spotAt = 0, spotScroll = -1;
  var g = view;                                          /* canvas being painted right now */
  var SIZE = 1.8, CLOSE = 8.8;                           /* drone size: normal, and the largest close-up */
  /* What the drone looks like: nose direction, lift 0 ground / 1 air, high 1 = close-up, alt = extra height in fast flight,
     tx ty = tilt across the screen, gim = camera angle, rev and spin = speed and position of each propeller */
  function parked() { return { heading: -1.6, lift: 0, high: 0, alt: 0, tx: 0, ty: 0, gim: 0, rev: [0, 0, 0, 0], spin: [0.5, 2.5, 0.9, 2.2], vx: 0, vy: 0 }; }
  var s = parked(), wx = 0, wy = 0, yawV = 0, highV = 0, altV = 0, air = 0;      /* rates of change, and time in the air */


  /* ---- Colors for the dark and the light theme ---- */
  var DARK = { hi: "#F4F6F6", body: "#CDD3D4", mid: "#A3ABAD", low: "#737C7F", seam: "#7F898C", metal: "#5A6366", blade: "214,222,221", tip: "245,170,66", shade: 0.5, pad: "#13231B", ring: "52,211,153", mark: "#E9F1EC" };
  var LIGHT = { hi: "#A2A9AF", body: "#747C83", mid: "#565D64", low: "#383E44", seam: "#3C4248", metal: "#23272B", blade: "38,43,48", tip: "217,119,6", shade: 0.2, pad: "#FFFFFF", ring: "5,150,105", mark: "#0F172A" };
  function colors() { return root.getAttribute("data-theme") === "light" ? LIGHT : DARK; }

  /* Landing pad: ring, H and four edge lights that pulse until the drone has left */
  function paintPad(g, lift, lights, now) {
    var c = colors(), R = 41, busy = lights, i;
    var beat = busy ? 0.5 + 0.5 * Math.sin(now * 0.009) : 0.35;
    g.save();
    if (busy) { g.strokeStyle = "rgba(" + c.ring + "," + (0.3 * (1 - (now % 1300) / 1300)).toFixed(3) + ")"; g.lineWidth = 1.5; g.beginPath(); g.arc(0, 0, R + 9 * (now % 1300) / 1300, 0, 7); g.stroke(); }
    g.fillStyle = c.pad; g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
    g.strokeStyle = "rgba(" + c.ring + ",0.95)"; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, R - 1, 0, 7); g.stroke();
    g.strokeStyle = "rgba(" + c.ring + ",0.4)"; g.lineWidth = 1; g.setLineDash([5, 5]); g.beginPath(); g.arc(0, 0, R - 7, 0, 7); g.stroke(); g.setLineDash([]);
    g.globalAlpha = 0.35 + 0.65 * lift;   /* the H sits in the shade while the drone is parked on it */
    g.strokeStyle = c.mark; g.lineWidth = 6; g.lineCap = "butt";
    g.beginPath(); g.moveTo(-11, -17); g.lineTo(-11, 17); g.moveTo(11, -17); g.lineTo(11, 17); g.moveTo(-11, 0); g.lineTo(11, 0); g.stroke(); g.globalAlpha = 1;
    for (i = 0; i < 4; i++) {
      var a = Math.PI / 4 + i * Math.PI / 2, lx = Math.cos(a) * (R - 1), ly = Math.sin(a) * (R - 1);
      g.fillStyle = "rgba(245,163,59," + (0.3 * beat).toFixed(3) + ")"; g.beginPath(); g.arc(lx, ly, 6, 0, 7); g.fill();
      g.fillStyle = "rgba(245,163,59," + (0.45 + 0.55 * beat).toFixed(3) + ")"; g.beginPath(); g.arc(lx, ly, 2.3, 0, 7); g.fill();
    }
    g.restore();
  }

  /* ---- The drone: a foldable camera drone seen from above, nose pointing right ---- */
  var px4 = 2.7 * dpr, pxBig = CLOSE * dpr;                                       /* sprite pixels per drone unit: normal and close-up */
  var ROT = [[10.5, -15], [10.5, 15], [-12.5, 13.2], [-12.5, -13.2]];   /* motors: front pair, back pair */
  var HINGE = [[7.2, -4.4], [7.2, 4.4], [-5.2, 4.2], [-5.2, -4.2]];
  var R = 11.4;                                                  /* propeller radius */

  function sheet(paint, px) {
    var q = document.createElement("canvas"); q.width = q.height = Math.ceil(64 * px);
    var t = q.getContext("2d"); t.px = px; t.scale(px, px); t.translate(32, 32); paint(t); return q;
  }
  function rbox(t, x, y, w, h, r) {
    t.beginPath(); t.moveTo(x + r, y); t.arcTo(x + w, y, x + w, y + h, r); t.arcTo(x + w, y + h, x, y + h, r); t.arcTo(x, y + h, x, y, r); t.arcTo(x, y, x + w, y, r); t.closePath();
  }
  function shell(t) {
    t.beginPath(); t.moveTo(12.6, 0);
    t.bezierCurveTo(12.6, 2.6, 11.8, 3.6, 10, 4); t.bezierCurveTo(7.5, 4.9, 4.5, 5.2, 1, 5.1);
    t.bezierCurveTo(-4, 5, -8, 4.7, -11, 4.1); t.bezierCurveTo(-13.2, 3.6, -13.8, 2.2, -13.8, 0);
    t.bezierCurveTo(-13.8, -2.2, -13.2, -3.6, -11, -4.1); t.bezierCurveTo(-8, -4.7, -4, -5, 1, -5.1);
    t.bezierCurveTo(4.5, -5.2, 7.5, -4.9, 10, -4); t.bezierCurveTo(11.8, -3.6, 12.6, -2.6, 12.6, 0); t.closePath();
  }
  function arm(t, n, wide, slim) {
    var m = ROT[n], h = HINGE[n], a = Math.atan2(m[1] - h[1], m[0] - h[0]), nx = -Math.sin(a), ny = Math.cos(a);
    t.beginPath(); t.moveTo(h[0] + nx * wide, h[1] + ny * wide); t.lineTo(m[0] + nx * slim, m[1] + ny * slim);
    t.lineTo(m[0] - nx * slim, m[1] - ny * slim); t.lineTo(h[0] - nx * wide, h[1] - ny * wide); t.closePath();
    return [h[0] + nx * wide, h[1] + ny * wide, h[0] - nx * wide, h[1] - ny * wide];
  }

  /* Paints every part of the drone. Light falls from the upper left when the nose points up. */
  function paintBody(c, t, part) {              /* part 0: arms and motors, 1: camera, 2: shell */
    var i, n, f, q;
    function dot(x, y, rad, fill) { t.fillStyle = fill; t.beginPath(); t.arc(x, y, rad, 0, 7); t.fill(); }
    function ring(x, y, rad, w, col) { t.strokeStyle = col; t.lineWidth = w; t.beginPath(); t.arc(x, y, rad, 0, 7); t.stroke(); }
    function line(pts, w, col) { t.strokeStyle = col; t.lineWidth = w; t.beginPath(); t.moveTo(pts[0], pts[1]); for (var z = 2; z < pts.length; z += 2) t.lineTo(pts[z], pts[z + 1]); t.stroke(); }
    function seam(path) {   /* a panel gap: dark line with a thin lit edge */
      t.save(); t.translate(-0.09, 0.09); path(); t.strokeStyle = "rgba(255,255,255,0.35)"; t.lineWidth = 0.14; t.stroke(); t.restore();
      path(); t.strokeStyle = c.seam; t.lineWidth = 0.2; t.stroke();
    }
    function screw(x, y) { dot(x, y, 0.34, c.low); dot(x - 0.05, y - 0.05, 0.24, c.mid); line([x - 0.15, y - 0.1, x + 0.15, y + 0.1], 0.09, c.metal); }
    t.lineCap = "round"; t.lineJoin = "round";

    /* ---- arms and motors ---- */
    if (part === 0) for (n = 0; n < 4; n++) {
      var m = ROT[n], h = HINGE[n], dx = m[0] - h[0], dy = m[1] - h[1], L = Math.hypot(dx, dy);
      var ex = n < 2 ? 0.5 : -0.5, ey = m[1] > 0 ? 0.9 : -0.9;                       /* landing foot peeking out under the motor */
      t.fillStyle = c.metal; t.beginPath(); t.ellipse(m[0] + ex * 2.2, m[1] + ey * 1.9, 1.25, 1.25, 0, 0, 7); t.fill();
      var e = arm(t, n, 1.8, 1.3); f = t.createLinearGradient(e[0], e[1], e[2], e[3]);
      f.addColorStop(0, c.low); f.addColorStop(0.16, c.mid); f.addColorStop(0.36, c.body); f.addColorStop(0.5, c.hi); f.addColorStop(0.64, c.body); f.addColorStop(0.86, c.mid); f.addColorStop(1, c.low);
      t.fillStyle = f; t.fill(); t.strokeStyle = c.low; t.lineWidth = 0.16; t.stroke();
      t.save(); t.translate(h[0], h[1]); t.rotate(Math.atan2(dy, dx));
      line([2.2, -0.72, L * 0.52, -0.6], 0.13, "rgba(255,255,255,0.45)");                     /* lit rib */
      line([2.2, 0.72, L * 0.52, 0.6], 0.16, c.seam);                                         /* cable groove */
      seam(function () { t.beginPath(); t.moveTo(L * 0.55, -1.5); t.lineTo(L * 0.55, 1.5); });
      seam(function () { t.beginPath(); t.moveTo(L - 2.7, -1.3); t.lineTo(L - 2.7, 1.3); });
      t.fillStyle = "#14181A"; rbox(t, L * 0.585, -0.72, L * 0.165, 1.44, 0.6); t.fill();       /* light housing */
      t.strokeStyle = "rgba(255,255,255,0.3)"; t.lineWidth = 0.1; t.stroke();
      t.restore();
      /* motor: base, copper windings behind the vents, bell, cap */
      t.save(); t.shadowColor = "rgba(0,0,0,0.5)"; t.shadowBlur = 0.8 * t.px; dot(m[0], m[1], 2.75, c.metal); t.restore();
      ring(m[0], m[1], 2.62, 0.2, c.mid);
      dot(m[0], m[1], 2.35, "#101315");
      for (i = 0; i < 12; i++) { q = i * Math.PI / 6; line([m[0] + Math.cos(q) * 1.55, m[1] + Math.sin(q) * 1.55, m[0] + Math.cos(q) * 2.15, m[1] + Math.sin(q) * 2.15], 0.42, i % 2 ? "#C07A3E" : "#96592B"); }
      f = t.createRadialGradient(m[0] + 0.5, m[1] - 0.6, 0.1, m[0], m[1], 1.75); f.addColorStop(0, c.hi); f.addColorStop(0.55, c.mid); f.addColorStop(1, c.metal);
      dot(m[0], m[1], 1.7, f); ring(m[0], m[1], 2.35, 0.14, "rgba(255,255,255,0.28)");
    }

    /* ---- gimbal and camera in front of the nose ---- */
    if (part === 0) {
    t.save(); t.shadowColor = "rgba(0,0,0,0.55)"; t.shadowBlur = 0.9 * t.px;
    t.fillStyle = c.metal; rbox(t, 10.6, -3.1, 3.4, 6.2, 1); t.fill(); t.restore();
    [-2.2, 2.2].forEach(function (y) { dot(12.9, y, 0.5, "#0E1113"); dot(12.8, y - 0.1, 0.2, "#5B6468"); });      /* rubber dampers */
    }
    if (part === 1) {
    f = t.createLinearGradient(0, -2.7, 0, 2.7); f.addColorStop(0, "#3A4145"); f.addColorStop(0.3, "#23282B"); f.addColorStop(1, "#0C0F10");
    t.fillStyle = f; rbox(t, 13.1, -2.7, 1.1, 5.4, 0.4); t.fill();                                         /* yoke */
    rbox(t, 13.7, -2.35, 3, 4.7, 0.8); t.fill(); t.strokeStyle = "#596267"; t.lineWidth = 0.13; t.stroke();       /* camera block */
    line([14.3, -1.75, 14.3, 1.75], 0.12, "#4A5256"); line([14.0, -2.05, 16.3, -2.05], 0.12, "rgba(255,255,255,0.35)");
    dot(15.2, 1.45, 0.2, "#E5483C");
    f = t.createLinearGradient(0, -1.7, 0, 1.7); f.addColorStop(0, "#1A1E20"); f.addColorStop(0.35, "#5D666A"); f.addColorStop(0.6, "#2A3033"); f.addColorStop(1, "#0B0D0E");
    t.fillStyle = f; rbox(t, 16.5, -1.7, 1.5, 3.4, 0.35); t.fill();                                        /* lens barrel */
    for (i = 0; i < 3; i++) line([16.85 + i * 0.32, -1.6, 16.85 + i * 0.32, 1.6], 0.09, "#0A0C0D");
    f = t.createLinearGradient(0, -1.4, 0, 1.4); f.addColorStop(0, "#C9F0FF"); f.addColorStop(0.28, "#5DB7EC"); f.addColorStop(0.6, "#245F9E"); f.addColorStop(1, "#3B2A6B");
    t.fillStyle = f; t.beginPath(); t.moveTo(18, -1.4); t.quadraticCurveTo(18.75, 0, 18, 1.4); t.closePath(); t.fill();
    }
    if (part !== 2) return;

    /* ---- shell ---- */
    t.save(); t.shadowColor = "rgba(0,0,0,0.6)"; t.shadowBlur = 1.3 * t.px; shell(t); t.fillStyle = c.mid; t.fill(); t.restore();
    shell(t); f = t.createLinearGradient(0, -5.2, 0, 5.2);
    f.addColorStop(0, c.mid); f.addColorStop(0.08, c.body); f.addColorStop(0.24, c.hi); f.addColorStop(0.42, c.hi); f.addColorStop(0.62, c.body); f.addColorStop(0.85, c.mid); f.addColorStop(1, c.low);
    t.fillStyle = f; t.fill(); t.strokeStyle = c.low; t.lineWidth = 0.18; t.stroke();
    t.save(); shell(t); t.clip();
    f = t.createLinearGradient(13, 0, -14, 0); f.addColorStop(0, "rgba(0,0,0,0.32)"); f.addColorStop(0.17, "rgba(0,0,0,0.02)"); f.addColorStop(0.8, "rgba(0,0,0,0.03)"); f.addColorStop(1, "rgba(0,0,0,0.34)");
    t.fillStyle = f; t.fillRect(-15, -6, 30, 12);
    for (i = 0; i < 2600; i++) {                                                             /* fine matte grain */
      q = Math.sin(i * 12.9898) * 43758.5453; q -= Math.floor(q); var w = Math.sin(i * 78.233) * 12543.123; w -= Math.floor(w);
      t.fillStyle = i % 2 ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.08)"; t.fillRect(-14 + q * 27, -5.4 + w * 10.8, 0.11, 0.11);
    }
    /* side air intakes */
    [-1, 1].forEach(function (d) { for (i = 0; i < 6; i++) line([-0.6 + i * 0.75, d * 4.95, 0 + i * 0.75, d * 4.05], 0.26, "rgba(12,15,17,0.75)"); });
    t.restore();

    /* folding hinges */
    HINGE.forEach(function (h) {
      var y = h[1] * 0.93; t.save(); t.shadowColor = "rgba(0,0,0,0.45)"; t.shadowBlur = 0.5 * t.px; dot(h[0], y, 1.45, c.mid); t.restore();
      f = t.createRadialGradient(h[0] + 0.4, y - 0.5, 0.1, h[0], y, 1.4); f.addColorStop(0, c.hi); f.addColorStop(1, c.mid); dot(h[0], y, 1.3, f);
      ring(h[0], y, 1.42, 0.13, c.low); ring(h[0], y, 0.82, 0.12, c.seam); dot(h[0], y, 0.42, c.low);
      line([h[0] - 0.22, y, h[0] + 0.22, y], 0.12, c.hi); line([h[0], y - 0.22, h[0], y + 0.22], 0.12, c.hi);
    });

    /* top plate, screws, cooling vents */
    seam(function () { t.beginPath(); t.moveTo(-1.4, -3.5); t.bezierCurveTo(3, -3.6, 6, -3.2, 8.4, -2.3); t.quadraticCurveTo(9.4, 0, 8.4, 2.3); t.bezierCurveTo(6, 3.2, 3, 3.6, -1.4, 3.5); t.closePath(); });
    screw(-0.6, -2.8); screw(-0.6, 2.8); screw(7.5, -1.9); screw(7.5, 1.9);
    for (i = 0; i < 6; i++) { line([1.1 + i * 0.8, -1.35, 1.7 + i * 0.8, 1.35], 0.34, "rgba(10,13,15,0.85)"); line([1.32 + i * 0.8, -1.3, 1.92 + i * 0.8, 1.3], 0.08, "rgba(255,255,255,0.4)"); }

    /* nose: dark visor with two obstacle sensors, two more sensors on top */
    t.fillStyle = "#0F1315"; t.beginPath(); t.moveTo(10.3, -3.5); t.quadraticCurveTo(12.5, -2.9, 12.35, 0); t.quadraticCurveTo(12.5, 2.9, 10.3, 3.5); t.quadraticCurveTo(11.1, 0, 10.3, -3.5); t.closePath(); t.fill();
    t.strokeStyle = "rgba(255,255,255,0.22)"; t.lineWidth = 0.1; t.stroke();
    [[11.2, -2.25, 0.62], [11.2, 2.25, 0.62], [9.2, -0.75, 0.36], [9.2, 0.75, 0.36], [-0.2, -1, 0.3], [-0.2, 1, 0.3]].forEach(function (o) {
      dot(o[0], o[1], o[2], "#05080A"); ring(o[0], o[1], o[2], 0.12, "#6D777C");
      f = t.createRadialGradient(o[0] + o[2] * 0.3, o[1] - o[2] * 0.35, 0, o[0], o[1], o[2] * 0.75); f.addColorStop(0, "#9ADCF7"); f.addColorStop(0.4, "#28618F"); f.addColorStop(1, "#0A1420"); dot(o[0], o[1], o[2] * 0.68, f);
    });

    /* battery: raised block, latch grips, power button with ring, charge lights */
    t.save(); t.shadowColor = "rgba(0,0,0,0.4)"; t.shadowBlur = 0.6 * t.px; rbox(t, -13, -3, 10.9, 6, 1.1); t.fillStyle = c.body; t.fill(); t.restore();
    f = t.createLinearGradient(0, -3, 0, 3); f.addColorStop(0, c.body); f.addColorStop(0.3, c.hi); f.addColorStop(0.65, c.body); f.addColorStop(1, c.mid); t.fillStyle = f; rbox(t, -13, -3, 10.9, 6, 1.1); t.fill();
    t.strokeStyle = c.seam; t.lineWidth = 0.2; t.stroke(); line([-12.2, -2.8, -3, -2.8], 0.1, "rgba(255,255,255,0.6)");
    for (i = 0; i < 6; i++) { line([-12.3 + i * 0.52, -1.9, -12.3 + i * 0.52, 1.9], 0.22, c.low); line([-12.14 + i * 0.52, -1.9, -12.14 + i * 0.52, 1.9], 0.08, "rgba(255,255,255,0.4)"); }
    dot(-7, 0, 1.3, c.low); f = t.createRadialGradient(-6.6, -0.5, 0.1, -7, 0, 1.1); f.addColorStop(0, "#59636A"); f.addColorStop(1, "#1B2023"); dot(-7, 0, 1.08, f);
    ring(-7, 0, 0.5, 0.12, "#DDE5E6"); line([-6.75, 0, -6.35, 0], 0.13, "#DDE5E6");
    for (i = 0; i < 4; i++) { dot(-4, -1.35 + i * 0.9, 0.5, "rgba(60,240,150,0.25)"); dot(-4, -1.35 + i * 0.9, 0.26, "#4AF0A0"); dot(-3.95, -1.42 + i * 0.9, 0.09, "#E8FFF3"); }
    dot(-13.35, 0, 0.32, "#F4F7F7");                                                          /* tail strobe lens */

    /* long soft reflection along the lit side */
    t.save(); shell(t); t.clip(); f = t.createLinearGradient(-12, 0, 12, 0); f.addColorStop(0, "rgba(255,255,255,0)"); f.addColorStop(0.45, "rgba(255,255,255,0.5)"); f.addColorStop(0.75, "rgba(255,255,255,0.28)"); f.addColorStop(1, "rgba(255,255,255,0)");
    t.strokeStyle = f; t.lineWidth = 0.45; t.beginPath(); t.moveTo(-12, -3.75); t.quadraticCurveTo(0, -4.65, 11, -3.05); t.stroke(); t.restore();
  }

  /* Soft shadow with the real outline of the drone */
  function paintShadow(t, soft) {
    var far = 80 * t.px;
    t.shadowColor = "#000"; t.shadowBlur = (soft ? 6.5 : 1.8) * t.px; t.shadowOffsetX = far; t.translate(-80, 0); t.fillStyle = "#000";
    shell(t); t.fill(); for (var n = 0; n < 4; n++) { arm(t, n, 1.7, 1.2); t.fill(); t.beginPath(); t.arc(ROT[n][0], ROT[n][1], 2.6, 0, 7); t.fill(); }
    rbox(t, 11, -2.3, 6, 4.6, 1); t.fill();
    t.globalAlpha = 0.22; ROT.forEach(function (m) { t.beginPath(); t.arc(m[0], m[1], R, 0, 7); t.fill(); });
  }

  /* One blade: folding joint at the root, wide shoulder, swept tip */
  function blade(c, alpha, close) {
    g.fillStyle = "rgba(" + c.blade + "," + alpha.toFixed(3) + ")";
    g.beginPath(); g.moveTo(0.4, -0.45); g.bezierCurveTo(2, -0.9, 3, -1.75, 4.6, -1.6); g.bezierCurveTo(7.4, -1.35, 9.8, -0.75, R, 0.25);
    g.bezierCurveTo(9.6, 0.55, 5, 0.75, 0.4, 0.5); g.closePath(); g.fill();
    if (close > 0) {
      g.fillStyle = "rgba(0,0,0," + (0.22 * alpha * close).toFixed(3) + ")";           /* trailing edge in shade */
      g.beginPath(); g.moveTo(1.2, 0.05); g.bezierCurveTo(4, -0.35, 8, -0.2, R, 0.25); g.bezierCurveTo(9.6, 0.55, 5, 0.75, 1.2, 0.5); g.closePath(); g.fill();
      g.strokeStyle = "rgba(255,255,255," + (0.4 * alpha * close).toFixed(3) + ")"; g.lineWidth = 0.12;
      g.beginPath(); g.moveTo(2.2, -0.95); g.bezierCurveTo(3.2, -1.6, 4, -1.55, 4.8, -1.48); g.bezierCurveTo(7.2, -1.25, 9, -0.8, 10.2, -0.35); g.stroke();
    }
    g.fillStyle = "rgba(" + c.tip + "," + alpha.toFixed(3) + ")";
    g.beginPath(); g.moveTo(9.7, -0.62); g.quadraticCurveTo(10.8, -0.3, R, 0.25); g.quadraticCurveTo(10.6, 0.45, 9.7, 0.5); g.closePath(); g.fill();
  }

  function propeller(c, n, rev, spin, close) {
    var dir = n % 2 ? -1 : 1, a = dir * spin, blur = Math.max(0, Math.min(1, (rev - 0.12) / 0.6)), i, q;
    g.save();
    if (blur > 0) {
      /* smooth motion blur: each blade leaves a fading sweep behind it */
      g.beginPath(); g.arc(0, 0, R, 0, 7);
      if (g.createConicGradient) {
        var f = g.createConicGradient(a, 0, 0);
        for (i = 0; i <= 24; i++) { q = (i / 12) % 1; if (dir > 0) q = 1 - q; if (q === 1 && i % 12) q = 0; f.addColorStop(i / 24, "rgba(" + c.blade + "," + (blur * (0.09 + 0.36 * Math.pow(1 - q, 2.4))).toFixed(3) + ")"); }
        g.fillStyle = f;
      } else g.fillStyle = "rgba(" + c.blade + "," + (0.2 * blur).toFixed(3) + ")";
      g.fill();
      g.strokeStyle = "rgba(" + c.tip + "," + ((0.38 - 0.1 * close) * blur).toFixed(3) + ")"; g.lineWidth = 0.55 - 0.38 * close; g.beginPath(); g.arc(0, 0, R - 0.4 + 0.25 * close, 0, 7); g.stroke();
    }
    for (i = 0; i < 2; i++) { g.save(); g.rotate(a + i * Math.PI); if (dir < 0) g.scale(1, -1); blade(c, 0.96 - (0.68 - 0.14 * close) * blur, close); g.restore(); }
    g.fillStyle = c.metal; g.beginPath(); g.arc(0, 0, 1.5, 0, 7); g.fill();
    if (close > 0) {                                                  /* hub: clamp plate, two folding pins, centre nut */
      g.save(); g.rotate(a); g.globalAlpha = close;
      g.fillStyle = c.mid; rbox(g, -1.35, -0.62, 2.7, 1.24, 0.5); g.fill(); g.strokeStyle = c.low; g.lineWidth = 0.12; g.stroke();
      g.fillStyle = "#14181A"; g.beginPath(); g.arc(-0.92, 0, 0.26, 0, 7); g.arc(0.92, 0, 0.26, 0, 7); g.fill(); g.restore();
    }
    g.fillStyle = c.hi; g.beginPath(); g.arc(0, 0, 0.5, 0, 7); g.fill();
    g.restore();
  }

  /* Real tilt: the parts sit at different heights, so they slide over each other, the far side looks smaller,
     the side of the hull comes into view and the light on the shell changes. */
  function paintDrone(ctx, s, now) {
    g = ctx;
    var c = colors(), a = s.heading, lift = s.lift, high = s.high, n;
    if (!c.art) c.art = { parts: [0, 1, 2].map(function (k) { return sheet(function (t) { paintBody(c, t, k); }, px4); }), sharp: sheet(function (t) { paintShadow(t, false); }, px4 / 1.6), soft: sheet(function (t) { paintShadow(t, true); }, px4 / 2.4) };
    var low = SIZE * (0.86 + 0.14 * lift) * (1 + 0.2 * s.alt), z = low * Math.pow(CLOSE / low, high), close = Math.max(0, Math.min(1, (z - 2.4) / 2.6));
    if (z > 2.4 && !c.big) c.big = [0, 1, 2].map(function (k) { return sheet(function (t) { paintBody(c, t, k); }, pxBig); });
    var art = z > 2.4 ? c.big : c.art.parts, ca = Math.cos(a), sa = Math.sin(a);
    var pit = 1.35 * (s.tx * ca + s.ty * sa), rol = 1.35 * (s.ty * ca - s.tx * sa), cp = Math.cos(pit), cr = Math.cos(rol), sp = Math.sin(pit), sr = Math.sin(rol);
    g.imageSmoothingQuality = "high";

    /* shadow: stays on the ground, so it slides away, softens and fades with height */
    var up = lift + 0.7 * Math.max(0, s.alt), sh = SIZE * (0.86 + 0.06 * lift) * (1 - 0.22 * high);
    g.save(); g.translate(2 + 12 * up + 96 * high, 3 + 16 * up + 84 * high); g.rotate(a); g.scale(sh * cp, sh * cr);
    var dark = c.shade * (1.3 - 0.5 * lift - 0.3 * high - 0.12 * Math.max(0, s.alt)), blurred = Math.max(0, Math.min(1, 0.35 * lift + 0.45 * s.alt + high));
    g.globalAlpha = dark * (1 - blurred); g.drawImage(c.art.sharp, -32, -32, 64, 64);
    g.globalAlpha = dark * blurred * 1.15; g.drawImage(c.art.soft, -32, -32, 64, 64); g.restore();

    /* light streaks behind the front lights in fast flight */
    var fast = Math.hypot(s.vx, s.vy), glow = Math.max(0, Math.min(1, (fast - 420) / 800)) * (1 - high);
    if (glow > 0) for (n = 0; n < 4; n++) {
      var ax = 0.86 * ROT[n][0] * z, ay = 0.72 * ROT[n][1] * z, lx = ax * ca - ay * sa, ly = ax * sa + ay * ca, len = Math.min(44, fast * 0.034), ux = -s.vx / fast * len, uy = -s.vy / fast * len, rgb = ROT[n][1] < 0 ? "255,58,48" : "40,245,130";
      var f = g.createLinearGradient(lx, ly, lx + ux, ly + uy); f.addColorStop(0, "rgba(" + rgb + "," + (0.5 * glow).toFixed(3) + ")"); f.addColorStop(1, "rgba(" + rgb + ",0)");
      g.strokeStyle = f; g.lineWidth = 2.2; g.lineCap = "round"; g.beginPath(); g.moveTo(lx, ly); g.lineTo(lx + ux, ly + uy); g.stroke();
    }

    g.save(); g.rotate(a); g.scale(z * cp, z * cr);
    function level(h) { g.translate(h * sp / cp, h * sr / cr); }                          /* slide a part by its height above the centre */

    g.save(); level(-2.9); shell(g); g.fillStyle = c.metal; g.fill(); g.restore();           /* underside and side of the hull */
    g.save(); level(-1.5); shell(g); g.fillStyle = c.low; g.fill(); g.restore();
    g.drawImage(art[0], -32, -32, 64, 64);
    g.save(); level(-1.8); g.translate(12.4, 0); g.rotate(s.gim); g.translate(-12.4, 0); g.drawImage(art[1], -32, -32, 64, 64); g.restore();   /* the camera looks around on its own */
    g.save(); level(1.4); g.drawImage(art[2], -32, -32, 64, 64);
    var lit = -(s.tx + s.ty) * 0.75;                                                       /* light falls from the upper left */
    if (Math.abs(lit) > 0.01) { shell(g); g.fillStyle = lit > 0 ? "rgba(255,255,255," + Math.min(0.34, lit * 0.75).toFixed(3) + ")" : "rgba(0,0,0," + Math.min(0.38, -lit * 0.8).toFixed(3) + ")"; g.fill(); }
    g.restore();

    /* Navigation lights, as on aircraft: red on the left arms, green on the right arms, white strobe on the tail.
       The front pair is steady, the back pair blinks. */
    var still = !s.rev[0] && !s.rev[2], beat = now % 1200;
    g.save(); level(0.5);
    ROT.forEach(function (m, n) {
      var on = still ? 0.4 : n < 2 ? 1 : (beat < 170 || (beat > 320 && beat < 450) ? 1 : 0.25);
      light(HINGE[n][0] + (m[0] - HINGE[n][0]) * 0.667, HINGE[n][1] + (m[1] - HINGE[n][1]) * 0.667, m[1] < 0 ? "255,58,48" : "40,245,130", on, 4.6);
    });
    light(-13.35, 0, "255,255,255", still ? 0 : beat > 700 && beat < 780 ? 1 : 0.08, 5.5);
    g.restore();
    ROT.forEach(function (m, n) {                                                          /* propellers on top; the lower side is further away */
      var far = 1 - (m[0] * sp + m[1] * sr) / 75;
      g.save(); level(3.3); g.translate(m[0], m[1]); g.scale(far, far); propeller(c, n, s.rev[n], s.spin[n], close); g.restore();
    });
    g.restore();
  }
  function light(x, y, rgb, on, size) {
    var glow = g.createRadialGradient(x, y, 0, x, y, size);
    glow.addColorStop(0, "rgba(" + rgb + "," + (0.95 * on).toFixed(2) + ")"); glow.addColorStop(0.3, "rgba(" + rgb + "," + (0.45 * on).toFixed(2) + ")"); glow.addColorStop(1, "rgba(" + rgb + ",0)");
    g.fillStyle = glow; g.beginPath(); g.arc(x, y, size, 0, 7); g.fill();
    g.fillStyle = "rgba(" + rgb + "," + (0.3 + 0.7 * on).toFixed(2) + ")"; g.beginPath(); g.arc(x, y, 0.72, 0, 7); g.fill();
    g.fillStyle = "rgba(255,255,255," + (0.85 * on).toFixed(2) + ")"; g.beginPath(); g.arc(x, y, 0.26, 0, 7); g.fill();
  }

  /* ---- Flight ---- */
  function saved(k, v) { try { if (v) sessionStorage.setItem(k, v); return sessionStorage.getItem(k); } catch (e) { return null; } }
  function clamp(v, a, c) { return Math.max(a, Math.min(c, v)); }
  function angle(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

  /* The first pad sits in the middle of the empty strip to the right of the name */
  function place() {
    var right = 0, range = document.createRange();
    hero.querySelectorAll("h1, .hero-subtitle, .hero-ctas a").forEach(function (e) { range.selectNodeContents(e); right = Math.max(right, range.getBoundingClientRect().right, e.tagName === "A" ? e.getBoundingClientRect().right : 0); });
    var w = document.documentElement.clientWidth, q = hero.getBoundingClientRect(), strip = w - right;
    base.style.left = right + strip / 2 - q.left + "px";
    base.style.top = Math.min(innerHeight * 0.8, 640) - (q.top + window.scrollY) + "px";
    close = clamp(Math.min((strip - 34) / 53, (innerHeight - 120) / 50), 3.2, 8.8);
  }
  function home() { var q = base.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; }
  function drawBase(now, lights) {
    b.setTransform(dpr, 0, 0, dpr, 65 * dpr, 65 * dpr); b.clearRect(-65, -65, 130, 130);
    paintPad(b, away ? 1 : 0, lights, now);
    var wash = away && lights ? Math.max(0, s.rev[0] - 0.35) * (1 - Math.min(1, s.lift * 0.9)) : 0;           /* air pushed out over the pad */
    for (var i = 0; wash > 0 && i < 3; i++) { var q = (now / 520 + i / 3) % 1; b.strokeStyle = "rgba(" + colors().ring + "," + (0.5 * wash * (1 - q)).toFixed(3) + ")"; b.lineWidth = 1.2; b.beginPath(); b.arc(0, 0, 26 + 38 * q, 0, 7); b.stroke(); }
    if (!away) { var rest = parked(); rest.spin = s.spin; paintDrone(b, rest, 0); }
  }
  function resize(n) { if (size === n) return; size = n; cv.width = cv.height = n * dpr; cv.style.width = cv.style.height = n + "px"; cv.style.margin = -n / 2 + "px 0 0 " + -n / 2 + "px"; }

  /* Everything on screen that must stay visible: lines of text, pictures, buttons */
  function busyAreas() {
    var out = [], range = document.createRange(), h = innerHeight;
    function add(q, grow) { if (q.width > 1 && q.height > 1 && q.bottom > 0 && q.top < h) out.push([q.left - grow, q.top - grow, q.right + grow, q.bottom + grow]); }
    document.querySelectorAll("main > section, .site-footer").forEach(function (sec) {
      var q = sec.getBoundingClientRect();
      if (q.bottom < 0 || q.top > h) return;
      sec.querySelectorAll("img, svg, button, .stat, .hero-ctas a, .hero-social a, .contact-card").forEach(function (e) { add(e.getBoundingClientRect(), 2); });
      var walk = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT), n;
      while ((n = walk.nextNode())) {
        if (!n.nodeValue.trim()) continue;
        q = n.parentElement.getBoundingClientRect();
        if (q.bottom < 0 || q.top > h || !q.width) continue;
        range.selectNodeContents(n);
        Array.prototype.forEach.call(range.getClientRects(), function (l) { add(l, 2); });
      }
    });
    var head = document.querySelector(".site-header"); if (head) add(head.getBoundingClientRect(), 4);
    if (!land.hidden) add(land.getBoundingClientRect(), 4);
    return out;
  }

  /* The empty spot closest to the mouse. If nothing is fully free, the one that covers the least. */
  function freeSpot() {
    var areas = busyAreas(), w = document.documentElement.clientWidth, h = innerHeight, best = null, low = Infinity;
    for (var py = ROOM; py <= h - ROOM; py += 12) for (var px = ROOM; px <= w - ROOM; px += 12) {
      var d = Math.hypot(px - mouse.x, (py - mouse.y) * 1.15);
      if (d < 78) continue;                                             /* never on the pointer itself */
      var cost = d + 0.35 * Math.hypot(px - x, py - y);
      if (cost >= low) continue;
      for (var i = 0; i < areas.length && cost < low; i++) {
        var a = areas[i], ow = Math.min(px + ROOM, a[2]) - Math.max(px - ROOM, a[0]), oh = Math.min(py + ROOM, a[3]) - Math.max(py - ROOM, a[1]);
        if (ow > 0 && oh > 0) cost += 1500 + ow * oh;
      }
      if (cost < low) { low = cost; best = [px, py]; }
    }
    return best;
  }

  function survey(el) { card = el; done.push(el); mode = "survey"; t0 = 0; }
  function target(now) {
    if (mode === "base") { var p = home(); return [p.x, p.y]; }
    if (mode === "leave") return [x, innerHeight + 220];
    var still = now - mouse.moved > REST, calm = now - moved > 260;
    if (mode === "follow" && calm) {
      var stat = document.querySelector(".stat"), q = stat && stat.getBoundingClientRect();
      if (stat && done.indexOf(stat) < 0 && q.top > 190 && q.bottom < innerHeight - 10) survey(stat);
      else if (still) {
        var el = document.elementFromPoint(mouse.x, mouse.y), c = el && el.closest && el.closest("#projects .card");
        if (c && done.indexOf(c) < 0) survey(c);
      }
    }
    if (!still) spot = null;
    if (mode === "survey") {
      q = card.getBoundingClientRect(); var box = card.classList.contains("stat");
      if ((!box && !still) || q.bottom < 90 || q.top > innerHeight - 40) mode = "follow";
      else return box ? [q.left + q.width / 2, q.top - 46] : [q.left + q.width / 2, clamp(q.top + q.height * 0.2, 150, innerHeight - 90)];
    }
    if (still) {                                 /* reading: wait beside the text; look again after scrolling */
      if (!spot || (window.scrollY !== spotScroll && now - spotAt > 160)) { spot = freeSpot() || spot; spotAt = now; spotScroll = window.scrollY; }
      if (spot) return spot;
    }
    if (mouse.x > innerWidth * 0.62) side = -1; else if (mouse.x < innerWidth * 0.38) side = 1;
    return [clamp(mouse.x + side * 95, 55, innerWidth - 55), clamp(mouse.y - 62, 130, innerHeight - 60)];
  }

  var GRIP = 2900, DRAG = 0.9, FAST = 1500, LEAN = 0.62;    /* pull per unit of tilt (px/s2), air drag, top speed (px/s), largest tilt */

  /* Wind: slow drift, small bumps and now and then a gust */
  function wind(t, axis) {
    var o = axis * 7.3, gust = Math.pow(Math.max(0, Math.sin(t * 0.41 + 0.6)), 10) * 75 * (axis ? 0.6 : 1);
    return 34 * Math.sin(t * 0.83 + o) + 22 * Math.sin(t * 2.17 + 1.3 * o) + 13 * Math.sin(t * 4.3 + 2.1 * o) + gust;
  }
  /* Tilt follows the wanted tilt like a body with weight: it takes time to build up and settles with a little swing */
  function tiltTo(cx, cy, h) {
    wx += ((cx - s.tx) * 290 - wx * 21) * h; wy += ((cy - s.ty) * 290 - wy * 21) * h;
    s.tx += wx * h; s.ty += wy * h;
  }
  function fly(to, dt, slow) {
    var steps = Math.max(1, Math.ceil(dt / 0.004)), h = dt / steps, cx = 0, cy = 0;
    for (var i = 0; i < steps; i++) {
      air += h;
      var ex = to[0] - x, ey = to[1] - y, d = Math.hypot(ex, ey) || 0.001;
      var v = Math.min(FAST, d * 3.1, Math.sqrt(2 * 1250 * d)) * slow;                    /* as fast as it can still stop in time */
      cx = ((ex / d * v - vx) * 6.2 + vx * DRAG) / GRIP; cy = ((ey / d * v - vy) * 6.2 + vy * DRAG) / GRIP;
      var c = Math.hypot(cx, cy); if (c > LEAN) { cx *= LEAN / c; cy *= LEAN / c; }
      tiltTo(cx, cy, h);
      vx += (s.tx * GRIP - vx * DRAG + wind(air, 0)) * h; vy += (s.ty * GRIP - vy * DRAG + wind(air, 1)) * h;
      x += vx * h; y += vy * h;
    }
    return [cx - s.tx, cy - s.ty];
  }
  function turnTo(want, limit, dt) { yawV += (clamp(angle(want - s.heading) * 4.6, -limit, limit) - yawV) * Math.min(1, dt * 9); s.heading += yawV * dt; }
  function look(want, dt) { s.gim += (clamp(angle(want - s.heading), -0.6, 0.6) - s.gim) * Math.min(1, dt * 7); }
  /* Each motor on its own: the side that has to rise spins faster, turning speeds up one diagonal pair */
  function motors(power, need, dt) {
    var ca = Math.cos(s.heading), sa = Math.sin(s.heading), np = need[0] * ca + need[1] * sa, nr = need[1] * ca - need[0] * sa;
    for (var n = 0; n < 4; n++) {
      var w = power * clamp(0.86 - (ROT[n][0] * np + ROT[n][1] * nr) * 0.05 + (n % 2 ? -1 : 1) * yawV * 0.02, 0.6, 1.15);
      s.rev[n] += (w - s.rev[n]) * Math.min(1, dt * (w > s.rev[n] ? 12 : 7));
      if (!power && s.rev[n] < 0.02) s.rev[n] = 0;
      s.spin[n] += dt * 38 * s.rev[n];
    }
  }

  function frame(now) {
    raf = 0;
    if (document.hidden) return;
    if (!on()) return stop(false);
    var dt = last ? Math.min(40, now - last) / 1000 : 0.016; last = now;
    var dy = window.scrollY - scroll; scroll = window.scrollY;
    if (dy) moved = now;
    var p = home(), need = [0, 0], power = 1, i, h = dt / 8, shake;

    if (mode === "show" || mode === "quick") {    /* on the pad, then (first visit) up towards the visitor */
      t0 += dt; var full = mode === "show", rise = full ? SPIN : 0.6;
      power = Math.pow(clamp(t0 / rise, 0, 1), 1.4); x = p.x; y = p.y; vx = vy = 0;
      shake = 0.012 * power * (1 - s.lift); air += dt;
      if (!full) { for (i = 0; i < 8; i++) tiltTo(shake * Math.sin(now * 0.09), shake * Math.cos(now * 0.077), h); if (t0 > 0.72) { mode = "follow"; vy = -30; altV = 1.6; } }
      else {
        var t = t0 - SPIN, stay = t - CLIMB, cx = shake * Math.sin(now * 0.09), cy = shake * Math.cos(now * 0.077);
        if (t > 0) {
          for (i = 0; i < 8; i++) { highV += ((1 - s.high / (Math.log(close / SIZE) / Math.log(CLOSE / SIZE))) * 5.2 - highV * 3.4) * h; s.high = Math.max(0, s.high + highV * h); }
          s.lift = clamp(s.lift + dt * 2.2, 0, 1);
          cx += wind(air, 0) / 1500 * s.lift; cy += wind(air, 1) / 1500 * s.lift - 0.1 * Math.exp(-Math.pow((t - 0.5) / 0.35, 2));      /* small nod as it leaves the ground */
          /* close up: a bow to the visitor, then a slow roll to each side */
          if (stay > 0.05) { cy -= 0.3 * Math.pow(Math.sin(Math.PI * clamp((stay - 0.05) / 0.85, 0, 1)), 2); cx += 0.27 * Math.sin(2 * Math.PI * clamp((stay - 0.95) / 1.3, 0, 1)); }
        }
        for (i = 0; i < 8; i++) tiltTo(cx, cy, h);
        need = [cx - s.tx, cy - s.ty];
        var share = clamp(s.high / (Math.log(close / SIZE) / Math.log(CLOSE / SIZE)), 0, 1.1), mid = clamp(innerHeight * 0.52, 74 + close * 24, innerHeight - close * 24);
        y = p.y + (mid - p.y) * share + s.ty * 26 * share; x = p.x + s.tx * 26 * share;
        turnTo(-1.6 + 0.22 * Math.sin(Math.max(0, t) * 0.9), 1, dt); look(stay > 0 ? Math.atan2(mouse.y - y, mouse.x - x) : s.heading, dt);
        if (stay > STAY || Math.abs(window.scrollY - from) > 60) { mode = "follow"; highV = 0; }
      }
    } else if (mode === "touchdown") {            /* sent home while the first pad is on screen */
      t0 += dt; vx = vy = 0; x += (p.x - x) * Math.min(1, dt * 9); y += (p.y - y) * Math.min(1, dt * 9); air += dt;
      var f = 1 - clamp(t0 / 1.25, 0, 1), bounce = t0 > 1.25 ? 0.07 * Math.abs(Math.sin((t0 - 1.25) * 15)) * Math.exp(-(t0 - 1.25) * 7) : 0;
      s.lift = f * f * (3 - 2 * f) + bounce; s.alt *= 1 - Math.min(1, dt * 5);
      shake = f > 0 && s.lift < 0.45 ? 0.05 : 0;                                         /* it floats on its own air just above the pad */
      for (i = 0; i < 8; i++) tiltTo(shake * Math.sin(now * 0.017), shake * Math.cos(now * 0.021), h);
      power = Math.pow(clamp((2.5 - t0) / 1.15, 0, 1), 1.3) * (t0 < 1.25 ? 0.9 : 1); turnTo(-1.6, 2, dt); look(s.heading, dt);
      if (t0 > 2.9) { away = false; return stop(true); }
    } else {
      s.lift += (1 - s.lift) * Math.min(1, dt * 3.4);
      if (s.high > 0) { for (i = 0; i < 8; i++) { highV += (-s.high * 6.2 - highV * 5) * h; s.high += highV * h; } if (s.high < 0.01) { s.high = highV = 0; } }   /* sinks back to its normal size */
      y = clamp(y - dy * 0.55, -260, innerHeight + 260);                                      /* the page moves under it, so it has to chase */
      var to = target(now); need = fly(to, dt, 1 - 0.7 * Math.min(1, s.high * 1.5));
      var ex = to[0] - x, ey = to[1] - y, dist = Math.hypot(ex, ey), sp = Math.hypot(vx, vy);
      /* height: climbs a little for long legs, sinks when a hard tilt takes away lift */
      for (i = 0; i < 8; i++) { altV += ((clamp((dist - 130) / 650, 0, 1) - s.alt) * 20 - altV * 6.4 - (s.tx * s.tx + s.ty * s.ty) * 9 + 0.5 * Math.sin(air * 1.7)) * h; s.alt += altV * h; }
      /* nose: into the direction of flight on longer legs. Otherwise the camera looks at the mouse and the body only follows if it has to */
      var eye = Math.atan2(mouse.y - y, mouse.x - x), off = Math.abs(angle(eye - s.heading));
      if (mode === "survey") { turnTo(Math.PI / 2, 4, dt); look(Math.PI / 2, dt); }
      else if (mode === "base" && dist < 90) { turnTo(-1.6, 3, dt); look(-1.6, dt); }
      else if (sp > 330 || (dist > 220 && sp > 120)) { turnTo(Math.atan2(vy, vx), 6, dt); look(eye, dt); }
      else { turnTo(off > 0.45 ? eye : s.heading, off > 1.4 ? 2.6 : 1.3, dt); look(eye, dt); }
      power = 1 + 0.12 * clamp(altV, -1, 1);
      if (mode === "survey") {
        if (t0 === 0 && dist < 16 && sp < 60) { t0 = 0.001; flash = 1; photo = card; }
        if (t0 > 0) { t0 += dt; if (t0 > 1.15) { mode = "follow"; t0 = 0; } }
      }
      if (mode === "base" && dist < 9 && sp < 50) { mode = "touchdown"; t0 = 0; }
      if (mode === "leave" && y > innerHeight + 150) return stop(true);
    }
    motors(power, need, dt); s.vx = vx; s.vy = vy;

    if (p.y > -80 && p.y < innerHeight + 80) drawBase(now, mode === "show" || mode === "quick" || mode === "base" || mode === "touchdown");
    resize(s.high > 0 ? LARGE : SMALL);
    cv.style.transform = "translate3d(" + x.toFixed(2) + "px," + y.toFixed(2) + "px,0)";
    view.setTransform(dpr, 0, 0, dpr, 0, 0); view.clearRect(0, 0, size, size);
    view.translate(size / 2, size / 2);
    paintDrone(view, s, now);

    /* survey photo: camera flash and a frame around the subject */
    if (flash > 0) {
      var gl = view.createRadialGradient(0, 30, 0, 0, 30, 85), a = Math.pow(clamp((flash - 0.72) / 0.28, 0, 1), 1.4);
      gl.addColorStop(0, "rgba(255,255,255," + (0.95 * a).toFixed(3) + ")"); gl.addColorStop(0.3, "rgba(255,255,255," + (0.4 * a).toFixed(3) + ")"); gl.addColorStop(1, "rgba(255,255,255,0)");
      view.fillStyle = gl; view.fillRect(-120, -120, 240, 240);
      var c = photo.getBoundingClientRect(), grow = 6 + 10 * Math.pow(flash, 4);
      shot.hidden = false; shot.style.transform = "translate(" + (c.left - grow) + "px," + (c.top - grow) + "px)"; shot.style.width = c.width + 2 * grow + "px"; shot.style.height = c.height + 2 * grow + "px";
      shot.style.opacity = Math.min(1, flash * 2.2).toFixed(3); shot.style.background = "rgba(255,255,255," + (0.22 * a).toFixed(3) + ")";
      flash -= dt / 1.25; if (flash <= 0) { flash = 0; shot.hidden = true; }
    }
    raf = requestAnimationFrame(frame);
  }

  function start() {                              /* from the pad if it is on screen, otherwise in from above */
    if (!on() || cv.hidden === false) return;
    var top = window.scrollY < innerHeight * 0.4, p = home();
    x = p.x; y = p.y; away = true; from = window.scrollY; scroll = window.scrollY; last = t0 = 0;
    mode = !top ? "follow" : saved("rp-drone") ? "quick" : "show";
    var keep = s.spin; s = parked(); s.spin = keep; wx = wy = yawV = highV = altV = 0;
    if (!top) { y = -200; s.lift = 1; s.rev = [0.86, 0.86, 0.86, 0.86]; }
    saved("rp-drone", "seen"); cv.hidden = false; vx = vy = 0; spot = null; mouse.moved = 0; label(); drawBase(0, true);
    if (!raf) raf = requestAnimationFrame(frame);
  }
  function stop(landed) {                         /* sent home, or the window became too small */
    mode = landed ? "done" : "wait"; cv.hidden = shot.hidden = true; flash = 0; var keep = s.spin; s = parked(); s.spin = keep; away = false;
    label(); if (on()) drawBase(0, false);
  }
  function label() { land.hidden = mode === "wait"; land.textContent = mode === "done" || mode === "base" || mode === "leave" ? "Fly drone" : "Land drone"; }

  var from = 0;
  window.addEventListener("mousemove", function (e) {
    var t = performance.now(), reading = t - mouse.moved > REST;
    if (!reading || Math.hypot(e.clientX - mouse.ax, e.clientY - mouse.ay) > 40) { mouse.moved = t; mouse.ax = e.clientX; mouse.ay = e.clientY; }   /* small nudges while reading do not count */
    mouse.x = e.clientX; mouse.y = e.clientY;
  }, { passive: true });
  window.addEventListener("resize", function () {
    spot = null; if (!on()) return;
    place(); drawBase(0, false); if (mode === "wait" && document.readyState === "complete") soon();
  });
  document.addEventListener("visibilitychange", function () { if (!document.hidden && !raf && mode !== "wait" && mode !== "done") { last = 0; raf = requestAnimationFrame(frame); } });
  new MutationObserver(function () { if (on()) drawBase(0, false); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  land.addEventListener("click", function () {
    if (mode === "done") { saved("rp-drone-off", "0"); start(); return; }
    if (mode === "base" || mode === "leave" || mode === "touchdown") { if (mode !== "touchdown") { saved("rp-drone-off", "0"); mode = "follow"; label(); } return; }
    saved("rp-drone-off", "1"); var p = home();
    mode = p.y > 60 && p.y < innerHeight - 40 ? "base" : "leave"; label();
  });

  function soon() {
    if (!on()) return;
    place(); drawBase(0, false);
    if (saved("rp-drone-off") === "1") { mode = "done"; label(); return; }
    var n = 0; (function tick() { if (++n > 40) start(); else requestAnimationFrame(tick); })();      /* let the name be read first */
  }
  if (on()) { place(); drawBase(0, false); }
  if (document.readyState === "complete") soon(); else window.addEventListener("load", soon);
})();
