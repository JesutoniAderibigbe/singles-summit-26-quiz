import './styles.css';
import confetti from 'canvas-confetti';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  onSnapshot,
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
  AVATARS,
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

const urlParams = new URLSearchParams(window.location.search);
const initialPin = (urlParams.get('pin') || '').replace(/\D/g, '').slice(0, 6);

const state = {
  user: null,
  authReady: false,
  authNotice: null,
  errorMsg: '',
  busy: false,
  muted: false,

  // Join form
  pinInput: initialPin,
  nicknameInput: '',
  selectedAvatar: AVATARS[0],

  // Active live game state
  mode: 'home', // 'home' | 'live' | 'solo'
  gamePin: null,
  game: null,
  player: null,
  submittedQuestionIndex: -1,
  chosenOption: null,
  lastPhase: null,
  lastQuestionIndex: -1,
  lastTickSec: null,
  confettiFired: false,

  // Solo warm-up state (persisted via Firestore games/players/answers)
  soloQuestions: [],
  soloIndex: 0,
  soloPhase: 'question', // 'question' | 'reveal' | 'podium'
  soloChoice: null,
  soloScore: 0,
  soloStreak: 0,
  soloBestStreak: 0,
  soloCorrect: 0,
  soloLastDelta: 0,
  soloQuestionStartedAt: 0,
  soloQuestionEndsAt: 0,
  soloGamePin: null
};

let unsubGame = null;
let unsubPlayer = null;
let timerInterval = null;

function stopListeners() {
  if (unsubGame) {
    unsubGame();
    unsubGame = null;
  }
  if (unsubPlayer) {
    unsubPlayer();
    unsubPlayer = null;
  }
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function fireConfetti() {
  confetti({
    particleCount: 85,
    spread: 78,
    origin: { y: 0.62 },
    colors: ['#FCE74D', '#FFFFFF', '#D41320', '#FFAE2B']
  });
}

function getDefaultNickname(user) {
  const base = (user?.displayName || user?.email?.split('@')[0] || 'Challenger').trim();
  const first = base.split(/\s+/)[0];
  return first.slice(0, 20) || 'Challenger';
}

function ensureTimerLoop() {
  stopTimer();
  timerInterval = setInterval(() => {
    if (state.mode === 'live' && state.game?.phase === 'question') {
      updateTimerDom(state.game.questionStartedAt, state.game.questionEndsAt);
    } else if (state.mode === 'solo' && state.soloPhase === 'question') {
      const rem = updateTimerDom(state.soloQuestionStartedAt, state.soloQuestionEndsAt);
      if (rem <= 0) {
        revealSoloQuestion(null);
      }
    }
  }, 150);
}

function updateTimerDom(startedAt, endsAt) {
  const now = Date.now();
  const total = Math.max(1000, (endsAt || 0) - (startedAt || 0));
  const remainingMs = Math.max(0, (endsAt || 0) - now);
  const sec = Math.ceil(remainingMs / 1000);
  const pct = Math.max(0, Math.min(100, (remainingMs / total) * 100));

  const ringEl = document.getElementById('timer-ring');
  const barEl = document.getElementById('timer-bar-fill');
  if (ringEl) {
    ringEl.textContent = String(sec);
    ringEl.classList.toggle('urgent', sec <= 5 && sec > 0);
  }
  if (barEl) {
    barEl.style.width = `${pct}%`;
  }
  if (sec !== state.lastTickSec && sec <= 5 && sec > 0) {
    state.lastTickSec = sec;
    sound.tick(sec <= 3);
  }
  return remainingMs;
}

async function ensureSignedIn() {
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
  if (!state.nicknameInput) {
    state.nicknameInput = getDefaultNickname(res.user);
  }
  return res.user;
}

async function joinLiveGame() {
  const cleanPin = state.pinInput.replace(/\D/g, '').slice(0, 6);
  if (cleanPin.length !== 6) {
    state.errorMsg = 'Enter the 6-digit Game PIN shown on the projector screen.';
    render();
    return;
  }

  state.busy = true;
  state.errorMsg = '';
  render();

  try {
    const user = await ensureSignedIn();
    if (!user) {
      state.busy = false;
      render();
      return;
    }

    const nickname = (state.nicknameInput.trim() || getDefaultNickname(user)).slice(0, 24);
    state.nicknameInput = nickname;

    const gameRef = doc(db, 'games', cleanPin);
    let gameSnap;
    try {
      gameSnap = await getDoc(gameRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `games/${cleanPin}`);
    }

    if (!gameSnap.exists()) {
      state.errorMsg = `No live room found for PIN ${formatPin(cleanPin)}. Double-check the screen and try again.`;
      state.busy = false;
      render();
      return;
    }

    const gameData = gameSnap.data();
    const playerDocId = `${cleanPin}_${user.uid}`;
    const playerRef = doc(db, 'players', playerDocId);

    let existingPlayer = null;
    try {
      const pSnap = await getDoc(playerRef);
      if (pSnap.exists()) existingPlayer = pSnap.data();
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `players/${playerDocId}`);
    }

    if (existingPlayer) {
      if (existingPlayer.kicked) {
        state.errorMsg = 'You were removed from this lobby by the host.';
        state.busy = false;
        render();
        return;
      }
      try {
        await updateDoc(playerRef, {
          nickname,
          avatar: state.selectedAvatar
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `players/${playerDocId}`);
      }
    } else {
      try {
        await setDoc(playerRef, {
          gamePin: cleanPin,
          ownerId: user.uid,
          hostId: gameData.ownerId,
          nickname,
          avatar: state.selectedAvatar,
          score: 0,
          streak: 0,
          correctCount: 0,
          lastDelta: 0,
          lastCorrect: false,
          rank: 0,
          kicked: false,
          joinedAt: serverTimestamp()
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `players/${playerDocId}`);
      }
    }

    sound.joinPop();
    state.mode = 'live';
    state.gamePin = cleanPin;
    state.game = gameData;
    state.submittedQuestionIndex = -1;
    state.chosenOption = null;
    state.confettiFired = false;
    state.busy = false;

    attachLiveListeners(cleanPin, user.uid);
    ensureTimerLoop();
    render();
  } catch (err) {
    state.busy = false;
    const info = err?.firestoreInfo;
    const detail = info
      ? `${info.error} (${info.operationType} ${info.path})`
      : err?.message || 'Please try again.';
    state.errorMsg = `Could not join the game room: ${detail}`;
    console.error(err);
    render();
  }
}

function attachLiveListeners(pin, uid) {
  stopListeners();

  unsubGame = onSnapshot(
    doc(db, 'games', pin),
    (snap) => {
      if (!snap.exists()) {
        state.errorMsg = 'This game session has ended.';
        leaveGame();
        return;
      }
      const nextGame = snap.data();
      const prevPhase = state.lastPhase;
      const prevIdx = state.lastQuestionIndex;

      if (nextGame.phase === 'question' && (prevPhase !== 'question' || prevIdx !== nextGame.questionIndex)) {
        state.chosenOption = null;
        state.submittedQuestionIndex = -1;
        state.lastTickSec = null;
        sound.questionOpen();
      } else if (nextGame.phase === 'reveal' && prevPhase !== 'reveal') {
        const isPoll = nextGame.currentQuestion?.cat === 'Room Poll';
        const correctIdx = nextGame.currentQuestion?.answer;
        if (state.chosenOption !== null && (isPoll || state.chosenOption === correctIdx)) {
          sound.correct();
        } else {
          sound.wrong();
        }
      } else if (nextGame.phase === 'podium' && !state.confettiFired) {
        state.confettiFired = true;
        sound.podiumFanfare();
        setTimeout(fireConfetti, 250);
      }

      state.game = nextGame;
      state.lastPhase = nextGame.phase;
      state.lastQuestionIndex = nextGame.questionIndex;
      render();
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, `games/${pin}`);
    }
  );

  const playerDocId = `${pin}_${uid}`;
  unsubPlayer = onSnapshot(
    doc(db, 'players', playerDocId),
    (snap) => {
      if (!snap.exists()) return;
      const p = snap.data();
      state.player = p;
      if (p.kicked) {
        state.errorMsg = 'You were removed from the lobby by the host. You can ask to rejoin with a fresh name.';
        leaveGame();
        return;
      }
      render();
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, `players/${playerDocId}`);
    }
  );
}

async function submitLiveAnswer(choiceIdx) {
  if (
    !state.user ||
    !state.game ||
    state.game.phase !== 'question' ||
    state.submittedQuestionIndex === state.game.questionIndex
  ) {
    return;
  }

  const qIdx = state.game.questionIndex;
  const answerId = `${state.gamePin}_q${qIdx}_${state.user.uid}`;
  state.chosenOption = choiceIdx;
  state.submittedQuestionIndex = qIdx;
  sound.clickLock();
  render();

  try {
    await setDoc(doc(db, 'answers', answerId), {
      gamePin: state.gamePin,
      questionIndex: qIdx,
      ownerId: state.user.uid,
      hostId: state.game.ownerId,
      choice: choiceIdx,
      createdAt: serverTimestamp()
    });
  } catch (err) {
    state.errorMsg = 'Answer arrived just after time closed!';
    try {
      handleFirestoreError(err, OperationType.CREATE, `answers/${answerId}`);
    } catch {
      // Logged in structured format by handleFirestoreError
    }
    render();
  }
}

/* ==========================================================================
   Solo Warm-Up Mode (runs directly on Firestore games/players/answers)
   ========================================================================== */
async function startSoloWarmup() {
  state.busy = true;
  state.errorMsg = '';
  render();

  try {
    const user = await ensureSignedIn();
    if (!user) {
      state.busy = false;
      render();
      return;
    }

    const nickname = (state.nicknameInput.trim() || getDefaultNickname(user)).slice(0, 24);
    state.nicknameInput = nickname;

    // Ensure user's question set exists in Firestore
    const setId = `summit26-default-${user.uid}`;
    const setRef = doc(db, 'questionSets', setId);
    let questions = DEFAULT_QUESTION_SET.questions;
    try {
      const setSnap = await getDoc(setRef);
      if (setSnap.exists() && Array.isArray(setSnap.data().questions) && setSnap.data().questions.length) {
        const existingQs = setSnap.data().questions;
        const isOldSeed =
          existingQs.length === 12 &&
          existingQs[0]?.prompt === 'Decode this fast-rising AI superpower!';
        if (isOldSeed) {
          await updateDoc(setRef, {
            questions: DEFAULT_QUESTION_SET.questions,
            updatedAt: serverTimestamp()
          });
          questions = DEFAULT_QUESTION_SET.questions;
        } else {
          questions = existingQs;
        }
      } else {
        try {
          await setDoc(setRef, {
            ownerId: user.uid,
            title: DEFAULT_QUESTION_SET.title,
            subtitle: DEFAULT_QUESTION_SET.subtitle,
            speaker: DEFAULT_QUESTION_SET.speaker,
            questions: DEFAULT_QUESTION_SET.questions,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        } catch (writeErr) {
          const retrySnap = await getDoc(setRef);
          if (retrySnap.exists() && Array.isArray(retrySnap.data().questions)) {
            questions = retrySnap.data().questions;
          } else {
            throw writeErr;
          }
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `questionSets/${setId}`);
    }

    const pin = generatePin();
    const firstQ = questions[0];
    const startedAt = Date.now();
    const endsAt = startedAt + (firstQ.time || 15) * 1000;

    try {
      await setDoc(doc(db, 'games', pin), {
        pin,
        ownerId: user.uid,
        title: DEFAULT_QUESTION_SET.title,
        questionSetId: setId,
        phase: 'question',
        questionIndex: 0,
        totalQuestions: questions.length,
        currentQuestion: {
          cat: firstQ.cat,
          prompt: firstQ.prompt,
          emoji: firstQ.emoji || '',
          options: firstQ.options,
          time: firstQ.time || 15
        },
        questionStartedAt: startedAt,
        questionEndsAt: endsAt,
        playerCount: 1,
        leaderboard: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      await setDoc(doc(db, 'players', `${pin}_${user.uid}`), {
        gamePin: pin,
        ownerId: user.uid,
        hostId: user.uid,
        nickname,
        avatar: state.selectedAvatar,
        score: 0,
        streak: 0,
        correctCount: 0,
        lastDelta: 0,
        lastCorrect: false,
        rank: 1,
        kicked: false,
        joinedAt: serverTimestamp()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `games/${pin}`);
    }

    state.mode = 'solo';
    state.soloGamePin = pin;
    state.soloQuestions = questions;
    state.soloIndex = 0;
    state.soloPhase = 'question';
    state.soloChoice = null;
    state.soloScore = 0;
    state.soloStreak = 0;
    state.soloBestStreak = 0;
    state.soloCorrect = 0;
    state.soloLastDelta = 0;
    state.soloQuestionStartedAt = startedAt;
    state.soloQuestionEndsAt = endsAt;
    state.lastTickSec = null;
    state.busy = false;

    sound.questionOpen();
    ensureTimerLoop();
    render();
  } catch (err) {
    state.busy = false;
    state.errorMsg = 'Could not launch Solo Warm-Up. Please try again.';
    console.error(err);
    render();
  }
}

async function revealSoloQuestion(choiceIdx) {
  if (state.soloPhase !== 'question') return;
  const q = state.soloQuestions[state.soloIndex];
  const now = Date.now();
  const totalMs = Math.max(1000, state.soloQuestionEndsAt - state.soloQuestionStartedAt);
  const elapsedMs = Math.max(0, Math.min(totalMs, now - state.soloQuestionStartedAt));
  const isPoll = q.cat === 'Room Poll';
  const isCorrect = isPoll ? choiceIdx !== null : choiceIdx !== null && choiceIdx === q.answer;

  let delta = 0;
  if (isCorrect) {
    if (isPoll) {
      state.soloStreak += 1;
      state.soloBestStreak = Math.max(state.soloBestStreak, state.soloStreak);
      state.soloCorrect += 1;
      delta = 500;
      state.soloScore += delta;
    } else {
      const speedRatio = 1 - elapsedMs / totalMs;
      const base = Math.round(500 + 500 * speedRatio);
      state.soloStreak += 1;
      state.soloBestStreak = Math.max(state.soloBestStreak, state.soloStreak);
      state.soloCorrect += 1;
      const streakBonus = Math.min(state.soloStreak - 1, 5) * 100;
      delta = base + streakBonus;
      state.soloScore += delta;
    }
    sound.correct();
  } else {
    state.soloStreak = 0;
    sound.wrong();
  }

  state.soloChoice = choiceIdx;
  state.soloLastDelta = delta;
  state.soloPhase = 'reveal';
  render();

  // Persist answer & updated player score to Firestore
  const pin = state.soloGamePin;
  const uid = state.user.uid;
  try {
    if (choiceIdx !== null) {
      await setDoc(doc(db, 'answers', `${pin}_q${state.soloIndex}_${uid}`), {
        gamePin: pin,
        questionIndex: state.soloIndex,
        ownerId: uid,
        hostId: uid,
        choice: choiceIdx,
        createdAt: serverTimestamp()
      });
    }
    await updateDoc(doc(db, 'players', `${pin}_${uid}`), {
      score: state.soloScore,
      streak: state.soloStreak,
      correctCount: state.soloCorrect,
      lastDelta: delta,
      lastCorrect: isCorrect,
      rank: 1
    });
    await updateDoc(doc(db, 'games', pin), {
      phase: 'reveal',
      currentQuestion: {
        cat: q.cat,
        prompt: q.prompt,
        emoji: q.emoji || '',
        options: q.options,
        time: q.time || 15,
        answer: q.answer,
        fact: q.fact || ''
      },
      leaderboard: [
        {
          uid,
          nickname: state.nicknameInput,
          avatar: state.selectedAvatar,
          score: state.soloScore,
          streak: state.soloStreak,
          lastDelta: delta
        }
      ],
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    console.warn('Solo sync warning:', err);
  }
}

async function nextSoloQuestion() {
  const nextIdx = state.soloIndex + 1;
  const pin = state.soloGamePin;
  if (nextIdx >= state.soloQuestions.length) {
    state.soloPhase = 'podium';
    stopTimer();
    sound.podiumFanfare();
    setTimeout(fireConfetti, 220);
    render();
    try {
      await updateDoc(doc(db, 'games', pin), {
        phase: 'podium',
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      console.warn(err);
    }
    return;
  }

  const q = state.soloQuestions[nextIdx];
  const startedAt = Date.now();
  const endsAt = startedAt + (q.time || 15) * 1000;
  state.soloIndex = nextIdx;
  state.soloPhase = 'question';
  state.soloChoice = null;
  state.soloLastDelta = 0;
  state.soloQuestionStartedAt = startedAt;
  state.soloQuestionEndsAt = endsAt;
  state.lastTickSec = null;
  sound.questionOpen();
  render();

  try {
    await updateDoc(doc(db, 'games', pin), {
      phase: 'question',
      questionIndex: nextIdx,
      currentQuestion: {
        cat: q.cat,
        prompt: q.prompt,
        emoji: q.emoji || '',
        options: q.options,
        time: q.time || 15
      },
      questionStartedAt: startedAt,
      questionEndsAt: endsAt,
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    console.warn(err);
  }
}

function leaveGame() {
  stopListeners();
  stopTimer();
  state.mode = 'home';
  state.gamePin = null;
  state.game = null;
  state.player = null;
  state.lastPhase = null;
  state.lastQuestionIndex = -1;
  state.chosenOption = null;
  state.submittedQuestionIndex = -1;
  state.soloGamePin = null;
  render();
}

/* ==========================================================================
   Render Views
   ========================================================================== */
function renderHomeView() {
  const avatarButtons = AVATARS.map(
    (av) => `
      <button
        type="button"
        class="avatar-opt ${state.selectedAvatar === av ? 'selected' : ''}"
        data-avatar="${av}"
        aria-label="Choose avatar ${av}"
      >${av}</button>
    `
  ).join('');

  return `
    ${renderTopBar({ user: state.user, isHost: false, muted: state.muted })}
    <main class="main-container">
      ${renderFlyerLockup(false)}
      ${renderSpeakerTopicBanner()}

      <section class="panel-card" aria-label="Join Live Icebreaker Game">
        ${renderAuthFallbackBanner(state.authNotice)}
        ${state.errorMsg ? `<div class="alert-banner error" role="alert">${escapeHtml(state.errorMsg)}</div>` : ''}

        <form id="join-form" novalidate>
          <div class="form-group">
            <label class="form-label" for="pin-input">Live Game PIN</label>
            <input
              id="pin-input"
              class="input-field input-pin"
              type="text"
              inputmode="numeric"
              maxlength="7"
              placeholder="000 000"
              value="${escapeHtml(state.pinInput)}"
              autocomplete="off"
            />
          </div>

          <div class="form-group">
            <label class="form-label" for="nickname-input">Your Nickname</label>
            <input
              id="nickname-input"
              class="input-field"
              type="text"
              maxlength="24"
              placeholder="e.g. Tolu, Deborah, Chidi..."
              value="${escapeHtml(state.nicknameInput)}"
              autocomplete="nickname"
            />
          </div>

          <div class="form-group">
            <span class="form-label">Pick Your Arena Avatar</span>
            <div class="avatar-grid" id="avatar-grid">${avatarButtons}</div>
          </div>

          <button type="submit" id="btn-join-game" class="btn btn-gold btn-block" ${state.busy ? 'disabled' : ''}>
            ${state.busy ? 'Entering Arena...' : '⚡ Join Live Arena'}
          </button>
        </form>

        <div class="secondary-actions">
          <button type="button" id="btn-solo-warmup" class="btn btn-crimson" ${state.busy ? 'disabled' : ''}>
            🎯 Solo Warm-Up
          </button>
          <a href="/host" class="btn btn-ghost">
            🖥️ Host on Projector
          </a>
        </div>
      </section>
    </main>
    ${renderFlyerFooter()}
  `;
}

function renderLiveView() {
  const g = state.game;
  const p = state.player || {
    nickname: state.nicknameInput,
    avatar: state.selectedAvatar,
    score: 0,
    streak: 0,
    rank: 0,
    lastDelta: 0,
    lastCorrect: false
  };

  let bodyHtml = '';

  if (g.phase === 'lobby') {
    bodyHtml = `
      <div class="panel-card status-center">
        <div class="pulse-ring">${escapeHtml(p.avatar)}</div>
        <h2 style="font-family:var(--font-display);font-size:1.75rem;margin:4px 0 0;">You're In, ${escapeHtml(p.nickname)}!</h2>
        <p style="margin:0;color:var(--white-muted);max-width:360px;">
          Look up at the projector screen — you're live in Room <strong>${formatPin(g.pin)}</strong>. Get ready to test your AI &amp; future-career reflexes!
        </p>
        <div class="takeaway-card" style="margin-top:10px;">
          <span class="takeaway-icon">💡</span>
          <div>
            <div class="takeaway-label">Pro Tip</div>
            <p class="takeaway-text">Fast answers earn up to 1,000 pts, and consecutive right answers ignite streak bonuses!</p>
          </div>
        </div>
        <button type="button" id="btn-leave-game" class="btn btn-ghost" style="margin-top:10px;">Leave Room</button>
      </div>
    `;
  } else if (g.phase === 'question') {
    const q = g.currentQuestion;
    const locked = state.submittedQuestionIndex === g.questionIndex;

    if (locked) {
      const chosenShape = OPTION_SHAPES[state.chosenOption] || OPTION_SHAPES[0];
      bodyHtml = `
        <div class="question-hud">
          <span class="q-meta-pill">Q${g.questionIndex + 1} / ${g.totalQuestions}</span>
          <div id="timer-ring" class="timer-ring">--</div>
          <span class="q-meta-pill">${escapeHtml(p.avatar)} ${p.score} pts</span>
        </div>
        <div class="timer-bar-track"><div id="timer-bar-fill" class="timer-bar-fill" style="width:100%"></div></div>
        <div class="panel-card status-center">
          <div class="result-pill locked">🔒 Answer Locked In!</div>
          <p style="font-family:var(--font-display);font-size:1.2rem;margin:6px 0 0;">
            You picked <strong>${chosenShape.symbol} ${escapeHtml(q.options[state.chosenOption])}</strong>
          </p>
          <p style="margin:0;color:var(--white-soft);">Waiting for the room timer to finish...</p>
        </div>
      `;
    } else {
      const tilesHtml = (q.options || [])
        .map((opt, idx) => {
          const shape = OPTION_SHAPES[idx];
          return `
            <button type="button" class="answer-tile ${shape.colorClass}" data-choice="${idx}">
              <span class="tile-symbol">${shape.symbol}</span>
              <span class="tile-text">${escapeHtml(opt)}</span>
            </button>
          `;
        })
        .join('');

      bodyHtml = `
        <div class="question-hud">
          <span class="q-meta-pill">
            <span class="q-cat-tag">${escapeHtml(q.cat)}</span>
            <span>Q${g.questionIndex + 1} / ${g.totalQuestions}</span>
          </span>
          <div id="timer-ring" class="timer-ring">${q.time || 15}</div>
          <span class="q-meta-pill">${escapeHtml(p.avatar)} ${p.score} pts</span>
        </div>
        <div class="timer-bar-track"><div id="timer-bar-fill" class="timer-bar-fill" style="width:100%"></div></div>
        <div class="question-card">
          ${q.emoji ? `<div class="question-emoji">${escapeHtml(q.emoji)}</div>` : ''}
          <h2 class="question-prompt">${escapeHtml(q.prompt)}</h2>
        </div>
        <div class="tiles-grid" id="answer-tiles">${tilesHtml}</div>
      `;
    }
  } else if (g.phase === 'reveal') {
    const q = g.currentQuestion;
    const isPoll = q.cat === 'Room Poll';
    const isCorrect = isPoll
      ? state.chosenOption !== null
      : state.chosenOption !== null && state.chosenOption === q.answer;
    const correctText = q.options?.[q.answer] ?? '';
    const pickedText = state.chosenOption !== null ? q.options?.[state.chosenOption] ?? '' : '';
    bodyHtml = `
      <div class="panel-card status-center">
        <div class="big-emoji">${isPoll ? (isCorrect ? '🙌' : '⏱️') : isCorrect ? '🎉' : state.chosenOption === null ? '⏱️' : '💡'}</div>
        <div class="result-pill ${isCorrect ? 'correct' : 'wrong'}">
          ${
            isPoll
              ? isCorrect
                ? `Vote Counted! +${p.lastDelta || 500} pts`
                : "Time's Up!"
              : isCorrect
                ? `Correct! +${p.lastDelta || 0} pts`
                : state.chosenOption === null
                  ? "Time's Up!"
                  : 'Not Quite!'
          }
        </div>
        ${p.streak >= 2 ? `<div class="streak-chip" style="font-size:0.95rem;padding:6px 14px;">🔥 ${p.streak} Answer Streak!</div>` : ''}
        <p style="margin:4px 0 0;color:var(--white-muted);">
          ${
            isPoll
              ? pickedText
                ? `Your Vibe: <strong style="color:var(--gold);">${escapeHtml(pickedText)}</strong>`
                : 'Check the projector for how the room voted!'
              : `Correct Answer: <strong style="color:var(--gold);">${escapeHtml(correctText)}</strong>`
          }
        </p>
        <p style="margin:0;font-weight:800;font-size:1.15rem;">
          Total Score: <span style="color:var(--gold);">${p.score} pts</span>
          ${p.rank ? ` · Rank <strong>#${p.rank}</strong>` : ''}
        </p>
        ${
          q.fact
            ? `
              <div class="takeaway-card">
                <span class="takeaway-icon">✨</span>
                <div>
                  <div class="takeaway-label">Session Spark</div>
                  <p class="takeaway-text">${escapeHtml(q.fact)}</p>
                </div>
              </div>
            `
            : ''
        }
        <p style="margin:8px 0 0;font-size:0.85rem;color:var(--white-soft);">Eyes on the projector for the next round...</p>
      </div>
    `;
  } else if (g.phase === 'leaderboard') {
    const topRows = (g.leaderboard || []).slice(0, 5).map((entry, idx) => {
      const roundSpeed = formatResponseTime(entry.lastResponseMs);
      const totalSpeed = formatTotalTime(entry.totalResponseMs);
      return `
      <div class="lb-row ${idx < 3 ? `rank-${idx + 1}` : ''}">
        <div class="lb-rank">${idx + 1}</div>
        <div class="lb-name">
          <span>${escapeHtml(entry.avatar)}</span>
          <span>${escapeHtml(entry.nickname)}</span>
          ${roundSpeed ? `<span class="time-chip">⏱ ${roundSpeed}</span>` : ''}
          ${entry.streak >= 2 ? `<span class="streak-chip">🔥 ${entry.streak}</span>` : ''}
        </div>
        <div class="lb-score">
          <div>${entry.score}</div>
          ${totalSpeed && g.questionIndex > 0 ? `<div class="lb-time-sub">${totalSpeed} total</div>` : ''}
        </div>
      </div>
    `;
    }).join('');

    bodyHtml = `
      <div class="panel-card wide" style="max-width:680px;text-align:center;">
        <h2 style="font-family:var(--font-display);font-size:1.8rem;margin:0 0 6px;">🏆 Live Standings</h2>
        <p style="margin:0 0 14px;color:var(--gold);font-weight:700;">
          You're #${p.rank || '-'} with ${p.score} pts ${p.streak >= 2 ? `· 🔥 ${p.streak} streak` : ''}
        </p>
        <div class="leaderboard-list" style="margin:0 auto;">${topRows}</div>
      </div>
    `;
  } else if (g.phase === 'podium') {
    const top3 = (g.leaderboard || []).slice(0, 3);
    const podiumRows = top3.map((e, i) => {
      const totalSpeed = formatTotalTime(e.totalResponseMs);
      return `
      <div class="lb-row rank-${i + 1}">
        <div class="lb-rank">${i === 0 ? '🥇' : i === 1 ? '🥈' : '🥉'}</div>
        <div class="lb-name">
          <span>${escapeHtml(e.avatar)}</span>
          <span>${escapeHtml(e.nickname)}</span>
          ${totalSpeed ? `<span class="time-chip">⏱ ${totalSpeed}</span>` : ''}
        </div>
        <div class="lb-score">${e.score} pts</div>
      </div>
    `;
    }).join('');

    bodyHtml = `
      <div class="panel-card wide status-center" style="max-width:660px;">
        <div class="big-emoji">🏆</div>
        <h2 style="font-family:var(--font-display);font-size:2rem;margin:0;">Final Podium!</h2>
        <p style="margin:0;color:var(--gold);font-weight:800;font-size:1.15rem;">
          You finished #${p.rank || 1} · ${p.score} pts (${p.correctCount}/${g.totalQuestions} correct)
        </p>
        <div class="leaderboard-list" style="margin:10px 0;">${podiumRows}</div>
        <div class="takeaway-card">
          <span class="takeaway-icon">🎤</span>
          <div>
            <div class="takeaway-label">Up Next · Single's Summit 26</div>
            <p class="takeaway-text">Get ready for ${escapeHtml(EVENT_INFO.speakerName)} on "${escapeHtml(EVENT_INFO.topic)}"</p>
          </div>
        </div>
        <button type="button" id="btn-leave-game" class="btn btn-gold" style="margin-top:12px;">Back to Home</button>
      </div>
    `;
  }

  return `
    ${renderTopBar({ user: state.user, isHost: false, inGame: true, muted: state.muted })}
    <main class="main-container">
      ${renderFlyerLockup(true)}
      ${bodyHtml}
    </main>
  `;
}

function renderSoloView() {
  const q = state.soloQuestions[state.soloIndex];
  const total = state.soloQuestions.length;
  let bodyHtml = '';

  if (state.soloPhase === 'question') {
    const tilesHtml = q.options
      .map((opt, idx) => {
        const shape = OPTION_SHAPES[idx];
        return `
          <button type="button" class="answer-tile ${shape.colorClass}" data-solo-choice="${idx}">
            <span class="tile-symbol">${shape.symbol}</span>
            <span class="tile-text">${escapeHtml(opt)}</span>
          </button>
        `;
      })
      .join('');

    bodyHtml = `
      <div class="question-hud">
        <span class="q-meta-pill">
          <span class="q-cat-tag">${escapeHtml(q.cat)}</span>
          <span>Q${state.soloIndex + 1} / ${total}</span>
        </span>
        <div id="timer-ring" class="timer-ring">${q.time || 15}</div>
        <span class="q-meta-pill">${escapeHtml(state.selectedAvatar)} ${state.soloScore} pts</span>
      </div>
      <div class="timer-bar-track"><div id="timer-bar-fill" class="timer-bar-fill" style="width:100%"></div></div>
      <div class="question-card">
        ${q.emoji ? `<div class="question-emoji">${escapeHtml(q.emoji)}</div>` : ''}
        <h2 class="question-prompt">${escapeHtml(q.prompt)}</h2>
      </div>
      <div class="tiles-grid" id="solo-tiles">${tilesHtml}</div>
    `;
  } else if (state.soloPhase === 'reveal') {
    const isPoll = q.cat === 'Room Poll';
    const isCorrect = isPoll ? state.soloChoice !== null : state.soloChoice === q.answer;
    const tilesHtml = q.options
      .map((opt, idx) => {
        const shape = OPTION_SHAPES[idx];
        const classes = [
          'answer-tile',
          shape.colorClass,
          isPoll ? (idx === state.soloChoice ? 'correct-reveal' : '') : idx === q.answer ? 'correct-reveal' : 'dimmed',
          idx === state.soloChoice ? 'chosen' : ''
        ].join(' ');
        const badge = isPoll
          ? idx === state.soloChoice
            ? '<span class="tile-badge-right">✓ Your Vibe</span>'
            : ''
          : idx === q.answer
            ? '<span class="tile-badge-right">✓ Correct</span>'
            : '';
        return `
          <div class="${classes}">
            <span class="tile-symbol">${shape.symbol}</span>
            <span class="tile-text">${escapeHtml(opt)}</span>
            ${badge}
          </div>
        `;
      })
      .join('');

    bodyHtml = `
      <div class="question-hud">
        <span class="result-pill ${isCorrect ? 'correct' : 'wrong'}" style="font-size:1.05rem;padding:8px 16px;">
          ${
            isPoll
              ? isCorrect
                ? `🙌 +${state.soloLastDelta} pts`
                : "⏱️ Time's Up"
              : isCorrect
                ? `✓ +${state.soloLastDelta} pts`
                : state.soloChoice === null
                  ? "⏱️ Time's Up"
                  : '✕ Not Quite'
          }
        </span>
        <span class="q-meta-pill">
          Score: <strong style="color:var(--gold);">${state.soloScore}</strong>
          ${state.soloStreak >= 2 ? ` · 🔥 ${state.soloStreak}` : ''}
        </span>
      </div>
      <div class="question-card" style="padding:20px 26px;">
        <h2 class="question-prompt" style="font-size:clamp(1.15rem,2.4vw,1.65rem);">${escapeHtml(q.prompt)}</h2>
      </div>
      <div class="tiles-grid">${tilesHtml}</div>
      <div class="takeaway-card">
        <span class="takeaway-icon">✨</span>
        <div>
          <div class="takeaway-label">Session Spark · Positioning For the Future</div>
          <p class="takeaway-text">${escapeHtml(q.fact)}</p>
        </div>
      </div>
      <div style="margin-top:18px;display:flex;gap:12px;">
        <button type="button" id="btn-solo-next" class="btn btn-gold">
          ${state.soloIndex + 1 >= total ? '🏆 See Final Results' : 'Next Question →'}
        </button>
        <button type="button" id="btn-leave-game" class="btn btn-ghost">Exit</button>
      </div>
    `;
  } else {
    const pct = Math.round((state.soloCorrect / total) * 100);
    const title =
      pct >= 85
        ? 'Future-Ready Trailblazer!'
        : pct >= 60
        ? 'AI Momentum Builder!'
        : 'Ready to Level Up Today!';

    bodyHtml = `
      <div class="panel-card wide status-center" style="max-width:660px;">
        <div class="big-emoji">🏆</div>
        <h2 style="font-family:var(--font-display);font-size:2.1rem;margin:0;">${title}</h2>
        <p style="margin:0;color:var(--gold);font-size:1.35rem;font-weight:900;">
          ${state.soloScore.toLocaleString()} points
        </p>
        <p style="margin:0;color:var(--white-muted);">
          ${state.soloCorrect} / ${total} correct · Best Streak: 🔥 ${state.soloBestStreak}
        </p>
        <div class="takeaway-card" style="margin-top:10px;">
          <span class="takeaway-icon">🎤</span>
          <div>
            <div class="takeaway-label">Inspired for the Session?</div>
            <p class="takeaway-text">Get your notebook ready for ${escapeHtml(EVENT_INFO.speakerName)}: "${escapeHtml(EVENT_INFO.topic)}"</p>
          </div>
        </div>
        <div style="display:flex;gap:12px;margin-top:14px;flex-wrap:wrap;justify-content:center;">
          <button type="button" id="btn-solo-replay" class="btn btn-gold">Play Again</button>
          <button type="button" id="btn-leave-game" class="btn btn-ghost">Join Live Room</button>
        </div>
      </div>
    `;
  }

  return `
    ${renderTopBar({ user: state.user, isHost: false, inGame: true, muted: state.muted })}
    <main class="main-container">
      ${renderFlyerLockup(true)}
      ${bodyHtml}
    </main>
  `;
}

function render() {
  if (state.mode === 'live' && state.game) {
    appEl.innerHTML = renderLiveView();
  } else if (state.mode === 'solo') {
    appEl.innerHTML = renderSoloView();
  } else {
    appEl.innerHTML = renderHomeView();
  }
  bindEvents();
}

function bindEvents() {
  document.getElementById('btn-mute')?.addEventListener('click', () => {
    state.muted = sound.toggleMute();
    render();
  });

  document.getElementById('btn-sign-out')?.addEventListener('click', async () => {
    leaveGame();
    await signOutUser();
  });

  document.getElementById('pin-input')?.addEventListener('input', (e) => {
    state.pinInput = e.target.value.replace(/\D/g, '').slice(0, 6);
    e.target.value = state.pinInput;
  });

  document.getElementById('nickname-input')?.addEventListener('input', (e) => {
    state.nicknameInput = e.target.value.slice(0, 24);
  });

  document.querySelectorAll('[data-avatar]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedAvatar = btn.dataset.avatar;
      render();
    });
  });

  document.getElementById('join-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    joinLiveGame();
  });

  document.getElementById('btn-solo-warmup')?.addEventListener('click', () => {
    startSoloWarmup();
  });

  document.getElementById('btn-solo-replay')?.addEventListener('click', () => {
    startSoloWarmup();
  });

  document.getElementById('btn-solo-next')?.addEventListener('click', () => {
    nextSoloQuestion();
  });

  document.getElementById('btn-leave-game')?.addEventListener('click', () => {
    leaveGame();
  });

  document.querySelectorAll('[data-choice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      submitLiveAnswer(Number(btn.dataset.choice));
    });
  });

  document.querySelectorAll('[data-solo-choice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      revealSoloQuestion(Number(btn.dataset.soloChoice));
    });
  });
}

onAuthStateChanged(auth, (user) => {
  state.user = user;
  state.authReady = true;
  if (user && !state.nicknameInput) {
    state.nicknameInput = getDefaultNickname(user);
  }
  if (!user && state.mode !== 'home') {
    leaveGame();
    return;
  }
  render();
});

render();
