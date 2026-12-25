/* Place Accent dock cleanly in topbar and Reaction dock ONCE below Over-by-Over Strip */
(function () {
  var doneTheme = false;
  var doneReact = false;
  var timer = null;

  function relocate() {
    var topbarActions = document.querySelector('.topbar-actions');
    var themeDock = document.getElementById('kb-theme-dock');
    if (topbarActions && themeDock && themeDock.parentNode !== topbarActions) {
      topbarActions.insertBefore(themeDock, topbarActions.firstChild);
      doneTheme = true;
    }

    var extras = document.getElementById('kb-extras-card');
    var reactDock = document.getElementById('kb-react-dock');
    if (extras && reactDock && !document.getElementById('kb-react-row')) {
      var row = document.createElement('div');
      row.id = 'kb-react-row';
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px;padding-top:10px;border-top:1px solid rgba(148,163,184,0.14);flex-wrap:wrap;';
      var lbl = document.createElement('span');
      lbl.className = 'kb-ex-sub';
      lbl.textContent = 'Stadium Reactions (tap to celebrate):';
      row.appendChild(lbl);
      row.appendChild(reactDock);
      extras.appendChild(row);
      doneReact = true;
    }

    if (doneTheme && doneReact && timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function start() {
    relocate();
    if (!doneTheme || !doneReact) {
      timer = setInterval(relocate, 400);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
