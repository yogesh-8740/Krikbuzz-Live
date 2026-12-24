/* Krikbuzz Live - Team SVG Flags & Clean Player Initials Avatars */
(function () {
  try { localStorage.removeItem('kb_player_avatars_v1'); } catch (e) {}

  var PLAYERS = {
    'R. Sharma': { team: 'ind', init: 'RS' },
    'Y. Jaiswal': { team: 'ind', init: 'YJ' },
    'V. Kohli': { team: 'ind', init: 'VK' },
    'S. Yadav': { team: 'ind', init: 'SY' },
    'R. Pant': { team: 'ind', init: 'RP' },
    'H. Pandya': { team: 'ind', init: 'HP' },
    'R. Jadeja': { team: 'ind', init: 'RJ' },
    'A. Patel': { team: 'ind', init: 'AP' },
    'K. Yadav': { team: 'ind', init: 'KY' },
    'J. Bumrah': { team: 'ind', init: 'JB' },
    'M. Siraj': { team: 'ind', init: 'MS' },
    'T. Head': { team: 'aus', init: 'TH' },
    'M. Marsh': { team: 'aus', init: 'MM' },
    'S. Smith': { team: 'aus', init: 'SS' },
    'G. Maxwell': { team: 'aus', init: 'GM' },
    'M. Stoinis': { team: 'aus', init: 'MS' },
    'T. David': { team: 'aus', init: 'TD' },
    'J. Inglis': { team: 'aus', init: 'JI' },
    'P. Cummins': { team: 'aus', init: 'PC' },
    'M. Starc': { team: 'aus', init: 'MS' },
    'A. Zampa': { team: 'aus', init: 'AZ' },
    'J. Hazlewood': { team: 'aus', init: 'JH' }
  };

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

  function getOwnPlayerName(td) {
    // Only read the first line/element (batter or bowler name), never the dismissal text
    var raw = '';
    if (td.firstElementChild) {
      raw = td.firstElementChild.textContent || '';
    } else if (td.firstChild && td.firstChild.nodeType === 3) {
      raw = td.firstChild.nodeValue || '';
    } else {
      raw = (td.textContent || '').split('\n')[0];
    }
    return raw.replace(/\*+$/, '').trim();
  }

  function enhanceTeamFlags() {
    var badge = document.getElementById('batting-team');
    if (badge) {
      var text = (badge.textContent || '').trim().toUpperCase();
      if (text.indexOf('IND') === 0 || text.indexOf('AUS') === 0) {
        var code = text.indexOf('IND') === 0 ? 'ind' : 'aus';
        if (!badge.querySelector('.kb-flag-svg') || badge.getAttribute('data-kb-flag') !== code) {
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
        wpA.innerHTML = flagSvg(ta.indexOf('IND') === 0 ? 'ind' : 'aus', true) + ta;
      }
    }

    var wpB = document.getElementById('kb-wp-team-b');
    if (wpB && !wpB.querySelector('.kb-flag-svg')) {
      var tb = (wpB.textContent || '').trim().toUpperCase();
      if (tb.indexOf('IND') === 0 || tb.indexOf('AUS') === 0) {
        wpB.innerHTML = tb + ' ' + flagSvg(tb.indexOf('IND') === 0 ? 'ind' : 'aus', true).replace('margin-right: 5px', 'margin-left:5px;margin-right:0');
      }
    }
  }

  function enhanceScorecardRows() {
    var cells = document.querySelectorAll('table td:first-child');
    for (var i = 0; i < cells.length; i++) {
      var td = cells[i];
      if (td.querySelector('.kb-avatar-wrap')) continue;

      var name = getOwnPlayerName(td);
      var meta = PLAYERS[name];
      if (!meta) continue;

      var wrap = document.createElement('div');
      wrap.className = 'kb-player-cell';

      var avatar = document.createElement('span');
      avatar.className = 'kb-avatar-wrap kb-team-' + meta.team;
      avatar.textContent = meta.init;
      avatar.setAttribute('aria-hidden', 'true');

      var textBox = document.createElement('div');
      textBox.className = 'kb-player-text';
      while (td.firstChild) {
        textBox.appendChild(td.firstChild);
      }

      wrap.appendChild(avatar);
      wrap.appendChild(textBox);
      td.appendChild(wrap);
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
