const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');

const family = 'BratNarrow';
GlobalFonts.registerFromPath(require.resolve('@fontsource/archivo-narrow/files/archivo-narrow-latin-400-normal.woff2'), family);

const size = 512;
const padding = 28;
const box = size - padding * 2;

function wrap(ctx, words) {
  const lines = [[]];
  for (const word of words) {
    const line = lines[lines.length - 1];
    if (line.length && ctx.measureText([...line, word].join(' ')).width > box) lines.push([word]);
    else line.push(word);
  }
  return lines;
}

function fit(ctx, words) {
  for (let font = 180; font > 8; font -= 2) {
    ctx.font = `${font}px ${family}`;
    const lines = wrap(ctx, words);
    const fitsWidth = words.every((word) => ctx.measureText(word).width <= box);
    if (fitsWidth && lines.length * font * 1.05 <= box) return { font, lines };
  }
  return { font: 8, lines: wrap(ctx, words) };
}

async function renderBrat({ text, format, blur }) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'top';
  const { font, lines } = fit(ctx, text.split(/\s+/));
  if (blur) ctx.filter = `blur(${blur}px)`;
  lines.forEach((words, row) => {
    const y = padding + row * font * 1.05;
    const used = words.reduce((sum, word) => sum + ctx.measureText(word).width, 0);
    const gap = words.length > 1 ? (box - used) / (words.length - 1) : 0;
    let x = padding;
    for (const word of words) {
      ctx.fillText(word, x, y);
      x += ctx.measureText(word).width + gap;
    }
  });
  return canvas.encode(format);
}

const fail = (res, code, error) => res.status(code).json({ status: false, code, error });

module.exports = {
  name: 'Brat Maker',
  desc: 'Brat sticker generator. Optional: format=webp|png (default png), blur=0-10 (default 0). Supports GET and POST.',
  category: 'Imagecreator',
  path: '/api/imagecreator/brat?apikey=&text=',
  methods: ['GET', 'POST'],
  async run(req, res) {
    const input = { ...req.query, ...(req.method === 'POST' ? req.body : {}) };
    const text = typeof input.text === 'string' ? input.text.trim() : '';
    const format = String(input.format || 'png').toLowerCase();
    const blur = Number(input.blur || 0);
    if (!text) return fail(res, 400, 'Parameter text is required');
    if (text.length > 200) return fail(res, 400, 'Parameter text must be at most 200 characters');
    if (!['png', 'webp'].includes(format)) return fail(res, 400, 'Parameter format must be png or webp');
    if (!Number.isFinite(blur) || blur < 0 || blur > 10) return fail(res, 400, 'Parameter blur must be a number from 0 to 10');
    try {
      const image = await renderBrat({ text, format, blur });
      res.setHeader('Content-Type', `image/${format}`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(image);
    } catch (error) {
      console.error(error.message);
      fail(res, 500, 'Failed to generate image');
    }
  }
};
