import { EVENT_INFO } from './questions-seed.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatPin(pin) {
  const clean = String(pin || '').replace(/\D/g, '').slice(0, 6);
  return clean.length === 6 ? `${clean.slice(0, 3)} ${clean.slice(3)}` : clean;
}

export function generatePin() {
  const num = Math.floor(100000 + Math.random() * 900000);
  return String(num);
}

export function formatResponseTime(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '';
  return `${(ms / 1000).toFixed(2)}s`;
}

export function formatTotalTime(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '';
  return `${(ms / 1000).toFixed(1)}s`;
}

export function renderTopBar({
  user,
  isHost = false,
  inGame = false,
  muted = false,
  extraRightHtml = ''
}) {
  const firstName = (user?.displayName || user?.email || 'Player').split(' ')[0];
  const userHtml = user
    ? `
      <div class="user-pill">
        ${user.photoURL ? `<img src="${escapeHtml(user.photoURL)}" alt="" referrerpolicy="no-referrer" />` : '<span>👤</span>'}
        <span class="user-name">${escapeHtml(firstName)}</span>
        <button type="button" id="btn-sign-out" title="Sign out">Sign out</button>
      </div>
    `
    : '';

  const navLink = inGame
    ? ''
    : isHost
      ? `<a class="icon-btn" href="/">📱 <span class="btn-label">Player</span></a>`
      : `<a class="icon-btn gold-outline" href="/host">🖥️ <span class="btn-label">Host</span></a>`;

  return `
    <header class="flyer-topbar">
      <div class="topbar-brand-row">
        <div class="church-brand">
          <img class="church-logo" src="/assets/church-logo.png" alt="Lifeway Baptist Church" />
          <div class="church-meta">
            <span class="church-name">${escapeHtml(EVENT_INFO.church)}</span>
            <span class="church-addr">${escapeHtml(EVENT_INFO.churchLocation)}</span>
          </div>
        </div>
        <div class="ssh-mark ssh-mobile" aria-hidden="true">SSH<br/>2026</div>
      </div>
      <div class="topbar-right">
        ${extraRightHtml}
        <button type="button" id="btn-mute" class="icon-btn" title="Toggle sound (M)" aria-label="Toggle sound">
          ${muted ? '🔇' : '🔊'} <span class="btn-label">${muted ? 'Muted' : 'Sound'}</span>
        </button>
        ${navLink}
        ${userHtml}
        <div class="ssh-mark ssh-desktop" aria-hidden="true">SSH<br/>2026</div>
      </div>
    </header>
  `;
}

export function renderFlyerLockup(compact = false) {
  return `
    <div class="flyer-lockup ${compact ? 'compact' : ''}">
      <h1 class="flyer-h1">
        Single's<br/>
        <span class="flyer-h1-line2">
          <span>Summit</span>
          <span class="year-box">26</span>
        </span>
      </h1>
      <div class="flyer-subtitle-wrap">
        <p class="flyer-subtitle">${escapeHtml(EVENT_INFO.subtitle)}</p>
        <div class="flyer-underline"></div>
      </div>
    </div>
  `;
}

export function renderSpeakerTopicBanner() {
  return `
    <section class="speaker-topic-banner" aria-label="Featured Session">
      <div class="topic-card">
        <span class="topic-label">Topic:</span>
        <p class="topic-text">${escapeHtml(EVENT_INFO.topic)}</p>
      </div>
      <div class="speaker-card">
        <img class="speaker-photo" src="/assets/jesutoni.jpg" alt="Jesutoni Aderibigbe" />
        <div class="speaker-plate">
          <div class="speaker-name">${escapeHtml(EVENT_INFO.speakerName)}</div>
          <div class="speaker-role">${escapeHtml(EVENT_INFO.speakerRole)}</div>
        </div>
      </div>
    </section>
  `;
}

export function renderFlyerFooter() {
  return `
    <footer class="flyer-footer">
      <div class="flyer-footer-inner">
        <div class="footer-item">
          <span class="footer-icon" aria-hidden="true">⏰</span>
          <div>
            <span class="footer-label">Time:</span>
            <span class="footer-value">${escapeHtml(EVENT_INFO.time)}</span>
          </div>
        </div>
        <div class="footer-item">
          <span class="footer-icon" aria-hidden="true">📅</span>
          <div>
            <span class="footer-label">Date:</span>
            <span class="footer-value">${escapeHtml(EVENT_INFO.date)}</span>
          </div>
        </div>
        <div class="footer-item">
          <span class="footer-icon" aria-hidden="true">📍</span>
          <div>
            <span class="footer-label">Visit us at:</span>
            <span class="footer-value">${escapeHtml(EVENT_INFO.churchFullAddress)}</span>
          </div>
        </div>
      </div>
    </footer>
  `;
}

export function renderAuthFallbackBanner(authNotice) {
  if (!authNotice) return '';
  if (authNotice.popupFallback) {
    return `
      <div class="alert-banner" role="alert">
        Sign-in popup couldn't open in this view.
        <a href="${escapeHtml(authNotice.standaloneUrl)}" target="_blank" rel="noopener noreferrer">Open in Browser to Sign In</a>
      </div>
    `;
  }
  return `
    <div class="alert-banner error" role="alert">
      ${escapeHtml(authNotice.message || 'Could not complete sign-in. Please try again.')}
    </div>
  `;
}
