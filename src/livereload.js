/**
 * CSS live reload.
 *
 * The page opens a Server-Sent Events stream at /api/livereload. When a .css
 * file under public/ changes, every open page is told to re-fetch its
 * stylesheets; the swap happens in place, so the video keeps playing.
 */
const fs = require('fs');
const path = require('path');

const clients = new Set();
let watcher = null;
let debounce = null;

/** Start watching lazily, on the first connected page. */
function ensureWatcher(publicDir) {
    if (watcher) return;
    try {
        watcher = fs.watch(publicDir, { recursive: true }, (_event, filename) => {
            if (!filename || path.extname(filename) !== '.css') return;
            // Editors fire several events per save; send one message.
            clearTimeout(debounce);
            debounce = setTimeout(() => {
                for (const res of clients) res.write('event: css\ndata: \n\n');
            }, 50);
        });
        // Never keep the process alive just for the watcher.
        watcher.unref();
    } catch (err) {
        console.warn(`Live reload disabled: ${err.message}`);
    }
}

/** Handle GET /api/livereload: hold the response open as an SSE stream. */
function handleLiveReload(req, res, publicDir) {
    ensureWatcher(publicDir);
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
    });
    res.write(': connected\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
}

/** Client script injected into index.html. */
const CLIENT_SCRIPT = `<script>
(() => {
	const es = new EventSource("/api/livereload");
	es.addEventListener("css", () => {
		for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
			const url = new URL(link.href);
			if (url.origin !== location.origin) continue;
			url.searchParams.set("v", Date.now());
			// Load the new sheet next to the old one, then drop the old one,
			// so the page never flashes unstyled.
			const fresh = link.cloneNode();
			fresh.href = url.href;
			fresh.onload = () => link.remove();
			link.after(fresh);
		}
	});
})();
</script>`;

module.exports = { handleLiveReload, CLIENT_SCRIPT };
