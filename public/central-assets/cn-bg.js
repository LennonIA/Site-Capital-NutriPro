/* Fundo tecnológico da Central: rede de pontos conectados + esfera de dados. Canvas leve, pausa em aba oculta,
   respeita "reduzir movimento" (SO) e a chave da Central (localStorage cn-motion=off). */
(function () {
  'use strict';
  var COLORS = ['66,217,208', '25,197,170', '32,134,216'];
  function motionOff() {
    try { if (localStorage.getItem('cn-motion') === 'off') return true; } catch (e) { /* sem storage */ }
    return window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  function make(canvas, opts) {
    opts = opts || {};
    var ctx = canvas.getContext('2d'); if (!ctx) return null;
    var w = 0, h = 0, dpr = Math.min(window.devicePixelRatio || 1, 2), nodes = [], sphere = [], pairs = [], raf = 0, last = 0, ang = 0;
    function size() {
      var r = canvas.getBoundingClientRect(); w = Math.max(1, r.width); h = Math.max(1, r.height);
      canvas.width = w * dpr; canvas.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = Math.round(Math.min(70, Math.max(18, (w * h) / (opts.density || 16000))));
      nodes = []; for (var i = 0; i < n; i++) nodes.push({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - .5) * .18, vy: (Math.random() - .5) * .18, c: COLORS[i % 3] });
      sphere = []; pairs = [];
      if (opts.sphere) {
        var N = w < 520 ? 90 : 170, ga = Math.PI * (3 - Math.sqrt(5));
        for (var k = 0; k < N; k++) { var y = 1 - (k / (N - 1)) * 2, rr = Math.sqrt(1 - y * y), th = ga * k; sphere.push({ x: Math.cos(th) * rr, y: y, z: Math.sin(th) * rr }); }
        for (var a = 0; a < N; a++) for (var b = a + 1; b < N; b++) { var dx = sphere[a].x - sphere[b].x, dy = sphere[a].y - sphere[b].y, dz = sphere[a].z - sphere[b].z; if (dx * dx + dy * dy + dz * dz < .16) pairs.push([a, b]); }
      }
    }
    function frame(t) {
      ctx.clearRect(0, 0, w, h);
      var i, j, a, b, d;
      for (i = 0; i < nodes.length; i++) { a = nodes[i]; a.x += a.vx; a.y += a.vy; if (a.x < 0 || a.x > w) a.vx *= -1; if (a.y < 0 || a.y > h) a.vy *= -1; }
      var maxD = Math.min(150, w * .22);
      for (i = 0; i < nodes.length; i++) {
        a = nodes[i];
        for (j = i + 1; j < nodes.length; j++) { b = nodes[j]; d = Math.hypot(a.x - b.x, a.y - b.y); if (d < maxD) { ctx.strokeStyle = 'rgba(' + a.c + ',' + (0.16 * (1 - d / maxD)).toFixed(3) + ')'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); } }
        ctx.fillStyle = 'rgba(' + a.c + ',.55)'; ctx.beginPath(); ctx.arc(a.x, a.y, 1.5, 0, 6.283); ctx.fill();
      }
      if (sphere.length) {
        var R = Math.min(h * .46, w * .3), cx = w * (opts.sx || .8), cy = h * .5, ca = Math.cos(ang), sa = Math.sin(ang), P = [];
        for (i = 0; i < sphere.length; i++) { var s = sphere[i], x = s.x * ca + s.z * sa, z = -s.x * sa + s.z * ca, p = 1 / (1.7 - z * .5); P.push({ x: cx + x * R * p * 1.5, y: cy + s.y * R * p * 1.5, z: z }); }
        for (i = 0; i < pairs.length; i++) { a = P[pairs[i][0]]; b = P[pairs[i][1]]; var al = .05 + .16 * ((a.z + b.z + 2) / 4); ctx.strokeStyle = 'rgba(66,217,208,' + al.toFixed(3) + ')'; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
        for (i = 0; i < P.length; i++) { var q = P[i], r = 1 + (q.z + 1) * .9; ctx.fillStyle = 'rgba(66,217,208,' + (.25 + (q.z + 1) * .32).toFixed(3) + ')'; ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, 6.283); ctx.fill(); }
        ang += .0035;
      }
    }
    function loop(t) { raf = requestAnimationFrame(loop); if (t - last < 33) return; last = t; frame(t); }
    function start() { stop(); size(); frame(0); if (!motionOff() && !document.hidden) raf = requestAnimationFrame(loop); }
    function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }
    window.addEventListener('resize', start);
    document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); else start(); });
    start();
    return { restart: start };
  }
  window.CnBg = { make: make, motionOff: motionOff };
})();
