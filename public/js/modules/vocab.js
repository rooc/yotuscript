/**
 * Vocabulary module.
 *
 * Vocabulary highlighting, tooltips, and word wrapping.
 */

import { vocabData, vocabularWords } from './state.js';
import { handleVocabWordClick } from './vocabular.js';
import { escapeHTML, setStatus } from './utils.js';

/**
 * Wrap vocabulary words in transcript text with tooltip spans.
 * @param {string} text - Original transcript text
 * @returns {string} HTML with vocabulary words wrapped
 */
export function wrapVocabWords(text) {
	if (!vocabData || Object.keys(vocabData).length === 0) return escapeHTML(text);

	const matches = [];
	const sorted = Object.keys(vocabData).sort((a, b) => b.length - a.length);

	for (const word of sorted) {
		const regex = new RegExp(`(^|[^\\wáéíóúüñÁÉÍÓÚÜÑ])(${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?=[^\\wáéíóúüñÁÉÍÓÚÜÑ]|$)`, "gi");
		let match;
		while ((match = regex.exec(text)) !== null) {
			const start = match.index + match[1].length;
			const end = start + word.length;
			const overlaps = matches.some(m => (start < m.end && end > m.start));
			if (!overlaps) {
				matches.push({ start, end, word, text: match[2] });
			}
		}
	}

	matches.sort((a, b) => a.start - b.start);

	// Escape the plain text between matches as well as the matches themselves:
	// the line comes from a transcript file and is inserted with innerHTML.
	const saved = new Set(vocabularWords.map((item) => item.word));
	let result = "";
	let pos = 0;
	for (const match of matches) {
		const vocabEntry = vocabData[match.word];
		// Handle both old format (string) and new format (object)
		const translation = typeof vocabEntry === 'string'
			? vocabEntry
			: (vocabEntry?.translation || match.word);

		result += escapeHTML(text.slice(pos, match.start));
		result += `<span class="vocab-word${saved.has(match.word) ? " saved" : ""}" data-en="${escapeHTML(translation)}" data-word="${escapeHTML(match.word)}">${escapeHTML(match.text)}</span>`;
		pos = match.end;
	}
	return result + escapeHTML(text.slice(pos));
}

/**
 * Attach click handlers to vocab words in a container element.
 * Must be called after the transcript HTML is inserted into the DOM.
 * @param {HTMLElement} container - The transcript container element
 */
export function attachVocabClickHandlers(container) {
	if (!container) return;
	container.querySelectorAll('.vocab-word').forEach(el => {
		el.addEventListener('click', (e) => {
			e.preventDefault();
			const word = el.dataset.word;
			if (!word) return;
			const added = handleVocabWordClick(word);
			flashVocabWord(el, added);
			setStatus(added ? `Added to vocab: ${word}` : `Already in vocab: ${word}`);
		});
	});
}

/**
 * Briefly highlight a clicked phrase: green pulse when it was just added,
 * a softer pulse when it was already in the list.
 * @param {HTMLElement} el
 * @param {boolean} added
 */
function flashVocabWord(el, added) {
	const cls = added ? "vocab-flash-added" : "vocab-flash-exists";
	el.classList.remove("vocab-flash-added", "vocab-flash-exists");
	void el.offsetWidth; // restart the animation on repeated clicks
	el.classList.add(cls);
	el.addEventListener("animationend", () => el.classList.remove(cls), { once: true });
}
