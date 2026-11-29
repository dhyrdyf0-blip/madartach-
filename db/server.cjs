'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const { DatabaseSync } = require('node:sqlite');

const site = path.resolve(__dirname, '../madar tach');
const model = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(site, 'JS/site-data.js'), 'utf8'), model);
const { defaults, validate } = model.window.MadarSite;
const database = process.env.MADAR_DB_PATH || path.join(__dirname, 'data/site.sqlite');
fs.mkdirSync(path.dirname(database), { recursive: true });
const db = new DatabaseSync(database);
db.exec(`
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS site_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    content TEXT NOT NULL CHECK (json_valid(content))
  );
`);

if (process.argv[2] === 'import' && process.argv.length === 4) {
  const settings = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
  if (!validate(settings)) throw new Error('Invalid Madar Tech dashboard export.');
  db.prepare(`
    INSERT INTO site_settings VALUES (1, ?)
    ON CONFLICT(id) DO UPDATE SET content = excluded.content
  `).run(JSON.stringify(settings));
  console.log('Site content imported.');
  db.close();
  return;
}
if (process.argv.length !== 2) {
  throw new Error('Usage: node db/server.cjs [import <dashboard-export.json>]');
}

db.prepare('INSERT OR IGNORE INTO site_settings VALUES (1, ?)').run(JSON.stringify(defaults()));
const readSettings = db.prepare('SELECT content FROM site_settings WHERE id = 1');

function localized({ ar, en }) {
  return { ar, en };
}

function publicSettings(settings) {
  const { navy, white, lime } = settings.colors;
  const { eyebrow, title, body } = settings.hero;
  const { email, whatsapp, instagram, address } = settings.contact;
  return {
    version: settings.version,
    colors: { navy, white, lime },
    brand: localized(settings.brand),
    tagline: localized(settings.tagline),
    hero: { eyebrow: localized(eyebrow), title: localized(title), body: localized(body) },
    contact: { email, whatsapp, instagram, address: localized(address) },
    sections: settings.sections.filter(section => section.published).map(section => ({
      id: section.id,
      type: section.type,
      published: true,
      nav: localized(section.nav),
      title: localized(section.title),
      body: localized(section.body),
      items: section.items.filter(item => item.published).map(item => ({
        id: item.id,
        published: true,
        title: localized(item.title),
        body: localized(item.body),
      })),
    })),
  };
}

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};
const assetPath = /^\/(?:index\.html|CSS\/[\w-]+\.css|JS\/[\w-]+\.js|logo\/[\w-]+\.(?:png|jpg)|dashboard\/(?:DASHBORAD\.HTML\/[\w-]+\.html|DASHBOARD\.CSS\/[\w-]+\.css|JS\/[\w-]+\.js))$/;

http.createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  try {
    const { pathname } = new URL(request.url, 'http://localhost');
    if (pathname === '/api/site') {
      const settings = publicSettings(JSON.parse(readSettings.get().content));
      response.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      }).end(JSON.stringify(settings));
      return;
    }

    const asset = pathname === '/' ? '/index.html' : pathname;
    if (!assetPath.test(asset)) {
      response.writeHead(404).end();
      return;
    }

    const content = await fs.promises.readFile(path.join(site, asset));
    response.writeHead(200, { 'Content-Type': mime[path.extname(asset)] }).end(content);
  } catch (error) {
    if (error.code === 'ENOENT') {
      response.writeHead(404).end();
      return;
    }
    console.error(error);
    response.writeHead(500).end();
  }
}).listen(Number(process.env.PORT || 8000), process.env.HOST || '127.0.0.1', function () {
  console.log(`Madar Tech listening on port ${this.address().port}`);
});
