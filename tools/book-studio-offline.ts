import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/** Precache only the editor's build graph, including its lazy export adapters. */
export function bookStudioOffline(): Plugin {
  return {
    name: 'book-studio-offline',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const entry = Object.values(bundle).find(
          (file) => file.type === 'chunk' && file.isEntry && file.name === 'bookStudio'
        );
        const html = bundle['book-studio.html'];
        if (!entry || html?.type !== 'asset' || typeof html.source !== 'string') {
          this.error('Missing Book Studio entry or HTML in the production build.');
        }
        const files = new Set<string>();
        const visit = (name: string) => {
          if (files.has(name)) return;
          const file = bundle[name];
          if (!file) throw Error('Missing Book Studio offline asset: ' + name);
          files.add(name);
          if (file.type !== 'chunk') return;
          for (const dependency of [
            ...file.imports,
            ...file.dynamicImports,
            ...(file.viteMetadata?.importedCss ?? []),
            ...(file.viteMetadata?.importedAssets ?? []),
          ]) {
            visit(dependency);
          }
        };
        visit(entry.fileName);
        const assets = JSON.stringify([...files].sort());
        const worker = readFileSync(new URL('./book-studio-worker.js', import.meta.url), 'utf8');
        const revision = createHash('sha256').update(assets).update(html.source).update(worker).digest('hex');
        html.source = html.source.replace(
          '</head>',
          '<meta name="studio-offline-build" content="' + revision + '"></head>'
        );
        this.emitFile({
          type: 'asset',
          fileName: 'book-studio-worker.js',
          source:
            'const revision = ' + JSON.stringify(revision) + ';\nconst assets = ' + assets + ';\n' + worker,
        });
      },
    },
  };
}
