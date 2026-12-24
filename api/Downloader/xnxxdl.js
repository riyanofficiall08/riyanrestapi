const axios = require('axios');
const qs = require('qs');
const cheerio = require('cheerio');

// ============================
//      FUNCTION XNXX-DL
// ============================
async function xnxxDl(url) {
  let data = qs.stringify({
    url,
    csrfmiddlewaretoken: 'HDkGxcRWF7sp7QxE8CAALfwXmLkmjJiKLml3hYuraPrpFUutZWuOqY7JO7mMKGER'
  });

  let config = {
    method: 'POST',
    url: 'https://www.tubeninja.net/get',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Linux; Android 15; 23124RA7EO Build/AQ3A.240829.003) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.7444.174 Mobile Safari/537.36',
      'Accept-Encoding': 'gzip, deflate, br, zstd',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
      'Origin': 'https://www.tubeninja.net',
      'Referer': 'https://www.tubeninja.net/',
      'Cookie': 'csrftoken=BbDfitVqFxkhtNIjeokPgRR78LdIMEFqFUEC2fyVafjh1RF85Ie3VAsTA7f8dB1x'
    },
    data
  };

  try {
    const res = await axios.request(config);
    const html = res.data;

    // Load HTML ke cheerio
    const $ = cheerio.load(html);

    // Cari <a download href="https://cdn77...">
    const cdnLinks = [];
    $('a[download]').each((i, el) => {
      const link = $(el).attr('href');
      if (link && link.includes('cdn77')) {
        cdnLinks.push(link);
      }
    });

    return {
      high: cdnLinks[0] || null,
      low: cdnLinks[1] || null,
      total_found: cdnLinks.length
    };

  } catch (err) {
    return { error: err.message };
  }
}



// ============================
//      FUNCTION XNXX SEARCH
// ============================



// ============================
//      ENDPOINT EXPRESS
// ============================
module.exports = [
  {
    name: "XNXX",
    desc: "Download video xnxx 18+",
    category: "Downloader",
    path: "/download/xnxx?apikey=&url=",
    async run(req, res) {
      const { url } = req.query;


      if (!url) {
        return res.json({ status: false, error: "Url is required" });
      }

      try {
        const result = await xnxxDl(url);
        return res.status(200).json({ status: true, result });

      } catch (error) {
        return res.status(500).json({ status: false, error: error.message });
      }
    }
  }
];
