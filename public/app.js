(() => {
  const MATCH_ID = 'demo';
  const CACHE_KEY = `krikbuzz_cache_${MATCH_ID}`;
  const AUTH_KEY = 'krikbuzz_auth';

  const state = {
    token: null,
    user: null,
    authMode: 'login',
    match: null,
    balls: [],
    lastSeq: 0,
    ws: null,
    reconnectDelay: 1000,
    chat: [],
    leaderboard: [],
    feedFilter: 'all',
    flashTimer: null,
    lastBallAt: null,
  };

  const $ = (id) => document.getElementById(id);

  function loadStoredAuth() {
    try {
      const saved = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null');
      if (saved && saved.token && saved.user) {
        state.token = saved.token;
        state.user = saved.user;
      }
    } catch (_) {}
    renderAuthUI();
  }

  function saveAuth(token, user) {
    state.token = token;
    state.user = user;
    if (token && user) {
      localStorage.setItem(AUTH_KEY, JSON.stringify({ token, user }));
    } else {
      localStorage.removeItem(AUTH_KEY);
    }
    renderAuthUI();
  }

  function renderAuthUI() {
    const btn = $('auth-btn');
    const simBtn = $('admin-sim-btn');
    if (state.user) {
      btn.textContent = `${state.user.name} (Logout)`;
      simBtn.classList.toggle('hidden', state.user.role !== 'admin');
    } else {
      btn.textContent = 'Log in';
      simBtn.classList.add('hidden');
    }
  }

  function authHeaders() {
    const h = { 'Content-Type': 'application/json' };
    if (state.token) h.Authorization = `Bearer ${state.token}`;
    return h;
  }

  function formatOvers(legalBalls) {
    return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
  }

  function computeLocalScorecard() {
    if (!state.balls.length) {
      return {
        battingTeam: state.match?.teamA || 'India',
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        overs: '0.0',
        runRate: '0.00',
        currentInnings: 1,
        nextOver: 1,
        target: null,
      };
    }
    const latestBall = state.balls[state.balls.length - 1];
    const activeCycle = latestBall.cycle || 1;
    const activeInnings = latestBall.innings || 1;
    const cycleBalls = state.balls.filter((b) => (b.cycle || 1) === activeCycle);
    const inn1Balls = cycleBalls.filter((b) => b.innings === 1);
    const activeBalls = cycleBalls.filter((b) => b.innings === activeInnings);

    let runs = 0;
    let wickets = 0;
    let legalBalls = 0;
    let maxOverStarted = 0;
    for (const b of activeBalls) {
      runs += (b.runs_off_bat || 0) + (b.extras || 0);
      if (b.is_wicket) wickets += 1;
      if (b.is_legal) legalBalls += 1;
      if (b.over_num > maxOverStarted) maxOverStarted = b.over_num;
    }
    const runRate = legalBalls > 0 ? ((runs * 6) / legalBalls).toFixed(2) : '0.00';
    const inn1Runs = inn1Balls.reduce((s, b) => s + (b.runs_off_bat || 0) + (b.extras || 0), 0);
    const target = activeInnings === 2 ? (state.serverTarget ?? (inn1Runs + 1)) : null;

    return {
      battingTeam: latestBall.batting_team || 'India',
      runs,
      wickets,
      legalBalls,
      overs: formatOvers(legalBalls),
      runRate,
      currentInnings: activeInnings,
      nextOver: Math.min(20, maxOverStarted + 1),
      target,
    };
  }

  function ballBadge(b) {
    if (b.is_wicket) return { label: 'W', cls: 'wicket' };
    if (b.extra_type === 'WD') return { label: `${b.extras}wd`, cls: 'extra' };
    if (b.extra_type === 'NB') return { label: `${b.runs_off_bat + b.extras}nb`, cls: 'extra' };
    if (b.runs_off_bat === 6) return { label: '6', cls: 'six' };
    if (b.runs_off_bat === 4) return { label: '4', cls: 'four' };
    return { label: String(b.runs_off_bat || 0), cls: '' };
  }


  function triggerEventFlash(ball) {
    if (!ball || ball.replayed) return;
    const el = $('event-flash');
    if (!el) return;
    let cls = '';
    let msg = '';
    if (ball.is_wicket) {
      cls = 'wicket';
      msg = 'WICKET! ' + (ball.dismissed_batter || ball.batter) + ' out (' + (ball.wicket_type || 'out') + ') - b ' + ball.bowler;
    } else if (ball.runs_off_bat === 6) {
      cls = 'six';
      msg = 'MASSIVE SIX! ' + ball.batter + ' clears the ropes off ' + ball.bowler + '!';
    } else if (ball.runs_off_bat === 4) {
      cls = 'four';
      msg = 'FOUR! Crisp boundary by ' + ball.batter + '!';
    } else {
      return;
    }
    el.className = 'event-flash ' + cls;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(state.flashTimer);
    state.flashTimer = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  function renderScoreboardAndFeed() {
    const sc = computeLocalScorecard();
    $('match-title').textContent = state.match?.title || 'India vs Australia — T20 Live Demo';
    $('match-venue').textContent = state.match?.venue || 'Wankhede Stadium, Mumbai';
    $('batting-team').textContent = sc.battingTeam;
    $('score-figures').textContent = `${sc.runs}/${sc.wickets}`;
    $('overs-text').textContent = `(${sc.overs} ov)`;
    $('crr-text').textContent = `CRR ${sc.runRate}`;
    $('seq-text').textContent = `Seq #${state.lastSeq}`;

    const targetEl = $('target-text');
    if (sc.target !== null) {
      targetEl.textContent = `Target ${sc.target}`;
      targetEl.classList.remove('hidden');
    } else {
      targetEl.classList.add('hidden');
    }

    $('predict-over-label').textContent = `Predicting Innings ${sc.currentInnings}, Over ${sc.nextOver} (10 pts exact, 3 pts adjacent).`;

    // Recent 12 deliveries strip
    const recent = state.balls.slice(-12);
    const strip = $('recent-strip');
    strip.innerHTML = recent
      .map((b) => {
        const badge = ballBadge(b);
        return `<span class="ball-pill ${badge.cls}" title="Over ${b.over_num - 1}.${b.ball_in_over}">${badge.label}</span>`;
      })
      .join('');

    // Ball-by-ball feed (newest first, capped at 40 rendered)
    $('feed-loading').classList.add('hidden');
    $('feed-empty').classList.toggle('hidden', state.balls.length > 0);
    $('feed-count').textContent = `${state.balls.length} balls`;

    const feed = $('ball-feed');
    const filteredBalls = state.balls.filter((b) => {
      if (state.feedFilter === 'boundaries') return b.runs_off_bat === 4 || b.runs_off_bat === 6;
      if (state.feedFilter === 'wickets') return b.is_wicket;
      return true;
    });
    const latestFirst = filteredBalls.slice(-40).reverse();
    feed.innerHTML = latestFirst
      .map((b) => {
        const badge = ballBadge(b);
        const comm = b.commentary || `${b.bowler} to ${b.batter}…`;
        return `
          <li class="ball-item">
            <span class="ball-pill ${badge.cls}">${badge.label}</span>
            <div>
              <div class="ball-meta">Inn ${b.innings} · Ov ${b.over_num - 1}.${b.ball_in_over} · ${escapeHtml(b.bowler)} to ${escapeHtml(b.batter)} · #${b.seq}</div>
              <p class="ball-comm">${escapeHtml(comm)}</p>
            </div>
          </li>`;
      })
      .join('');

    // Save offline scorecard snapshot (Bonus PWA)
    try {
      localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({
          match: state.match,
          balls: state.balls.slice(-60),
          lastSeq: state.lastSeq,
          savedAt: Date.now(),
        })
      );
    } catch (_) {}
  }

  function renderLeaderboard() {
    const list = $('leaderboard-list');
    const empty = $('lb-empty');
    empty.classList.toggle('hidden', state.leaderboard.length > 0);
    list.innerHTML = state.leaderboard
      .map(
        (r) => `
        <li class="lb-item">
          <div><span class="lb-rank">#${r.rank}</span>${escapeHtml(r.name)} <span class="muted">(${r.predictions} picks)</span></div>
          <span class="lb-pts">${r.points} pts</span>
        </li>`
      )
      .join('');
  }

  function renderChat() {
    const list = $('chat-list');
    const empty = $('chat-empty');
    empty.classList.toggle('hidden', state.chat.length > 0);
    list.innerHTML = state.chat
      .slice(-60)
      .map(
        (m) => `
        <li class="chat-msg">
          <span class="chat-author">${escapeHtml(m.user_name || 'Fan')}</span>
          <span>${escapeHtml(m.text)}</span>
        </li>`
      )
      .join('');
    list.scrollTop = list.scrollHeight;
  }

  function renderInningsSummary(summary) {
    if (!summary || !Array.isArray(summary.highlights)) return;
    $('innings-summary-box').classList.remove('hidden');
    $('innings-summary-list').innerHTML = summary.highlights
      .map((h) => `<li>${escapeHtml(h)}</li>`)
      .join('');
  }


  async function loadFullScorecard() {
    if (!navigator.onLine) return;
    try {
      const res = await fetch(`/api/matches/${MATCH_ID}/scorecard`);
      if (!res.ok) return;
      const data = await res.json();
      const sc = data.scorecard;
      if (!sc) return;
      const inn = sc.currentInnings === 2 ? sc.innings2 : sc.innings1;
      if (sc.target !== null && sc.target !== undefined) {
        const tEl = $('target-text');
        if (tEl) {
          tEl.textContent = `Target ${sc.target}`;
          tEl.classList.remove('hidden');
        }
        state.serverTarget = sc.target;
      } else {
        state.serverTarget = null;
      }
      const chaseWrap = $('chase-bar-wrap');
      if (chaseWrap) {
        if (sc.target !== null && sc.target !== undefined && sc.currentInnings === 2) {
          const pct = Math.min(100, Math.round((sc.runs / Math.max(1, sc.target)) * 100));
          const cText = $('chase-text');
          const rText = $('rrr-text');
          const cFill = $('chase-fill');
          if (cText) cText.textContent = 'Need ' + sc.runsNeeded + ' runs off ' + sc.ballsRemaining + ' balls';
          if (rText) rText.textContent = 'RRR ' + (sc.requiredRunRate ?? 0);
          if (cFill) cFill.style.width = pct + '%';
          chaseWrap.classList.remove('hidden');
        } else {
          chaseWrap.classList.add('hidden');
        }
      }
      const lbl = $('sc-innings-label');
      if (lbl) lbl.textContent = `Inn ${sc.currentInnings} \u00b7 ${sc.battingTeam}`;
      const batBody = $('batting-tbody');
      if (batBody) {
        batBody.innerHTML = (inn.battingCard || []).map((b) => `
          <tr>
            <td>${escapeHtml(b.name)}${b.out ? '' : '*'}<span class="sc-out">${b.out ? escapeHtml(b.dismissal || 'out') : 'batting'}</span></td>
            <td><strong>${b.runs}</strong></td>
            <td>${b.balls}</td>
            <td>${b.fours}</td>
            <td>${b.sixes}</td>
            <td>${b.strikeRate}</td>
          </tr>`).join('') || '<tr><td colspan="6" class="muted">No batting data yet</td></tr>';
      }
      const bowlBody = $('bowling-tbody');
      if (bowlBody) {
        bowlBody.innerHTML = (inn.bowlingCard || []).map((b) => `
          <tr>
            <td>${escapeHtml(b.name)}</td>
            <td>${b.overs}</td>
            <td>${b.runs}</td>
            <td><strong>${b.wickets}</strong></td>
            <td>${b.economy}</td>
          </tr>`).join('') || '<tr><td colspan="5" class="muted">No bowling data yet</td></tr>';
      }
      const fow = $('fow-text');
      if (fow) {
        if (inn.fallOfWickets && inn.fallOfWickets.length) {
          fow.textContent = 'Fall of wickets: ' + inn.fallOfWickets.map((w) => `${w.score} (${w.batter}, ${w.over})`).join(' | ');
          fow.classList.remove('hidden');
        } else {
          fow.classList.add('hidden');
        }
      }
    } catch (_) {}
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function setConnStatus(status) {
    const el = $('conn-badge');
    el.className = 'pill';
    if (status === 'live') {
      el.classList.add('pill-live');
      el.textContent = 'LIVE';
    } else if (status === 'offline') {
      el.classList.add('pill-offline');
      el.textContent = 'Offline';
    } else {
      el.classList.add('pill-connecting');
      el.textContent = 'Reconnecting…';
    }
  }

  function ingestBall(ball) {
    if (!ball || typeof ball.seq !== 'number') return;
    const existing = state.balls.find((b) => b.seq === ball.seq);
    if (existing) {
      if (ball.commentary) existing.commentary = ball.commentary;
    } else {
      state.balls.push(ball);
      state.balls.sort((a, b) => a.seq - b.seq);
      if (state.balls.length > 300) state.balls = state.balls.slice(-300);
    }
    if (ball.seq > state.lastSeq) state.lastSeq = ball.seq;
    renderScoreboardAndFeed();
    loadFullScorecard();
  }

  function connectWebSocket() {
    if (!navigator.onLine) {
      setConnStatus('offline');
      return;
    }
    setConnStatus('connecting');
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${location.host}/ws?matchId=${encodeURIComponent(MATCH_ID)}&since=${state.lastSeq}`;
    const ws = new WebSocket(wsUrl);
    state.ws = ws;

    ws.onopen = () => {
      state.reconnectDelay = 1000;
      setConnStatus('live');
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'ball') {
          ingestBall(msg);
          if (!msg.replayed) {
            state.lastBallAt = Date.now();
            const sf = $('score-figures');
            if (sf) {
              sf.classList.remove('score-pop');
              void sf.offsetWidth;
              sf.classList.add('score-pop');
            }
          }
          triggerEventFlash(msg);
        } else if (msg.type === 'commentary') {
          const target = state.balls.find((b) => b.seq === msg.seq);
          if (target) {
            target.commentary = msg.commentary;
            renderScoreboardAndFeed();
          }
        } else if (msg.type === 'chat' && msg.message) {
          state.chat.push(msg.message);
          renderChat();
        } else if (msg.type === 'leaderboard' && Array.isArray(msg.leaderboard)) {
          state.leaderboard = msg.leaderboard;
          renderLeaderboard();
        } else if (msg.type === 'innings_summary' && msg.summary) {
          renderInningsSummary(msg.summary);
        }
      } catch (_) {}
    };

    ws.onclose = () => {
      setConnStatus(navigator.onLine ? 'connecting' : 'offline');
      setTimeout(() => {
        state.reconnectDelay = Math.min(10000, state.reconnectDelay * 1.5);
        loadFullScorecard();
    connectWebSocket();
      }, state.reconnectDelay);
    };

    ws.onerror = () => ws.close();
  }

  async function bootstrap() {
    // Hydrate offline cache immediately so scorecard works offline
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (cached && Array.isArray(cached.balls)) {
        state.match = cached.match;
        state.balls = cached.balls;
        state.lastSeq = cached.lastSeq || 0;
        renderScoreboardAndFeed();
      }
    } catch (_) {}

    if (!navigator.onLine) {
      $('offline-banner').classList.remove('hidden');
      setConnStatus('offline');
      return;
    }

    try {
      const [mRes, lbRes, chRes] = await Promise.all([
        fetch('/api/matches'),
        fetch(`/api/matches/${MATCH_ID}/leaderboard`),
        fetch(`/api/matches/${MATCH_ID}/chat`),
      ]);
      if (mRes.ok) {
        const mData = await mRes.json();
        state.match = (mData.matches || []).find((m) => m.id === MATCH_ID) || mData.matches?.[0] || null;
        if (state.match?.inningsSummaries?.length) {
          renderInningsSummary(state.match.inningsSummaries[0]);
        }
      }
      if (lbRes.ok) {
        const lbData = await lbRes.json();
        state.leaderboard = lbData.leaderboard || [];
        renderLeaderboard();
      }
      if (chRes.ok) {
        const chData = await chRes.json();
        state.chat = chData.messages || [];
        renderChat();
      }
    } catch (_) {}

    connectWebSocket();
  }

  // Tabs
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll('.tab').forEach((t) => {
        const active = t.dataset.tab === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', String(active));
      });
      document.querySelectorAll('.tab-panel').forEach((p) => {
        p.classList.toggle('active', p.id === `panel-${tab}`);
      });
    });
  });

  // Auth modal
  function openAuthModal(mode = 'login') {
    state.authMode = mode;
    $('auth-modal-title').textContent = mode === 'login' ? 'Log in to Krikbuzz Live' : 'Create a Fan Account';
    $('name-field').classList.toggle('hidden', mode === 'login');
    $('auth-name').required = mode === 'signup';
    $('mode-login-btn').className = `btn btn-xs ${mode === 'login' ? 'btn-primary' : 'btn-outline'}`;
    $('mode-signup-btn').className = `btn btn-xs ${mode === 'signup' ? 'btn-primary' : 'btn-outline'}`;
    $('auth-error').classList.add('hidden');
    $('auth-modal').classList.remove('hidden');
  }

  $('auth-btn').addEventListener('click', () => {
    if (state.user) {
      saveAuth(null, null);
    } else {
      openAuthModal('login');
    }
  });
  $('auth-close-btn').addEventListener('click', () => $('auth-modal').classList.add('hidden'));
  $('mode-login-btn').addEventListener('click', () => openAuthModal('login'));
  $('mode-signup-btn').addEventListener('click', () => openAuthModal('signup'));

  async function doLogin(email, password) {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Login failed');
    saveAuth(data.token, data.user);
    $('auth-modal').classList.add('hidden');
  }

  $('quick-fan-btn').addEventListener('click', () =>
    doLogin('fan@krikbuzz.live', 'FanPass123!').catch((e) => {
      $('auth-error').textContent = e.message;
      $('auth-error').classList.remove('hidden');
    })
  );
  $('quick-admin-btn').addEventListener('click', () =>
    doLogin('admin@krikbuzz.live', 'AdminPass123!').catch((e) => {
      $('auth-error').textContent = e.message;
      $('auth-error').classList.remove('hidden');
    })
  );

  $('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('auth-error').classList.add('hidden');
    try {
      const email = $('auth-email').value.trim();
      const password = $('auth-password').value;
      if (state.authMode === 'login') {
        await doLogin(email, password);
      } else {
        const name = $('auth-name').value.trim();
        const res = await fetch('/api/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, name }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Signup failed');
        saveAuth(data.token, data.user);
        $('auth-modal').classList.add('hidden');
      }
    } catch (err) {
      $('auth-error').textContent = err.message;
      $('auth-error').classList.remove('hidden');
    }
  });

  // Admin simulate button
  $('admin-sim-btn').addEventListener('click', async () => {
    await fetch(`/api/matches/${MATCH_ID}/simulate`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({}),
    });
  });

  // Predictions
  document.querySelectorAll('.bucket-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      $('predict-error').classList.add('hidden');
      $('predict-success').classList.add('hidden');
      if (!state.token) {
        openAuthModal('login');
        return;
      }
      const sc = computeLocalScorecard();
      const bucket = btn.dataset.bucket;
      try {
        const res = await fetch(`/api/matches/${MATCH_ID}/predictions`, {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ innings: sc.currentInnings, over: sc.nextOver, bucket }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not save prediction');
        $('predict-success').textContent = `Locked in ${bucket} runs for Innings ${sc.currentInnings}, Over ${sc.nextOver}!`;
        $('predict-success').classList.remove('hidden');
      } catch (err) {
        $('predict-error').textContent = err.message;
        $('predict-error').classList.remove('hidden');
      }
    });
  });

  $('refresh-lb-btn').addEventListener('click', async () => {
    const res = await fetch(`/api/matches/${MATCH_ID}/leaderboard`);
    if (res.ok) {
      const data = await res.json();
      state.leaderboard = data.leaderboard || [];
      renderLeaderboard();
    }
  });

  // Fan chat
  $('chat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('chat-error').classList.add('hidden');
    if (!state.token) {
      openAuthModal('login');
      return;
    }
    const input = $('chat-input');
    const text = input.value.trim();
    if (!text) return;
    try {
      const res = await fetch(`/api/matches/${MATCH_ID}/chat`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ text }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send message');
      input.value = '';
    } catch (err) {
      $('chat-error').textContent = err.message;
      $('chat-error').classList.remove('hidden');
    }
  });

  // Ask the match
  async function runAsk(question) {
    $('ask-error').classList.add('hidden');
    $('ask-answer').classList.add('hidden');
    $('ask-loading').classList.remove('hidden');
    try {
      const res = await fetch(`/api/matches/${MATCH_ID}/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not answer question');
      $('ask-answer').textContent = data.answer;
      $('ask-answer').classList.remove('hidden');
    } catch (err) {
      $('ask-error').textContent = err.message;
      $('ask-error').classList.remove('hidden');
    } finally {
      $('ask-loading').classList.add('hidden');
    }
  }

  $('ask-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('ask-input').value.trim();
    if (q) runAsk(q);
  });

  document.querySelectorAll('.chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('ask-input').value = btn.dataset.ask;
      runAsk(btn.dataset.ask);
    });
  });

  // Bonus: Voice "Ask the match" via Web Speech API
  $('voice-btn').addEventListener('click', () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      $('ask-error').textContent = 'Voice input is not supported in this browser.';
      $('ask-error').classList.remove('hidden');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    $('voice-btn').textContent = '🔴';
    rec.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      $('ask-input').value = transcript;
      runAsk(transcript);
    };
    rec.onerror = () => {
      $('ask-error').textContent = 'Could not capture voice input.';
      $('ask-error').classList.remove('hidden');
    };
    rec.onend = () => {
      $('voice-btn').textContent = '🎤';
    };
    rec.start();
  });

  // Bonus: Web Push notifications for wickets
  $('push-btn').addEventListener('click', async () => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      alert('Push notifications are not supported in this browser.');
      return;
    }
    try {
      const keyRes = await fetch('/api/push/vapid-public-key');
      const keyData = await keyRes.json();
      if (!keyData.enabled || !keyData.publicKey) {
        alert('Wicket push notifications require VAPID keys configured on the server.');
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return;
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyData.publicKey,
      });
      await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matchId: MATCH_ID, subscription: sub }),
      });
      alert('Subscribed to live wicket alerts!');
    } catch (err) {
      alert('Push subscription failed: ' + err.message);
    }
  });

  // Online/offline listeners + PWA service worker registration
  window.addEventListener('online', () => {
    $('offline-banner').classList.add('hidden');
    connectWebSocket();
  });
  window.addEventListener('offline', () => {
    $('offline-banner').classList.remove('hidden');
    setConnStatus('offline');
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  document.querySelectorAll('.filter-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.feedFilter = btn.dataset.filter || 'all';
      document.querySelectorAll('.filter-pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderScoreboardAndFeed();
    });
  });


  setInterval(() => {
    const el = $('last-update-text');
    if (!el || !state.lastBallAt) return;
    const sec = Math.max(0, Math.floor((Date.now() - state.lastBallAt) / 1000));
    el.textContent = sec === 0 ? 'Just now' : sec + 's ago';
  }, 1000);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const modal = $('auth-modal');
      if (modal) modal.classList.add('hidden');
      return;
    }
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
    if (e.key === '/' && tag !== 'input' && tag !== 'textarea') {
      e.preventDefault();
      const askTab = $('tab-ask');
      if (askTab && askTab.offsetParent !== null) askTab.click();
      const askInput = $('ask-input');
      if (askInput) askInput.focus();
    }
  });

  loadStoredAuth();
  bootstrap();
})();
