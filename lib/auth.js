const crypto = require('crypto');
const { promisify } = require('util');
const express = require('express');
const store = require('./store');

const scrypt = promisify(crypto.scrypt);
const router = express.Router();
const week = 60 * 60 * 24 * 7;
const sha = (value) => crypto.createHash('sha256').update(value).digest('hex');
const random = () => crypto.randomBytes(24).toString('hex');
const fail = (res, code, error) => res.status(code).json({ status: false, code, error });

const safe = (handler) => async (req, res, next) => {
  try {
    await handler(req, res, next);
  } catch (error) {
    console.error(error.message);
    fail(res, 503, 'Account service is unavailable');
  }
};

const getUser = async (username) => JSON.parse(await store('GET', `user:${username}`));
const saveUser = (username, user) => store('SET', `user:${username}`, JSON.stringify(user));
const sessionToken = (req) => (/(?:^|;\s*)session=([a-f0-9]{48})/.exec(req.headers.cookie || '') || [])[1];

function setCookie(req, res, value, maxAge) {
  res.setHeader('Set-Cookie', `session=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${req.secure ? '; Secure' : ''}`);
}

async function startSession(req, res, username) {
  const token = random();
  await store('SET', `session:${sha(token)}`, username, 'EX', week);
  setCookie(req, res, token, week);
}

const jsonOnly = (req, res, next) =>
  req.method === 'GET' || req.is('application/json') ? next() : fail(res, 415, 'JSON body required');

const limit = safe(async (req, res, next) => {
  const key = `rate:${req.ip}`;
  const count = await store('INCR', key);
  if (count === 1) await store('EXPIRE', key, 900);
  if (count > 20) return fail(res, 429, 'Too many attempts, try again in 15 minutes');
  next();
});

const requireSession = safe(async (req, res, next) => {
  const token = sessionToken(req);
  const username = token && (await store('GET', `session:${sha(token)}`));
  const user = username && (await getUser(username));
  if (!user) return fail(res, 401, 'Please log in');
  req.account = { username, user };
  next();
});

function credentials(req) {
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const valid = /^[a-z0-9_]{3,24}$/.test(username) && password.length >= 8 && password.length <= 128;
  return { username, password, valid };
}

router.use(jsonOnly);
router.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

router.post('/register', limit, safe(async (req, res) => {
  const { username, password, valid } = credentials(req);
  if (!valid) return fail(res, 400, 'Username: 3-24 letters, numbers or _. Password: 8-128 characters');
  const salt = random();
  const hash = (await scrypt(password, salt, 64)).toString('hex');
  const created = await store('SET', `user:${username}`, JSON.stringify({ salt, hash, apiKey: null }), 'NX');
  if (!created) return fail(res, 409, 'Username is already taken');
  await startSession(req, res, username);
  res.json({ status: true, username, apiKey: null });
}));

router.post('/login', limit, safe(async (req, res) => {
  const { username, password, valid } = credentials(req);
  const user = valid && (await getUser(username));
  const match = user && crypto.timingSafeEqual(await scrypt(password, user.salt, 64), Buffer.from(user.hash, 'hex'));
  if (!match) return fail(res, 401, 'Wrong username or password');
  await startSession(req, res, username);
  res.json({ status: true, username, apiKey: user.apiKey });
}));

router.post('/logout', safe(async (req, res) => {
  const token = sessionToken(req);
  if (token) await store('DEL', `session:${sha(token)}`);
  setCookie(req, res, '', 0);
  res.json({ status: true });
}));

router.get('/me', requireSession, (req, res) => {
  res.json({ status: true, username: req.account.username, apiKey: req.account.user.apiKey });
});

async function replaceKey(req, res, apiKey) {
  const { username, user } = req.account;
  if (user.apiKey) await store('DEL', `key:${sha(user.apiKey)}`);
  if (apiKey) await store('SET', `key:${sha(apiKey)}`, username);
  await saveUser(username, { ...user, apiKey });
  res.json({ status: true, username, apiKey });
}

router.post('/key', requireSession, safe((req, res) => replaceKey(req, res, `ryn_${random()}`)));
router.delete('/key', requireSession, safe((req, res) => replaceKey(req, res, null)));

const requireApiKey = safe(async (req, res, next) => {
  const { apikey } = req.query;
  if (!apikey) return fail(res, 400, 'Parameter apikey is required');
  const username = typeof apikey === 'string' && (await store('GET', `key:${sha(apikey)}`));
  const user = username && (await getUser(username));
  if (!user || user.apiKey !== apikey) return fail(res, 401, 'Apikey invalid');
  next();
});

module.exports = { router, requireApiKey };
