/**
 * Utility functions module.
 *
 * General helper functions for formatting, parsing, and display.
 */

import { statusEl } from './state.js';

/**
 * Set the status message text.
 * @param {string} msg - Message to display
 */
export function setStatus(msg) {
	statusEl.textContent = msg;
}

/**
 * Escape text for use inside HTML, element content or a quoted attribute.
 *
 * Transcript lines, titles and vocab entries come from user files and
 * downloaded subtitles; inserting them raw means a stray `<` or `"` breaks
 * the markup and a crafted line can run script.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHTML(value) {
	return String(value ?? "")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

/**
 * Format seconds into MM:SS[.mmm] or H:MM:SS[.mmm] format.
 * Preserves milliseconds when present in the input.
 * @param {number} seconds - Time in seconds (may include fractional milliseconds)
 * @returns {string} Formatted time string
 */
export function formatTime(seconds) {
	// Work in whole milliseconds so 59.9996 rounds up to 1:00, not 0:59.1000.
	const totalMs = Math.round(seconds * 1000);
	const hours = Math.floor(totalMs / 3600000);
	const mins = Math.floor((totalMs % 3600000) / 60000);
	const secs = Math.floor((totalMs % 60000) / 1000);
	const ms = totalMs % 1000;
	
	if (hours > 0) {
		if (ms > 0) {
			return `${hours}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}.${ms.toString().padStart(3, "0")}`;
		}
		return `${hours}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
	}
	
	if (ms > 0) {
		return `${mins}:${secs.toString().padStart(2, "0")}.${ms.toString().padStart(3, "0")}`;
	}
	return `${mins}:${secs.toString().padStart(2, "0")}`;
}

/**
 * Parse XML transcript data into array of objects.
 * @param {string} xml - XML string from API
 * @returns {Array<{time: number, dur: number, text: string}>} Parsed transcript lines
 */
export function parseTranscriptXML(xml) {
	const parser = new DOMParser();
	const doc = parser.parseFromString(xml, "text/xml");
	const texts = doc.querySelectorAll("text");
	const result = [];
	texts.forEach((text) => {
		const start = parseFloat(text.getAttribute("start"));
		const dur = parseFloat(text.getAttribute("dur")) || 3;
		const content = text.textContent.trim();
		if (content) {
			result.push({ time: start, dur: dur, text: content });
		}
	});
	return result;
}

/**
 * Copy text to clipboard.
 * @param {string} text - Text to copy
 * @param {Function} onSuccess - Callback on success
 * @param {Function} onError - Callback on error
 */
export async function copyToClipboard(text, onSuccess, onError) {
	try {
		await navigator.clipboard.writeText(text);
		if (onSuccess) onSuccess();
	} catch (err) {
		console.error('Failed to copy:', err);
		if (onError) onError();
	}
}
