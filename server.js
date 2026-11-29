/**
 * Application entry point.
 *
 * Bootstraps the HTTP server on PORT (default 9090).
 * User data is stored in ~/Work/yotuscript/.data by default.
 * Override with: YOTUSCRIPT_DATA=/path/to/data node server.js
 *
 * Usage:
 *   node server.js          → start the web server
 */
const http = require('http');
const fs = require('fs');
const { PORT, TRANSCRIPTS_DIR, VOCAB_DIR, GRAMMAR_DIR, SUMMARY_DIR, DATA_DIR } = require('./src/config');
const { setupRoutes } = require('./src/routes');

// Ensure required directories exist at startup
[TRANSCRIPTS_DIR, VOCAB_DIR, GRAMMAR_DIR, SUMMARY_DIR, DATA_DIR].forEach(dir => {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
});

// === HTTP SERVER ===
const server = http.createServer(setupRoutes);

// Loopback only: the API reads and overwrites the user's files and has no
// authentication, so it must not be reachable from the rest of the network.
server.listen(PORT, '127.0.0.1', () => {
    console.log(`Server running at http://localhost:${PORT}`);
    console.log(`Transcripts folder: ${TRANSCRIPTS_DIR}`);
});
