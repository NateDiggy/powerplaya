const fs = require('fs');
const path = require('path');
const RSSParser = require('rss-parser');
const sanitizeHtml = require('sanitize-html');
const { format } = require('date-fns');

const parser = new RSSParser({ timeout: 15000 });

const FEEDS_FILE = path.join(__dirname, 'feeds.json');
const OUT_DIR = path.join(__dirname, 'site');
const DATA_DIR = path.join(OUT_DIR, 'data');
const DATA_FILE = path.join(DATA_DIR, 'all.json');

if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR);
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);

async function loadFeeds() {
  return JSON.parse(fs.readFileSync(FEEDS_FILE, 'utf8'));
}

function normalizeDate(item) {
  if (item.isoDate) return item.isoDate;
  if (item.pubDate) {
    const d = new Date(item.pubDate);
    if (!isNaN(d)) return d.toISOString();
  }
  return new Date().toISOString();
}

function escapeHtml(s) {
  return sanitizeHtml(s, { allowedTags: [], allowedAttributes: {} });
}

async function fetchAll() {
  const feeds = await loadFeeds();
  const all = [];
  for (const f of feeds) {
    try {
      const feed = await parser.parseURL(f.url);
      if (feed && feed.items) {
        feed.items.forEach(i => {
          const iso = normalizeDate(i);
          all.push({
            sourceName: f.name,
            title: i.title || 'No title',
            link: i.link || '',
            isoDate: iso,
            date: format(new Date(iso), "yyyy-MM-dd HH:mm"),
            snippet: escapeHtml(i.contentSnippet || i.content || i.summary || '').substring(0, 250)
          });
        });
      }
    } catch (err) {
      console.error('Failed to fetch', f.url, err.message || err);
    }
  }
  return all;
}

function mergeExisting(newItems) {
  let existing = [];
  if (fs.existsSync(DATA_FILE)) {
    try {
      existing = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    } catch {}
  }
  const seen = new Set(existing.map(it => `${it.title}|${it.link}`));
  newItems.forEach(it => {
    const key = `${it.title}|${it.link}`;
    if (!seen.has(key)) {
      seen.add(key);
      existing.push(it);
    }
  });
  existing.sort((a, b) => new Date(b.isoDate) - new Date(a.isoDate));
  return existing;
}

function buildHtml() {
  const todayPretty = format(new Date(), 'yyyy-MM-dd');
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>PowerPlaya — Power BI & Power Query</title>
  <style>
    body{font-family:system-ui,Arial,Helvetica,sans-serif;max-width:900px;margin:28px auto;padding:0 16px;color:#111}
    h1{margin:0;font-size:20px}
    .updated{color:#666;font-size:13px}
    ul{list-style:none;padding:0;margin-top:20px}
    li.item{padding:12px 0;border-bottom:1px solid #eee}
    .meta{font-size:12px;color:#666;margin-bottom:4px}
    .title{font-size:16px;color:#0b56a5;text-decoration:none}
    .title:hover{text-decoration:underline}
    .snippet{margin:6px 0;color:#333}
    footer{margin-top:28px;color:#666;font-size:13px}
  </style>
</head>
<body>
  <header>
    <h1>PowerPlaya — Power BI & Power Query</h1>
    <div class="updated">Last updated ${todayPretty}</div>
  </header>
  <main>
    <ul id="feed"></ul>
  </main>
  <footer>
    <div>Sources: feeds.json — add more feeds to include other blogs. Site built automatically.</div>
  </footer>
  <script>
  async function loadFeed(){
    const res = await fetch('data/all.json');
    const items = await res.json();
    let offset = 0;
    const batch = 20;
    const list = document.getElementById('feed');

    function render(){
      const slice = items.slice(offset, offset+batch);
      slice.forEach(it=>{
        const li = document.createElement('li');
        li.className = "item";
        li.innerHTML = \`
          <div class="meta">\${it.date} — <span class="source">\${it.sourceName}</span></div>
          <a class="title" href="\${it.link}" target="_blank">\${it.title}</a>
          <p class="snippet">\${it.snippet}...</p>
        \`;
        list.appendChild(li);
      });
      offset += batch;
    }

    render();

    window.addEventListener('scroll', () => {
      if ((window.innerHeight + window.scrollY) >= document.body.offsetHeight - 500) {
        render();
      }
    });
  }
  loadFeed();
  </script>
</body>
</html>`;
}

(async () => {
  const newItems = await fetchAll();
  const merged = mergeExisting(newItems);
  fs.writeFileSync(DATA_FILE, JSON.stringify(merged, null, 2), 'utf8');
  const html = buildHtml();
  fs.writeFileSync(path.join(OUT_DIR, 'index.html'), html, 'utf8');
  console.log('Built site with', merged.length, 'total items.');
})();
