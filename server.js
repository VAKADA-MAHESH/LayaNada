require('dotenv').config();
const express = require('express');
const session = require('express-session');
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT || 3000);
app.disable('x-powered-by');
app.use(express.json({ limit: '10kb' }));
app.use(session({
  name: 'layanada.sid',
  secret: process.env.SESSION_SECRET || 'development-only-change-this-secret-before-deployment',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 24 * 60 * 60 * 1000 }
}));
app.use(express.static(path.join(__dirname, 'public')));

const otpStore = new Map();
const sendAttempts = new Map();
const OTP_TTL_MS = 5 * 60 * 1000;
const SEND_WINDOW_MS = 15 * 60 * 1000;
const MAX_SENDS = 5;
const MAX_VERIFY_ATTEMPTS = 5;
const emailConfigured = Boolean(process.env.EMAIL_USER && process.env.EMAIL_PASS);
const transporter = emailConfigured ? nodemailer.createTransport({service:'gmail',auth:{user:process.env.EMAIL_USER,pass:process.env.EMAIL_PASS}}) : null;
const validEmail = value => typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;

app.post('/api/send-otp', async (req,res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!validEmail(email)) return res.status(400).json({message:'Enter a valid email address.'});
  if (!emailConfigured) return res.status(503).json({message:'Email is not configured. Copy .env.example to .env and add your Gmail App Password.'});
  const now = Date.now();
  let rate = sendAttempts.get(email) || {count:0,startedAt:now};
  if (now-rate.startedAt > SEND_WINDOW_MS) rate = {count:0,startedAt:now};
  if (rate.count >= MAX_SENDS) return res.status(429).json({message:'Too many OTP requests. Try again in 15 minutes.'});
  const otp = crypto.randomInt(100000,1000000).toString();
  otpStore.set(email,{hash:crypto.createHash('sha256').update(otp).digest('hex'),expiresAt:now+OTP_TTL_MS,attempts:0});
  rate.count++; sendAttempts.set(email,rate);
  try {
    await transporter.sendMail({from:{name:'LayaNada',address:process.env.EMAIL_USER},to:email,subject:'Your LayaNada verification code',text:`Your LayaNada OTP is ${otp}. It expires in 5 minutes. Never share it.`});
    res.json({message:'OTP sent. Check your inbox and spam folder.'});
  } catch(error) { otpStore.delete(email); console.error('OTP email failed:',error.message); res.status(500).json({message:'Could not send OTP. Check your Gmail App Password and email settings.'}); }
});

app.post('/api/verify-otp',(req,res)=>{
  const email=String(req.body.email||'').trim().toLowerCase();
  const otp=String(req.body.otp||'').trim();
  const name=String(req.body.name||'Listener').trim().slice(0,30);
  if(!validEmail(email)||!/^\d{6}$/.test(otp)||name.length<2) return res.status(400).json({message:'Enter a valid email, 6-digit OTP and display name.'});
  const record=otpStore.get(email);
  if(!record) return res.status(400).json({message:'No active OTP found. Request a new one.'});
  if(Date.now()>record.expiresAt){otpStore.delete(email);return res.status(400).json({message:'OTP expired. Request a new one.'});}
  record.attempts++;
  if(record.attempts>MAX_VERIFY_ATTEMPTS){otpStore.delete(email);return res.status(429).json({message:'Too many incorrect attempts. Request a new OTP.'});}
  const hash=crypto.createHash('sha256').update(otp).digest('hex');
  const a=Buffer.from(hash),b=Buffer.from(record.hash);
  if(a.length!==b.length||!crypto.timingSafeEqual(a,b)) return res.status(400).json({message:'Incorrect OTP.'});
  otpStore.delete(email);
  req.session.user={email,name};
  req.session.save(err=>{if(err)return res.status(500).json({message:'Could not create session.'});res.json({message:'Email verified. Welcome to LayaNada.'});});
});

app.get('/api/me',(req,res)=>{
  if(!req.session.user)return res.status(401).json({loggedIn:false});
  res.json({loggedIn:true,email:req.session.user.email,name:req.session.user.name,plan:'free'});
});
app.post('/api/logout',(req,res)=>req.session.destroy(()=>{res.clearCookie('layanada.sid');res.json({message:'Logged out.'});}));
app.get('/app',(req,res)=>{if(!req.session.user)return res.redirect('/');res.sendFile(path.join(__dirname,'views','app.html'));});
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.listen(PORT,()=>console.log(`LayaNada running at http://localhost:${PORT}`));
