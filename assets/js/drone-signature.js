/* Drone signature (Contact section).
   PC: plays once when it scrolls into view. The visitor is the camera in the sky:
   the drone spins up on the H pad, climbs towards the visitor until it is large
   and close, sinks back down over the first letter, signs the name, then flies
   home and lands on the H.
   Phones and tablets: not shown at all (see drone-signature.css).
   Reduced motion on PC: shows the finished signature, no animation.
   Draws only while visible. Colors follow the light/dark theme. */
(function () {
  "use strict";
  var box = document.getElementById("droneSign");
  if (!box) return;
  var cv = box.querySelector("canvas"), g = cv.getContext && cv.getContext("2d");
  if (!g) return;
  var again = box.querySelector(".drone-again");
  var root = document.documentElement;
  var pc = window.matchMedia("(min-width: 1024px) and (pointer: fine)");
  var calm = window.matchMedia("(prefers-reduced-motion: reduce)");

  /* Flight plan. First value: 1 = draw, 0 = fly without drawing, 2 = hover and mark a dot.
     The last leg flies home to the H pad.
     To use a different signature later, replace only the legs before it. */
  var PAD = [-4, 10.5];           /* H landing pad, where the flight starts and ends */
  var PLAN = [
    [1, "13,-10 14,-9 14,-6 13,-2 12,1 11,3 9,6 7,8 5,9 4,9 3,8 3,5 4,0 5,-3 6,-5 8,-8 10,-10 12,-11 15,-12 19,-12 21,-11 22,-10 23,-8 23,-5 22,-3 21,-2 19,-1 16,-1 13,-2 14,-1 15,1 15,6 16,8 18,9 20,8 21,7 23,4 25,2 27,0"],
    [1, "27,0 25,6 25,8 26,9 27,9 29,8 30,7 32,4 34,1 36,-3 39,-12"],
    [1, "39,-12 33,6 33,8 34,9 36,9 38,8 39,7 41,4 43,0"],
    [1, "43,0 41,6 41,8 42,9 43,9 45,8 46,7 48,4 50,1 53,-4 54,-6 55,-9 55,-11 54,-12 52,-11 51,-9 50,-5 49,1 48,9"],
    [1, "48,9 49,6 50,4 52,1 54,0 56,0 57,1 57,3 55,4 52,4 54,5 55,8 56,9 57,9 59,8 60,7 62,4"],
    [0, "62,4 58,-3 45,-5"], [2, "45,-5"],
    [0, "45,-5 42,-5.4 40,-4"], [1, "40,-4 33,-4"],
    [0, "33,-4 31,-4 29,-5"], [2, "29,-5"],
    [0, "29,-5 20,2 6,14"], [1, "6,14 14,12.8 30,12.2 46,12.8 60,14.4 50,14.4 40,15.4"],
    [0, "40,15.4 30,16.5 16,16.4 4,16.2 -2.4,14.6 -4,10.5"]
  ];
  var P = [], home = 0;           /* home: where the flight back to the pad begins */

  /* Turn the flight plan into a smooth path, keeping the sharp corners sharp */
  PLAN.forEach(function (leg) {
    var mode = leg[0];
    home = P.length;
    var q = leg[1].split(" ").map(function (s) { return s.split(",").map(Number); });
    if (mode === 2) { for (var h = 0; h < 26; h++) P.push([q[0][0], q[0][1], 2]); return; }
    var corner = q.map(function (p, i) {
      if (!i || i === q.length - 1) return true;
      var ax = p[0] - q[i - 1][0], ay = p[1] - q[i - 1][1], bx = q[i + 1][0] - p[0], by = q[i + 1][1] - p[1];
      return (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by)) < 0.1;
    });
    function slope(i, d, len) {
      if (corner[i]) return d;
      var t = [(q[i + 1][0] - q[i - 1][0]) / 2, (q[i + 1][1] - q[i - 1][1]) / 2], f = Math.min(1, len / Math.hypot(t[0], t[1]));
      return [t[0] * f, t[1] * f];
    }
    for (var i = 0; i < q.length - 1; i++) {
      var a = q[i], b = q[i + 1], d = [b[0] - a[0], b[1] - a[1]], len = Math.hypot(d[0], d[1]);
      var ta = slope(i, d, len), tb = slope(i + 1, d, len), n = Math.max(2, Math.ceil(len / 0.22));
      for (var j = 0; j < n; j++) {
        var t = j / n, t2 = t * t, t3 = t2 * t, w = [2 * t3 - 3 * t2 + 1, t3 - 2 * t2 + t, 3 * t2 - 2 * t3, t3 - t2];
        P.push([w[0] * a[0] + w[1] * ta[0] + w[2] * b[0] + w[3] * tb[0], w[0] * a[1] + w[1] * ta[1] + w[2] * b[1] + w[3] * tb[1], mode]);
      }
    }
  });

  var total = P.length, W = 0, H = 0, k = 1, ox = 0, oy = 0;
  var pos = 0, last = 0, heading = -1.6, raf = 0, seen = false, started = false;
  var SIZE = 1.8;                 /* drone size: change only this number to resize it */
  var CLOSE = 8.8;                /* drone size at the top of the climb, right in front of the visitor */
  var EDGE_X = 60, EDGE_T = 64, EDGE_B = 56;   /* room around the drawing for the close-up (matches the css) */
  /* Opening, in ms: spin up on the pad, climb, stay close, sink back down */
  var SPIN = 1100, CLIMB = 2100, STAY = 2000, SINK = 2100;
  var TAKEOFF = SPIN + CLIMB + STAY + SINK;    /* the signature starts here */
  var LANDED = 3000;              /* ms after reaching the pad: pause, touch down, propellers stop */
  var rev = 0, down = 0, clock = 0, spin = 0, lean = 0, push = 0;

  /* Slow down into sharp corners and speed up out of them, like a real flight */
  var pace = P.map(function (p, i) {
    var a = P[Math.max(0, i - 5)], b = P[Math.min(P.length - 1, i + 5)];
    var ux = p[0] - a[0], uy = p[1] - a[1], vx = b[0] - p[0], vy = b[1] - p[1], m = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    return m < 0.01 ? 1 : 0.42 + 0.58 * Math.max(0, (ux * vx + uy * vy) / m);
  });
  pace = pace.map(function (v, i) { var t = 0, n = 0; for (var q = i - 14; q <= i + 14; q++) if (pace[q] !== undefined) { t += pace[q]; n++; } return t / n; });
  var DARK = { line: "#7BF0C4", glow: "rgba(52,211,153,0.22)", dash: "rgba(157,179,166,0.5)", plot: "52,150,105", plotA: 0.05, plotB: 0.12, hi: "#F4F6F6", body: "#CDD3D4", mid: "#A3ABAD", low: "#737C7F", seam: "#7F898C", metal: "#5A6366", blade: "214,222,221", tip: "245,170,66", bg: "11,20,16", shade: 0.5, pad: "#13231B", ring: "52,211,153", mark: "#E9F1EC" };
  var LIGHT = { line: "#059669", glow: "rgba(5,150,105,0.16)", dash: "rgba(71,85,105,0.5)", plot: "5,150,105", plotA: 0.05, plotB: 0.1, hi: "#A2A9AF", body: "#747C83", mid: "#565D64", low: "#383E44", seam: "#3C4248", metal: "#23272B", blade: "38,43,48", tip: "217,119,6", bg: "248,250,252", shade: 0.2, pad: "#FFFFFF", ring: "5,150,105", mark: "#0F172A" };

  function animates() { return pc.matches && !calm.matches; }
  function X(p) { return ox + p[0] * k; }
  function Y(p) { return oy + p[1] * k; }

  function ease(t) { t = Math.max(0, Math.min(1, t)); return t * t * t * (t * (6 * t - 15) + 10); }
  function field(c, dx, dy, lift, now) {
    var fade = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.clearRect(-EDGE_X, -EDGE_T, W + 2 * EDGE_X, H + EDGE_T + EDGE_B);
    g.save();
    g.translate(W / 2, H / 2); g.scale(W / 2, H / 2);
    fade.addColorStop(0, "rgba(" + c.bg + ",0.94)"); fade.addColorStop(0.7, "rgba(" + c.bg + ",0.85)"); fade.addColorStop(1, "rgba(" + c.bg + ",0)");
    g.fillStyle = fade; g.fillRect(-1, -1, 2, 2);
    g.restore();
    g.save();
    g.translate(W / 2, H / 2); g.rotate(-0.12);
    var ca = Math.cos(0.12), sa = Math.sin(0.12), rx = dx - W / 2, ry = dy - H / 2;
    var wx = rx * ca - ry * sa, wy = rx * sa + ry * ca;   /* drone position in field space */
    for (var i = -14; i < 14; i++) for (var j = -14; j < 14; j++) {
      var cx = i * 30 + 15, cy = j * 15 + 7, far = Math.hypot(cx / (W / 2), cy / (H / 2));
      if (far > 1) continue;
      var s = Math.sin(i * 127.1 + j * 311.7) * 43758.5, r = s - Math.floor(s);
      var ox2 = cx - wx, oy2 = cy - wy, near = Math.hypot(ox2, oy2), wash = near < 95 ? (1 - near / 95) * lift : 0;
      var wave = wash ? 0.5 + 0.5 * Math.sin(near * 0.13 - now * 0.014) : 0, sway = wash * wave * 3.2 / (near + 12);
      g.fillStyle = "rgba(" + c.plot + "," + ((c.plotA + r * c.plotB) * Math.min(1, (1 - far) * 2.2) + wash * wave * 0.2).toFixed(3) + ")";
      g.fillRect(i * 30 + 2 + ox2 * sway, j * 15 + 2 + oy2 * sway, 26, 11);
    }
    g.restore();
  }

  /* Landing pad: ring, H and four edge lights that pulse until the drone has left */
  function pad(c, lift, end, now) {
    var x = X(PAD), y = Y(PAD), R = 41, busy = animates() && (clock < SPIN + CLIMB || end > home) && down < LANDED, i;
    var beat = busy ? 0.5 + 0.5 * Math.sin(now * 0.009) : 0.35;
    g.save(); g.translate(x, y);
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
  var px4 = 4, pxBig = 16;                                       /* sprite pixels per drone unit: normal and close-up */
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
  function paintBody(c, t) {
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
    for (n = 0; n < 4; n++) {
      var m = ROT[n], h = HINGE[n], dx = m[0] - h[0], dy = m[1] - h[1], L = Math.hypot(dx, dy), sgn = dy < 0 ? 1 : -1;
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
    t.save(); t.shadowColor = "rgba(0,0,0,0.55)"; t.shadowBlur = 0.9 * t.px;
    t.fillStyle = c.metal; rbox(t, 10.6, -3.1, 3.4, 6.2, 1); t.fill(); t.restore();
    [-2.2, 2.2].forEach(function (y) { dot(12.9, y, 0.5, "#0E1113"); dot(12.8, y - 0.1, 0.2, "#5B6468"); });      /* rubber dampers */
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
  function paintShadow(t) {
    var far = 80 * t.px;
    t.shadowColor = "#000"; t.shadowBlur = 2.6 * t.px; t.shadowOffsetX = far; t.translate(-80, 0); t.fillStyle = "#000";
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

  function propeller(c, m, n, close) {
    var dir = n % 2 ? -1 : 1, a = dir * spin + [0.5, 2.5, 0.9, 2.2][n], blur = Math.max(0, Math.min(1, (rev - 0.12) / 0.6)), i, q;
    g.save(); g.translate(m[0] + push * 0.5, m[1] + lean * 0.9);          /* sits above the body, so it shifts when tilting */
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

  /* lift: 0 on the ground, 1 in the air. high: 0 at signing height, 1 right in front of the visitor */
  function drone(c, x, y, a, lift, high, now) {
    if (!c.art) c.art = { body: sheet(function (t) { paintBody(c, t); }, px4), shadow: sheet(paintShadow, px4) };
    var low = SIZE * (0.86 + 0.14 * lift), z = low * Math.pow(CLOSE / low, high), close = Math.max(0, Math.min(1, (z - 2.4) / 2.6));
    if (z > 2.4 && !c.big) c.big = sheet(function (t) { paintBody(c, t); }, pxBig);
    g.imageSmoothingQuality = "high";

    /* shadow: stays on the ground, so it slides away, shrinks and fades as the drone climbs */
    g.save(); g.translate(x + 2 + 12 * lift + 96 * high, y + 3 + 16 * lift + 84 * high); g.rotate(a);
    var sh = low * (1 - 0.08 * lift - 0.22 * high); g.scale(sh, sh);
    g.globalAlpha = c.shade * (1.25 - 0.45 * lift - 0.3 * high); g.drawImage(c.art.shadow, -32, -32, 64, 64); g.restore();

    g.save(); g.translate(x, y); g.rotate(a);
    g.scale(z * (1 - 0.07 * push), z * (1 - Math.min(0.2, Math.abs(lean) * 0.2)));   /* tips forward and leans into turns */
    g.drawImage(z > 2.4 ? c.big : c.art.body, -32, -32, 64, 64);

    /* Navigation lights, as on aircraft: red on the left arms, green on the right arms, white strobe on the tail.
       The front pair is steady, the back pair blinks. */
    var parked = down >= LANDED, beat = now % 1200;
    ROT.forEach(function (m, n) {
      var on = parked ? 0.4 : n < 2 ? 1 : (beat < 170 || (beat > 320 && beat < 450) ? 1 : 0.25);
      light(HINGE[n][0] + (m[0] - HINGE[n][0]) * 0.667, HINGE[n][1] + (m[1] - HINGE[n][1]) * 0.667, m[1] < 0 ? "255,58,48" : "40,245,130", on, 4.6);
    });
    light(-13.35, 0, "255,255,255", parked ? 0 : beat > 700 && beat < 780 ? 1 : 0.08, 5.5);
    ROT.forEach(function (m, n) { propeller(c, m, n, close); });
    g.restore();
  }
  function light(x, y, rgb, on, size) {
    var glow = g.createRadialGradient(x, y, 0, x, y, size);
    glow.addColorStop(0, "rgba(" + rgb + "," + (0.95 * on).toFixed(2) + ")"); glow.addColorStop(0.3, "rgba(" + rgb + "," + (0.45 * on).toFixed(2) + ")"); glow.addColorStop(1, "rgba(" + rgb + ",0)");
    g.fillStyle = glow; g.beginPath(); g.arc(x, y, size, 0, 7); g.fill();
    g.fillStyle = "rgba(" + rgb + "," + (0.3 + 0.7 * on).toFixed(2) + ")"; g.beginPath(); g.arc(x, y, 0.72, 0, 7); g.fill();
    g.fillStyle = "rgba(255,255,255," + (0.85 * on).toFixed(2) + ")"; g.beginPath(); g.arc(x, y, 0.26, 0, 7); g.fill();
  }

  function trace(i, j, end) {
    g.beginPath(); g.moveTo(X(P[i]), Y(P[i]));
    for (var q = i + 1; q < j; q++) g.lineTo(X(P[q]), Y(P[q]));
    if (j < end) g.lineTo(X(P[j]), Y(P[j]));
    g.stroke();
  }

  function draw(now) {
    if (!W) return;
    var c = root.getAttribute("data-theme") === "light" ? LIGHT : DARK, end = Math.floor(Math.min(total, pos));
    var thin = Math.max(2, k * 0.36);
    var flying = animates(), lift = flying ? Math.max(0, Math.min(1, (clock - SPIN + 200) / 700, 1 - (down - 350) / 1050)) : 0;
    lift = lift * lift * (3 - 2 * lift);
    var at = P[Math.min(total - 1, end)], hov = flying ? lift * Math.sin(now * 0.0022) * 2.4 : 0, landing = end >= total;
    /* Opening shot: up towards the visitor over the middle of the plots, then down over the first letter */
    var intro = flying && clock < TAKEOFF && !end, up = intro ? ease((clock - SPIN) / CLIMB) : 1, sink = intro ? ease((clock - SPIN - CLIMB - STAY) / SINK) : 1;
    var high = up * (1 - sink), gx = X(at), gy = Y(at);
    if (intro) {
      var cx = W / 2, cy = H / 2 + (EDGE_B - EDGE_T) / 2, slide = ease((clock - SPIN - 250) / (CLIMB - 250));
      gx = X(PAD) + (cx - X(PAD)) * slide; gy = Y(PAD) + (cy - Y(PAD)) * slide;
      gx += (X(at) - gx) * sink + high * Math.sin(now * 0.0011) * 5; gy += (Y(at) - gy) * sink;
    }
    var px = gx, py = gy + hov * (1 + 1.6 * high);
    field(c, px, py, lift * (1 - high), now);
    if (high > 0.01) {   /* the ground drops out of focus while the drone is close */
      g.save(); g.translate(W / 2, H / 2); g.scale(W / 2, H / 2); var veil = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      veil.addColorStop(0, "rgba(" + c.bg + "," + (0.62 * high).toFixed(3) + ")"); veil.addColorStop(0.6, "rgba(" + c.bg + "," + (0.45 * high).toFixed(3) + ")"); veil.addColorStop(1, "rgba(" + c.bg + ",0)");
      g.fillStyle = veil; g.fillRect(-1, -1, 2, 2); g.restore();
    }
    pad(c, lift, end, now);
    g.lineCap = "round"; g.lineJoin = "round";
    for (var pass = 0; pass < 2; pass++) {
      for (var i = 0; i < end;) {
        var mode = P[i][2], j = i;
        while (j < end && P[j][2] === mode) j++;
        if (mode === 1) { g.strokeStyle = pass ? c.line : c.glow; g.lineWidth = pass ? thin : thin * 3; trace(i, j, end); }
        else if (mode === 0 && !pass) { g.setLineDash([2, 6]); g.strokeStyle = c.dash; g.lineWidth = 1.3; trace(i, j, end); g.setLineDash([]); }
        else if (mode === 2 && pass) { g.fillStyle = c.line; g.beginPath(); g.arc(X(P[i]), Y(P[i]), Math.min(1, (j - i) / 12) * thin * 1.5, 0, 7); g.fill(); }
        i = j;
      }
    }
    var back = P[Math.max(0, Math.min(total - 1, end) - 7)], dx = at[0] - back[0], dy = at[1] - back[1], turn = 0;
    if (intro) {   /* nose up while close, with a slow turn to show it off, then line up with the first stroke */
      heading = -1.6 + 0.2 * high * Math.sin((clock - SPIN - CLIMB) * 0.0011) + 2.4 * sink;
    } else if (landing || Math.hypot(dx, dy) > 0.2) {
      var want = landing ? -1.6 : Math.atan2(dy, dx);      /* over the pad: line up with the H */
      turn = Math.atan2(Math.sin(want - heading), Math.cos(want - heading));
      heading += turn * (!flying ? 1 : landing ? 0.07 : 0.13);
    }
    lean += ((intro ? 0.55 * Math.sin(Math.PI * up) - 0.45 * Math.sin(Math.PI * sink) : flying && end < total ? Math.max(-1, Math.min(1, turn)) : 0) - lean) * 0.12;
    push += ((flying && end > 0 && end < total ? 1 : 0) - push) * 0.06;
    drone(c, px, py, heading, lift, high, now);
  }

  function frame(now) {
    raf = 0;
    if (!seen || document.hidden || !animates()) return;
    var dt = last ? Math.min(50, now - last) : 16;
    last = now;
    clock += dt;
    rev = Math.min(1, clock / SPIN) * Math.pow(Math.max(0, Math.min(1, (LANDED - down) / 1500)), 1.5);
    spin += dt * 0.034 * rev;
    if (pos >= total) {
      down += dt;
      if (down >= LANDED) again.hidden = false;
    } else if (clock > TAKEOFF) {
      pos += dt * 0.28 * pace[Math.floor(pos)] * (pos > home ? 0.75 : 1) * Math.max(0.3, Math.min(1, (total - pos) / 110)) * Math.min(1, 0.25 + (clock - TAKEOFF) / 500);
    }
    draw(now);
    if (down < LANDED) raf = requestAnimationFrame(frame);   /* parked: nothing left to animate */
  }
  function wake() { if (!raf && seen && started && animates() && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } }

  function layout() {
    var d = Math.min(window.devicePixelRatio || 1, 2);
    W = cv.clientWidth - 2 * EDGE_X; H = cv.clientHeight - EDGE_T - EDGE_B;
    if (W <= 0) { W = 0; return; }
    DARK.art = LIGHT.art = DARK.big = LIGHT.big = null; px4 = SIZE * d * 1.5; pxBig = CLOSE * d;
    cv.width = Math.round(cv.clientWidth * d); cv.height = Math.round(cv.clientHeight * d);
    g.setTransform(d, 0, 0, d, EDGE_X * d, EDGE_T * d);
    k = Math.min((W - 60) / 60, (H - 112) / 28); ox = W / 2 - 30.5 * k; oy = H / 2 - 1.5 * k - 6;
    if (!animates()) { pos = total; down = LANDED; rev = 0; again.hidden = true; }
    draw(0);
  }

  box.hidden = false;
  layout();
  again.addEventListener("click", function () { pos = 0; down = 0; clock = 0; spin = 0; lean = 0; push = 0; rev = 0; heading = -1.6; again.hidden = true; wake(); });
  window.addEventListener("resize", layout);
  document.addEventListener("visibilitychange", wake);
  new MutationObserver(function () { draw(0); }).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (list) {
      var e = list[list.length - 1];
      seen = e.isIntersecting;
      if (e.intersectionRatio >= 0.75) started = true;
      wake();
    }, { threshold: [0, 0.75] }).observe(box);
  } else { pos = total; down = LANDED; draw(0); }
})();
