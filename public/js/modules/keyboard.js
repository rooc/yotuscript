/**
 * Keyboard module.
 *
 * Keyboard shortcuts and event handling.
 */

import {
	currentVideoId,
	isSegmentRepeatMode,
	currentGrammarData,
	vocabularWords,
} from './state.js';
import { togglePause, rewindBack, rewindForward, restartVideo, toggleFullscreen, toggleSegmentRepeat, replayCurrentSegment } from './player.js';
import { toggleDual, renderTranscriptLine } from './transcript.js';
import { toggleLearned } from './learned.js';
import { showGrammarModal, closeGrammarModal } from './grammar.js';
import { showVocabularModal, closeVocabularModal } from './vocabular.js';
import { setStatus } from './utils.js';

/** Max gap between two Space presses to count as a double press. */
const DOUBLE_SPACE_MS = 350;
/** Time of the previous Space press (performance.now()). */
let lastSpaceTime = 0;

/**
 * Setup keyboard event listeners.
 */
export function setupKeyboardHandlers() {
	document.addEventListener("keydown", handleKeyDown);

	// The YouTube player is a cross-origin iframe: once it has focus, keystrokes
	// go to YouTube and never reach our document listeners. Clicking the video
	// moves focus there and fires `blur` on our window, so hand focus straight
	// back. The click itself has already been delivered, so YouTube's own
	// controls (play, settings, captions) still respond to the mouse.
	window.addEventListener("blur", () => {
		setTimeout(() => {
			const el = document.activeElement;
			if (el && el.tagName === "IFRAME" && el.id === "player") {
				el.blur();
				window.focus();
			}
		}, 0);
	});

	// Close shortcuts modal when clicking outside
	const shortcutsModal = document.getElementById("shortcutsModal");
	if (shortcutsModal) {
		shortcutsModal.addEventListener("click", function(event) {
			if (event.target === shortcutsModal) {
				closeShortcutsModal();
			}
		});
	}
}

/**
 * Open the keyboard shortcuts reference modal.
 */
export function openShortcutsModal() {
	const modal = document.getElementById("shortcutsModal");
	if (modal) {
		modal.classList.add("active");
	}
}

/**
 * Close the keyboard shortcuts reference modal.
 */
export function closeShortcutsModal() {
	const modal = document.getElementById("shortcutsModal");
	if (modal) {
		modal.classList.remove("active");
	}
}

/**
 * Check if any modal is currently open.
 * @returns {boolean}
 */
function isModalOpen() {
	const grammarModal = document.getElementById("grammarModal");
	const summaryModal = document.getElementById("summaryModal");
	const vocabularModal = document.getElementById("vocabularModal");
	const shortcutsModal = document.getElementById("shortcutsModal");
	return (grammarModal && grammarModal.classList.contains("active")) ||
		(summaryModal && summaryModal.classList.contains("active")) ||
		(vocabularModal && vocabularModal.classList.contains("active")) ||
		(shortcutsModal && shortcutsModal.classList.contains("active"));
}

/**
 * Handle keyboard shortcuts.
 * @param {KeyboardEvent} e - Keyboard event
 */
function handleKeyDown(e) {
	// ? - Toggle keyboard shortcuts reference (always works, even when modal is open)
	if (e.code === "Slash" && e.shiftKey) {
		e.preventDefault();
		const shortcutsModal = document.getElementById("shortcutsModal");
		if (shortcutsModal && shortcutsModal.classList.contains("active")) {
			closeShortcutsModal();
		} else {
			openShortcutsModal();
		}
		return;
	}

	// G - Toggle grammar modal (always works, even when modal is open)
	if (e.code === "KeyG" && !e.ctrlKey && !e.metaKey) {
		e.preventDefault();
		const grammarModal = document.getElementById("grammarModal");
		if (grammarModal && grammarModal.classList.contains("active")) {
			closeGrammarModal();
		} else if (currentGrammarData.length > 0) {
			showGrammarModal(0);
		} else {
			setStatus("No grammar sentences available");
			setTimeout(() => setStatus(""), 2000);
		}
		return;
	}

	// V - Toggle vocabulary modal (always works, even when modal is open)
	if (e.code === "KeyV" && !e.ctrlKey && !e.metaKey) {
		e.preventDefault();
		const vocabularModal = document.getElementById("vocabularModal");
		if (vocabularModal && vocabularModal.classList.contains("active")) {
			closeVocabularModal();
		} else if (vocabularWords.length > 0) {
			showVocabularModal(0);
		} else {
			setStatus("No vocabulary words saved");
			setTimeout(() => setStatus(""), 2000);
		}
		return;
	}

	// Skip video controls when any modal is open (modal handles its own keys)
	if (isModalOpen()) return;

	// Space - Pause/Play
	// Double Space - Toggle segment repeat
	if (e.code === "Space") {
		e.preventDefault();
		if (e.repeat) return;
		const now = performance.now();
		if (now - lastSpaceTime < DOUBLE_SPACE_MS) {
			lastSpaceTime = 0;
			// Undo the pause/play of the first press, so a double press only toggles the mode
			togglePause();
			toggleSegmentRepeat();
			return;
		}
		lastSpaceTime = now;
		togglePause();
		return;
	}

	// Arrow Left - Rewind 5s or previous timestamp (in segment repeat mode)
	if (e.code === "ArrowLeft") {
		e.preventDefault();
		rewindBack();
		return;
	}

	// Arrow Right - Forward 5s or next timestamp (in segment repeat mode)
	if (e.code === "ArrowRight") {
		e.preventDefault();
		rewindForward();
		return;
	}

	// D - Toggle dual translation
	if (e.code === "KeyD" && !e.ctrlKey && !e.metaKey) {
		e.preventDefault();
		toggleDual(renderTranscriptLine);
		return;
	}

	// F - Toggle fullscreen
	if (e.code === "KeyF" && !e.ctrlKey && !e.metaKey) {
		e.preventDefault();
		toggleFullscreen();
		return;
	}

	// L - Toggle learned status
	if (e.code === "KeyL" && !e.ctrlKey && !e.metaKey) {
		e.preventDefault();
		toggleLearned(currentVideoId);
		return;
	}

	// R - Toggle segment repeat
	if (e.code === "KeyR" && !e.ctrlKey && !e.metaKey) {
		e.preventDefault();
		toggleSegmentRepeat();
		return;
	}

	// B - Toggle sidebar
	if (e.code === "KeyB" && !e.ctrlKey && !e.metaKey) {
		e.preventDefault();
		window.toggleSidebar();
		return;
	}

	// 0 - Restart video
	if (e.code === "Digit0" && !e.ctrlKey && !e.metaKey) {
		e.preventDefault();
		restartVideo();
		return;
	}

	// Enter - Replay current segment (only in repeat mode)
	if (e.code === "Enter" && isSegmentRepeatMode) {
		e.preventDefault();
		replayCurrentSegment();
		return;
	}
}

// Make shortcuts modal functions available globally for onclick handlers
window.openShortcutsModal = openShortcutsModal;
window.closeShortcutsModal = closeShortcutsModal;
