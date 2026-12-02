/**
 * HTTP route handlers.
 *
 * Per-video endpoints read the transcript, vocab, grammar and summary files;
 * the user-state endpoints persist small JSON documents in DATA_DIR.
 * Everything else is served as a static file from `public/`.
 */
const fs = require('fs');
const path = require('path');
const { ROOT_DIR, DATA_DIR, STATS_PATH, VOCAB_MASTERY_COUNT, TRANSCRIPTS_DIR } = require('./config');
const {
    parseTranscriptFile, getVideoIdFromFile, convertToXML, listTranscriptFiles, readJSONFile,
    getTranscriptForVideo, readVocab, readGrammar, readSummary,
} = require('./store');
const { handleLiveReload, CLIENT_SCRIPT } = require('./livereload');

const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const MAX_BODY_BYTES = 5 * 1024 * 1024;

const CONTENT_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
};

/**
 * Small JSON documents the frontend loads on start and saves back whole.
 * GET returns the stored document (or `empty` if none); POST replaces it.
 */
const STATE_FILES = {
    '/api/learned': { file: path.join(DATA_DIR, 'learned.json'), empty: () => ({ learnedVideos: [], learnedPanelCollapsed: true }) },
    '/api/progress': { file: path.join(DATA_DIR, 'progress.json'), empty: () => ({}) },
    '/api/vocabular': { file: path.join(DATA_DIR, 'vocabular.json'), empty: () => ({ vocabularWords: [], vocabularPanelCollapsed: true }) },
    '/api/stats': {
        file: STATS_PATH,
        empty: () => ({ totalLearned: 0, totalWatchTimeHours: 0 }),
        // Only these two fields are exposed, whatever else the file holds.
        view: s => ({ totalLearned: s.totalLearned || 0, totalWatchTimeHours: s.totalWatchTimeHours || 0 }),
    },
};

/**
 * Per-video JSON endpoints: `/api/vocab?v=ID` and friends.
 * A missing or unreadable file answers with `empty`, so the panel just stays blank.
 */
const VIDEO_JSON = {
    '/api/vocab': { read: readVocab, empty: () => ({}) },
    '/api/grammar': { read: readGrammar, empty: () => [] },
    '/api/summary': { read: readSummary, empty: () => ({}) },
};

class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function sendJSON(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
}

function sendXML(res, xml) {
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
    res.end(xml);
}

/**
 * Read the `v` query parameter and make sure it is safe to put in a path.
 *
 * Real IDs are 11 characters of [A-Za-z0-9_-]; files without a source URL
 * fall back to their filename, so dots are allowed too — but not a leading
 * one, which is what `..` traversal needs.
 *
 * @param {URL} url
 * @returns {string}
 */
function requireVideoId(url) {
    const videoId = url.searchParams.get('v');
    if (!videoId) throw new HttpError(400, 'Video ID required');
    if (!/^[\w-][\w.-]{0,99}$/.test(videoId)) throw new HttpError(400, 'Invalid video ID');
    return videoId;
}

/**
 * Collect a request body and parse it as JSON.
 *
 * @param {import('http').IncomingMessage} req
 * @returns {Promise<any>}
 */
function readJSONBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on('data', chunk => {
            size += chunk.length;
            if (size > MAX_BODY_BYTES) {
                reject(new HttpError(413, 'Request body too large'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            try {
                resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8')));
            } catch {
                reject(new HttpError(400, 'Body is not valid JSON'));
            }
        });
        req.on('error', reject);
    });
}

/**
 * Write JSON via a temp file and rename, so a crash mid-write (or a sync
 * client reading at the wrong moment) never sees a half-written file.
 *
 * @param {string} filePath
 * @param {any} data
 */
function writeJSONAtomic(filePath, data) {
    const tmp = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, filePath);
}

/**
 * GET/POST for one of the STATE_FILES documents.
 */
async function handleStateFile(spec, req, res) {
    if (req.method === 'GET') {
        const data = readJSONFile(spec.file, null) ?? spec.empty();
        sendJSON(res, 200, spec.view ? spec.view(data) : data);
    } else if (req.method === 'POST') {
        const data = await readJSONBody(req);
        if (data === null || typeof data !== 'object') throw new HttpError(400, 'Body must be a JSON object');
        writeJSONAtomic(spec.file, data);
        sendJSON(res, 200, { success: true });
    } else {
        throw new HttpError(405, 'Method not allowed');
    }
}

/**
 * GET /api/transcript?v=ID and /api/translation?v=ID — the local transcript as XML.
 */
function handleTranscript(url, res, type) {
    const lines = getTranscriptForVideo(requireVideoId(url), type);
    if (!lines) throw new HttpError(404, `No ${type} available`);
    sendXML(res, convertToXML(lines));
}

/**
 * Strip one pair of matching surrounding quotes, as YAML values may carry them.
 */
function unquote(value) {
    return /^(["']).*\1$/.test(value) ? value.slice(1, -1) : value;
}

/**
 * GET /api/transcripts
 *
 * Scan the transcripts directory and return one entry per video with its
 * title, line count and whether a translation exists.
 */
function handleListTranscripts(res) {
    const grouped = {};

    for (const file of listTranscriptFiles()) {
        const content = fs.readFileSync(path.join(TRANSCRIPTS_DIR, file), 'utf-8');
        const parsed = parseTranscriptFile(content, file);
        const videoId = getVideoIdFromFile(content) || file;
        const isTranslation = file.includes('translation') || file.includes('translate');

        // Case-insensitive, and `url:` is accepted as an alias for `source:`,
        // so plain `Title:` / `URL:` headers from browser extensions also work.
        const titleMatch = content.match(/^title:\s*(.+)$/im);
        const sourceMatch = content.match(/^(?:source|url):\s*(.+)$/im);
        const fullTitle = titleMatch ? unquote(titleMatch[1].trim()) : null;
        const sourceUrl = sourceMatch ? unquote(sourceMatch[1].trim()) : null;
        const shortTitle = fullTitle
            ? fullTitle.replace(/^["“‘”’]+/, '').split(/\s+/).slice(0, 3).join(' ')
            : null;

        const entry = grouped[videoId] ??= {
            videoId, title: shortTitle, fullTitle: fullTitle || shortTitle, sourceUrl, lines: 0, hasTranslation: false,
        };

        if (parsed.length === 0) continue;
        if (isTranslation) {
            entry.hasTranslation = true;
        } else {
            entry.lines = parsed.length;
            if (!entry.title && shortTitle) {
                entry.title = shortTitle;
                entry.fullTitle = fullTitle || shortTitle;
            }
        }
    }

    sendJSON(res, 200, Object.values(grouped));
}

/**
 * Serve a static file from `public/`, refusing anything that resolves outside it.
 */
function handleStatic(url, res) {
    let relative;
    try {
        relative = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    } catch {
        throw new HttpError(400, 'Bad path');
    }
    const filePath = path.join(PUBLIC_DIR, relative);
    if (!filePath.startsWith(PUBLIC_DIR + path.sep)) throw new HttpError(404, 'File not found');

    fs.readFile(filePath, (err, content) => {
        if (err) {
            res.writeHead(err.code === 'ENOENT' || err.code === 'EISDIR' ? 404 : 500);
            res.end(err.code === 'ENOENT' || err.code === 'EISDIR' ? 'File not found' : err.message);
            return;
        }

        // Inject runtime config into index.html
        if (filePath === path.join(PUBLIC_DIR, 'index.html')) {
            const configScript = `<script>window.YOTUSCRIPT_CONFIG = { vocabMasteryCount: ${VOCAB_MASTERY_COUNT} };</script>`;
            content = content.toString().replace('</body>', `${configScript}${CLIENT_SCRIPT}</body>`);
        }

        // No cache headers at all means the browser falls back to
        // heuristic caching and keeps serving a stale app after an edit.
        // This is a local dev server, so always hand back the current file.
        res.writeHead(200, {
            'Content-Type': CONTENT_TYPES[path.extname(filePath)] || 'text/plain',
            'Cache-Control': 'no-store, must-revalidate',
        });
        res.end(content);
    });
}

async function route(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const { pathname } = url;

    if (STATE_FILES[pathname]) return handleStateFile(STATE_FILES[pathname], req, res);

    if (VIDEO_JSON[pathname]) {
        const spec = VIDEO_JSON[pathname];
        return sendJSON(res, 200, spec.read(requireVideoId(url)) ?? spec.empty());
    }

    if (pathname === '/api/transcript') return handleTranscript(url, res, 'transcript');
    if (pathname === '/api/translation') return handleTranscript(url, res, 'translation');
    if (pathname === '/api/transcripts') return handleListTranscripts(res);
    if (pathname === '/api/livereload') return handleLiveReload(req, res, PUBLIC_DIR);
    if (pathname.startsWith('/api/')) throw new HttpError(404, 'Unknown endpoint');

    return handleStatic(url, res);
}

/**
 * Main request handler. Any error a route throws becomes a JSON error
 * response instead of an uncaught exception that stops the server.
 *
 * No CORS headers on purpose: the app is served from this same origin, and
 * `Access-Control-Allow-Origin: *` let any open web page overwrite the
 * user's learned/progress/vocabular files with a single POST.
 *
 * @param {import('http').IncomingMessage} req
 * @param {import('http').ServerResponse} res
 */
function setupRoutes(req, res) {
    route(req, res).catch(err => {
        const status = err instanceof HttpError ? err.status : 500;
        if (status === 500) console.error(err);
        if (res.headersSent) {
            res.end();
        } else {
            sendJSON(res, status, { error: err.message });
        }
    });
}

module.exports = { setupRoutes };
