/**
 * Transcript module.
 *
 * Transcript rendering, display synchronization, and UI updates.
 */

import {
	transcriptData,
	translationData,
	hasTranslation,
	activeIndex,
	isDualMode,
	currentTime,
	totalDuration,
	isPaused,
	isSegmentRepeatMode,
	segmentRepeatEndTime,
	transcriptContainer,
	pauseBtn,
	fsPauseBtn,
	setActiveIndex,
	setIsPaused,
} from './state.js';
import { setStatus, formatTime, escapeHTML } from './utils.js';
import { wrapVocabWords, attachVocabClickHandlers } from './vocab.js';
import { updateSegmentEndTime } from './player.js';

/** Timestamps within this many seconds count as the same line. */
const TIMESTAMP_TOLERANCE = 1;

/**
 * Find the translation line for an original line starting at `time`.
 *
 * Lines are matched by timestamp, not by position: if the translation merges
 * or drops a line, matching by index shifts every following line onto the
 * wrong English. Translations usually drop the milliseconds (0:05.320 →
 * 0:05), hence the tolerance. If nothing is that close, the original line
 * was merged into an earlier translation line, so show that one.
 *
 * @param {Array<{time: number, text: string}>} lines - Translation, sorted by time
 * @param {number} time - Start time of the original line
 * @returns {{time: number, text: string} | null}
 */
export function findTranslationLine(lines, time) {
	let nearest = null;
	let previous = null;
	for (const line of lines) {
		if (!nearest || Math.abs(line.time - time) < Math.abs(nearest.time - time)) nearest = line;
		if (line.time <= time) previous = line;
		if (line.time > time + TIMESTAMP_TOLERANCE) break;
	}
	if (nearest && Math.abs(nearest.time - time) <= TIMESTAMP_TOLERANCE) return nearest;
	return previous;
}

/**
 * Render the current active transcript line.
 */
export function renderTranscriptLine() {
	import('./state.js').then(state => {
		if (state.activeIndex < 0 || state.activeIndex >= state.transcriptData.length) return;

		const original = wrapVocabWords(state.transcriptData[state.activeIndex].text);
		const translatedLine = state.hasTranslation
			? findTranslationLine(state.translationData, state.transcriptData[state.activeIndex].time)
			: null;
		const translated = translatedLine ? escapeHTML(translatedLine.text) : null;

		const pauseIconHtml = state.isSegmentRepeatMode
			? '<span class="segment-pause-icon"><span class="material-icons">pause</span></span>'
			: '';

		if (state.isDualMode && translated) {
			state.transcriptContainer.innerHTML = `
				<div class="transcript-dual">
					<div class="transcript-line original"><span>${original}</span>${pauseIconHtml}</div>
					<div class="transcript-line translated"><span>${translated}</span></div>
				</div>`;
		} else {
			state.transcriptContainer.innerHTML = `<div class="transcript-line"><span>${original}</span>${pauseIconHtml}</div>`;
		}
		
		attachVocabClickHandlers(state.transcriptContainer);
	});
}

/**
 * Update display based on current time and state.
 */
export function updateDisplay() {
	if (transcriptData.length === 0) return;

	let newIndex = -1;
	for (let i = 0; i < transcriptData.length; i++) {
		if (transcriptData[i].time <= currentTime) {
			newIndex = i;
		} else {
			break;
		}
	}

	// Auto-pause at end of segment when in segment repeat mode
	if (isSegmentRepeatMode && activeIndex >= 0 && newIndex > activeIndex && !isPaused) {
		import('./state.js').then(state => {
			if (state.player) {
				state.player.pauseVideo();
			}
		});
		setIsPaused(true);

		// Keep display on the segment we just watched
		renderTranscriptLine();

		// Update button icons
		const icon = pauseBtn.querySelector(".material-icons");
		const fsIcon = fsPauseBtn.querySelector(".material-icons");
		if (icon) icon.textContent = "play_arrow";
		if (fsIcon) fsIcon.textContent = "play_arrow";
		pauseBtn.classList.add("active");
		fsPauseBtn.classList.add("active");

		const segmentModeIndicator = " [REPEAT]";
		const segmentCompleteMsg = ` - Segment ${activeIndex + 1} complete (Enter to replay)`;
		setStatus(
			`${formatTime(currentTime)} / ${formatTime(totalDuration)} | Line ${activeIndex + 1}/${transcriptData.length}${segmentModeIndicator} (PAUSED)${segmentCompleteMsg}`,
		);
		return;
	}

	if (newIndex !== activeIndex && newIndex >= 0) {
		// In repeat mode, don't advance to next segment while paused
		if (isSegmentRepeatMode && isPaused && newIndex > activeIndex) {
			// Stay on current segment - don't update activeIndex
		} else {
			setActiveIndex(newIndex);
			// Update segment end time when index changes
			if (isSegmentRepeatMode) {
				updateSegmentEndTime();
			}
			renderTranscriptLine();
		}
	}

	if (totalDuration > 0) {
		document.getElementById("progressFill").style.width =
			`${(currentTime / totalDuration) * 100}%`;
	}

	const segmentModeIndicator = isSegmentRepeatMode ? " [REPEAT]" : "";
	setStatus(
		`${formatTime(currentTime)} / ${formatTime(totalDuration)} | Line ${activeIndex + 1}/${transcriptData.length}${segmentModeIndicator} ${isPaused ? "(PAUSED)" : ""}`,
	);
}

/**
 * Toggle dual mode (show translation).
 * @param {Function} renderCallback - Callback to re-render transcript
 */
export function toggleDual(renderCallback) {
	import('./state.js').then(state => {
		const newMode = !state.isDualMode;
		state.setIsDualMode(newMode);
		
		const dualBtn = document.getElementById("dualBtn");
		const fsDualBtn = document.getElementById("fsDualBtn");
		const vfDualBtn = document.getElementById("vfDualBtn");
		
		dualBtn.classList.toggle("active", newMode);
		fsDualBtn.classList.toggle("active", newMode);
		if (vfDualBtn) vfDualBtn.classList.toggle("active", newMode);
		
		if (state.activeIndex >= 0 && renderCallback) renderCallback();
	});
}
