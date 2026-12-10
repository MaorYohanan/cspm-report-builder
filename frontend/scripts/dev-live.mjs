// `npm run dev:live`: the live UI against the REAL Flask app, safely, with ONE command.
//
//  * copies the app code and a READ-ONLY FILE COPY of instance/app.db (+ -wal/-shm) into a temp folder: your real database is never
//    opened or written, everything you create or delete here lives in the copy and disappears when you stop;
//  * starts Flask from that copy on 127.0.0.1:8765 (never 8080), then the Vite dev server on 5173 (proxy -> 8765);
//  * Ctrl+C stops both and deletes the temp folder.
//
// Want the UI on your REAL running app instead? Run plain `npm run dev` with API_TARGET=http://127.0.0.1:8080 (your explicit choice:
// writes then go to that app's data).
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const FLASK_PORT = 8765;
// A hard kill (closing the terminal) skips the cleanup below and would leave a database copy behind: sweep stale ones first.
for (const d of fs.readdirSync(os.tmpdir())) {
  if (d.startsWith('wizi-dev-live-')) { try { fs.rmSync(path.join(os.tmpdir(), d), { recursive: true, force: true }); } catch { /* still in use */ } }
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wizi-dev-live-'));
let flask = null;
let vite = null;
let stopping = false;

async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  console.log('\nstopping...');
  try { await vite?.close(); } catch { /* already closed */ }
  try { flask?.kill(); } catch { /* already gone */ }
  await new Promise((r) => setTimeout(r, 1500));
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort: temp folder */ }
  process.exit(code);
}
process.on('SIGINT', () => void stop(0));
process.on('SIGTERM', () => void stop(0));

try {
  const probe = await fetch(`http://127.0.0.1:${FLASK_PORT}/api/health`).then(() => true, () => false);
  if (probe) throw new Error(`port ${FLASK_PORT} is already in use: stop that server first`);

  for (const n of ['app.py', 'index.html', 'alembic.ini', 'backend', 'static', 'templates', 'migrations', 'services', 'blueprints']) {
    const s = path.join(ROOT, n);
    if (fs.existsSync(s)) fs.cpSync(s, path.join(tmp, n), { recursive: true, filter: (p) => !/__pycache__|\.pyc$/.test(p) });
  }
  fs.mkdirSync(path.join(tmp, 'instance'));
  let copied = 0;
  for (const suf of ['-wal', '-shm', '']) { // the order matters for a WAL database (see tests/db_copy.py)
    const s = path.join(ROOT, 'instance', `app.db${suf}`);
    if (fs.existsSync(s)) { fs.copyFileSync(s, path.join(tmp, 'instance', `app.db${suf}`)); copied++; }
  }
  console.log(copied ? 'database: using a temporary COPY of instance/app.db (your real file is untouched)' : 'database: no instance/app.db found, starting with an empty one');

  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(DATABASE_URL|APP_TOKEN|GOOGLE_|WIZI_|GEMINI_)/.test(k)));
  env.AUTH_DISABLED = '1'; // sign-in is always on in the app; these checks run in the old open mode (the viewer runs clear it)
  Object.assign(env, { PORT: String(FLASK_PORT), FLASK_DEBUG: '0', PYTHONUTF8: '1' });
  flask = spawn('python', ['app.py'], { cwd: tmp, env, stdio: 'ignore' });
  flask.on('exit', (c) => { if (!stopping) { console.error(`backend exited early (code ${c})`); void stop(1); } });

  let ready = false;
  for (let i = 0; i < 80 && !ready; i++) {
    ready = await fetch(`http://127.0.0.1:${FLASK_PORT}/api/health`).then((r) => r.ok, () => false);
    if (!ready) await new Promise((r) => setTimeout(r, 500));
  }
  if (!ready) throw new Error('the backend did not start within 40 s');
  console.log(`backend ready on http://127.0.0.1:${FLASK_PORT}`);

  vite = await createServer({ server: { port: 5173, strictPort: true, host: '127.0.0.1' } });
  await vite.listen();
  vite.printUrls();
  console.log('live UI: http://127.0.0.1:5173/   (Ctrl+C stops everything)');
} catch (e) {
  console.error(String(e instanceof Error ? e.message : e));
  await stop(1);
}
