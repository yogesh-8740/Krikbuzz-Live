/* Place Accent dock cleanly in topbar and Reaction dock below Over-by-Over Strip */
(function () {
  function relocate() {
    var topbarActions = document.querySelector('.topbar-actions');
    var themeDock = document.getElementById('kb-theme-dock');
    if (topbarActions && themeDock && themeDock.parentNode !== topbarActions) {
      topbarActions.insertBefore(themeDock, topbarActions.firstChild);
    }

    var extras = document.getElementById('kb-extras-card');
    var reactDock = document.getElementById('kb-react-dock');
    if (extras && reactDock && reactDock.parentNode !== extras) {
      var row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px;padding-top:10px;border-top:1px solid rgba(148,163,184,0.14);flex-wrap:wrap;';
      var lbl = document.createElement('span');
      lbl.className = 'kb-ex-sub';
      lbl.textContent = 'Stadium Reactions (tap to celebrate):';
      row.appendChild(lbl);
      row.appendChild(reactDock);
      extras.appendChild(row);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(relocate, 250); });
  } else {
    setTimeout(relocate, 250);
  }
  setInterval(relocate, 1000);
})();
