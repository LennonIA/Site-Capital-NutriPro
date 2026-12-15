/* Fundo tecnológico da Central: rede de pontos conectados + esfera de dados. Canvas leve, pausa em aba oculta,
   respeita "reduzir movimento" (SO) e a chave da Central (localStorage cn-motion=off). */
(function () {
  'use strict';
  var COLORS = ['66,217,208', '25,197,170', '32,134,216'];

  /* Mapa do Brasil (contorno simplificado, lon/lat) + capitais. Ilustração, não cartografia oficial. */
  var BR = [[-51.6,4.2],[-50.0,1.9],[-50.7,0.0],[-49.0,-0.3],[-48.5,-1.3],[-47.3,-0.6],[-44.3,-2.5],[-41.8,-2.9],[-38.5,-3.7],[-35.3,-5.2],[-35.2,-5.8],[-34.8,-7.1],[-34.9,-8.1],[-35.7,-9.7],[-37.0,-11.0],[-38.5,-13.0],[-39.0,-16.4],[-40.3,-20.3],[-41.9,-22.9],[-43.2,-23.0],[-46.3,-24.0],[-48.5,-25.5],[-48.5,-27.6],[-48.8,-28.5],[-49.7,-29.3],[-52.1,-32.1],[-53.4,-33.7],[-53.4,-32.6],[-54.2,-31.9],[-55.5,-30.9],[-57.1,-30.1],[-56.0,-28.6],[-54.6,-25.6],[-54.3,-24.0],[-55.7,-22.3],[-57.9,-21.7],[-57.9,-20.0],[-57.7,-18.0],[-58.2,-16.3],[-60.4,-13.5],[-65.3,-10.4],[-68.8,-11.0],[-70.6,-11.0],[-73.0,-9.4],[-74.0,-7.5],[-72.5,-6.5],[-70.0,-4.2],[-69.9,-4.2],[-69.6,-1.0],[-69.9,0.6],[-67.5,1.9],[-66.9,1.2],[-67.4,2.2],[-64.0,1.8],[-62.5,3.9],[-60.7,5.2],[-60.0,4.5],[-59.8,3.0],[-58.0,1.8],[-56.5,2.0],[-54.5,2.3],[-52.3,2.3]];
  var CAPS = [['AC',-67.81,-9.97],['AL',-35.74,-9.65],['AP',-51.07,0.03],['AM',-60.02,-3.12],['BA',-38.5,-12.97],['CE',-38.54,-3.73],['ES',-40.34,-20.32],['GO',-49.25,-16.68],['MA',-44.3,-2.53],['MT',-56.1,-15.6],['MS',-54.62,-20.47],['MG',-43.94,-19.92],['PA',-48.5,-1.46],['PB',-34.86,-7.12],['PR',-49.27,-25.43],['PE',-34.88,-8.05],['PI',-42.8,-5.09],['RJ',-43.2,-22.9],['RN',-35.2,-5.79],['RS',-51.23,-30.03],['RO',-63.9,-8.76],['RR',-60.67,2.82],['SC',-48.55,-27.6],['SP',-46.63,-23.55],['SE',-37.07,-10.91],['TO',-48.33,-10.18]];
  var HUB = [-47.93, -15.78]; // Brasília: sede da Capital Nutri
  function inside(x, y, poly) { var c = false; for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) { if (((poly[i][1] > y) !== (poly[j][1] > y)) && (x < (poly[j][0] - poly[i][0]) * (y - poly[i][1]) / (poly[j][1] - poly[i][1]) + poly[i][0])) c = !c; } return c; }

  /* Escudo do logotipo oficial convertido em pontos (lê o PNG original; não o altera). */
  var logoDots = null, logoLoading = false;
  function loadLogo(done) {
    if (logoDots || logoLoading) return; logoLoading = true;
    var img = new Image(); img.onload = function () {
      try {
        var sx = 235, sy = 5, sw = 175, sh = 200, c = document.createElement('canvas'); c.width = sw; c.height = sh;
        var x = c.getContext('2d'); x.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
        var d = x.getImageData(0, 0, sw, sh).data, out = [], step = 5, i, j;
        for (j = 0; j < sh; j += step) for (i = 0; i < sw; i += step) {
          var k = (j * sw + i) * 4, a = d[k + 3]; if (a < 140) continue;
          var r = d[k], g = d[k + 1], b = d[k + 2]; if (r > 236 && g > 236 && b > 236) continue;
          var m = .42; out.push({ x: i / sw - .5, y: j / sh - .5, c: 'rgb(' + Math.round(r + (255 - r) * m) + ',' + Math.round(g + (255 - g) * m) + ',' + Math.round(b + (255 - b) * m) + ')' });
        }
        logoDots = out;
      } catch (e) { logoDots = []; }
      done && done();
    }; img.onerror = function () { logoDots = []; }; img.src = '/assets/img/logo-capital-nutri.png';
  }
  function motionOff() {
    try { if (localStorage.getItem('cn-motion') === 'off') return true; } catch (e) { /* sem storage */ }
    return window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  function make(canvas, opts) {
    opts = opts || {};
    var ctx = canvas.getContext('2d'); if (!ctx) return null;
    var mapSc = 8, mapPoly = [], mapDots = [], mapNodes = [], mapLinks = [], hubP = null, w = 0, h = 0, dpr = Math.min(window.devicePixelRatio || 1, 2), nodes = [], sphere = [], pairs = [], raf = 0, last = 0, ang = 0;
    function size() {
      var r = canvas.getBoundingClientRect(); w = Math.max(1, r.width); h = Math.max(1, r.height);
      canvas.width = w * dpr; canvas.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = Math.round(Math.min(70, Math.max(18, (w * h) / (opts.density || 16000))));
      nodes = []; for (var i = 0; i < n; i++) nodes.push({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - .5) * .18, vy: (Math.random() - .5) * .18, c: COLORS[i % 3] });
      sphere = []; pairs = []; mapPoly = []; mapDots = []; mapNodes = []; mapLinks = []; hubP = null;
      if (opts.map) { buildMap(); loadLogo(function () { if (motionOff()) frame(0); }); }
      if (opts.sphere) {
        var N = w < 520 ? 90 : 170, ga = Math.PI * (3 - Math.sqrt(5));
        for (var k = 0; k < N; k++) { var y = 1 - (k / (N - 1)) * 2, rr = Math.sqrt(1 - y * y), th = ga * k; sphere.push({ x: Math.cos(th) * rr, y: y, z: Math.sin(th) * rr }); }
        for (var a = 0; a < N; a++) for (var b = a + 1; b < N; b++) { var dx = sphere[a].x - sphere[b].x, dy = sphere[a].y - sphere[b].y, dz = sphere[a].z - sphere[b].z; if (dx * dx + dy * dy + dz * dz < .16) pairs.push([a, b]); }
      }
    }

    function buildMap() {
      var KX = Math.cos(15 * Math.PI / 180), spanX = 40 * KX, spanY = 39.4;
      var H = Math.min(h * (opts.mapScale || .92), w * .6), sc = H / spanY;
      if (spanX * sc > w * .62) sc = w * .62 / spanX;
      var ox = w * (opts.mx || .8) - spanX * sc / 2, oy = (h - spanY * sc) * (opts.my == null ? .5 : opts.my);
      var P = function (lon, lat) { return { x: ox + (lon + 74) * KX * sc, y: oy + (5.3 - lat) * sc }; };
      var step = Math.max(5.5, sc * .85), x, y;
      for (x = ox; x < ox + spanX * sc; x += step) for (y = oy; y < oy + spanY * sc; y += step) {
        var lon = (x - ox) / (KX * sc) - 74, lat = 5.3 - (y - oy) / sc;
        if (inside(lon, lat, BR)) mapDots.push({ x: x + (Math.random() - .5) * 1.2, y: y + (Math.random() - .5) * 1.2, a: .32 + Math.random() * .4, ph: Math.random() * 6.28 });
      }
      mapSc = sc;
      mapPoly = BR.map(function (c) { return P(c[0], c[1]); });
      hubP = P(HUB[0], HUB[1]);
      mapNodes = CAPS.map(function (c) { var q = P(c[1], c[2]); return { uf: c[0], x: q.x, y: q.y, ph: Math.random() * 6.28 }; });
      mapNodes.forEach(function (n, i) {
        var mx = (n.x + hubP.x) / 2, my = (n.y + hubP.y) / 2, dx = hubP.x - n.x, dy = hubP.y - n.y, len = Math.hypot(dx, dy) || 1;
        mapLinks.push({ a: n, cx: mx - dy / len * len * .18, cy: my + dx / len * len * .18, t: (i / mapNodes.length), sp: .0035 + (i % 5) * .0007 });
      });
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

      if (hubP) {
        var tt = t / 1000, k;
        ctx.beginPath(); mapPoly.forEach(function (q, i) { if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }); ctx.closePath();
        ctx.strokeStyle = 'rgba(66,217,208,.30)'; ctx.lineWidth = 1.2; ctx.stroke(); ctx.fillStyle = 'rgba(32,134,216,.07)'; ctx.fill();
        for (k = 0; k < mapDots.length; k++) { var d0 = mapDots[k]; ctx.fillStyle = 'rgba(66,217,208,' + (d0.a * (0.75 + 0.25 * Math.sin(tt * .8 + d0.ph))).toFixed(3) + ')'; ctx.fillRect(d0.x, d0.y, 2, 2); }
        for (k = 0; k < mapLinks.length; k++) { var L = mapLinks[k]; ctx.strokeStyle = 'rgba(66,217,208,.20)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(hubP.x, hubP.y); ctx.quadraticCurveTo(L.cx, L.cy, L.a.x, L.a.y); ctx.stroke(); }
        for (k = 0; k < mapLinks.length; k++) { var Q = mapLinks[k]; Q.t = (Q.t + (motionOff() ? 0 : Q.sp)) % 1; var u = Q.t, iu = 1 - u, px = iu * iu * hubP.x + 2 * iu * u * Q.cx + u * u * Q.a.x, py = iu * iu * hubP.y + 2 * iu * u * Q.cy + u * u * Q.a.y; ctx.fillStyle = 'rgba(242,247,250,.9)'; ctx.beginPath(); ctx.arc(px, py, 1.7, 0, 6.283); ctx.fill(); }
        for (k = 0; k < mapNodes.length; k++) { var N = mapNodes[k], pr = 0.5 + 0.5 * Math.sin(tt * 1.4 + N.ph); ctx.fillStyle = 'rgba(25,197,170,' + (.45 + pr * .35).toFixed(2) + ')'; ctx.beginPath(); ctx.arc(N.x, N.y, 2.6 + pr * .6, 0, 6.283); ctx.fill(); ctx.strokeStyle = 'rgba(66,217,208,' + (.12 + pr * .12).toFixed(2) + ')'; ctx.beginPath(); ctx.arc(N.x, N.y, 6 + pr * 3, 0, 6.283); ctx.stroke(); }
        var hp = (tt % 2.4) / 2.4, g = ctx.createRadialGradient(hubP.x, hubP.y, 0, hubP.x, hubP.y, 26); g.addColorStop(0, 'rgba(66,217,208,.55)'); g.addColorStop(1, 'rgba(66,217,208,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(hubP.x, hubP.y, 26, 0, 6.283); ctx.fill();
        ctx.strokeStyle = 'rgba(66,217,208,' + (.6 * (1 - hp)).toFixed(2) + ')'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(hubP.x, hubP.y, 6 + hp * 30, 0, 6.283); ctx.stroke();
        if (logoDots && logoDots.length) {
          var S = Math.max(50, mapSc * 4.6), H2 = S * (200 / 175), ds = Math.max(1.1, S / 36);
          for (k = 0; k < logoDots.length; k++) { var Ld = logoDots[k]; ctx.fillStyle = Ld.c; ctx.fillRect(hubP.x + Ld.x * S - ds / 2, hubP.y + Ld.y * H2 - ds / 2, ds, ds); }
        } else { ctx.fillStyle = '#F2F7FA'; ctx.beginPath(); ctx.arc(hubP.x, hubP.y, 4.2, 0, 6.283); ctx.fill(); ctx.fillStyle = '#19C5AA'; ctx.beginPath(); ctx.arc(hubP.x, hubP.y, 2.4, 0, 6.283); ctx.fill(); }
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
