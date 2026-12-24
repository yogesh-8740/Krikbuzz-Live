/* Krikbuzz Live - Cumulative Worm Chart, Over Strip & Floating Crowd Reactions */
(function () {
  var MATCH_ID = 'demo';
  var POLL_MS = 3500;
  var lastBurstAt = 0;

  function svgEl(tag, attrs) {
    var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (var k in attrs) {
      if (Object.prototype.hasOwnProperty.call(attrs, k)) {
        el.setAttribute(k, String(attrs[k]));
      }
    }
    return el;
  }

  function ensureExtrasCard() {
    var existing = document.getElementById('kb-extras-card');
    if (existing) return existing;

    var anchor =
      document.getElementById('kb-insights-card') ||
      document.querySelector('.scoreboard-card') ||
      document.querySelector('#main-content') ||
      document.body;

    var card = document.createElement('section');
    card.id = 'kb-extras-card';
    card.className = 'kb-extras-card';
    card.setAttribute('aria-label', 'Run Worm Chart and Over Summary');
    card.innerHTML = [
      '<div class="kb-ex-head">',
      '  <span class="kb-ex-title">Run Progression Worm</span>',
      '  <span id="kb-worm-sub" class="kb-ex-sub">Inn 1 (cyan) vs Inn 2 (gold) cumulative runs</span>',
      '</div>',
      '<svg id="kb-worm-svg" class="kb-worm-svg" viewBox="0 0 760 155" preserveAspectRatio="xMidYMid meet"></svg>',
      '<div class="kb-over-strip-wrap">',
      '  <div class="kb-ex-head" style="margin-bottom:8px;">',
      '    <span class="kb-ex-title">Over-by-Over Strip</span>',
      '    <span id="kb-strip-sub" class="kb-ex-sub">Latest overs</span>',
      '  </div>',
      '  <div id="kb-over-strip" class="kb-over-strip"></div>',
      '</div>'
    ].join('');

    if (anchor.parentNode) {
      anchor.parentNode.insertBefore(card, anchor.nextSibling);
    } else {
      document.body.appendChild(card);
    }
    return card;
  }

  function buildCumulative(overSummaries) {
    if (!Array.isArray(overSummaries) || overSummaries.length === 0) return [];
    var sorted = overSummaries.slice().sort(function (a, b) { return a.over - b.over; });
    var total = 0;
    var pts = [{ over: 0, total: 0, wickets: 0 }];
    for (var i = 0; i < sorted.length; i++) {
      total += sorted[i].runs || 0;
      pts.push({
        over: sorted[i].over,
        total: total,
        wickets: sorted[i].wickets || 0
      });
    }
    return pts;
  }

  function renderWorm(sc) {
    var svg = document.getElementById('kb-worm-svg');
    if (!svg) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    var pts1 = buildCumulative(sc.innings1 && sc.innings1.overSummaries);
    var pts2 = buildCumulative(sc.innings2 && sc.innings2.overSummaries);

    var maxY = 40;
    var i;
    for (i = 0; i < pts1.length; i++) if (pts1[i].total > maxY) maxY = pts1[i].total;
    for (i = 0; i < pts2.length; i++) if (pts2[i].total > maxY) maxY = pts2[i].total;
    maxY = Math.ceil(maxY / 20) * 20;

    var W = 760;
    var H = 155;
    var padL = 34;
    var padR = 12;
    var padT = 16;
    var padB = 22;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;

    function xAt(over) { return padL + (over / 20) * plotW; }
    function yAt(runs) { return padT + plotH - (runs / maxY) * plotH; }

    for (var g = 0; g <= 4; g++) {
      var val = Math.round((maxY / 4) * g);
      var y = yAt(val);
      svg.appendChild(svgEl('line', {
        x1: padL, y1: y, x2: W - padR, y2: y,
        stroke: 'rgba(148,163,184,0.14)', 'stroke-width': 1
      }));
      var txt = svgEl('text', {
        x: padL - 6, y: y + 3, 'text-anchor': 'end',
        fill: '#64748b', 'font-size': 10
      });
      txt.textContent = String(val);
      svg.appendChild(txt);
    }

    for (var ov = 0; ov <= 20; ov += 2) {
      var ox = xAt(ov);
      var ol = svgEl('text', {
        x: ox, y: H - 5, 'text-anchor': 'middle',
        fill: '#94a3b8', 'font-size': 10
      });
      ol.textContent = String(ov);
      svg.appendChild(ol);
    }

    function drawLine(pts, color) {
      if (pts.length < 2) return;
      var d = '';
      for (var k = 0; k < pts.length; k++) {
        d += (k === 0 ? 'M' : ' L') + xAt(pts[k].over).toFixed(1) + ',' + yAt(pts[k].total).toFixed(1);
      }
      svg.appendChild(svgEl('path', {
        d: d, fill: 'none', stroke: color, 'stroke-width': 3,
        'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      }));

      for (var m = 1; m < pts.length; m++) {
        if (pts[m].wickets > 0) {
          svg.appendChild(svgEl('circle', {
            cx: xAt(pts[m].over), cy: yAt(pts[m].total),
            r: 4.5, fill: '#f43f5e', stroke: '#0f172a', 'stroke-width': 1.4
          }));
        }
      }
    }

    drawLine(pts1, '#38bdf8');
    drawLine(pts2, '#fbbf24');

    var sub = document.getElementById('kb-worm-sub');
    if (sub) {
      var r1 = sc.innings1 ? (sc.innings1.runs + '/' + sc.innings1.wickets) : '0/0';
      var r2 = sc.innings2 && sc.innings2.legalBalls > 0 ? (sc.innings2.runs + '/' + sc.innings2.wickets) : 'Yet to bat';
      sub.textContent = 'Inn 1: ' + r1 + '  |  Inn 2: ' + r2;
    }
  }

  function renderOverStrip(sc) {
    var strip = document.getElementById('kb-over-strip');
    var sub = document.getElementById('kb-strip-sub');
    if (!strip) return;

    var activeInn = sc.currentInnings === 2 ? sc.innings2 : sc.innings1;
    var list = activeInn && Array.isArray(activeInn.overSummaries) ? activeInn.overSummaries.slice() : [];
    list.sort(function (a, b) { return b.over - a.over; });

    strip.innerHTML = '';
    if (list.length === 0) {
      strip.innerHTML = '<span class="kb-ex-sub">Waiting for the first over...</span>';
      return;
    }

    if (sub) {
      sub.textContent = 'Inn ' + (sc.currentInnings === 2 ? '2' : '1') + ' - ' + (sc.battingTeam || '') + ' (' + list.length + ' overs)';
    }

    for (var i = 0; i < list.length; i++) {
      var ov = list[i];
      var pill = document.createElement('div');
      var cls = 'kb-over-pill';
      if (ov.wickets > 0) cls += ' kb-wkt';
      else if (ov.runs >= 12) cls += ' kb-big';
      if (!ov.completed) cls += ' kb-live';
      pill.className = cls;

      var meta = ov.wickets > 0
        ? '<span class="kb-ov-wkt-tag">' + ov.wickets + (ov.wickets === 1 ? ' wkt' : ' wkts') + '</span>'
        : (ov.completed ? 'Done' : 'Live');

      pill.innerHTML =
        '<div class="kb-ov-num">Ov ' + ov.over + '</div>' +
        '<div class="kb-ov-runs">' + ov.runs + 'r</div>' +
        '<div class="kb-ov-meta">' + meta + '</div>';
      strip.appendChild(pill);
    }
  }

  function spawnBurst(label) {
    var layer = document.getElementById('kb-react-layer');
    if (!layer) return;
    var count = 5;
    for (var i = 0; i < count; i++) {
      var el = document.createElement('div');
      el.className = 'kb-float-emoji';
      el.textContent = label;
      var rightOffset = 20 + Math.random() * 140;
      var drift1 = (Math.random() - 0.5) * 60;
      var drift2 = (Math.random() - 0.5) * 110;
      el.style.right = rightOffset.toFixed(0) + 'px';
      el.style.setProperty('--kb-drift', drift1.toFixed(0) + 'px');
      el.style.setProperty('--kb-drift2', drift2.toFixed(0) + 'px');
      el.style.animationDelay = (i * 0.08).toFixed(2) + 's';
      layer.appendChild(el);
      (function (node) {
        setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 2300);
      })(el);
    }
  }

  function ensureReactionDock() {
    if (document.getElementById('kb-react-dock')) return;

    var layer = document.createElement('div');
    layer.id = 'kb-react-layer';
    layer.className = 'kb-react-layer';
    document.body.appendChild(layer);

    var dock = document.createElement('div');
    dock.id = 'kb-react-dock';
    dock.className = 'kb-react-dock';
    dock.setAttribute('aria-label', 'Live crowd reactions');

    var items = [
      { label: '\uD83D\uDD25', title: 'Fire' },
      { label: '6\uFE0F\u20E3', title: 'Six!' },
      { label: '\uD83D\uDC4F', title: 'Clap' },
      { label: '\uD83D\uDE31', title: 'Wicket shock' }
    ];

    for (var i = 0; i < items.length; i++) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kb-react-btn';
      btn.textContent = items[i].label;
      btn.title = items[i].title;
      btn.setAttribute('aria-label', items[i].title);
      (function (txt) {
        btn.addEventListener('click', function () {
          var now = Date.now();
          if (now - lastBurstAt < 250) return;
          lastBurstAt = now;
          spawnBurst(txt);
        });
      })(items[i].label);
      dock.appendChild(btn);
    }

    document.body.appendChild(dock);
  }

  function poll() {
    if (document.hidden) return;
    fetch('/api/matches/' + MATCH_ID + '/scorecard', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.scorecard) return;
        ensureExtrasCard();
        renderWorm(data.scorecard);
        renderOverStrip(data.scorecard);
      })
      .catch(function () {});
  }

  function init() {
    ensureExtrasCard();
    ensureReactionDock();
    poll();
    setInterval(poll, POLL_MS);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) poll();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
