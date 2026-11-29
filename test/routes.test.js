const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

// config.js reads the env var at require time, so set it before loading routes.
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yotuscript-test-'));
process.env.YOTUSCRIPT_DATA = dataRoot;
const { setupRoutes } = require('../src/routes');

const ID = 'abcdefghijk';
let server;
let base;

before(async () => {
    for (const dir of ['transcripts', 'vocab', 'grammar', 'summary', 'data']) {
        fs.mkdirSync(path.join(dataRoot, dir), { recursive: true });
    }
    const t = path.join(dataRoot, 'transcripts');
    fs.writeFileSync(path.join(t, `${ID}.md`), `---\ntitle: "Hola mundo de prueba"\nsource: "https://www.youtube.com/watch?v=${ID}"\n---\n**0:01** uno & dos\n**0:05** tres\n`);
    fs.writeFileSync(path.join(t, `${ID}_translation.md`), `---\ntitle: "T"\nsource: "https://www.youtube.com/watch?v=${ID}"\n---\n**0:01** one\n`);
    fs.mkdirSync(path.join(t, 'a-subfolder'));
    fs.writeFileSync(path.join(dataRoot, 'vocab', `${ID}_vocab.json`), '{ "broken": ');
    fs.writeFileSync(path.join(dataRoot, 'grammar', `${ID}_grammar.json`), '[{"spanish":"s"}]');

    server = http.createServer(setupRoutes);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
    server.close();
    fs.rmSync(dataRoot, { recursive: true, force: true });
});

const get = p => fetch(base + p);
const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });

test('lists transcripts, skipping subfolders', async () => {
    const res = await get('/api/transcripts');
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), [{
        videoId: ID, title: 'Hola mundo de', fullTitle: 'Hola mundo de prueba',
        sourceUrl: `https://www.youtube.com/watch?v=${ID}`, lines: 2, hasTranslation: true,
    }]);
});

test('serves transcript and translation as XML', async () => {
    const t = await get(`/api/transcript?v=${ID}`);
    assert.equal(t.status, 200);
    assert.match(await t.text(), /uno &amp; dos/);
    const tr = await get(`/api/translation?v=${ID}`);
    assert.match(await tr.text(), />one</);
    assert.equal((await get('/api/translation?v=zzzzzzzzzzz')).status, 404);
});

test('a broken vocab file yields an empty object instead of a crash', async () => {
    const res = await get(`/api/vocab?v=${ID}`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {});
    // ...and the server is still up afterwards
    assert.deepEqual(await (await get(`/api/grammar?v=${ID}`)).json(), [{ spanish: 's' }]);
    assert.deepEqual(await (await get(`/api/summary?v=${ID}`)).json(), {});
});

test('rejects missing and path-like video IDs', async () => {
    assert.equal((await get('/api/vocab')).status, 400);
    assert.equal((await get('/api/vocab?v=../data/learned')).status, 400);
    assert.equal((await get('/api/transcript?v=..%2F..%2Fx')).status, 400);
});

test('state files round-trip and are written whole', async () => {
    assert.deepEqual(await (await get('/api/learned')).json(), { learnedVideos: [], learnedPanelCollapsed: true });
    const doc = { learnedVideos: [ID], learnedPanelCollapsed: false };
    assert.equal((await post('/api/learned', JSON.stringify(doc))).status, 200);
    assert.deepEqual(await (await get('/api/learned')).json(), doc);
    const leftovers = fs.readdirSync(path.join(dataRoot, 'data')).filter(f => f.endsWith('.tmp'));
    assert.deepEqual(leftovers, []);
});

test('bad POST bodies are refused and leave the file alone', async () => {
    assert.equal((await post('/api/progress', '{nope')).status, 400);
    assert.equal((await post('/api/progress', '42')).status, 400);
    assert.equal(fs.existsSync(path.join(dataRoot, 'data', 'progress.json')), false);
});

test('stats only exposes its two fields', async () => {
    await post('/api/stats', JSON.stringify({ totalLearned: 3, totalWatchTimeHours: 1.5, extra: true }));
    assert.deepEqual(await (await get('/api/stats')).json(), { totalLearned: 3, totalWatchTimeHours: 1.5 });
});

test('sends no CORS headers', async () => {
    const res = await get('/api/learned');
    assert.equal(res.headers.get('access-control-allow-origin'), null);
});

test('serves static files with config injected, and nothing outside public/', async () => {
    const index = await get('/');
    assert.equal(index.status, 200);
    assert.match(await index.text(), /window\.YOTUSCRIPT_CONFIG/);
    assert.equal((await get('/js/main.js')).status, 200);
    assert.equal((await get('/%2e%2e/server.js')).status, 404);
    assert.equal((await get('/..%5c..%5cserver.js')).status, 404);
    assert.equal((await get('/js')).status, 404);
    assert.equal((await get('/api/nope')).status, 404);
});
