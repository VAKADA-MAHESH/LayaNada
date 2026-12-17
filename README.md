# LayaNada

LayaNada is a music discovery and streaming web app prototype. This version includes a Netlify Functions backend for email OTP sign-in, Supabase storage for OTPs and rate limits, signed secure login cookies, and Audius-based music discovery.

## Deploy to Netlify (free tier)

### 1. Prepare Supabase

The project uses the Supabase project you already created. Open **Supabase → SQL Editor**, paste the complete contents of `supabase/netlify_setup.sql`, and run it once. This adds the OTP attempt counter, the unique email index, and a persistent OTP send-rate limit. Keep RLS enabled. Do not create public policies for these tables.

### 2. Add environment variables in Netlify

Open your Netlify site → **Site configuration → Environment variables** and add these variables. Use the values from your private key file and your Gmail `.env` file. Do not paste secrets into GitHub or frontend files.

- `SUPABASE_URL` = your Supabase project URL
- `SUPABASE_SECRET_KEY` = your Supabase **Secret** key (server-side only; never the publishable key)
- `EMAIL_USER` = your Gmail address
- `EMAIL_PASS` = your Gmail App Password (not your normal Gmail password)
- `SESSION_SECRET` = a random secret with at least 32 characters

After adding or changing variables, trigger a new deploy so functions receive them.

### 3. Deploy the GitHub repository

1. Push this updated project to the GitHub repository connected to Netlify. The deployment root must contain `netlify.toml`, `package.json`, `public/`, and `netlify/functions/`.
2. In Netlify choose **Add new site → Import an existing project** and select the LayaNada GitHub repository.
3. Build command: leave blank. Publish directory: `public`. Functions directory: `netlify/functions` (also defined in `netlify.toml`).
4. Deploy the site.

If the existing Netlify site is already linked to this repository, simply push the updated files to `main`; Netlify should deploy automatically.

### 4. Test sign-in

Open the Netlify URL in a private/incognito browser window. Enter an email you can access, request an OTP, and enter the code received. Check Netlify **Functions → api → Logs** if a request fails. Never share the OTP or secrets.

## Local development

The original Express server remains available for local testing:

1. Install Node.js 18 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and fill in Gmail settings.
4. Run `npm start` and open `http://localhost:3000`.

The local Express server uses in-memory OTP/session storage. The Netlify deployment uses the serverless function and Supabase OTP storage.

## Current limitations

- Premium payment verification is not implemented. The app does not activate Premium or collect payments.
- Audius provides independent/community-uploaded tracks, not a licensed catalogue of every commercial film song. Availability depends on Audius.
- Playlists, favourites, and recent tracks are stored in browser localStorage, so they do not sync between devices.
- This is a prototype. Before a public commercial launch, add abuse monitoring, account management, privacy/terms pages, and appropriate music licensing.
