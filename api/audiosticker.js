const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const net = require('net');
const dns = require('dns');
const http = require('http');
const https = require('https');
const { execFile } = require('child_process');
const ffmpeg = require('ffmpeg-static');

const limits = { image: 5 * 1024 * 1024, audio: 10 * 1024 * 1024, seconds: 30, output: 4 * 1024 * 1024 };

const blocked = new net.BlockList();
for (const [address, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) {
  blocked.addSubnet(address, prefix, 'ipv4');
}

const isPublic = (address) =>
  net.isIPv4(address) ? !blocked.check(address, 'ipv4') : /^[23]/.test(address) && !address.startsWith('2002:');

const problem = (code, message) => Object.assign(new Error(message), { code });

function lookup(hostname, options, callback) {
  dns.lookup(hostname, { all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (!addresses.every((item) => isPublic(item.address))) return callback(problem(400, 'URL host is not allowed'));
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

function download(link, max, label, redirects = 3) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(link);
    } catch {
      return reject(problem(400, `Parameter ${label} must be a valid URL`));
    }
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (!['http:', 'https:'].includes(url.protocol) || (net.isIP(host) && !isPublic(host))) {
      return reject(problem(400, `Parameter ${label} URL is not allowed`));
    }
    const client = url.protocol === 'https:' ? https : http;
    const request = client.get(url, { lookup, signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'RIYANREST' } }, (response) => {
      const { statusCode, headers } = response;
      if (statusCode >= 300 && statusCode < 400 && headers.location && redirects) {
        response.resume();
        return resolve(download(new URL(headers.location, url).href, max, label, redirects - 1));
      }
      if (statusCode !== 200) {
        response.resume();
        return reject(problem(502, `Failed to download ${label}: HTTP ${statusCode}`));
      }
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > max) return request.destroy(problem(413, `File ${label} is too large`));
        chunks.push(chunk);
      });
      response.on('end', () => resolve(Buffer.concat(chunks)));
      response.on('error', reject);
    });
    request.on('error', (error) => reject(typeof error.code === 'number' ? error : problem(502, `Failed to download ${label}`)));
  });
}

const tag = (buffer, start, end) => buffer.subarray(start, end).toString('latin1');

const isImage = (b) =>
  tag(b, 1, 4) === 'PNG' || (b[0] === 0xff && b[1] === 0xd8) || (tag(b, 0, 4) === 'RIFF' && tag(b, 8, 12) === 'WEBP');

const isAudio = (b) =>
  tag(b, 0, 3) === 'ID3' || tag(b, 0, 4) === 'OggS' || (tag(b, 0, 4) === 'RIFF' && tag(b, 8, 12) === 'WAVE') ||
  tag(b, 4, 8) === 'ftyp' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0);

function encode(image, audio, output) {
  const args = [
    '-y', '-loglevel', 'error',
    '-protocol_whitelist', 'file', '-loop', '1', '-framerate', '10', '-i', image,
    '-protocol_whitelist', 'file', '-i', audio,
    '-map', '0:v:0', '-map', '1:a:0',
    '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:white,setsar=1,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-crf', '30',
    '-c:a', 'aac', '-b:a', '96k', '-ac', '2',
    '-shortest', '-fflags', '+shortest', '-max_interleave_delta', '100M', '-t', String(limits.seconds), '-fs', String(limits.output), '-movflags', '+faststart', output
  ];
  return new Promise((resolve, reject) => {
    execFile(ffmpeg, args, { timeout: 25000 }, (error) => (error ? reject(error) : resolve()));
  });
}

const fail = (res, code, error) => res.status(code).json({ status: false, code, error });

module.exports = {
  name: 'Audio Sticker Maker',
  desc: 'Combine an image (PNG, JPG, WEBP) and audio (MP3, OGG, WAV, M4A) into a 512x512 MP4, max 30 seconds. Supports GET and POST.',
  category: "Imagecreator",
  path: '/api/Imagecreator/audiosticker?apikey=&image=&audio=',
  methods: ['GET', 'POST'],
  async run(req, res) {
    const input = { ...req.query, ...(req.method === 'POST' ? req.body : {}) };
    for (const name of ['image', 'audio']) {
      if (typeof input[name] !== 'string' || !input[name]) return fail(res, 400, `Parameter ${name} is required`);
    }
    let folder;
    try {
      const [image, audio] = await Promise.all([
        download(input.image, limits.image, 'image'),
        download(input.audio, limits.audio, 'audio')
      ]);
      if (!isImage(image)) return fail(res, 415, 'Image must be PNG, JPG or WEBP');
      if (!isAudio(audio)) return fail(res, 415, 'Audio must be MP3, OGG, WAV or M4A');
      folder = await fs.mkdtemp(path.join(os.tmpdir(), 'sticker-'));
      const files = ['image', 'audio', 'out.mp4'].map((name) => path.join(folder, name));
      await Promise.all([fs.writeFile(files[0], image), fs.writeFile(files[1], audio)]);
      await encode(...files);
      const video = await fs.readFile(files[2]);
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(video);
    } catch (error) {
      console.error(error.message);
      if (typeof error.code === 'number' && error.code >= 400) return fail(res, error.code, error.message);
      fail(res, 500, 'Failed to create audio sticker');
    } finally {
      if (folder) await fs.rm(folder, { recursive: true, force: true });
    }
  }
};
