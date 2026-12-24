const categoryIcons = {
  Downloader: 'folder',
  Imagecreator: 'image',
  Openai: 'smart_toy',
  Random: 'shuffle',
  Search: 'search',
  Stalker: 'visibility',
  Tools: 'build',
  'AI Tools': 'psychology'
};
const colors = ['pink', 'blue', 'lime', 'orange', 'yellow'];
const $ = (selector, root = document) => root.querySelector(selector);
let settings = {};
let toastTimer;
let account = null;

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

async function loadSettings() {
  try {
    const response = await fetch('/settings');
    if (!response.ok) throw new Error('Settings not found');
    return await response.json();
  } catch {
    return { name: 'RIYANREST', description: 'Interactive API documentation with real-time testing', categories: [] };
  }
}

const extractParameters = (path) =>
  [...new URLSearchParams(path.split('?')[1] || '')]
    .filter(([, value]) => value === '' || value === 'YOUR_API_KEY')
    .map(([name]) => name);

function endpointTemplate(item, c, e) {
  const method = item.method || 'GET';
  const path = item.path.split('?')[0];
  const fields = extractParameters(item.path).map((name) => `
    <div>
      <label for="param-${c}-${e}-${escapeHtml(name)}">${escapeHtml(name)} * <small>${name === 'limit' ? 'number' : 'string'}</small></label>
      <input class="field" type="text" id="param-${c}-${e}-${escapeHtml(name)}" name="${escapeHtml(name)}" required autocomplete="off">
    </div>`).join('');
  return `
  <details class="endpoint" data-c="${c}" data-e="${e}">
    <summary>
      <span class="badge ${method === 'POST' ? 'blue' : 'lime'}">${escapeHtml(method)}</span>
      <span class="title">
        <code>${escapeHtml(path)}</code>
        <span>${escapeHtml(item.name)} <span class="badge">${escapeHtml(item.status || 'ready')}</span></span>
      </span>
    </summary>
    <div class="body">
      <p>${escapeHtml(item.desc)}</p>
      <form novalidate>
        ${fields || '<p>No parameters required</p>'}
        <div>
          <label>Request URL</label>
          <div class="row url">
            <code class="request-url">${escapeHtml(item.path)}</code>
            <button type="button" class="btn icon" data-action="copy-url" aria-label="Copy URL"><span class="material-icons">content_copy</span></button>
          </div>
        </div>
        <div class="row">
          <button type="submit" class="btn yellow"><span class="material-icons">play_arrow</span>Execute</button>
          <button type="button" class="btn" data-action="clear"><span class="material-icons">close</span>Clear</button>
        </div>
      </form>
      <section class="response box" hidden>
        <header>
          <span class="badge status"></span><small class="time"></small>
          <button type="button" class="btn icon" data-action="copy-response" aria-label="Copy response"><span class="material-icons">content_copy</span></button>
        </header>
        <div class="output"></div>
      </section>
    </div>
  </details>`;
}

function render() {
  const categories = settings.categories || [];
  $('#apiList').innerHTML = categories.map((category, c) => `
    <details class="category box ${colors[c % colors.length]}">
      <summary>
        <span class="material-icons" aria-hidden="true">${categoryIcons[category.name] || 'folder'}</span>
        ${escapeHtml(category.name)} (${category.items.length})
      </summary>
      ${category.items.map((item, e) => endpointTemplate(item, c, e)).join('')}
    </details>`).join('');
  document.querySelectorAll('.endpoint').forEach((el) => {
    if ($('input', el)) updateRequestUrl(el);
  });
  $('#totalApis').textContent = categories.reduce((sum, category) => sum + category.items.length, 0);
  $('#totalCategories').textContent = categories.length;
}

const getItem = (el) => settings.categories[el.dataset.c].items[el.dataset.e];

function updateRequestUrl(el) {
  const params = new URLSearchParams();
  let hasErrors = false;
  el.querySelectorAll('input').forEach((input) => {
    const value = input.value.trim();
    input.classList.remove('invalid');
    if (value) params.set(input.name, value);
    else if (input.required) hasErrors = true;
  });
  const url = `${getItem(el).path.split('?')[0]}?${params}`;
  $('.request-url', el).textContent = url;
  return { url, hasErrors };
}

function setStatus(el, text, color, time = '') {
  const status = $('.status', el);
  status.textContent = text;
  status.className = `badge status ${color}`;
  $('.time', el).textContent = time;
}

async function executeRequest(el) {
  const { url, hasErrors } = updateRequestUrl(el);
  if (hasErrors) {
    el.querySelectorAll('input').forEach((input) => input.classList.toggle('invalid', !input.value.trim()));
    showToast('Please fill in all required parameters', 'orange');
    return;
  }
  const output = $('.output', el);
  $('.response', el).hidden = false;
  output.innerHTML = '<div class="loader"></div>';
  setStatus(el, 'Loading...', 'yellow');
  const start = Date.now();
  try {
    const response = await fetch(url, {
      method: getItem(el).method || 'GET',
      headers: { Accept: '*/*', 'User-Agent': 'RIYANREST-Docs' }
    });
    const time = `${Date.now() - start}ms`;
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    const type = response.headers.get('content-type') || '';
    const media = ['image', 'audio', 'video'].find((kind) => type.startsWith(`${kind}/`));
    if (media) {
      const node = document.createElement(media === 'image' ? 'img' : media);
      node.src = URL.createObjectURL(await response.blob());
      if (media === 'image') node.alt = 'Image response';
      else Object.assign(node, { controls: true, autoplay: true });
      output.replaceChildren(node);
    } else {
      let text;
      if (type.includes('application/json')) {
        const data = await response.json();
        if (data && data.error) throw new Error(`API Error: ${data.error}`);
        text = JSON.stringify(data, null, 2);
      } else {
        text = await response.text();
      }
      const pre = document.createElement('pre');
      pre.textContent = text;
      output.replaceChildren(pre);
    }
    setStatus(el, `${response.status} OK`, 'lime', time);
    showToast('Request successful!', 'lime');
  } catch (error) {
    const message = error.message || 'Unknown error occurred';
    output.innerHTML = `<div class="error">${escapeHtml(message)}</div>`;
    setStatus(el, 'Error', 'pink', '0ms');
    showToast(`Request failed: ${message}`, 'pink');
  }
}

function copyText(text, label) {
  navigator.clipboard.writeText(text).then(
    () => showToast(`${label} copied!`, 'lime'),
    () => showToast(`Failed to copy ${label}`, 'pink')
  );
}

function showToast(message, color) {
  const toast = $('#toast');
  ($('dialog[open]') || document.body).append(toast);
  toast.textContent = message;
  toast.className = `toast ${color}`;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3000);
}

function filterEndpoints(term) {
  let visible = 0;
  document.querySelectorAll('.category').forEach((group, c) => {
    const category = settings.categories[c];
    let count = 0;
    group.querySelectorAll('.endpoint').forEach((el) => {
      const item = getItem(el);
      const match = [item.name, item.desc, item.path.split('?')[0], category.name]
        .some((value) => value.toLowerCase().includes(term));
      el.hidden = !match;
      if (match) count++;
    });
    group.hidden = count === 0;
    visible += count;
  });
  $('#noResults').hidden = !term || visible > 0;
}

function setupEvents() {
  const list = $('#apiList');
  $('#searchInput').addEventListener('input', (event) => filterEndpoints(event.target.value.toLowerCase().trim()));
  list.addEventListener('input', (event) => updateRequestUrl(event.target.closest('.endpoint')));
  list.addEventListener('submit', (event) => {
    event.preventDefault();
    executeRequest(event.target.closest('.endpoint'));
  });
  list.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const el = button.closest('.endpoint');
    const { action } = button.dataset;
    if (action === 'copy-url') copyText(window.location.origin + $('.request-url', el).textContent, 'URL');
    if (action === 'copy-response') copyText($('.output', el).textContent, 'Response');
    if (action === 'clear') {
      $('form', el).reset();
      fillApiKey(el);
      $('.response', el).hidden = true;
      $('.output', el).replaceChildren();
      updateRequestUrl(el);
      showToast('Form cleared', 'blue');
    }
  });
}

function setupQris() {
  const modal = $('#qrisModal');
  const image = $('#qrisImage');
  const showMissing = () => {
    image.hidden = true;
    $('#qrisMissing').hidden = false;
  };
  image.addEventListener('error', showMissing);
  if (image.complete && !image.naturalWidth) showMissing();
  document.querySelectorAll('[data-open-qris]').forEach((button) => button.addEventListener('click', () => modal.showModal()));
  $('.close', modal).addEventListener('click', () => modal.close());
  modal.addEventListener('click', (event) => {
    if (event.target === modal) modal.close();
  });
}

async function setupBattery() {
  const show = (level) => { $('#batteryLevel').textContent = `${level}%`; };
  if (!('getBattery' in navigator)) {
    const randomize = () => show(Math.floor(Math.random() * 100) + 1);
    randomize();
    setInterval(randomize, 30000);
    return;
  }
  const battery = await navigator.getBattery();
  const update = () => show(Math.round(battery.level * 100));
  update();
  battery.addEventListener('levelchange', update);
}

function fillApiKey(el) {
  const input = $('input[name="apikey"]', el);
  if (!input) return;
  input.value = account?.apiKey || '';
  updateRequestUrl(el);
}

function setAccount(data) {
  account = data;
  $('#authForm').hidden = Boolean(data);
  $('#accountPanel').hidden = !data;
  $('#accountButton').textContent = data ? 'Akun' : 'Login / Daftar';
  $('#accountName').textContent = data?.username || '';
  $('#apiKey').value = data?.apiKey || '';
  $('#generateKey').textContent = data?.apiKey ? 'Regenerate' : 'Generate';
  $('#copyKey').disabled = $('#revokeKey').disabled = !data?.apiKey;
  document.querySelectorAll('.endpoint').forEach(fillApiKey);
}

async function authRequest(path, method = 'GET', body = {}) {
  const response = await fetch(`/auth/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && path === 'key') setAccount(null);
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

async function runAuth(button, task) {
  button.disabled = true;
  try {
    await task();
  } catch (error) {
    showToast(error.message, 'pink');
  } finally {
    button.disabled = false;
  }
}

function setupAccount() {
  const modal = $('#accountModal');
  const form = $('#authForm');
  $('#accountButton').addEventListener('click', () => modal.showModal());
  $('.close', modal).addEventListener('click', () => modal.close());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const action = event.submitter?.value || 'login';
    runAuth(event.submitter || $('button', form), async () => {
      setAccount(await authRequest(action, 'POST', Object.fromEntries(new FormData(form))));
      form.reset();
      showToast(action === 'login' ? 'Login berhasil' : 'Akun dibuat', 'lime');
    });
  });
  $('#generateKey').addEventListener('click', (event) => {
    if (account.apiKey && !window.confirm('Regenerate? Key lama langsung tidak berlaku.')) return;
    runAuth(event.currentTarget, async () => {
      setAccount(await authRequest('key', 'POST'));
      showToast('API key baru dibuat', 'lime');
    }).then(() => setAccount(account));
  });
  $('#revokeKey').addEventListener('click', (event) => {
    if (!window.confirm('Revoke API key ini?')) return;
    runAuth(event.currentTarget, async () => {
      setAccount(await authRequest('key', 'DELETE'));
      showToast('API key dicabut', 'blue');
    }).then(() => setAccount(account));
  });
  $('#copyKey').addEventListener('click', () => copyText(account.apiKey, 'API key'));
  $('#logout').addEventListener('click', (event) => runAuth(event.currentTarget, async () => {
    await authRequest('logout', 'POST');
    setAccount(null);
    showToast('Logout berhasil', 'blue');
  }));
}

async function init() {
  setupQris();
  setupAccount();
  setupBattery().catch(() => {});
  try {
    settings = await loadSettings();
    if (settings.links) $('#contactLink').href = settings.links;
    $('#titleApi').textContent = settings.name;
    $('#descApi').textContent = settings.description;
    $('#footer').textContent = `© ${new Date().getFullYear()} ${settings.name}`;
    render();
    setupEvents();
    setAccount(await authRequest('me').catch(() => null));
  } finally {
    setTimeout(() => { $('#loadingScreen').hidden = true; }, 600);
  }
}

init();
