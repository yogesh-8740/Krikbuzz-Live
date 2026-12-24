/* Krikbuzz Live - Live Win Probability Meter & SVG Manhattan Chart */
(function () {
  var MATCH_ID = 'demo';
  var POLL_MS = 3000;
  var mode = 'auto'; // 'auto' | 'inn1' | 'inn2' | 'both'
  var latestCard = null;
  var timerId = null;

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function computeWinProb(sc) {
    var teamA = sc.teamA || 'India';
    var teamB = sc.teamB || 'Australia';
    var inn = sc.currentInnings === 2 ? 2 : 1;
    var wicketsLeft = clamp(10 - (sc.wickets || 0), 0, 10);
    var legalBalls = clamp(sc.legalBalls || 0, 0, 120);
    var battingIsA = (sc.battingTeam || teamA).toLowerCase() === teamA.toLowerCase();

    var battingProb = 50;
    var subText = '';

    if (inn === 1) {
      var crr = legalBalls > 0 ? (sc.runs * 6) / legalBalls : 8.0;
      var projected = Math.round(sc.runs + ((120 - legalBalls) / 6) * (crr * (0.55 + 0.045 * wicketsLeft)));
      projected = clamp(projected, sc.runs, 280);
      var diff = projected - 165;
      battingProb = clamp(Math.round(50 + diff * 0.55 + (wicketsLeft - 5) * 1.4), 12, 88);
      subText = (sc.battingTeam || teamA) + ' projected ~' + projected + ' · ' + wicketsLeft + ' wkts in hand';
    } else {
      var target = sc.target || ((sc.innings1 && sc.innings1.runs ? sc.innings1.runs : 0) + 1);
      var need = Math.max(0, sc.runsNeeded !== null && sc.runsNeeded !== undefined ? sc.runsNeeded : (target - sc.runs));
      var rem = Math.max(0, sc.ballsRemaining !== null && sc.ballsRemaining !== undefined ? sc.ballsRemaining : (120 - legalBalls));

      if (need === 0) {
        battingProb = 100;
        subText = (sc.battingTeam || teamB) + ' won the chase';
      } else if (rem === 0 || wicketsLeft === 0) {
        battingProb = 0;
        subText = (sc.bowlingTeam || teamA) + ' defended the target';
      } else {
        var rrr = (need * 6) / rem;
        var resource = (rem / 120) * (wicketsLeft / 10);
        var pressure = rrr - 8.4;
        battingProb = clamp(Math.round(52 - pressure * 7.8 + (wicketsLeft - 5) * 4.2 + resource * 16), 3, 97);
        subText = 'Need ' + need + ' off ' + rem + ' balls · RRR ' + rrr.toFixed(2);
      }
    }

    var probA = battingIsA ? battingProb : 100 - battingProb;
    var probB = 100 - probA;
    return { teamA: teamA, teamB: teamB, probA: probA, probB: probB, subText: subText };
  }

  function ensureCard() {
    var existing = document.getElementById('kb-insights-card');
    if (existing) return existing;

    var anchor = document.querySelector('.scoreboard-card') || document.querySelector('#main-content') || document.body;
    var card = document.createElement('section');
    card.id = 'kb-insights-card';
    card.className = 'kb-insights-card';
    card.setAttribute('aria-label', 'Win Probability and Runs per Over');
    card.innerHTML = [
      '<div class="kb-wp-header">',
      '  <span class="kb-wp-title">Live Win Probability</span>',
      '  <span id="kb-wp-sub" class="kb-wp-sub">Waiting for live scorecard...</span>',
      '</div>',
      '<div class="kb-wp-teams">',
      '  <div class="kb-wp-side kb-wp-left">',
      '    <span id="kb-wp-team-a" class="kb-wp-name">IND</span>',
      '    <span id="kb-wp-pct-a" class="kb-wp-pct">50%</span>',
      '  </div>',
      '  <div class="kb-wp-side kb-wp-right">',
      '    <span id="kb-wp-pct-b" class="kb-wp-pct">50%</span>',
      '    <span id="kb-wp-team-b" class="kb-wp-name">AUS</span>',
      '  </div>',
      '</div>',
      '<div class="kb-wp-track">',
      '  <div id="kb-wp-bar-a" class="kb-wp-bar-a" style="width:50%"></div>',
      '  <div id="kb-wp-bar-b" class="kb-wp-bar-b"></div>',
      '  <div class="kb-wp-mid"></div>',
      '</div>',
      '<div class="kb-divider"></div>',
      '<div class="kb-chart-head">',
      '  <span class="kb-chart-title">Manhattan · Runs per Over</span>',
      '  <div class="kb-chart-controls" role="group" aria-label="Innings view">',
      '    <button type="button" class="kb-mode-btn active" data-kb-mode="auto">Live</button>',
      '    <button type="button" class="kb-mode-btn" data-kb-mode="inn1">Inn 1</button>',
      '    <button type="button" class="kb-mode-btn" data-kb-mode="inn2">Inn 2</button>',
      '    <button type="button" class="kb-mode-btn" data-kb-mode="both">Compare</button>',
      '  </div>',
      '</div>',
      '<div class="kb-chart-wrap">',
      '  <svg id="kb-manhattan-svg" class="kb-chart-svg" viewBox="0 0 760 170" preserveAspectRatio="xMidYMid meet"></svg>',
      '</div>',
      '<div class="kb-chart-legend">',
      '  <div class="kb-legend-items">',
      '    <span><span class="kb-legend-dot" style="background:#38bdf8"></span>Inn 1 Runs</span>',
      '    <span><span class="kb-legend-dot" style="background:#fbbf24"></span>Inn 2 Runs</span>',
      '    <span><span class="kb-legend-dot" style="background:#f43f5e"></span>Wicket</span>',
      '  </div>',
      '  <span id="kb-chart-tip" class="kb-tooltip">Hover or tap any over for details</span>',
      '</div>'
    ].join('');

    if (anchor.classList && anchor.classList.contains('scoreboard-card') && anchor.parentNode) {
      anchor.parentNode.insertBefore(card, anchor.nextSibling);
    } else if (anchor.firstChild) {
      anchor.insertBefore(card, anchor.firstChild.nextSibling);
    } else {
      anchor.appendChild(card);
    }

    var btns = card.querySelectorAll('[data-kb-mode]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function () {
        mode = this.getAttribute('data-kb-mode');
        for (var j = 0; j < btns.length; j++) {
          btns[j].classList.toggle('active', btns[j] === this);
        }
        if (latestCard) renderManhattan(latestCard);
      });
    }

    return card;
  }

  function svgEl(tag, attrs) {
    var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (var k in attrs) {
      if (Object.prototype.hasOwnProperty.call(attrs, k)) {
        el.setAttribute(k, String(attrs[k]));
      }
    }
    return el;
  }

  function indexOvers(list) {
    var map = {};
    if (!Array.isArray(list)) return map;
    for (var i = 0; i < list.length; i++) {
      map[list[i].over] = list[i];
    }
    return map;
  }

  function renderWinProb(sc) {
    var wp = computeWinProb(sc);
    var shortA = wp.teamA.slice(0, 3).toUpperCase();
    var shortB = wp.teamB.slice(0, 3).toUpperCase();

    var elTeamA = document.getElementById('kb-wp-team-a');
    var elTeamB = document.getElementById('kb-wp-team-b');
    var elPctA = document.getElementById('kb-wp-pct-a');
    var elPctB = document.getElementById('kb-wp-pct-b');
    var elBarA = document.getElementById('kb-wp-bar-a');
    var elSub = document.getElementById('kb-wp-sub');

    if (elTeamA) elTeamA.textContent = shortA;
    if (elTeamB) elTeamB.textContent = shortB;
    if (elPctA) elPctA.textContent = wp.probA + '%';
    if (elPctB) elPctB.textContent = wp.probB + '%';
    if (elBarA) elBarA.style.width = wp.probA + '%';
    if (elSub) elSub.textContent = wp.subText;
  }

  function renderManhattan(sc) {
    var svg = document.getElementById('kb-manhattan-svg');
    var tip = document.getElementById('kb-chart-tip');
    if (!svg) return;

    while (svg.firstChild) svg.removeChild(svg.firstChild);

    var inn1 = indexOvers(sc.innings1 && sc.innings1.overSummaries);
    var inn2 = indexOvers(sc.innings2 && sc.innings2.overSummaries);
    var view = mode === 'auto' ? (sc.currentInnings === 2 ? 'inn2' : 'inn1') : mode;

    var maxRuns = 12;
    for (var ov = 1; ov <= 20; ov++) {
      if ((view === 'inn1' || view === 'both') && inn1[ov] && inn1[ov].runs > maxRuns) maxRuns = inn1[ov].runs;
      if ((view === 'inn2' || view === 'both') && inn2[ov] && inn2[ov].runs > maxRuns) maxRuns = inn2[ov].runs;
    }
    maxRuns = Math.ceil(maxRuns / 4) * 4;

    var W = 760;
    var H = 170;
    var padL = 28;
    var padR = 10;
    var padT = 22;
    var padB = 24;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;
    var slotW = plotW / 20;

    // Grid lines
    var steps = 4;
    for (var s = 0; s <= steps; s++) {
      var val = Math.round((maxRuns / steps) * s);
      var y = padT + plotH - (plotH * s) / steps;
      svg.appendChild(svgEl('line', {
        x1: padL, y1: y, x2: W - padR, y2: y,
        stroke: 'rgba(148,163,184,0.14)', 'stroke-width': 1
      }));
      var lbl = svgEl('text', {
        x: padL - 6, y: y + 3, 'text-anchor': 'end',
        fill: '#64748b', 'font-size': 10
      });
      lbl.textContent = String(val);
      svg.appendChild(lbl);
    }

    function drawBar(overData, x, w, fill, labelPrefix) {
      if (!overData) return;
      var h = Math.max(overData.runs > 0 ? 4 : 2, (overData.runs / maxRuns) * plotH);
      var y = padT + plotH - h;
      var rect = svgEl('rect', {
        x: x, y: y, width: w, height: h, rx: 3,
        fill: fill, class: 'kb-bar-rect',
        opacity: overData.completed ? 0.94 : 0.62
      });
      var info = labelPrefix + ' Over ' + overData.over + ' · ' + overData.runs + ' runs' +
        (overData.wickets ? ' · ' + overData.wickets + (overData.wickets === 1 ? ' wicket' : ' wickets') : '') +
        (overData.completed ? '' : ' (live)');
      rect.addEventListener('mouseenter', function () { if (tip) tip.textContent = info; });
      rect.addEventListener('click', function () { if (tip) tip.textContent = info; });
      svg.appendChild(rect);

      var wk = overData.wickets || 0;
      for (var d = 0; d < wk; d++) {
        svg.appendChild(svgEl('circle', {
          cx: x + w / 2,
          cy: Math.max(7, y - 6 - d * 9),
          r: 3.6,
          fill: '#f43f5e',
          stroke: '#0f172a',
          'stroke-width': 1
        }));
      }
    }

    for (var i = 1; i <= 20; i++) {
      var xBase = padL + (i - 1) * slotW;
      if (view === 'both') {
        var bw = Math.max(6, (slotW - 8) / 2);
        drawBar(inn1[i], xBase + 2, bw, '#38bdf8', 'Inn 1');
        drawBar(inn2[i], xBase + 4 + bw, bw, '#fbbf24', 'Inn 2');
      } else if (view === 'inn2') {
        drawBar(inn2[i], xBase + 5, slotW - 10, '#fbbf24', 'Inn 2');
      } else {
        drawBar(inn1[i], xBase + 5, slotW - 10, '#38bdf8', 'Inn 1');
      }

      var xLbl = svgEl('text', {
        x: xBase + slotW / 2, y: H - 6, 'text-anchor': 'middle',
        fill: '#94a3b8', 'font-size': 10
      });
      xLbl.textContent = String(i);
      svg.appendChild(xLbl);
    }
  }

  function pollScorecard() {
    if (document.hidden) return;
    fetch('/api/matches/' + MATCH_ID + '/scorecard', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.scorecard) return;
        latestCard = data.scorecard;
        ensureCard();
        renderWinProb(latestCard);
        renderManhattan(latestCard);
      })
      .catch(function () {});
  }

  function init() {
    ensureCard();
    pollScorecard();
    if (timerId) clearInterval(timerId);
    timerId = setInterval(pollScorecard, POLL_MS);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) pollScorecard();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
