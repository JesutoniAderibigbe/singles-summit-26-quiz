import './styles.css';
import QRCode from 'qrcode';
import confetti from 'canvas-confetti';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  onSnapshot,
  query,
  where,
  writeBatch,
  serverTimestamp
} from 'firebase/firestore';
import {
  auth,
  db,
  OperationType,
  handleFirestoreError,
  normalizeLocalhost,
  signInWithGoogle,
  signOutUser,
  onAuthStateChanged
} from './firebase.js';
import {
  DEFAULT_QUESTION_SET,
  EVENT_INFO,
  OPTION_SHAPES
} from './questions-seed.js';
import { sound } from './sound.js';
import {
  escapeHtml,
  formatPin,
  formatResponseTime,
  formatTotalTime,
  generatePin,
  renderAuthFallbackBanner,
  renderFlyerFooter,
  renderFlyerLockup,
  renderSpeakerTopicBanner,
  renderTopBar
} from './ui-shared.js';

normalizeLocalhost();

const appEl = document.getElementById('app');

const state = {
  user: null,
  authReady: false,
  authNotice: null,
  errorMsg: '',
  busy: false,
  muted: false,

  // Host question set & past games (loaded only when signed in)
  questionSetId: null,
  questionSet: null,
  recentGames: [],

  // Active hosted game
  gamePin: null,
  game: null,
  qrDataUrl: '',
  players: [],
  roundAnswers: [],
  playerTimings: {},
  scoredQuestionIndex: -1,
  lastTickSec: null,
  autoEnding: false,

  // Question editor modal
  editorOpen: false,
  draftQuestions: []
};

function loadSavedTimings(pin, leaderboard = []) {
  const map = {};
  try {
    const raw = sessionStorage.getItem(`summit26_timings_${pin}`);
    if (raw) Object.assign(map, JSON.parse(raw));
  } catch {
    // Ignore storage read errors
  }
  (leaderboard || []).forEach((entry) => {
    if (entry?.uid && !map[entry.uid]) {
      map[entry.uid] = {
        lastResponseMs: entry.lastResponseMs ?? null,
        totalResponseMs: entry.totalResponseMs || 0
      };
    }
  });
  return map;
}

function saveTimings(pin, timings) {
  try {
    sessionStorage.setItem(`summit26_timings_${pin}`, JSON.stringify(timings));
  } catch {
    // Ignore storage write errors
  }
}

let unsubPlayers = null;
let unsubAnswers = null;
let timerInterval = null;

function stopHostListeners() {
  if (unsubPlayers) {
    unsubPlayers();
    unsubPlayers = null;
  }
  if (unsubAnswers) {
    unsubAnswers();
    unsubAnswers = null;
  }
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function firePodiumConfetti() {
  const colors = ['#FCE74D', '#FFFFFF', '#D41320', '#FFAE2B'];
  confetti({ particleCount: 110, spread: 90, origin: { y: 0.6 }, colors });
  setTimeout(() => {
    confetti({ particleCount: 70, angle: 60, spread: 60, origin: { x: 0.1, y: 0.65 }, colors });
    confetti({ particleCount: 70, angle: 120, spread: 60, origin: { x: 0.9, y: 0.65 }, colors });
  }, 420);
}

function getJoinUrl(pin) {
  return `${window.location.origin}/?pin=${pin}`;
}

async function generateQr(pin) {
  try {
    state.qrDataUrl = await QRCode.toDataURL(getJoinUrl(pin), {
      width: 320,
      margin: 1,
      color: { dark: '#74050D', light: '#FFFFFF' }
    });
  } catch (err) {
    console.error('QR generation error:', err);
    state.qrDataUrl = '';
  }
}

async function ensureHostSignedIn() {
  if (auth.currentUser) return auth.currentUser;
  const res = await signInWithGoogle();
  if (res.redirected) return null;
  if (!res.user) {
    state.authNotice = {
      popupFallback: res.popupFallback,
      standaloneUrl: res.standaloneUrl,
      message: res.error?.message || 'Sign-in was cancelled.'
    };
    render();
    return null;
  }
  state.authNotice = null;
  return res.user;
}

let loadHostPromise = null;

async function loadHostData(user) {
  if (loadHostPromise) return loadHostPromise;
  loadHostPromise = (async () => {
    const setId = `summit26-default-${user.uid}`;
    state.questionSetId = setId;
    const setRef = doc(db, 'questionSets', setId);

    try {
      const snap = await getDoc(setRef);
      if (snap.exists()) {
        const existing = snap.data();
        const isOldSeed =
          Array.isArray(existing.questions) &&
          existing.questions.length === 12 &&
          existing.questions[0]?.prompt === 'Decode this fast-rising AI superpower!';
        if (isOldSeed) {
          await updateDoc(setRef, {
            questions: DEFAULT_QUESTION_SET.questions,
            updatedAt: serverTimestamp()
          });
          state.questionSet = { ...existing, questions: DEFAULT_QUESTION_SET.questions };
        } else {
          state.questionSet = existing;
        }
      } else {
        const seedPayload = {
          ownerId: user.uid,
          title: DEFAULT_QUESTION_SET.title,
          subtitle: DEFAULT_QUESTION_SET.subtitle,
          speaker: DEFAULT_QUESTION_SET.speaker,
          questions: DEFAULT_QUESTION_SET.questions,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        };
        try {
          await setDoc(setRef, seedPayload);
          state.questionSet = seedPayload;
        } catch (writeErr) {
          // If another tab or concurrent init created the doc first, read it back cleanly
          const retrySnap = await getDoc(setRef);
          if (retrySnap.exists()) {
            state.questionSet = retrySnap.data();
          } else {
            throw writeErr;
          }
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `questionSets/${setId}`);
    }

    try {
      const gamesQ = query(collection(db, 'games'), where('ownerId', '==', user.uid));
      const gamesSnap = await getDocs(gamesQ);
      const list = [];
      gamesSnap.forEach((d) => list.push(d.data()));
      list.sort((a, b) => {
        const ta = a.updatedAt?.toMillis?.() || 0;
        const tb = b.updatedAt?.toMillis?.() || 0;
        return tb - ta;
      });
      state.recentGames = list.slice(0, 5);
    } catch (err) {
      console.warn('Could not load recent rooms list:', err);
    }

    render();
  })();

  try {
    await loadHostPromise;
  } finally {
    loadHostPromise = null;
  }
}

async function createNewLiveGame() {
  state.busy = true;
  state.errorMsg = '';
  render();

  try {
    const user = await ensureHostSignedIn();
    if (!user) {
      state.busy = false;
      render();
      return;
    }

    if (!state.questionSet) {
      await loadHostData(user);
    }

    const pin = generatePin();
    const qs = state.questionSet.questions;
    const gamePayload = {
      pin,
      ownerId: user.uid,
      title: state.questionSet.title,
      questionSetId: state.questionSetId,
      phase: 'lobby',
      questionIndex: -1,
      totalQuestions: qs.length,
      currentQuestion: null,
      questionStartedAt: 0,
      questionEndsAt: 0,
      playerCount: 0,
      leaderboard: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };

    try {
      await setDoc(doc(db, 'games', pin), gamePayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `games/${pin}`);
    }

    state.gamePin = pin;
    state.game = gamePayload;
    state.players = [];
    state.roundAnswers = [];
    state.playerTimings = {};
    saveTimings(pin, {});
    state.scoredQuestionIndex = -1;
    await generateQr(pin);
    attachHostListeners(user.uid, pin);
    state.busy = false;
    render();
  } catch (err) {
    state.busy = false;
    const info = err?.firestoreInfo;
    const detail = info
      ? `${info.error} (${info.operationType} ${info.path})`
      : err?.message || 'Unknown error';
    state.errorMsg = `Could not start a new live room: ${detail}`;
    console.error(err);
    render();
  }
}

async function resumeGame(pin) {
  if (!state.user) return;
  state.busy = true;
  state.errorMsg = '';
  render();

  try {
    const snap = await getDoc(doc(db, 'games', pin));
    if (!snap.exists()) {
      state.errorMsg = 'Could not find that game session.';
      state.busy = false;
      render();
      return;
    }
    const g = snap.data();
    state.gamePin = pin;
    state.game = g;
    state.playerTimings = loadSavedTimings(pin, g.leaderboard);
    state.scoredQuestionIndex = g.phase === 'reveal' || g.phase === 'leaderboard' ? g.questionIndex : -1;
    await generateQr(pin);
    attachHostListeners(state.user.uid, pin);
    if (g.phase === 'question') {
      startHostTimer();
    }
    state.busy = false;
    render();
  } catch (err) {
    state.busy = false;
    state.errorMsg = 'Could not resume game.';
    console.error(err);
    render();
  }
}

function attachHostListeners(hostUid, pin) {
  stopHostListeners();

  // Single-field where('hostId', '==', hostUid) — zero composite index needed, strict QAP match
  const playersQ = query(collection(db, 'players'), where('hostId', '==', hostUid));
  unsubPlayers = onSnapshot(
    playersQ,
    (snap) => {
      const prevCount = state.players.length;
      const active = [];
      snap.forEach((d) => {
        const data = d.data();
        if (data.gamePin === pin && !data.kicked) {
          active.push({ id: d.id, ...data });
        }
      });
      active.sort((a, b) => (b.joinedAt?.toMillis?.() || 0) - (a.joinedAt?.toMillis?.() || 0));
      state.players = active;

      if (state.game?.phase === 'lobby' && active.length > prevCount) {
        sound.joinPop();
      }
      render();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'players');
    }
  );

  const answersQ = query(collection(db, 'answers'), where('hostId', '==', hostUid));
  unsubAnswers = onSnapshot(
    answersQ,
    (snap) => {
      const list = [];
      snap.forEach((d) => {
        const data = d.data();
        if (data.gamePin === pin) {
          list.push(data);
        }
      });
      state.roundAnswers = list;

      if (state.game?.phase === 'question' && !state.autoEnding) {
        const qIdx = state.game.questionIndex;
        const forRound = list.filter((a) => a.questionIndex === qIdx);
        if (state.players.length > 0 && forRound.length >= state.players.length) {
          state.autoEnding = true;
          setTimeout(() => {
            if (state.game?.phase === 'question' && state.game.questionIndex === qIdx) {
              endQuestionAndReveal();
            }
          }, 450);
        }
      }
      render();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'answers');
    }
  );
}

async function kickPlayer(playerDocId) {
  try {
    await updateDoc(doc(db, 'players', playerDocId), { kicked: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `players/${playerDocId}`);
  }
}

function startHostTimer() {
  stopTimer();
  state.lastTickSec = null;
  timerInterval = setInterval(() => {
    if (!state.game || state.game.phase !== 'question') {
      stopTimer();
      return;
    }
    const now = Date.now();
    const total = Math.max(1000, state.game.questionEndsAt - state.game.questionStartedAt);
    const rem = Math.max(0, state.game.questionEndsAt - now);
    const sec = Math.ceil(rem / 1000);
    const pct = Math.max(0, Math.min(100, (rem / total) * 100));

    const ring = document.getElementById('timer-ring');
    const bar = document.getElementById('timer-bar-fill');
    if (ring) {
      ring.textContent = String(sec);
      ring.classList.toggle('urgent', sec <= 5 && sec > 0);
    }
    if (bar) {
      bar.style.width = `${pct}%`;
    }
    if (sec !== state.lastTickSec && sec <= 5 && sec > 0) {
      state.lastTickSec = sec;
      sound.tick(sec <= 3);
    }
    if (rem <= 0 && !state.autoEnding) {
      state.autoEnding = true;
      endQuestionAndReveal();
    }
  }, 150);
}

async function openQuestion(index) {
  const qs = state.questionSet.questions;
  if (index >= qs.length) {
    await showFinalPodium();
    return;
  }

  const q = qs[index];
  const startedAt = Date.now();
  const durationMs = (q.time || 15) * 1000;
  const endsAt = startedAt + durationMs;
  state.autoEnding = false;

  const updated = {
    phase: 'question',
    questionIndex: index,
    totalQuestions: qs.length,
    currentQuestion: {
      cat: q.cat,
      prompt: q.prompt,
      emoji: q.emoji || '',
      options: q.options,
      time: q.time || 15
    },
    questionStartedAt: startedAt,
    questionEndsAt: endsAt,
    playerCount: state.players.length,
    updatedAt: serverTimestamp()
  };

  try {
    await updateDoc(doc(db, 'games', state.gamePin), updated);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `games/${state.gamePin}`);
  }

  state.game = { ...state.game, ...updated };
  sound.questionOpen();
  startHostTimer();
  render();
}

async function endQuestionAndReveal() {
  stopTimer();
  if (!state.game || state.game.phase !== 'question') return;

  const qIdx = state.game.questionIndex;
  if (state.scoredQuestionIndex === qIdx) return;
  state.scoredQuestionIndex = qIdx;

  const q = state.questionSet.questions[qIdx];
  const durationMs = Math.max(1000, state.game.questionEndsAt - state.game.questionStartedAt);
  const answersForQ = state.roundAnswers.filter((a) => a.questionIndex === qIdx);
  const answerByUid = new Map();
  const optionCounts = [0, 0, 0, 0];

  answersForQ.forEach((a) => {
    answerByUid.set(a.ownerId, a);
    if (a.choice >= 0 && a.choice <= 3) {
      optionCounts[a.choice] += 1;
    }
  });

  const isPoll = q.cat === 'Room Poll';

  // Compute updated scores and answer speeds for every active player
  const nextTimings = { ...(state.playerTimings || {}) };
  const scoredPlayers = state.players.map((p) => {
    const ans = answerByUid.get(p.ownerId);
    const isCorrect = isPoll ? Boolean(ans) : Boolean(ans && ans.choice === q.answer);
    const prevTiming = nextTimings[p.ownerId] || { lastResponseMs: null, totalResponseMs: 0 };
    const ansMs = ans ? (ans.createdAt?.toMillis?.() || Date.now()) : null;
    const elapsed = ans
      ? Math.max(50, Math.min(durationMs, ansMs - state.game.questionStartedAt))
      : null;

    let delta = 0;
    let newStreak = 0;
    let newCorrectCount = p.correctCount || 0;
    let totalResponseMs = prevTiming.totalResponseMs || 0;

    if (isCorrect) {
      if (isPoll) {
        newStreak = (p.streak || 0) + 1;
        delta = 500;
        newCorrectCount += 1;
      } else {
        const speedRatio = 1 - (elapsed || 0) / durationMs;
        const base = Math.round(500 + 500 * speedRatio);
        newStreak = (p.streak || 0) + 1;
        const streakBonus = Math.min(newStreak - 1, 5) * 100;
        delta = base + streakBonus;
        newCorrectCount += 1;
      }
      if (elapsed !== null) {
        totalResponseMs += elapsed;
      }
    }

    nextTimings[p.ownerId] = {
      lastResponseMs: elapsed,
      totalResponseMs
    };

    return {
      ...p,
      score: (p.score || 0) + delta,
      streak: newStreak,
      correctCount: newCorrectCount,
      lastDelta: delta,
      lastCorrect: isCorrect,
      lastResponseMs: elapsed,
      totalResponseMs
    };
  });

  state.playerTimings = nextTimings;
  saveTimings(state.gamePin, nextTimings);

  scoredPlayers.sort(
    (a, b) =>
      b.score - a.score ||
      b.correctCount - a.correctCount ||
      (a.totalResponseMs > 0 ? a.totalResponseMs : Number.MAX_SAFE_INTEGER) -
        (b.totalResponseMs > 0 ? b.totalResponseMs : Number.MAX_SAFE_INTEGER) ||
      (a.lastResponseMs ?? Number.MAX_SAFE_INTEGER) - (b.lastResponseMs ?? Number.MAX_SAFE_INTEGER)
  );
  scoredPlayers.forEach((p, idx) => {
    p.rank = idx + 1;
  });

  const topLeaderboard = scoredPlayers.slice(0, 10).map((p) => ({
    uid: p.ownerId,
    nickname: p.nickname,
    avatar: p.avatar,
    score: p.score,
    streak: p.streak,
    lastDelta: p.lastDelta,
    lastResponseMs: p.lastResponseMs,
    totalResponseMs: p.totalResponseMs
  }));

  // Commit player scores in batches of 400
  try {
    for (let i = 0; i < scoredPlayers.length; i += 400) {
      const batch = writeBatch(db);
      const chunk = scoredPlayers.slice(i, i + 400);
      chunk.forEach((p) => {
        batch.update(doc(db, 'players', p.id), {
          score: p.score,
          streak: p.streak,
          correctCount: p.correctCount,
          lastDelta: p.lastDelta,
          lastCorrect: p.lastCorrect,
          rank: p.rank
        });
      });
      await batch.commit();
    }

    const revealUpdate = {
      phase: 'reveal',
      currentQuestion: {
        cat: q.cat,
        prompt: q.prompt,
        emoji: q.emoji || '',
        options: q.options,
        time: q.time || 15,
        answer: q.answer,
        fact: q.fact || '',
        optionCounts
      },
      playerCount: scoredPlayers.length,
      leaderboard: topLeaderboard,
      updatedAt: serverTimestamp()
    };

    await updateDoc(doc(db, 'games', state.gamePin), revealUpdate);
    state.game = { ...state.game, ...revealUpdate };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `games/${state.gamePin}`);
  }

  sound.revealBell();
  render();
}

async function showLeaderboard() {
  const isLast = state.game.questionIndex + 1 >= state.game.totalQuestions;
  if (isLast) {
    await showFinalPodium();
    return;
  }

  const update = {
    phase: 'leaderboard',
    updatedAt: serverTimestamp()
  };

  try {
    await updateDoc(doc(db, 'games', state.gamePin), update);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `games/${state.gamePin}`);
  }

  state.game = { ...state.game, ...update };
  render();
}

async function showFinalPodium() {
  stopTimer();
  const update = {
    phase: 'podium',
    updatedAt: serverTimestamp()
  };

  try {
    await updateDoc(doc(db, 'games', state.gamePin), update);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `games/${state.gamePin}`);
  }

  state.game = { ...state.game, ...update };
  sound.podiumFanfare();
  setTimeout(firePodiumConfetti, 250);
  render();
}

function triggerPrimaryAdvance() {
  if (!state.game) return;
  const phase = state.game.phase;
  if (phase === 'lobby') {
    openQuestion(0);
  } else if (phase === 'question') {
    endQuestionAndReveal();
  } else if (phase === 'reveal') {
    showLeaderboard();
  } else if (phase === 'leaderboard') {
    openQuestion(state.game.questionIndex + 1);
  }
}

function exitToHostHome() {
  stopHostListeners();
  stopTimer();
  state.gamePin = null;
  state.game = null;
  state.players = [];
  state.roundAnswers = [];
  state.scoredQuestionIndex = -1;
  if (state.user) {
    loadHostData(state.user);
  } else {
    render();
  }
}

/* ==========================================================================
   Host Question Studio (Edit/Add/Save QuestionSet in Firestore)
   ========================================================================== */
function openQuestionEditor() {
  const source = state.questionSet?.questions || DEFAULT_QUESTION_SET.questions;
  state.draftQuestions = source.map((q) => ({
    cat: q.cat,
    prompt: q.prompt,
    emoji: q.emoji || '',
    options: [...q.options],
    answer: q.answer,
    time: q.time || 15,
    fact: q.fact || ''
  }));
  state.editorOpen = true;
  render();
}

async function saveQuestionEditor() {
  if (!state.user || !state.questionSetId) return;
  const cleaned = state.draftQuestions
    .map((q) => ({
      cat: (q.cat || 'AI & Careers').trim().slice(0, 40),
      prompt: (q.prompt || '').trim().slice(0, 220),
      emoji: (q.emoji || '').trim().slice(0, 24),
      options: q.options.map((o) => (o || 'Option').trim().slice(0, 120)),
      answer: Math.max(0, Math.min(3, Number(q.answer) || 0)),
      time: Math.max(8, Math.min(45, Number(q.time) || 15)),
      fact: (q.fact || '').trim().slice(0, 260)
    }))
    .filter((q) => q.prompt.length > 0);

  if (cleaned.length === 0) {
    state.errorMsg = 'Keep at least 1 question in the deck.';
    render();
    return;
  }

  try {
    await updateDoc(doc(db, 'questionSets', state.questionSetId), {
      questions: cleaned,
      updatedAt: serverTimestamp()
    });
    state.questionSet = { ...state.questionSet, questions: cleaned };
    state.editorOpen = false;
    state.errorMsg = '';
    render();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `questionSets/${state.questionSetId}`);
  }
}

/* ==========================================================================
   Render Views
   ========================================================================== */
function renderEditorModal() {
  if (!state.editorOpen) return '';
  const itemsHtml = state.draftQuestions
    .map(
      (q, i) => `
      <div class="editor-item" data-q-idx="${i}">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
          <strong style="color:var(--gold);font-family:var(--font-display);">Question ${i + 1}</strong>
          <div style="display:flex;gap:8px;align-items:center;">
            <label style="font-size:0.78rem;color:var(--white-soft);">
              Time (s)
              <input type="number" min="8" max="45" value="${q.time}" data-field="time" data-idx="${i}" style="width:58px;padding:4px 6px;border-radius:6px;border:none;margin-left:4px;font-weight:700;" />
            </label>
            <button type="button" class="icon-btn" data-remove-q="${i}" title="Delete question">🗑️</button>
          </div>
        </div>
        <div class="editor-row" style="margin-top:0;margin-bottom:8px;">
          <input class="input-field" style="padding:9px 12px;font-size:0.9rem;" placeholder="Category" value="${escapeHtml(q.cat)}" data-field="cat" data-idx="${i}" />
          <input class="input-field" style="padding:9px 12px;font-size:0.9rem;" placeholder="Emoji cue (optional)" value="${escapeHtml(q.emoji)}" data-field="emoji" data-idx="${i}" />
        </div>
        <input class="input-field" style="padding:10px 12px;font-size:0.95rem;margin-bottom:8px;" placeholder="Question prompt" value="${escapeHtml(q.prompt)}" data-field="prompt" data-idx="${i}" />
        <div class="editor-row">
          ${q.options
            .map(
              (opt, oi) => `
              <div style="display:flex;gap:6px;align-items:center;">
                <input type="radio" name="ans-${i}" value="${oi}" ${q.answer === oi ? 'checked' : ''} data-answer-idx="${i}" />
                <input class="input-field" style="padding:8px 10px;font-size:0.88rem;" value="${escapeHtml(opt)}" data-opt="${oi}" data-idx="${i}" />
              </div>
            `
            )
            .join('')}
        </div>
        <input class="input-field" style="padding:9px 12px;font-size:0.86rem;margin-top:8px;" placeholder="Inspiring takeaway shown after reveal" value="${escapeHtml(q.fact)}" data-field="fact" data-idx="${i}" />
      </div>
    `
    )
    .join('');

  return `
    <div class="modal-backdrop" id="editor-backdrop">
      <div class="modal-sheet">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;">
          <div>
            <h2 style="font-family:var(--font-display);margin:0;font-size:1.45rem;">Customize Session Questions</h2>
            <p style="margin:2px 0 0;font-size:0.84rem;color:var(--white-soft);">Select the radio button beside each correct option. Changes save straight to your live deck.</p>
          </div>
          <button type="button" id="btn-close-editor" class="icon-btn">✕ Close</button>
        </div>
        ${itemsHtml}
        <div style="display:flex;justify-content:space-between;gap:10px;margin-top:16px;flex-wrap:wrap;">
          <button type="button" id="btn-add-question" class="btn btn-ghost">+ Add Question</button>
          <div style="display:flex;gap:10px;">
            <button type="button" id="btn-reset-default" class="btn btn-ghost">Restore Default 15</button>
            <button type="button" id="btn-save-editor" class="btn btn-gold">Save Deck</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderHostLanding() {
  const count = state.questionSet?.questions?.length || DEFAULT_QUESTION_SET.questions.length;
  const resumeHtml = state.recentGames.length
    ? `
      <div style="margin-top:18px;border-top:1px solid rgba(255,255,255,0.14);padding-top:14px;">
        <div class="form-label" style="margin-bottom:8px;">Resume a Recent Room</div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          ${state.recentGames
            .map(
              (rg) => `
              <button type="button" class="icon-btn" data-resume-pin="${escapeHtml(rg.pin)}">
                PIN ${formatPin(rg.pin)} · ${escapeHtml(rg.phase)}
              </button>
            `
            )
            .join('')}
        </div>
      </div>
    `
    : '';

  return `
    ${renderTopBar({
      user: state.user,
      isHost: true,
      muted: state.muted,
      extraRightHtml: `<button type="button" id="btn-fullscreen" class="icon-btn" title="Fullscreen (F)">⛶ Fullscreen</button>`
    })}
    <main class="main-container">
      ${renderFlyerLockup(false)}
      ${renderSpeakerTopicBanner()}

      <section class="panel-card" style="max-width:600px;">
        ${renderAuthFallbackBanner(state.authNotice)}
        ${state.errorMsg ? `<div class="alert-banner error" role="alert">${escapeHtml(state.errorMsg)}</div>` : ''}

        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;flex-wrap:wrap;">
          <div>
            <div style="font-size:0.78rem;letter-spacing:0.08em;text-transform:uppercase;color:var(--gold);font-weight:800;">
              Projector Host Deck Ready
            </div>
            <h2 style="font-family:var(--font-display);font-size:1.45rem;margin:3px 0 0;">
              ${count} Curated AI &amp; Career Icebreakers
            </h2>
          </div>
          ${
            state.user
              ? `<button type="button" id="btn-open-editor" class="icon-btn gold-outline">✏️ Edit Deck</button>`
              : ''
          }
        </div>

        <p style="margin:0 0 18px;color:var(--white-muted);font-size:0.95rem;line-height:1.5;">
          Open this screen on the church projector. Attendees scan the live QR code or type the 6-digit PIN on their phones to compete in real time!
        </p>

        <button type="button" id="btn-launch-game" class="btn btn-gold btn-block" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Opening Live Room...' : '🚀 Launch Live Projector Room'}
        </button>

        ${resumeHtml}
      </section>
    </main>
    ${renderFlyerFooter()}
    ${renderEditorModal()}
  `;
}

function renderHostGameStage() {
  const g = state.game;
  const joinUrl = getJoinUrl(g.pin);
  let stageHtml = '';

  if (g.phase === 'lobby') {
    const visiblePlayers = state.players.slice(0, 60);
    const overflow = Math.max(0, state.players.length - visiblePlayers.length);
    const chipsHtml = visiblePlayers.length
      ? visiblePlayers
          .map(
            (p) => `
            <button type="button" class="player-chip" data-kick-id="${escapeHtml(p.id)}" title="Click to remove from lobby">
              <span>${escapeHtml(p.avatar)}</span>
              <span>${escapeHtml(p.nickname)}</span>
              <span class="kick-hint">✕</span>
            </button>
          `
          )
          .join('') +
        (overflow ? `<span class="player-chip">+${overflow} more</span>` : '')
      : `
        <div class="empty-lobby">
          <div style="font-size:2.6rem;">📱✨</div>
          <strong style="color:var(--white);font-size:1.15rem;">Waiting for Single's Summit attendees to join...</strong>
          <span>Scan the QR code or visit <strong>${escapeHtml(window.location.host)}</strong> and enter PIN <strong>${formatPin(g.pin)}</strong></span>
        </div>
      `;

    stageHtml = `
      <div class="host-lobby-grid">
        <div class="join-box">
          <div class="join-url-pill">${escapeHtml(window.location.host)}</div>
          <div class="qr-frame">
            ${state.qrDataUrl ? `<img src="${state.qrDataUrl}" alt="Scan QR to join Game PIN ${g.pin}" />` : '<span>QR</span>'}
          </div>
          <span class="pin-caption">Game PIN</span>
          <div class="pin-display">${formatPin(g.pin)}</div>
          <div style="display:flex;gap:8px;width:100%;">
            <button type="button" id="btn-copy-link" class="btn btn-crimson" style="flex:1;padding:10px 12px;font-size:0.86rem;">
              📋 Copy Link
            </button>
            <a href="${escapeHtml(joinUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-gold" style="flex:1;padding:10px 12px;font-size:0.86rem;">
              📱 Test Player
            </a>
          </div>
        </div>

        <div class="lobby-roster-panel">
          <div class="roster-header">
            <span class="player-count-badge">👥 ${state.players.length} ${state.players.length === 1 ? 'Player' : 'Players'} Ready</span>
            <div style="display:flex;gap:8px;">
              <button type="button" id="btn-open-editor" class="icon-btn gold-outline">✏️ Questions (${state.questionSet.questions.length})</button>
              <button type="button" id="btn-exit-host" class="icon-btn">End Room</button>
            </div>
          </div>

          <div class="roster-chips">${chipsHtml}</div>

          <div style="margin-top:16px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
            <span class="kbd-hint">Press <kbd>Space</kbd> to start · <kbd>F</kbd> fullscreen · Click any name to remove</span>
            <button type="button" id="btn-primary-action" class="btn btn-gold" style="padding:15px 30px;font-size:1.15rem;">
              ▶ Start Icebreaker (${state.questionSet.questions.length} Qs)
            </button>
          </div>
        </div>
      </div>
    `;
  } else if (g.phase === 'question') {
    const q = g.currentQuestion;
    const ansCount = state.roundAnswers.filter((a) => a.questionIndex === g.questionIndex).length;

    const tilesHtml = (q.options || [])
      .map((opt, idx) => {
        const shape = OPTION_SHAPES[idx];
        return `
          <div class="answer-tile ${shape.colorClass}">
            <span class="tile-symbol">${shape.symbol}</span>
            <span class="tile-text">${escapeHtml(opt)}</span>
          </div>
        `;
      })
      .join('');

    stageHtml = `
      <div class="question-hud">
        <span class="q-meta-pill">
          <span class="q-cat-tag">${escapeHtml(q.cat)}</span>
          <span>Question ${g.questionIndex + 1} of ${g.totalQuestions}</span>
        </span>
        <div id="timer-ring" class="timer-ring">${q.time || 15}</div>
        <span class="q-meta-pill">✅ <strong>${ansCount}</strong> / ${state.players.length} answered</span>
      </div>
      <div class="timer-bar-track"><div id="timer-bar-fill" class="timer-bar-fill" style="width:100%"></div></div>
      <div class="question-card">
        ${q.emoji ? `<div class="question-emoji">${escapeHtml(q.emoji)}</div>` : ''}
        <h2 class="question-prompt">${escapeHtml(q.prompt)}</h2>
      </div>
      <div class="tiles-grid">${tilesHtml}</div>
      <div class="host-controls-bar">
        <span class="kbd-hint">PIN <strong>${formatPin(g.pin)}</strong> · Press <kbd>Space</kbd> to reveal early</span>
        <button type="button" id="btn-primary-action" class="btn btn-gold">End Timer &amp; Reveal →</button>
      </div>
    `;
  } else if (g.phase === 'reveal') {
    const q = g.currentQuestion;
    const isPoll = q.cat === 'Room Poll';
    const counts = q.optionCounts || [0, 0, 0, 0];
    const totalVotes = counts.reduce((sum, n) => sum + (n || 0), 0);
    const maxCount = Math.max(1, ...counts);

    const barsHtml = OPTION_SHAPES.map((shape, idx) => {
      const c = counts[idx] || 0;
      const pct = totalVotes > 0 ? Math.round((c / totalVotes) * 100) : 0;
      const barPx = Math.max(10, Math.round((c / maxCount) * 72));
      const isRight = isPoll || idx === q.answer;
      return `
        <div class="stat-col">
          <span class="stat-count">${isPoll ? `${c} (${pct}%)` : `${c}${idx === q.answer ? ' ✓' : ''}`}</span>
          <div class="stat-bar ${shape.colorClass}" style="height:${barPx}px;${isRight ? 'box-shadow:0 0 0 2px #FCE74D;' : 'opacity:0.55;'}"></div>
          <span class="stat-label">${shape.symbol} ${shape.key}</span>
        </div>
      `;
    }).join('');

    const tilesHtml = (q.options || [])
      .map((opt, idx) => {
        const shape = OPTION_SHAPES[idx];
        const c = counts[idx] || 0;
        const pct = totalVotes > 0 ? Math.round((c / totalVotes) * 100) : 0;
        if (isPoll) {
          return `
            <div class="answer-tile ${shape.colorClass}">
              <span class="tile-symbol">${shape.symbol}</span>
              <span class="tile-text">${escapeHtml(opt)}</span>
              <span class="tile-badge-right">${pct}%</span>
            </div>
          `;
        }
        const isRight = idx === q.answer;
        return `
          <div class="answer-tile ${shape.colorClass} ${isRight ? 'correct-reveal' : 'dimmed'}">
            <span class="tile-symbol">${shape.symbol}</span>
            <span class="tile-text">${escapeHtml(opt)}</span>
            ${isRight ? '<span class="tile-badge-right">✓ Answer</span>' : ''}
          </div>
        `;
      })
      .join('');

    const isLast = g.questionIndex + 1 >= g.totalQuestions;

    stageHtml = `
      <div class="question-hud">
        <span class="q-meta-pill">
          <span class="q-cat-tag">${escapeHtml(q.cat)}</span>
          <span>Question ${g.questionIndex + 1} of ${g.totalQuestions}</span>
        </span>
        <span class="q-meta-pill">PIN ${formatPin(g.pin)}</span>
      </div>
      <div class="reveal-stats">${barsHtml}</div>
      <div class="tiles-grid">${tilesHtml}</div>
      ${
        q.fact
          ? `
            <div class="takeaway-card">
              <span class="takeaway-icon">✨</span>
              <div>
                <div class="takeaway-label">Session Spark · Positioning For the Future</div>
                <p class="takeaway-text">${escapeHtml(q.fact)}</p>
              </div>
            </div>
          `
          : ''
      }
      <div class="host-controls-bar">
        <span class="kbd-hint">Press <kbd>Space</kbd> or <kbd>→</kbd> to continue</span>
        <button type="button" id="btn-primary-action" class="btn btn-gold">
          ${isLast ? '🏆 Reveal Final Podium →' : '📊 Show Leaderboard →'}
        </button>
      </div>
    `;
  } else if (g.phase === 'leaderboard') {
    const rows = (g.leaderboard || []).slice(0, 7).map((entry, idx) => {
      const roundSpeed = formatResponseTime(entry.lastResponseMs);
      const totalSpeed = formatTotalTime(entry.totalResponseMs);
      return `
      <div class="lb-row ${idx < 3 ? `rank-${idx + 1}` : ''}" style="animation-delay:${idx * 0.06}s;">
        <div class="lb-rank">${idx + 1}</div>
        <div class="lb-name">
          <span>${escapeHtml(entry.avatar)}</span>
          <span>${escapeHtml(entry.nickname)}</span>
          ${roundSpeed ? `<span class="time-chip">⏱ ${roundSpeed}</span>` : ''}
          ${entry.streak >= 2 ? `<span class="streak-chip">🔥 ${entry.streak} streak</span>` : ''}
        </div>
        <div class="lb-score">
          <div>${entry.score.toLocaleString()}</div>
          ${entry.lastDelta > 0 ? `<div class="lb-delta">+${entry.lastDelta}</div>` : ''}
          ${totalSpeed && g.questionIndex > 0 ? `<div class="lb-time-sub">${totalSpeed} total</div>` : ''}
        </div>
      </div>
    `;
    }).join('');

    stageHtml = `
      <h2 style="font-family:var(--font-display);font-size:clamp(1.8rem,4vw,2.6rem);margin:0 0 4px;text-align:center;">
        🏆 Leaderboard
      </h2>
      <p style="margin:0 0 12px;color:var(--gold);font-weight:700;">
        After Question ${g.questionIndex + 1} of ${g.totalQuestions} · Ties broken by fastest answer time
      </p>
      <div class="leaderboard-list">
        ${rows || '<div class="panel-card" style="text-align:center;">No scores recorded yet.</div>'}
      </div>
      <div class="host-controls-bar" style="max-width:820px;">
        <span class="kbd-hint">Press <kbd>Space</kbd> for Question ${g.questionIndex + 2}</span>
        <button type="button" id="btn-primary-action" class="btn btn-gold">
          Next Question (${g.questionIndex + 2} / ${g.totalQuestions}) →
        </button>
      </div>
    `;
  } else if (g.phase === 'podium') {
    const lb = g.leaderboard || [];
    const first = lb[0];
    const second = lb[1];
    const third = lb[2];

    const col = (entry, place, cls, medal) => {
      if (!entry) {
        return `<div class="podium-col ${cls}"><div class="podium-block" style="opacity:0.35;">${place}</div></div>`;
      }
      const totalSpeed = formatTotalTime(entry.totalResponseMs);
      return `
        <div class="podium-col ${cls}">
          <div class="podium-avatar">${escapeHtml(entry.avatar)}</div>
          <div class="podium-name">${escapeHtml(entry.nickname)}</div>
          <div class="podium-pts">${entry.score.toLocaleString()} pts</div>
          ${totalSpeed ? `<div class="podium-time">⏱ ${totalSpeed} total</div>` : ''}
          <div class="podium-block">${medal}</div>
        </div>
      `;
    };

    stageHtml = `
      <h2 style="font-family:var(--font-display);font-size:clamp(2rem,4.5vw,3rem);margin:0;text-align:center;">
        🏆 Single's Summit 26 Champions!
      </h2>
      <div class="podium-stage">
        ${col(second, '2', 'podium-2', '🥈')}
        ${col(first, '1', 'podium-1', '🥇')}
        ${col(third, '3', 'podium-3', '🥉')}
      </div>
      <div class="takeaway-card" style="max-width:880px;">
        <span class="takeaway-icon">🎤</span>
        <div>
          <div class="takeaway-label">Now Let's Welcome Our Speaker!</div>
          <p class="takeaway-text">${escapeHtml(EVENT_INFO.speakerName)} — "${escapeHtml(EVENT_INFO.topic)}"</p>
        </div>
      </div>
      <div style="display:flex;gap:12px;margin-top:20px;flex-wrap:wrap;justify-content:center;">
        <button type="button" id="btn-celebrate-again" class="btn btn-crimson">🎉 Confetti Burst</button>
        <button type="button" id="btn-new-game" class="btn btn-gold">Start Another Round</button>
        <button type="button" id="btn-exit-host" class="btn btn-ghost">Host Home</button>
      </div>
    `;
  }

  return `
    ${renderTopBar({
      user: state.user,
      isHost: true,
      muted: state.muted,
      extraRightHtml: `<button type="button" id="btn-fullscreen" class="icon-btn" title="Fullscreen (F)">⛶ Fullscreen</button>`
    })}
    <main class="main-container">
      ${renderFlyerLockup(true)}
      ${stageHtml}
    </main>
    ${renderEditorModal()}
  `;
}

function render() {
  if (state.game) {
    appEl.innerHTML = renderHostGameStage();
  } else {
    appEl.innerHTML = renderHostLanding();
  }
  bindEvents();
}

function bindEvents() {
  document.getElementById('btn-mute')?.addEventListener('click', () => {
    state.muted = sound.toggleMute();
    render();
  });

  document.getElementById('btn-fullscreen')?.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  document.getElementById('btn-sign-out')?.addEventListener('click', async () => {
    stopHostListeners();
    stopTimer();
    state.game = null;
    state.gamePin = null;
    state.questionSet = null;
    state.recentGames = [];
    await signOutUser();
  });

  document.getElementById('btn-launch-game')?.addEventListener('click', createNewLiveGame);
  document.getElementById('btn-new-game')?.addEventListener('click', createNewLiveGame);
  document.getElementById('btn-exit-host')?.addEventListener('click', exitToHostHome);
  document.getElementById('btn-primary-action')?.addEventListener('click', triggerPrimaryAdvance);
  document.getElementById('btn-celebrate-again')?.addEventListener('click', firePodiumConfetti);

  document.getElementById('btn-copy-link')?.addEventListener('click', async (e) => {
    const url = getJoinUrl(state.gamePin);
    try {
      await navigator.clipboard.writeText(url);
      e.target.textContent = '✓ Copied!';
      setTimeout(() => {
        e.target.textContent = '📋 Copy Link';
      }, 1800);
    } catch {
      window.prompt('Copy join link:', url);
    }
  });

  document.querySelectorAll('[data-resume-pin]').forEach((btn) => {
    btn.addEventListener('click', () => resumeGame(btn.dataset.resumePin));
  });

  document.querySelectorAll('[data-kick-id]').forEach((btn) => {
    btn.addEventListener('click', () => kickPlayer(btn.dataset.kickId));
  });

  // Question editor bindings
  document.getElementById('btn-open-editor')?.addEventListener('click', openQuestionEditor);
  document.getElementById('btn-close-editor')?.addEventListener('click', () => {
    state.editorOpen = false;
    render();
  });
  document.getElementById('btn-save-editor')?.addEventListener('click', saveQuestionEditor);
  document.getElementById('btn-add-question')?.addEventListener('click', () => {
    if (state.draftQuestions.length >= 15) return;
    state.draftQuestions.push({
      cat: 'AI & Careers',
      prompt: '',
      emoji: '💡',
      options: ['Option A', 'Option B', 'Option C', 'Option D'],
      answer: 0,
      time: 15,
      fact: ''
    });
    render();
  });
  document.getElementById('btn-reset-default')?.addEventListener('click', () => {
    state.draftQuestions = DEFAULT_QUESTION_SET.questions.map((q) => ({
      ...q,
      options: [...q.options]
    }));
    render();
  });

  document.querySelectorAll('[data-remove-q]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.removeQ);
      state.draftQuestions.splice(idx, 1);
      render();
    });
  });

  document.querySelectorAll('[data-field]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const idx = Number(inp.dataset.idx);
      const field = inp.dataset.field;
      state.draftQuestions[idx][field] = field === 'time' ? Number(inp.value) : inp.value;
    });
  });

  document.querySelectorAll('[data-opt]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const idx = Number(inp.dataset.idx);
      const oi = Number(inp.dataset.opt);
      state.draftQuestions[idx].options[oi] = inp.value;
    });
  });

  document.querySelectorAll('[data-answer-idx]').forEach((radio) => {
    radio.addEventListener('change', () => {
      const idx = Number(radio.dataset.answerIdx);
      state.draftQuestions[idx].answer = Number(radio.value);
    });
  });
}

// Keyboard shortcuts for projector control
window.addEventListener('keydown', (e) => {
  if (state.editorOpen) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowRight') {
    if (state.game && state.game.phase !== 'podium') {
      e.preventDefault();
      triggerPrimaryAdvance();
    }
  } else if (e.key === 'f' || e.key === 'F') {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  } else if (e.key === 'm' || e.key === 'M') {
    state.muted = sound.toggleMute();
    render();
  }
});

onAuthStateChanged(auth, (user) => {
  state.user = user;
  state.authReady = true;
  if (user) {
    loadHostData(user).catch((err) => {
      console.error('Host preload failed:', err);
      state.errorMsg = err?.firestoreInfo?.error || err?.message || '';
      render();
    });
  } else {
    stopHostListeners();
    stopTimer();
    state.game = null;
    state.gamePin = null;
    render();
  }
});

render();
