import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { CoreSchemaSpec, HTMLExporter, Schema } from 'fountainjs-editor';
import { ServerHTMLImporter } from 'fountainjs-editor/html/server';

const schema = new Schema(CoreSchemaSpec);

// Read the same public item a visitor can fetch. Never forward the Studio
// session cookie to the API, even when the preview is opened inside Studio.
export async function startPreviewReader(getDirectusOrigin, port = 0) {
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    function message(status, text) {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(text);
    }
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const item = /^\/briefs\/([1-9]\d*)$/.exec(url.pathname);
      if (!item || (url.searchParams.get('version') ?? 'published') !== 'published') return message(404, 'Preview unavailable.');
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        return message(405, 'Read-only preview.');
      }
      const origin = new URL(getDirectusOrigin()).origin;
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors " + origin);
      const upstream = await fetch(origin + '/items/preview_briefs/' + item[1] + '?fields=body', {
        redirect: 'error', signal: AbortSignal.timeout(5000),
      });
      if (!upstream.ok) return message(upstream.status === 403 || upstream.status === 404 ? 404 : 502, 'Preview unavailable.');
      const { data } = await upstream.json();
      const result = ServerHTMLImporter.parseWithReport(data.body ?? '', schema);
      if (result.issues.length) return message(422, 'This brief needs a reader configured for its content.');
      const html = HTMLExporter.export(result.document, { title: 'Publication brief' });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    } catch {
      message(502, 'Preview unavailable.');
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:8055').origin;
  const reader = await startPreviewReader(() => origin, Number(process.argv[3] ?? 4174));
  console.log('Directus collection preview URL: ' + reader.origin + '/briefs/{{id}}?version={{$version}}');
}
