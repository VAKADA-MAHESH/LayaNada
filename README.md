# LayaNada Music App (starter build)

## Included
- Email OTP sign-in through the Node.js backend (no demo OTP bypass).
- Protected music app route and server session.
- Audius-based independent music discovery and streaming as in the supplied prototype.
- Search, trending, Telugu categories, language discovery, playback controls, queue, favourites, playlists and recent tracks.
- Premium, profile and settings screens. Payment verification is intentionally postponed; Premium is not activated.

## Requirements
- Node.js 18 or newer
- Internet connection for Audius, Tailwind CDN and Google Fonts
- Gmail account with 2-Step Verification and a Gmail App Password for OTP delivery

## Setup (Windows CMD)
1. Extract this ZIP.
2. Open the extracted `LayaNada_App` folder in VS Code.
3. Run `npm install`.
4. Copy `.env.example` to `.env`.
5. Add your Gmail address and Gmail App Password to `.env`. Never share `.env` or upload it to GitHub/Replit.
6. Set `SESSION_SECRET` to a long random value.
7. Run `npm start`.
8. Open http://localhost:3000

## Important limitations
- Payment verification is not included. The Premium page is informational only.
- Audius provides independent/community-uploaded tracks, not a licensed catalogue of every commercial Telugu or other-language film song. Availability and stream access depend on Audius.
- Playlists, favourites and recent tracks are currently stored in the browser's localStorage. They are browser-specific and are not yet synced across devices or accounts.
- OTP records and sessions use in-memory/default development storage. For production, use a persistent session store and database, HTTPS, secure secret management, and stronger account/rate-limit controls.
- This is a local development starter, not a production-ready commercial streaming service.
