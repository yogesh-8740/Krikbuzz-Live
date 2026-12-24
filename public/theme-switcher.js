/* Krikbuzz Live - Live 60-30-10 Accent Switcher */
(function () {
  var STORAGE_KEY = 'kb_accent_theme';
  var THEMES = [
    { id: 'blue', name: 'Electric Blue', color: '#3b82f6' },
    { id: 'gold', name: 'Champagne Gold', color: '#c8a256' },
    { id: 'emerald', name: 'Emerald Teal', color: '#10b981' },
    { id: 'coral', name: 'Warm Coral', color: '#e86b58' }
  ];

  function applyTheme(id) {
    var valid = THEMES.some(function (t) { return t.id === id; });
    var chosen = valid ? id : 'blue';
    document.documentElement.setAttribute('data-kb-accent', chosen);
    try { localStorage.setItem(STORAGE_KEY, chosen); } catch (e) {}
    var dots = document.querySelectorAll('.kb-swatch');
    for (var i = 0; i < dots.length; i++) {
      dots[i].classList.toggle('active', dots[i].getAttribute('data-accent') === chosen);
    }
  }

  function init() {
    var saved = 'blue';
    try { saved = localStorage.getItem(STORAGE_KEY) || 'blue'; } catch (e) {}
    applyTheme(saved);

    if (document.getElementById('kb-theme-dock')) return;
    var dock = document.createElement('div');
    dock.id = 'kb-theme-dock';
    dock.className = 'kb-theme-dock';
    dock.setAttribute('role', 'group');
    dock.setAttribute('aria-label', 'Accent color theme');

    var lbl = document.createElement('span');
    lbl.className = 'kb-theme-label';
    lbl.textContent = 'Accent';
    dock.appendChild(lbl);

    for (var i = 0; i < THEMES.length; i++) {
      var t = THEMES[i];
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kb-swatch' + (t.id === saved ? ' active' : '');
      btn.style.background = t.color;
      btn.setAttribute('data-accent', t.id);
      btn.setAttribute('title', t.name);
      btn.setAttribute('aria-label', 'Switch accent to ' + t.name);
      (function (themeId) {
        btn.addEventListener('click', function () { applyTheme(themeId); });
      })(t.id);
      dock.appendChild(btn);
    }

    document.body.appendChild(dock);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
