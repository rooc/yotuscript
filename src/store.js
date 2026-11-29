/**
 * Data-access layer ("store").
 *
 * Handles all filesystem I/O for transcripts and vocab files, plus parsing
 * between the internal markdown format and the XML payload the frontend expects.
 *
 * Transcript line format (markdown):
 *   **M:SS** Some text here
 *
 * Internal representation:
 *   { start: number, dur: number, text: string }
 */
const path = require('path');
const fs = require('fs');
const { TRANSCRIPTS_DIR, VOCAB_DIR, GRAMMAR_DIR, SUMMARY_DIR } = require('./config');

/** `M:SS`, `H:MM:SS`, either with optional `.mmm` — capture groups 1-4. */
const TIMESTAMP = String.raw`(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.(\d{3}))?`;

/**
 * Timestamped-line formats, tried in order; the first that matches anything wins.
 * Group 5 is the text. `[ \t]*` rather than `\s*` so a timestamp with no text
 * after it is skipped instead of swallowing the next line as its text.
 */
const LINE_FORMATS = [
    // **M:SS** Text — the preferred format (a · or • separator is optional)
    new RegExp(String.raw`\*\*${TIMESTAMP}\*\*[ \t]*(?:[·•][ \t]*)?(\S.*)`, 'g'),
    // [M:SS] Text
    new RegExp(String.raw`\[${TIMESTAMP}\][ \t]*(\S.*)`, 'g'),
    // (M:SS) Text — as pasted from browser extensions. Anchored to line start
    // so parentheses inside the text are not matched.
    new RegExp(String.raw`^\(${TIMESTAMP}\)[ \t]*(\S.*)$`, 'gm'),
];

const SRT_BLOCK = /(\d+)[ \t]*\r?\n(\d{2}):(\d{2}):(\d{2}),(\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2}),(\d{3})[ \t]*\r?\n((?:[^\r\n]+(?:\r?\n(?![ \t]*\d+\r?\n\d{2}:\d{2}:\d{2},\d{3})[^\r\n]+)*)*)/g;

/**
 * Seconds from timestamp parts. With three parts the first is hours,
 * with two (`third` undefined) the first is minutes.
 */
function toSeconds(first, second, third, millis) {
    const [a, b] = [Number(first), Number(second)];
    const whole = third === undefined ? a * 60 + b : a * 3600 + b * 60 + Number(third);
    return whole + (millis ? Number(millis) / 1000 : 0);
}

/**
 * Parse a transcript file into timed lines.
 *
 * Supports, in this order of precedence:
 *   SRT blocks: number, HH:MM:SS,mmm --> HH:MM:SS,mmm, text
 *   **H:MM:SS** Text  (or **M:SS** Text) - markdown bold
 *   [M:SS] Text                           - bracket timestamps
 *   (M:SS) Text                           - parenthesised timestamps (browser extensions)
 *
 * @param {string} content  — raw file content
 * @param {string} filename — used to decide parser based on extension
 * @returns {{ start: number, dur: number, text: string }[]}
 */
function parseTranscriptFile(content, filename) {
    const ext = path.extname(filename).toLowerCase();
    if (!['.md', '.txt', '.srt'].includes(ext)) return [];

    const body = content.replace(/^---\s*\n[\s\S]*?\n---\s*\n/, '');

    const srt = [...body.matchAll(SRT_BLOCK)].map(m => {
        const start = toSeconds(m[2], m[3], m[4], m[5]);
        return { start, dur: toSeconds(m[6], m[7], m[8], m[9]) - start, text: m[10].trim().replace(/\n+/g, ' ') };
    });
    if (srt.length > 0) return srt;

    for (const format of LINE_FORMATS) {
        const lines = [...body.matchAll(format)].map(m => ({
            start: toSeconds(m[1], m[2], m[3], m[4]),
            dur: 3,
            text: m[5].trim(),
        }));
        if (lines.length > 0) return lines;
    }
    return [];
}

/**
 * Extract an 11-character YouTube video ID from file content.
 *
 * Looks for the first `source:` URL in YAML frontmatter.
 *
 * @param {string} content
 * @returns {string | null}
 */
function getVideoIdFromFile(content) {
    // Standard watch URL
    const urlMatch = content.match(/https:\/\/www\.youtube\.com\/watch\?v=([a-zA-Z0-9_-]{11})/);
    if (urlMatch) return urlMatch[1];
    // Shorts URL
    const shortsMatch = content.match(/https:\/\/www\.youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/);
    if (shortsMatch) return shortsMatch[1];
    return null;
}

/**
 * Convert the internal transcript array into the XML format the frontend uses.
 *
 * @param {{ start: number, dur?: number, text: string }[]} transcriptData
 * @returns {string}
 */
function convertToXML(transcriptData) {
    return `<?xml version="1.0" encoding="utf-8" ?><transcript>` +
        transcriptData.map(t =>
            `<text start="${t.start}" dur="${t.dur || 3}">${escapeXML(t.text)}</text>`
        ).join('') + '</transcript>';
}

/**
 * Escape characters that are not legal as XML character data.
 *
 * Transcript text is interpolated straight into the document, so a single
 * bare '&' (as in "m&m") makes the whole feed unparseable for the browser —
 * which fails the transcript fetch and leaves the page with no player at all.
 * '&' must be replaced first, or the ampersands of the other entities get
 * escaped a second time.
 *
 * @param {string} text
 * @returns {string}
 */
function escapeXML(text) {
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/**
 * Find and parse a transcript (original or translation) for a given video ID.
 *
 * Searches by either the filename prefix or the `source:` URL inside the file.
 *
 * @param {string} videoId
 * @param {'transcript' | 'translation'} [type='transcript']
 * @returns {{ start: number, dur: number, text: string }[] | null}
 */
function getTranscriptForVideo(videoId, type = 'transcript') {
    for (const file of listTranscriptFiles()) {
        const content = fs.readFileSync(path.join(TRANSCRIPTS_DIR, file), 'utf-8');
        const fileVideoId = getVideoIdFromFile(content) || file;
        const isMatchingVideo = file.startsWith(videoId) || fileVideoId === videoId;
        const isTranslation = file.includes('translation') || file.includes('translate');

        if (isMatchingVideo) {
            if ((type === 'translation' && isTranslation) || (type === 'transcript' && !isTranslation)) {
                const parsed = parseTranscriptFile(content, file);
                if (parsed.length > 0) return parsed;
            }
        }
    }
    return null;
}

/**
 * List the plain files in the transcripts folder.
 *
 * Subfolders and other non-files are skipped: reading one throws EISDIR,
 * which used to take the whole server down.
 *
 * @returns {string[]}
 */
function listTranscriptFiles() {
    try {
        return fs.readdirSync(TRANSCRIPTS_DIR, { withFileTypes: true })
            .filter(entry => entry.isFile())
            .map(entry => entry.name);
    } catch (e) {
        if (e.code !== 'ENOENT') console.error(`Cannot list ${TRANSCRIPTS_DIR}: ${e.message}`);
        return [];
    }
}

/**
 * Read and parse a JSON file, returning `fallback` if it is missing or broken.
 *
 * Vocab, grammar and summary files are written by hand or by an AI, so a
 * stray comma is expected sooner or later. It must cost one empty panel,
 * not an uncaught exception that kills the server.
 *
 * @template T
 * @param {string} filePath
 * @param {T} fallback
 * @returns {any | T}
 */
function readJSONFile(filePath, fallback) {
    try {
        return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    } catch (e) {
        if (e.code !== 'ENOENT') console.error(`Cannot read ${filePath}: ${e.message}`);
        return fallback;
    }
}

/**
 * Read the vocabulary JSON for a video.
 *
 * @param {string} videoId
 * @returns {Object | null}
 */
function readVocab(videoId) {
    return readJSONFile(path.join(VOCAB_DIR, `${videoId}_vocab.json`), null);
}

/**
 * Read the grammar sentences JSON for a video.
 *
 * @param {string} videoId
 * @returns {Array.<{spanish: string, english: string, explanation: string}> | null}
 */
function readGrammar(videoId) {
    return readJSONFile(path.join(GRAMMAR_DIR, `${videoId}_grammar.json`), null);
}

/**
 * Read the summary JSON for a video.
 *
 * @param {string} videoId
 * @returns {{summary: string} | null}
 */
function readSummary(videoId) {
    return readJSONFile(path.join(SUMMARY_DIR, `${videoId}_summary.json`), null);
}

module.exports = {
    parseTranscriptFile,
    listTranscriptFiles,
    readJSONFile,
    getVideoIdFromFile,
    convertToXML,
    getTranscriptForVideo,
    readVocab,
    readGrammar,
    readSummary,
};
