const axios = require('axios');
const cheerio = require('cheerio');

async function xnxxSearch(query) {
  const config = {
    method: 'GET',
    url: `https://www.xnxx.com/search/${encodeURIComponent(query)}`,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Linux; Android 15)',
      'Accept': 'text/html,application/xhtml+xml',
      'Referer': 'https://www.google.com/'
    }
  };

  const response = await axios.request(config);
  const $ = cheerio.load(response.data);

  let hasil = [];

  $(".thumb-block").each((i, el) => {
    const block = $(el);

    const a = block.find(".thumb-under p a");
    const title = a.attr("title") || a.text().trim();
    const href = a.attr("href");
    const link = href ? "https://www.xnxx.com" + href : null;

    // views
    let views = block.find(".metadata .right").first().text().trim();
    views = views.replace(/(\d+%)/, "").trim();

    // duration
    let durationMatch = block.find(".metadata").text().match(/(\d+min)/);
    const duration = durationMatch ? durationMatch[1] : null;

    // quality
    let quality = block.find(".video-hd").text().trim() || null;

    if (title && link) {
      hasil.push({
        title,
        link,
        duration,
        views,
        quality
      });
    }
  });

  return hasil;
}

module.exports = {
    name: "XNXX Search",
    desc: "Search video xnxx 18+",
    category: "Search",
    path: "/search/xnxx?apikey=&query=",
    async run(req, res) {
      const { query } = req.query;


      if (!query) {
        return res.json({ status: false, error: "Query is required" });
      }

      try {
        const result = await xnxxSearch(query);
        return res.status(200).json({ status: true, result });

      } catch (err) {
        return res.status(500).json({ status: false, error: err.message });
      }
    }
  };
