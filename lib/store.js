const fs = require('fs');
const path = require('path');
const axios = require('axios');

const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const file = path.join(__dirname, '..', '.data', 'store.json');

async function remote(args) {
  const { data } = await axios.post(url, args, {
    headers: { Authorization: `Bearer ${token}` },
    timeout: 8000
  });
  return data.result;
}

function local([command, key, value, ...options]) {
  const db = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  if (db[key] && db[key].expires && db[key].expires < Date.now()) delete db[key];
  const entry = db[key];
  let result = 'OK';
  if (command === 'GET') return entry ? entry.value : null;
  if (command === 'SET') {
    if (options.includes('NX') && entry) return null;
    const ex = options.indexOf('EX');
    db[key] = { value, expires: ex < 0 ? 0 : Date.now() + options[ex + 1] * 1000 };
  }
  if (command === 'DEL') delete db[key];
  if (command === 'INCR') {
    result = Number(entry ? entry.value : 0) + 1;
    db[key] = { expires: 0, ...entry, value: result };
  }
  if (command === 'EXPIRE' && entry) entry.expires = Date.now() + value * 1000;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(db));
  return result;
}

module.exports = async (...args) => {
  if (url && token) return remote(args);
  if (process.env.VERCEL) throw new Error('Database is not configured');
  return local(args);
};
