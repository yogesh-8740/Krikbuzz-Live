/* Krikbuzz Live - Persistent Inline SVG Flags & Player Avatars */
(function () {
  var CACHE_KEY = 'kb_player_avatars_v1';
  var avatarCache = {};
  var inflight = {};

  try {
    avatarCache = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {};
  } catch (e) {
    avatarCache = {};
  }

  function saveCache() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(avatarCache)); } catch (e) {}
  }

  var PLAYERS = {
    'R. Sharma': { slug: 'Rohit_Sharma', team: 'ind', init: 'RS' },
    'Y. Jaiswal': { slug: 'Yashasvi_Jaiswal', team: 'ind', init: 'YJ' },
    'V. Kohli': { slug: 'Virat_Kohli', team: 'ind', init: 'VK' },
    'S. Yadav': { slug: 'Suryakumar_Yadav', team: 'ind', init: 'SY' },
    'R. Pant': { slug: 'Rishabh_Pant', team: 'ind', init: 'RP' },
    'H. Pandya': { slug: 'Hardik_Pandya', team: 'ind', init: 'HP' },
    'R. Jadeja': { slug: 'Ravindra_Jadeja', team: 'ind', init: 'RJ' },
    'A. Patel': { slug: 'Axar_Patel', team: 'ind', init: 'AP' },
    'K. Yadav': { slug: 'Kuldeep_Yadav', team: 'ind', init: 'KY' },
    'J. Bumrah': { slug: 'Jasprit_Bumrah', team: 'ind', init: 'JB' },
    'M. Siraj': { slug: 'Mohammed_Siraj', team: 'ind', init: 'MS' },
    'T. Head': { slug: 'Travis_Head', team: 'aus', init: 'TH' },
    'M. Marsh': { slug: 'Mitchell_Marsh', team: 'aus', init: 'MM' },
    'S. Smith': { slug: 'Steve_Smith_(cricketer)', team: 'aus', init: 'SS' },
    'G. Maxwell': { slug: 'Glenn_Maxwell', team: 'aus', init: 'GM' },
    'M. Stoinis': { slug: 'Marcus_Stoinis', team: 'aus', init: 'MS' },
    'T. David': { slug: 'Tim_David', team: 'aus', init: 'TD' },
    'J. Inglis': { slug: 'Josh_Inglis', team: 'aus', init: 'JI' },
    'P. Cummins': { slug: 'Pat_Cummins', team: 'aus', init: 'PC' },
    'M. Starc': { slug: 'Mitchell_Starc', team: 'aus', init: 'MS' },
    'A. Zampa': { slug: 'Adam_Zampa', team: 'aus', init: 'AZ' },
    'J. Hazlewood': { slug: 'Josh_Hazlewood', team: 'aus', init: 'JH' }
  };
  var PLAYER_NAMES = Object.keys(PLAYERS);

  function flagSvg(code, small) {
    var cls = 'kb-flag-svg' + (small ? ' kb-flag-sm' : '');
    if (code === 'ind') {
      return (
        '<svg class="' + cls + '" viewBox="0 0 24 16" aria-hidden="true">' +
        '<rect width="24" height="5.34" y="0" fill="#FF9933"/>' +
        '<rect width="24" height="5.33" y="5.34" fill="#FFFFFF"/>' +
        '<rect width="24" height="5.33" y="10.67" fill="#138808"/>' +
        '<circle cx="12" cy="8" r="1.9" fill="none" stroke="#000080" stroke-width="0.6"/>' +
        '<circle cx="12" cy="8" r="0.5" fill="#000080"/>' +
        '</svg>'
      );
    }
    return (
      '<svg class="' + cls + '" viewBox="0 0 24 16" aria-hidden="true">' +
      '<rect width="24" height="16" fill="#00008B"/>' +
      '<rect x="0" y="0" width="11" height="8" fill="#012169"/>' +
      '<path d="M0 0 L11 8 M11 0 L0 8" stroke="#FFFFFF" stroke-width="1.6"/>' +
      '<path d="M0 0 L11 8 M11 0 L0 8" stroke="#C8102E" stroke-width="0.8"/>' +
      '<path d="M5.5 0 V8 M0 4 H11" stroke="#FFFFFF" stroke-width="2.4"/>' +
      '<path d="M5.5 0 V8 M0 4 H11" stroke="#C8102E" stroke-width="1.2"/>' +
      '<circle cx="5.5" cy="12" r="1.3" fill="#FFFFFF"/>' +
      '<circle cx="18" cy="4" r="0.8" fill="#FFFFFF"/>' +
      '<circle cx="20.8" cy="7.2" r="0.8" fill="#FFFFFF"/>' +
      '<circle cx="18" cy="12" r="0.9" fill="#FFFFFF"/>' +
      '<circle cx="15.6" cy="8.2" r="0.7" fill="#FFFFFF"/>' +
      '</svg>'
    );
  }

  function findPlayerName(rawText) {
    var txt = String(rawText || '').replace(/\s+/g, ' ').trim();
    for (var i = 0; i < PLAYER_NAMES.length; i++) {
      if (txt.indexOf(PLAYER_NAMES[i]) !== -1) return PLAYER_NAMES[i];
    }
    return '';
  }

  function fetchPlayerPhoto(name, meta, cb) {
    if (Object.prototype.hasOwnProperty.call(avatarCache, name) && avatarCache[name]) {
      cb(avatarCache[name]);
      return;
    }
    if (inflight[name]) {
      inflight[name].push(cb);
      return;
    }
    inflight[name] = [cb];
    var url = 'https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(meta.slug);
    fetch(url)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        var src = data && data.thumbnail && data.thumbnail.source ? data.thumbnail.source : '';
        if (src) {
          avatarCache[name] = src;
          saveCache();
        }
        var list = inflight[name] || [];
        delete inflight[name];
        for (var i = 0; i < list.length; i++) list[i](src);
      })
      .catch(function () {
        var list = inflight[name] || [];
        delete inflight[name];
        for (var i = 0; i < list.length; i++) list[i]('');
      });
  }

  function enhanceTeamFlags() {
    var badge = document.getElementById('batting-team');
    if (badge) {
      var text = (badge.textContent || '').trim().toUpperCase();
      if (text.indexOf('IND') === 0 || text.indexOf('AUS') === 0) {
        var code = text.indexOf('IND') === 0 ? 'ind' : 'aus';
        var hasSvg = badge.querySelector('.kb-flag-svg');
        if (!hasSvg || badge.getAttribute('data-kb-flag') !== code) {
          badge.setAttribute('data-kb-flag', code);
          badge.classList.add('kb-has-flag');
          badge.innerHTML = flagSvg(code, false) + '<span>' + text + '</span>';
        }
      }
    }

    var wpA = document.getElementById('kb-wp-team-a');
    if (wpA && !wpA.querySelector('.kb-flag-svg')) {
      var ta = (wpA.textContent || '').trim().toUpperCase();
      if (ta.indexOf('IND') === 0 || ta.indexOf('AUS') === 0) {
        var ca = ta.indexOf('IND') === 0 ? 'ind' : 'aus';
        wpA.innerHTML = flagSvg(ca, true) + ta;
      }
    }

    var wpB = document.getElementById('kb-wp-team-b');
    if (wpB && !wpB.querySelector('.kb-flag-svg')) {
      var tb = (wpB.textContent || '').trim().toUpperCase();
      if (tb.indexOf('IND') === 0 || tb.indexOf('AUS') === 0) {
        var cb = tb.indexOf('IND') === 0 ? 'ind' : 'aus';
        wpB.innerHTML = tb + ' ' + flagSvg(cb, true).replace('margin-right: 5px', 'margin-left:5px;margin-right:0');
      }
    }
  }

  function enhanceScorecardRows() {
    var cells = document.querySelectorAll('table td:first-child');
    for (var i = 0; i < cells.length; i++) {
      var td = cells[i];
      if (td.querySelector('.kb-avatar-wrap')) continue;

      var name = findPlayerName(td.textContent);
      if (!name) continue;
      var meta = PLAYERS[name];

      var wrap = document.createElement('div');
      wrap.className = 'kb-player-cell';

      var avatar = document.createElement('span');
      avatar.className = 'kb-avatar-wrap kb-team-' + meta.team;
      avatar.textContent = meta.init;

      var textBox = document.createElement('div');
      textBox.className = 'kb-player-text';
      while (td.firstChild) {
        textBox.appendChild(td.firstChild);
      }

      wrap.appendChild(avatar);
      wrap.appendChild(textBox);
      td.appendChild(wrap);

      (function (targetAvatar, pName, pMeta) {
        fetchPlayerPhoto(pName, pMeta, function (src) {
          if (!src || !targetAvatar.isConnected) return;
          if (targetAvatar.querySelector('.kb-avatar-img')) return;
          var img = document.createElement('img');
          img.className = 'kb-avatar-img';
          img.alt = pName;
          img.loading = 'lazy';
          img.referrerPolicy = 'no-referrer';
          img.onload = function () { img.classList.add('loaded'); };
          img.onerror = function () { if (img.parentNode) img.parentNode.removeChild(img); };
          img.src = src;
          targetAvatar.appendChild(img);
        });
      })(avatar, name, meta);
    }
  }

  function runAll() {
    enhanceTeamFlags();
    enhanceScorecardRows();
  }

  function init() {
    runAll();
    setInterval(runAll, 600);
    if (typeof MutationObserver !== 'undefined') {
      var busy = false;
      var obs = new MutationObserver(function () {
        if (busy) return;
        busy = true;
        Promise.resolve().then(function () {
          try { runAll(); } finally { busy = false; }
        });
      });
      obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
