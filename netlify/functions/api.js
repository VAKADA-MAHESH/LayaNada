const crypto = require('crypto');
const nodemailer = require('nodemailer');

const OTP_TTL_MS = 5 * 60 * 1000;
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_VERIFY_ATTEMPTS = 5;

function json(statusCode, data, extraHeaders = {}) {
  return { statusCode, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders }, body: JSON.stringify(data) };
}
function env(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing Netlify environment variable: ${name}`);
  return value;
}
function validEmail(value) {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
function sha256(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function sign(value) { return crypto.createHmac('sha256', env('SESSION_SECRET')).update(value).digest('base64url'); }
function createSession(user) {
  const payload = Buffer.from(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
function readSession(event) {
  const cookies = event.headers.cookie || event.headers.Cookie || '';
  const match = cookies.split(';').map(v => v.trim()).find(v => v.startsWith('layanada.sid='));
  if (!match) return null;
  const token = decodeURIComponent(match.slice('layanada.sid='.length));
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
  try {
    const user = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!user.email || !user.exp || user.exp < Math.floor(Date.now() / 1000)) return null;
    return user;
  } catch { return null; }
}
function sessionCookie(user) {
  return `layanada.sid=${encodeURIComponent(createSession(user))}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`;
}
const clearCookie = 'layanada.sid=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';

async function supabase(path, options = {}) {
  const base = env('SUPABASE_URL').replace(/\/$/, '');
  const key = env('SUPABASE_SECRET_KEY');
  const response = await fetch(`${base}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: options.prefer || 'return=minimal',
      ...(options.headers || {})
    }
  });
  if (!response.ok) {
    const detail = await response.text();
    console.error('Supabase request failed:', response.status, detail);
    throw new Error('Database request failed. Check Supabase configuration and SQL setup.');
  }
  if (response.status === 204) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

exports.handler = async (event) => {
  const method = event.httpMethod;
  let path = event.path || new URL(event.rawUrl).pathname;
  path = path.replace(/^\/\.netlify\/functions\/api/, '/api');
  if (path === '/api') path = '/api/';

  if (method === 'OPTIONS') return { statusCode: 204, headers: { 'Allow': 'GET, POST, OPTIONS' }, body: '' };
  let body = {};
  try { body = event.body ? JSON.parse(event.body) : {}; }
  catch { return json(400, { message: 'Invalid request body.' }); }

  try {
    if (method === 'POST' && path === '/api/send-otp') {
      const email = String(body.email || '').trim().toLowerCase();
      if (!validEmail(email)) return json(400, { message: 'Enter a valid email address.' });
      const allowed = await supabase('rpc/consume_email_otp_send_limit', {
        method: 'POST', body: JSON.stringify({ p_email: email }), prefer: 'return=representation'
      });
      if (allowed !== true && !(Array.isArray(allowed) && allowed[0] === true)) {
        return json(429, { message: 'Too many OTP requests. Try again in 15 minutes.' });
      }
      const otp = crypto.randomInt(100000, 1000000).toString();
      const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();
      await supabase('email_otps?on_conflict=email', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ email, otp_hash: sha256(otp), expires_at: expiresAt, verified: false, attempts: 0 })
      });
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: { user: env('EMAIL_USER'), pass: env('EMAIL_PASS') }
      });
      try {
        await transporter.sendMail({
          from: { name: 'LayaNada', address: env('EMAIL_USER') },
          to: email,
          subject: 'Your LayaNada verification code',
          text: `Your LayaNada OTP is ${otp}. It expires in 5 minutes. Never share it.`
        });
      } catch (error) {
        await supabase(`email_otps?email=eq.${encodeURIComponent(email)}`, { method: 'DELETE' });
        console.error('OTP email failed:', error.message);
        return json(500, { message: 'Could not send OTP. Check the Gmail settings in Netlify.' });
      }
      return json(200, { message: 'OTP sent. Check your inbox and spam folder.' });
    }

    if (method === 'POST' && path === '/api/verify-otp') {
      const email = String(body.email || '').trim().toLowerCase();
      const otp = String(body.otp || '').trim();
      const name = String(body.name || 'Listener').trim().slice(0, 30);
      if (!validEmail(email) || !/^\d{6}$/.test(otp) || name.length < 2) {
        return json(400, { message: 'Enter a valid email, 6-digit OTP and display name.' });
      }
      const rows = await supabase(`email_otps?email=eq.${encodeURIComponent(email)}&select=email,otp_hash,expires_at,attempts&limit=1`);
      const record = rows && rows[0];
      if (!record) return json(400, { message: 'No active OTP found. Request a new one.' });
      if (Date.now() > Date.parse(record.expires_at)) {
        await supabase(`email_otps?email=eq.${encodeURIComponent(email)}`, { method: 'DELETE' });
        return json(400, { message: 'OTP expired. Request a new one.' });
      }
      const attempts = Number(record.attempts || 0) + 1;
      if (attempts > MAX_VERIFY_ATTEMPTS) {
        await supabase(`email_otps?email=eq.${encodeURIComponent(email)}`, { method: 'DELETE' });
        return json(429, { message: 'Too many incorrect attempts. Request a new OTP.' });
      }
      await supabase(`email_otps?email=eq.${encodeURIComponent(email)}`, {
        method: 'PATCH', body: JSON.stringify({ attempts }), prefer: 'return=minimal'
      });
      const submitted = Buffer.from(sha256(otp));
      const stored = Buffer.from(record.otp_hash);
      if (submitted.length !== stored.length || !crypto.timingSafeEqual(submitted, stored)) {
        return json(400, { message: 'Incorrect OTP.' });
      }
      await supabase(`email_otps?email=eq.${encodeURIComponent(email)}`, { method: 'DELETE' });
      return json(200, { message: 'Email verified. Welcome to LayaNada.' }, { 'Set-Cookie': sessionCookie({ email, name }) });
    }

    if (method === 'GET' && path === '/api/me') {
      const user = readSession(event);
      if (!user) return json(401, { loggedIn: false });
      return json(200, { loggedIn: true, email: user.email, name: user.name, plan: 'free' });
    }

    if (method === 'POST' && path === '/api/logout') {
      return json(200, { message: 'Logged out.' }, { 'Set-Cookie': clearCookie });
    }

    return json(404, { message: 'API route not found.' });
  } catch (error) {
    console.error('LayaNada API error:', error.message);
    return json(500, { message: error.message.includes('Missing Netlify environment variable') ? error.message : 'Server error. Check Netlify function logs.' });
  }
};
