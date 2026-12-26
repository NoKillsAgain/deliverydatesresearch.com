/* DDR homepage map r6 (staged; Gate L6445 D1: promise shown in the filing's own wording from public-sites-r3.json 472a7ab8). */
/* DDR homepage map r4 (staged; fixes Gate L6326 D4, D6, D7; loads node-panels-r8.json for L6327). Big clickable map: every dot opens an info panel.
   Dots: public-sites.json b13143f2 (tracked sites) + dots-osm.json d7884ce5 (small blue OSM dots).
   Panel fields come only from node-panels-r8.json; empty = "Not in a filing yet".
   Energy layer (toggle): energy-r2.json, EIA power plants only (HIFLD lines dropped, D6), loaded on first toggle. */
(function () {
  'use strict';
  var root = document.getElementById('home-map'); if (!root) return;
  var BASE = 'tour/data/';
  var C = { sea: '#071629', land: '#10294b', line: '#2a4f7e', state: '#1d3f68', gold: '#f2a900', dot: '#8db6ea', plant: '#ff8a5b', l345: 'rgba(255,214,120,.75)', l230: 'rgba(255,214,120,.38)' };
  var cv = root.querySelector('canvas'), ctx = cv.getContext('2d');
  var panel = root.querySelector('.hm-panel'), tip = root.querySelector('.hm-tip'), loading = root.querySelector('.hm-loading');
  var W = 0, H = 0, dpr = 1;
  var geo = null, osm = [], osmOps = [], sites = [], panels = null, energy = null, energyOn = false, energyLoading = false;
  var view = { x: 0.5, y: 0.42, k: 1000 }, sel = null, moved = false;
  var wx = function (lon) { return (lon + 180) / 360; };
  var wy = function (lat) { var s = Math.sin(Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var j = function (f) { return fetch(BASE + f).then(function (r) { if (!r.ok) throw new Error(f); return r.json(); }); };

  function outline(sets, q) {
    return sets.map(function (set) {
      var p = new Path2D();
      set.forEach(function (flat) { var x = 0, y = 0; for (var i = 0; i < flat.length; i += 2) { x += flat[i]; y += flat[i + 1]; if (i) p.lineTo(x / q, y / q); else p.moveTo(x / q, y / q); } p.closePath(); });
      return p;
    });
  }
  function size() {
    var r = cv.getBoundingClientRect(); dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width; H = r.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function fitUS() {
    var x0 = wx(-126), x1 = wx(-66), y0 = wy(50.5), y1 = wy(23.5);
    view.k = Math.min(W / (x1 - x0), H / (y1 - y0)); view.x = (x0 + x1) / 2; view.y = (y0 + y1) / 2;
  }
  function fitWorld() { view.k = Math.max(W / (wx(178) - wx(-168)), H / (wy(-54) - wy(73))); view.x = (wx(-168) + wx(178)) / 2; view.y = (wy(73) + wy(-54)) / 2; }
  function T() { return { tx: W / 2 - view.x * view.k, ty: H / 2 - view.y * view.k }; }

  function draw() {
    if (!geo) return;
    var k = view.k, t = T(), tx = t.tx, ty = t.ty;
    ctx.fillStyle = C.sea; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.translate(tx, ty); ctx.scale(k, k);
    ctx.fillStyle = C.land; ctx.strokeStyle = C.line; ctx.lineWidth = 0.8 / k; ctx.lineJoin = 'round';
    geo.world.forEach(function (p) { ctx.fill(p); ctx.stroke(p); });
    if (k > 1100) { ctx.strokeStyle = C.state; ctx.lineWidth = 0.7 / k; geo.states.forEach(function (p) { ctx.stroke(p); }); }
    ctx.restore();
    if (energyOn && energy) {
      energy.plants.forEach(function (p) {
        var x = wx(p[0]) * k + tx, y = wy(p[1]) * k + ty; if (x < -4 || x > W + 4 || y < -4 || y > H + 4) return;
        var r = p[2] >= 1000 ? 3.2 : p[2] >= 100 ? 2.2 : 1.3;
        ctx.fillStyle = C.plant; ctx.globalAlpha = 0.8; ctx.fillRect(x - r, y - r, r * 2, r * 2);
      });
      ctx.globalAlpha = 1;
    }
    var s = k < 1500 ? 1.8 : k < 20000 ? 2.6 : 3.4;
    ctx.fillStyle = C.dot; ctx.globalAlpha = 0.7;
    for (var i = 0; i < osm.length; i++) {
      var sx = osm[i][0] * k + tx, sy = osm[i][1] * k + ty;
      if (sx < -4 || sx > W + 4 || sy < -4 || sy > H + 4) continue;
      ctx.beginPath(); ctx.arc(sx, sy, s / 2, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
    sites.forEach(function (st) {
      var x = wx(st.lon) * k + tx, y = wy(st.lat) * k + ty;
      if (x < -10 || x > W + 10 || y < -10 || y > H + 10) return;
      ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fillStyle = C.gold; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke();
    });
    if (sel) {
      var px = wx(sel.lon) * k + tx, py = wy(sel.lat) * k + ty;
      ctx.beginPath(); ctx.arc(px, py, 13, 0, 7); ctx.strokeStyle = sel.kind === 'osm' ? '#fff' : C.gold; ctx.lineWidth = 2.2; ctx.stroke();
    }
  }

  function hit(mx, my) {
    var k = view.k, t = T(), best = null, bd = 1e9;
    sites.forEach(function (st) { var d = Math.hypot(wx(st.lon) * k + t.tx - mx, wy(st.lat) * k + t.ty - my); if (d < 11 && d < bd) { bd = d; best = { kind: 'site', lon: st.lon, lat: st.lat, s: st, key: st.id }; } });
    if (best) return best;
    for (var i = 0; i < osm.length; i++) { var d = Math.hypot(osm[i][0] * k + t.tx - mx, osm[i][1] * k + t.ty - my); if (d < 7 && d < bd) { bd = d; best = { kind: 'osm', lon: osm[i][2], lat: osm[i][3], i: i, key: 'o' + i }; } }
    return best;
  }

  function fieldHtml(key, label) {
    var rec = panels && panels.dots[key], f = rec && rec[key === key ? label : label];
    return f;
  }
  function openPanel(h) {
    sel = h;
    var P = panels || { fields: { plannedBuild: 'Planned build', futureBuild: 'Future build', currentTenants: 'Current tenants', potentialTenants: 'Potential tenants' }, emptyText: 'Not in a filing yet', dots: {} };
    var rec = P.dots[h.key] || {};
    var html = '<button type="button" class="hm-panel-x" data-panel-close aria-label="Close panel">✕</button>';
    if (h.kind === 'site') {
      var st = h.s;
      html += '<h2>' + esc(st.name) + '</h2><p class="hm-meta">' + esc(st.company || '') + (st.place ? ' · ' + esc(st.place) : '') + '</p>';
      var pr = st.promise;
      // Gate L6445 D1: show the filing's own time phrase (promise.when) and its words (promise.quote), never dateLabel (often a period-end day).
      if (pr && pr.when && pr.src && /^https:\/\/www\.sec\.gov\//.test(pr.src.u || '')) html += '<div class="hm-stage hm-promise">Promised: ' + esc(pr.when) + (pr.quote ? ' · “' + esc(pr.quote) + '”' : '') + ' · <a href="' + esc(pr.src.u) + '" target="_blank" rel="noopener">' + esc(pr.src.l || "Company's SEC filing") + '</a></div>';
      else html += '<div class="hm-stage hm-promise">Promised date: <span class="empty">Not in a filing yet</span></div>';
      if (st.stageName) html += '<div class="hm-stage">Stage: ' + esc(st.stageName) + (st.stageSrc && /^https:\/\//.test(st.stageSrc.u) ? ' · <a href="' + esc(st.stageSrc.u) + '" target="_blank" rel="noopener">' + esc(st.stageSrc.l) + '</a>' : '') + '</div>';
    } else {
      var d = osm[h.i];
      html += '<h2>' + esc(d[5] || 'Data center mapped in OpenStreetMap') + '</h2><p class="hm-meta">' + (d[4] ? esc(d[4]) + ' · ' : '') + 'Small blue dot</p>';
    }
    ['plannedBuild', 'futureBuild', 'currentTenants', 'potentialTenants'].forEach(function (f) {
      var v = rec[f];
      html += '<div class="hm-field"><b>' + esc(P.fields[f] || f) + '</b>';
      if (v && v.text) {
        html += '<span>' + esc(v.text) + '</span>';
        if (v.cite) html += '<small>Source: ' + (/^https:\/\//.test(v.cite.url || '') ? '<a href="' + esc(v.cite.url) + '" target="_blank" rel="noopener">' + esc(v.cite.label) + '</a>' : esc(v.cite.label)) + (v.cite.accession ? ' · Accession ' + esc(v.cite.accession) : '') + '</small>';
      } else html += '<span class="empty">' + esc(P.emptyText || 'Not in a filing yet') + '</span>';
      html += '</div>';
    });
    if (h.kind === 'osm') html += '<p class="hm-src">Dot location: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL)</p>';
    html += '<p class="hm-nia">Not investment advice.</p>';
    panel.innerHTML = html; panel.setAttribute('open', '');
    panel.querySelector('[data-panel-close]').addEventListener('click', closePanel);
    draw();
  }
  function closePanel() { sel = null; panel.removeAttribute('open'); draw(); cv.focus({ preventScroll: true }); }

  function setEnergy(on) {
    var btn = root.querySelector('[data-energy]');
    if (on && !energy && !energyLoading) {
      energyLoading = true; btn.textContent = 'Energy layer: loading…';
      j('energy-r2.json').then(function (e) { energy = e; energyLoading = false; energyOn = true; btn.textContent = 'Energy layer: on'; btn.setAttribute('aria-pressed', 'true'); root.querySelector('[data-energy-legend]').hidden = false; draw(); })
        .catch(function () { energyLoading = false; btn.textContent = 'Energy layer: could not load'; });
      return;
    }
    energyOn = on; btn.textContent = on ? 'Energy layer: on' : 'Energy layer: off'; btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    root.querySelector('[data-energy-legend]').hidden = !on; draw();
  }

  // pointer: drag to pan, click to open
  var down = null, pts = {};
  cv.addEventListener('pointerdown', function (e) { pts[e.pointerId] = [e.clientX, e.clientY]; down = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; moved = false; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', function (e) {
    if (down && pts[e.pointerId]) {
      var dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (Math.hypot(dx, dy) > 4) moved = true;
      if (moved) { view.x = down.vx - dx / view.k; view.y = down.vy - dy / view.k; draw(); tip.style.display = 'none'; }
      return;
    }
    if (e.pointerType === 'mouse') {
      var r = cv.getBoundingClientRect(), h = hit(e.clientX - r.left, e.clientY - r.top);
      if (h) { tip.textContent = h.kind === 'site' ? h.s.name : (osm[h.i][5] || 'Data center (OpenStreetMap)'); tip.style.display = 'block'; tip.style.left = (e.clientX - r.left + 12) + 'px'; tip.style.top = (e.clientY - r.top + 12) + 'px'; cv.style.cursor = 'pointer'; }
      else { tip.style.display = 'none'; cv.style.cursor = 'grab'; }
    }
  });
  cv.addEventListener('pointerup', function (e) {
    delete pts[e.pointerId];
    if (down && !moved) { var r = cv.getBoundingClientRect(), h = hit(e.clientX - r.left, e.clientY - r.top); if (h) openPanel(h); else if (sel) closePanel(); }
    down = null;
  });
  cv.addEventListener('wheel', function (e) { e.preventDefault(); zoom(e.deltaY < 0 ? 1.25 : 0.8); }, { passive: false });
  function zoom(f) { view.k = Math.max(W / 2, Math.min(view.k * f, 4e6)); draw(); }
  root.querySelector('[data-zin]').addEventListener('click', function () { zoom(1.6); });
  root.querySelector('[data-zout]').addEventListener('click', function () { zoom(1 / 1.6); });
  root.querySelector('[data-us]').addEventListener('click', function () { fitUS(); draw(); });
  root.querySelector('[data-world]').addEventListener('click', function () { fitWorld(); draw(); });
  root.querySelector('[data-energy]').addEventListener('click', function () { setEnergy(!energyOn); });
  var ex = document.querySelector('[data-explore-map]'); if (ex) ex.addEventListener('click', function (e) { e.preventDefault(); root.scrollIntoView({ behavior: 'smooth', block: 'center' }); cv.focus({ preventScroll: true }); });
  cv.addEventListener('keydown', function (e) {
    var m = { ArrowLeft: [70, 0], ArrowRight: [-70, 0], ArrowUp: [0, 70], ArrowDown: [0, -70] }[e.key];
    if (m) { e.preventDefault(); view.x -= m[0] / view.k; view.y -= m[1] / view.k; draw(); }
    else if (e.key === '+' || e.key === '=') zoom(1.6); else if (e.key === '-') zoom(1 / 1.6);
    else if (e.key === 'Escape' && sel) closePanel();
  });
  window.addEventListener('resize', function () { size(); draw(); });

  size();
  Promise.all([j('borders.json'), j('dots-osm.json'), j('public-sites-r3.json'), j('node-panels-r8.json')]).then(function (a) {
    geo = { world: outline(a[0].world, a[0].q), states: outline(a[0].states, a[0].q) };
    var ops = a[1].ops || [];
    osm = a[1].p.map(function (d) { return [wx(d[0]), wy(d[1]), d[0], d[1], d[2] >= 0 ? ops[d[2]] : '', d[3] || '']; });
    sites = a[2].sites; panels = a[3];
    fitUS(); if (loading) loading.style.display = 'none'; draw();
    root.setAttribute('data-ready', '1');
  }).catch(function (e) { if (loading) loading.textContent = 'The map could not load.'; console.error(e); });
  window.DDRHomeMap = { open: function (key) { var s = sites.find(function (x) { return x.id === key; }); if (s) openPanel({ kind: 'site', lon: s.lon, lat: s.lat, s: s, key: s.id }); }, state: function () { return { sel: sel && sel.key, energyOn: energyOn, k: view.k }; } };
})();
