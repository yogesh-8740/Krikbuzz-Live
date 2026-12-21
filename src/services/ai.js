/**
 * AI Service for Krikbuzz Live (M5 Moderation, M6a Commentary, M6b Grounded Ask, G2 Innings Summary).
 * Supports Gemini API, Groq, or OpenRouter via native fetch(), with deterministic
 * grounded fallbacks so the app remains 100% functional even without an external LLM key.
 */

const config = require('../config');

// Fast deterministic blocklist for obvious hate/abuse/harassment (runs before LLM)
const ABUSIVE_PATTERNS = [
  /\b(fuck|fucking|fucker|shithead|bitch|asshole|bastard|cunt|dickhead|motherfucker)\b/i,
  /\b(kill yourself|kys|go die|i will kill you|drop dead|slit your)\b/i,
  /\b(retard|retarded|faggot|nigger|chink|kike|spic|terrorist scum)\b/i,
  /\b(stupid idiot|moron|dumbass|trash human|loser scum|shut the hell up)\b/i,
];

async function callLLM({ systemPrompt, userPrompt, maxTokens = 220, temperature = 0.2 }) {
  // 1. Gemini API
  if (config.geminiApiKey) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      config.geminiModel
    )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { temperature, maxOutputTokens: maxTokens },
      }),
    });
    if (res.ok) {
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (text) return text;
    }
  }

  // 2. Groq API (OpenAI-compatible)
  if (config.groqApiKey) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.groqApiKey}`,
      },
      body: JSON.stringify({
        model: config.groqModel,
        temperature,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (res.ok) {
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      if (text) return text;
    }
  }

  // 3. OpenRouter API
  if (config.openRouterApiKey) {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.openRouterApiKey}`,
      },
      body: JSON.stringify({
        model: config.openRouterModel,
        temperature,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (res.ok) {
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      if (text) return text;
    }
  }

  return null;
}

/**
 * M6a: Generate one crisp line of commentary strictly from the ball data only.
 */
function fallbackBallCommentary(ball) {
  const overLabel = `${ball.over_num - 1}.${ball.ball_in_over}`;
  if (ball.is_wicket) {
    return `${overLabel} WICKET! ${ball.bowler} removes ${ball.dismissed_batter || ball.batter} (${ball.wicket_type || 'out'})!`;
  }
  if (ball.extra_type === 'WD') {
    return `${overLabel} Wide from ${ball.bowler} — ${ball.extras} extra added to ${ball.batting_team}.`;
  }
  if (ball.extra_type === 'NB') {
    return `${overLabel} No-ball by ${ball.bowler}, ${ball.batter} takes ${ball.runs_off_bat} off the bat plus ${ball.extras} extra.`;
  }
  if (ball.runs_off_bat === 6) {
    return `${overLabel} SIX! ${ball.batter} launches ${ball.bowler} clean over the ropes!`;
  }
  if (ball.runs_off_bat === 4) {
    return `${overLabel} FOUR! ${ball.batter} threads ${ball.bowler} to the boundary.`;
  }
  if (ball.runs_off_bat === 0) {
    return `${overLabel} Tight dot ball from ${ball.bowler} to ${ball.batter}.`;
  }
  const unit = ball.runs_off_bat === 1 ? 'single' : `${ball.runs_off_bat} runs`;
  return `${overLabel} ${ball.batter} works ${ball.bowler} away for a quick ${unit}.`;
}

async function generateBallCommentary(ball) {
  const payload = {
    over: `${ball.over_num - 1}.${ball.ball_in_over}`,
    batter: ball.batter,
    bowler: ball.bowler,
    runs_off_bat: ball.runs_off_bat,
    extras: ball.extras,
    extra_type: ball.extra_type,
    is_wicket: ball.is_wicket,
    wicket_type: ball.wicket_type,
  };

  try {
    const line = await callLLM({
      systemPrompt:
        'You are a crisp cricket TV commentator. Write EXACTLY ONE short sentence (under 22 words) describing ONLY the ball JSON provided. Never invent match scores, shot zones not implied, or extra stats.',
      userPrompt: JSON.stringify(payload),
      maxTokens: 60,
      temperature: 0.4,
    });
    if (line) return line.replace(/\s+/g, ' ').trim();
  } catch (err) {
    console.warn('[AI] Commentary fallback:', err.message);
  }
  return fallbackBallCommentary(ball);
}

/**
 * M5: Moderate fan chat message. Returns { allowed: boolean, reason?: string }.
 */
async function moderateChatMessage(text) {
  const cleaned = String(text || '').trim();
  for (const pattern of ABUSIVE_PATTERNS) {
    if (pattern.test(cleaned)) {
      return { allowed: false, reason: 'Message blocked by moderation: abusive or disrespectful language detected.' };
    }
  }

  try {
    const raw = await callLLM({
      systemPrompt:
        'You moderate a live cricket fan chat. Allow friendly banter and team excitement, but block profanity, slurs, harassment, hate speech, threats, or personal abuse. Reply strictly with JSON: {"allowed": true} or {"allowed": false, "reason": "short reason"}.',
      userPrompt: cleaned,
      maxTokens: 60,
      temperature: 0,
    });
    if (raw) {
      const match = raw.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (parsed.allowed === false) {
          return {
            allowed: false,
            reason: parsed.reason || 'Message blocked by AI moderation.',
          };
        }
      }
    }
  } catch (err) {
    console.warn('[AI] Moderation LLM fallback:', err.message);
  }

  return { allowed: true };
}

/**
 * M6b: Grounded "Ask the match" — strictly answers from Fact Sheet JSON, never invents numbers,
 * and refuses anything not present in stored match data.
 */
function fallbackAskMatch(question, factSheet) {
  const q = String(question || '').toLowerCase();

  if (factSheet.match.totalBallsRecordedInCycle === 0) {
    return 'No balls have been recorded in this match yet, so I cannot answer match stats yet.';
  }

  if (/(top scorer|highest scorer|most runs|leading run|best batter|who scored the most)/.test(q)) {
    const top = factSheet.topScorer;
    if (!top) return 'No batting data is recorded yet.';
    return `The top scorer so far is ${top.name} (${top.team}) with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes, strike rate ${top.strikeRate}).`;
  }

  if (/(top wicket|most wickets|best bowler|leading wicket)/.test(q)) {
    const top = factSheet.topWicketTaker;
    if (!top) return 'No bowling data is recorded yet.';
    return `The leading wicket-taker is ${top.name} (${top.team}) with ${top.wickets} wicket(s) for ${top.runs} runs in ${top.overs} overs (economy ${top.economy}).`;
  }

  if (/(score|runs|wickets|overs|run rate|crr|target|need)/.test(q)) {
    const cs = factSheet.currentScore;
    let ans = `${cs.battingTeam} are ${cs.runs}/${cs.wickets} in ${cs.overs} overs (run rate ${cs.runRate}).`;
    if (cs.target !== null) {
      ans += ` Target is ${cs.target}; they need ${cs.runsNeeded} runs from ${cs.ballsRemaining} balls (RRR ${cs.requiredRunRate}).`;
    }
    return ans;
  }

  if (/(six|sixes|four|fours|boundaries|extras)/.test(q)) {
    const i1 = factSheet.innings1Summary;
    const i2 = factSheet.innings2Summary;
    const totalFours = i1.fours + (i2 ? i2.fours : 0);
    const totalSixes = i1.sixes + (i2 ? i2.sixes : 0);
    const totalExtras = i1.extras + (i2 ? i2.extras : 0);
    return `Across the current match, there have been ${totalFours} fours, ${totalSixes} sixes, and ${totalExtras} extras recorded.`;
  }

  if (/(venue|stadium|where|teams|playing)/.test(q)) {
    return `${factSheet.match.title} is being played at ${factSheet.match.venue} between ${factSheet.match.teams.join(' and ')}.`;
  }

  return 'I can only answer questions backed by the recorded match data (scores, batters, bowlers, overs, boundaries, and recent balls). The stored match data does not contain information to answer that question.';
}

async function answerMatchQuestion(question, factSheet) {
  try {
    const ans = await callLLM({
      systemPrompt: [
        'You are Krikbuzz Live Match Analyst.',
        'STRICT GROUNDING RULES:',
        '1. Answer ONLY using the JSON match data provided below.',
        '2. NEVER invent, estimate, or extrapolate any number, stat, player detail, weather, pitch report, or prediction not explicitly in the JSON.',
        '3. If the question cannot be answered from the provided JSON (for example: weather, crowd size, player age, future outcome, or another match), clearly refuse by saying the stored match data does not have that information.',
        '4. Keep answers concise (1-3 sentences).',
      ].join('\n'),
      userPrompt: `MATCH_DATA_JSON:\n${JSON.stringify(factSheet)}\n\nQUESTION: ${question}`,
      maxTokens: 180,
      temperature: 0,
    });
    if (ans) return ans;
  } catch (err) {
    console.warn('[AI] Ask fallback:', err.message);
  }
  return fallbackAskMatch(question, factSheet);
}

/**
 * G2: Generate 3 grounded innings highlights when an innings ends.
 */
async function generateInningsSummary(factSheet, inningsNumber) {
  const inn = inningsNumber === 2 ? factSheet.innings2Summary : factSheet.innings1Summary;
  const fallback = [
    `${inn?.team || 'Batting side'} finished on ${inn?.score || '0/0'} in ${inn?.overs || '0.0'} overs at a run rate of ${inn?.runRate || 0}.`,
    inn?.topBatters?.[0]
      ? `Top batter: ${inn.topBatters[0].name} scored ${inn.topBatters[0].runs} off ${inn.topBatters[0].balls} balls.`
      : 'No individual batting milestone recorded.',
    inn?.topBowlers?.[0]
      ? `Pick of the bowlers: ${inn.topBowlers[0].name} took ${inn.topBowlers[0].wickets}/${inn.topBowlers[0].runs} in ${inn.topBowlers[0].overs} overs.`
      : 'No wickets fell in the innings.',
  ];

  try {
    const raw = await callLLM({
      systemPrompt:
        'Write exactly 3 concise bullet highlights (as a JSON array of 3 strings) summarizing this completed cricket innings strictly from the provided JSON stats. Never invent numbers.',
      userPrompt: JSON.stringify(inn),
      maxTokens: 200,
      temperature: 0.2,
    });
    if (raw) {
      const match = raw.match(/\[[\s\S]*\]/);
      if (match) {
        const arr = JSON.parse(match[0]);
        if (Array.isArray(arr) && arr.length === 3) {
          return arr.map((s) => String(s).trim());
        }
      }
    }
  } catch (err) {
    console.warn('[AI] Innings summary fallback:', err.message);
  }
  return fallback;
}

module.exports = {
  generateBallCommentary,
  moderateChatMessage,
  answerMatchQuestion,
  generateInningsSummary,
  fallbackAskMatch,
  fallbackBallCommentary,
};
