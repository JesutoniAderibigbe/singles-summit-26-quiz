# Single's Summit 26 — Homecoming 4.0 · Live Icebreaker Arena

Kahoot-style live multiplayer icebreaker game themed after the **Single's Summit 26 — Homecoming 4.0** flyer for **Lifeway Baptist Church, Opelope Olorun Estate, Elewuro, Ibadan** (Monday, 28th December 2026 · 11:00AM Prompt).

Built for **Jesutoni Aderibigbe's** session:
> **"Positioning For the Future: Leveraging Artificial Intelligence and Digital Skills for Career Opportunities."**

## Live Links
- **Attendee Phone Arena (+ Solo Warm-Up):** https://singles-summit-26-quiz-898901148053.europe-west1.run.app
- **Projector Host Screen:** https://singles-summit-26-quiz-898901148053.europe-west1.run.app/host

## Features
- **Flyer-Faithful UI:** Deep crimson velvet palette, Lifeway Baptist Church emblem, boxed **26** lockup, italic gold *Homecoming 4.0* underline, Jesutoni Aderibigbe's portrait & crimson topic card, and mobile-first responsive layout.
- **15 Curated Icebreakers:** Opens with two live **Room Polls** (relationship status & career/hustle vibe where every voter earns +500 pts and live room vote percentages display on the projector), followed by 13 AI & digital-skills trivia rounds including **AI Tool Check** (*Cursor, Lovable, Amala, ChatGPT*), **Emoji Puzzles**, **Future Myth-Busters**, and **Session Spark** takeaways.
- **Projector Host Controls (`/host`):** Auto-generated 6-digit PIN + scannable QR code, live lobby chips (click to remove), `Space`/`Enter`/`→` advance, `F` fullscreen, `M` sound mute (pure Web Audio synth), live reveal bar chart, speed + streak scoring, confetti podium, **Resume Recent Room**, and a live **Edit Deck** modal.
- **Mobile Player & Solo Warm-Up (`/`):** Auto-fills PIN from QR scan (`/?pin=XXXXXX`), avatar picker, thumb-friendly 2×2 tiles, instant feedback + streaks + rank, and a 1-click **Solo Warm-Up** mode.

## Stack & Structure
- `index.html`, `src/player.js` — Attendee mobile arena & Solo Warm-Up
- `host.html`, `src/host.js` — Projector host controller & Question Deck editor
- `src/questions-seed.js` — 15 curated questions & event metadata
- `src/styles.css`, `src/ui-shared.js`, `src/sound.js` — Flyer design system & Web Audio synth
- `server.js` — Express production server (`PORT` / Cloud Run ready)
- `firestore.rules`, `firebase-blueprint.json` — Least-privilege Firestore Security Rules & data schema

## Local Development
```bash
cp firebase-applet-config.example.json firebase-applet-config.json
# Fill in your Firebase Web App config in firebase-applet-config.json
npm install
npm run dev       # Vite dev server
npm run build     # Production build into dist/
npm start         # Serve dist/ on http://localhost:8080
```
