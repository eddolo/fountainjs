import { readFileSync, readdirSync } from 'node:fs';
import type { Plugin } from 'vite';

// PDF.js requests these resources by their original names. Keep them local
// and publish the accompanying licenses beside the files they cover.
export function pdfWorkspaceAssets(): Plugin {
  const root = new URL('../node_modules/pdfjs-dist/', import.meta.url);
  const files = ['LICENSE', ...['cmaps', 'standard_fonts', 'wasm', 'iccs', 'web/images'].flatMap(folder =>
    readdirSync(new URL(folder, root), { withFileTypes: true })
      .filter(entry => entry.isFile() && !entry.name.startsWith('quickjs-eval.'))
      .map(entry => folder + '/' + entry.name)
  )];
  const allowed = new Set(files);
  const mime = { wasm: 'application/wasm', js: 'text/javascript', svg: 'image/svg+xml' } as Record<string, string>;
  return {
    name: 'pdf-workspace-assets',
    configureServer(server) {
      server.middlewares.use('/pdfjs/', (request, response, next) => {
        const path = request.url?.slice(1).split('?')[0];
        if (!path || !allowed.has(path)) return next();
        response.setHeader('Content-Type', mime[path.split('.').at(-1)!] ?? 'application/octet-stream');
        response.end(readFileSync(new URL(path, root)));
      });
    },
    generateBundle() {
      for (const file of files) {
        this.emitFile({ type: 'asset', fileName: 'pdfjs/' + file, source: readFileSync(new URL(file, root)) });
      }
    },
  };
}
