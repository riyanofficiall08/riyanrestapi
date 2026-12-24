const express = require('express');
const chalk = require('chalk');
const fs = require('fs');
const cors = require('cors');
const path = require('path');
const axios = require('axios');
const config = require('./config');
const { router: authRouter, requireApiKey } = require('./lib/auth');

const app = express();
const PORT = process.env.PORT || 5000;

app.enable("trust proxy");
app.set("json spaces", 2);

app.use(express.static(path.join(__dirname, 'src')));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(cors());

global.getBuffer = async (url, options = {}) => {
  try {
    const res = await axios({
      method: 'get',
      url,
      headers: {
        'DNT': 1,
        'Upgrade-Insecure-Request': 1
      },
      ...options,
      responseType: 'arraybuffer'
    });
    return res.data;
  } catch (err) {
    return err;
  }
};

global.fetchJson = async (url, options = {}) => {
  try {
    const res = await axios({
      method: 'GET',
      url,
      headers: { 'User-Agent': 'Mozilla/5.0' },
      ...options
    });
    return res.data;
  } catch (err) {
    return err;
  }
};

const settings = {
  name: "RIYANREST",
  description: "Simple and Easy-to-Use API Documentation for seamless WhatsApp Bot integration.",
  apiSettings: {
    creator: "RIYANREST"
  },
  links: config.whatsappUrl
};

app.use('/auth', authRouter);

app.use((req, res, next) => {
  const originalJson = res.json;

  res.json = function (data) {
    if (data && typeof data === 'object') {
      const responseData = {
        status: data.status,
        creator: settings.apiSettings.creator || "RIYANREST",
        ...data
      };
      return originalJson.call(this, responseData);
    }
    return originalJson.call(this, data);
  };

  next();
});

let totalRoutes = 0;
let rawEndpoints = {};

const registered = new Set();

const register = (ep, file, category) => {
  if (!ep || !ep.name || !ep.desc || !ep.path || typeof ep.run !== "function") return;
  const group = category || ep.category || "Tools";
  const cleanPath = ep.path.split("?")[0];
  if (registered.has(cleanPath)) return;
  registered.add(cleanPath);
  const methods = ep.methods || ["GET"];
  app.all(cleanPath, (req, res, next) => {
    if (methods.includes(req.method) || (req.method === "HEAD" && methods.includes("GET"))) return next();
    res.setHeader("Allow", methods.join(", "));
    res.status(405).json({ status: false, code: 405, error: "Method not allowed" });
  }, requireApiKey, ep.run);
  if (!rawEndpoints[group]) rawEndpoints[group] = [];
  rawEndpoints[group].push({
    name: ep.name,
    desc: ep.desc,
    path: ep.path,
    ...(ep.methods ? { method: methods[0] } : {}),
    ...(ep.innerDesc ? { innerDesc: ep.innerDesc } : {})
  });
  totalRoutes++;
  console.log(chalk.bgHex('#FFFF99').hex('#333').bold(` Loaded Route: ${group}/${file} → ${ep.name} `));
};

const loadRoutes = (folder, category) => {
  const entries = fs.readdirSync(folder, { withFileTypes: true })
    .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()));
  for (const entry of entries) {
    const filePath = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      loadRoutes(filePath, category || entry.name);
    } else if (path.extname(entry.name) === '.js') {
      try {
        const routeModule = require(filePath);
        if (typeof routeModule === "function") routeModule(app);
        for (const ep of [].concat(routeModule, routeModule.endpoint || [])) register(ep, entry.name, category);
      } catch (error) {
        console.error(`Failed to load ${entry.name}: ${error.message}`);
      }
    }
  }
};

loadRoutes(path.join(__dirname, 'api'));

console.log(chalk.bgHex('#90EE90').hex('#333').bold(' Load Complete! ✓ '));
console.log(chalk.bgHex('#90EE90').hex('#333').bold(` Total Routes Loaded: ${totalRoutes} `));

app.get('/settings', (req, res) => {
  const endpoints = {
    categories: Object.keys(rawEndpoints)
      .sort((a, b) => a.localeCompare(b))
      .map(category => ({
        name: category,
        items: rawEndpoints[category].sort((a, b) => a.name.localeCompare(b.name))
      }))
  };

  settings.categories = endpoints.categories;
  res.json(settings);
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'src/index.html'));
});

app.listen(PORT, () => {
  console.log(chalk.bgHex('#90EE90').hex('#333').bold(` Server is running on port ${PORT} `));
});

module.exports = app;