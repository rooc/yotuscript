const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseTranscriptFile, getVideoIdFromFile, convertToXML } = require('../src/store');

const starts = lines => lines.map(l => l.start);
const texts = lines => lines.map(l => l.text);

test('parses **M:SS** lines with YAML frontmatter', () => {
    const md = '---\ntitle: "T"\nsource: "https://www.youtube.com/watch?v=abcdefghijk"\n---\n\n**0:00** Hola\n**0:05.250** Qué tal\n**1:02:03** Adiós\n';
    const lines = parseTranscriptFile(md, 'x.md');
    assert.deepEqual(starts(lines), [0, 5.25, 3723]);
    assert.deepEqual(texts(lines), ['Hola', 'Qué tal', 'Adiós']);
});

test('parses [M:SS] lines', () => {
    const lines = parseTranscriptFile('[0:01] uno\n[0:02.500] dos\n', 'x.md');
    assert.deepEqual(starts(lines), [1, 2.5]);
    assert.deepEqual(texts(lines), ['uno', 'dos']);
});

test('parses (M:SS) lines with a plain Title:/URL: header, ignoring bare timestamps', () => {
    const txt = 'Title: Algo (2024)\nURL: https://www.youtube.com/watch?v=abcdefghijk\n\n(0:00) dejé España (de verdad)\n(0:08)\n(0:09) el inglés\n';
    const lines = parseTranscriptFile(txt, 'x.md');
    assert.deepEqual(starts(lines), [0, 9]);
    assert.deepEqual(texts(lines), ['dejé España (de verdad)', 'el inglés']);
});

test('parses SRT blocks, including multi-line text', () => {
    const srt = '1\n00:00:01,000 --> 00:00:03,500\nprimera\nlínea\n\n2\n00:00:04,000 --> 00:00:05,000\nsegunda\n';
    const lines = parseTranscriptFile(srt, 'x.srt');
    assert.deepEqual(starts(lines), [1, 4]);
    assert.deepEqual(lines.map(l => l.dur), [2.5, 1]);
    assert.deepEqual(texts(lines), ['primera línea', 'segunda']);
});

test('handles CRLF line endings', () => {
    const lines = parseTranscriptFile('---\r\ntitle: T\r\n---\r\n**0:01** uno\r\n**0:02** dos\r\n', 'x.md');
    assert.deepEqual(texts(lines), ['uno', 'dos']);
});

test('ignores bold and bracket timestamps with no text instead of swallowing the next line', () => {
    assert.deepEqual(starts(parseTranscriptFile('**0:01**\n**0:02** dos\n', 'x.md')), [2]);
    assert.deepEqual(starts(parseTranscriptFile('[0:01]\n[0:02] dos\n', 'x.md')), [2]);
});

test('accepts the optional · separator after a bold timestamp', () => {
    assert.deepEqual(texts(parseTranscriptFile('**0:01** · uno\n', 'x.md')), ['uno']);
});

test('returns nothing for unsupported extensions', () => {
    assert.deepEqual(parseTranscriptFile('**0:01** uno', 'x.json'), []);
});

test('extracts video IDs from watch and shorts URLs', () => {
    assert.equal(getVideoIdFromFile('source: "https://www.youtube.com/watch?v=abc-_123XYZ"'), 'abc-_123XYZ');
    assert.equal(getVideoIdFromFile('https://www.youtube.com/shorts/abc-_123XYZ'), 'abc-_123XYZ');
    assert.equal(getVideoIdFromFile('no url here'), null);
});

test('escapes XML special characters', () => {
    assert.equal(
        convertToXML([{ start: 1, dur: 2, text: 'm&m <b>' }]),
        '<?xml version="1.0" encoding="utf-8" ?><transcript><text start="1" dur="2">m&amp;m &lt;b&gt;</text></transcript>'
    );
});
