import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';
import { gitlabVue2BridgePlugin } from './tools/gitlab-bridge/vite-plugin.mjs';
import { angularLinker } from './tools/angular-build/vite-plugin.mjs';
import { siteBuildInfoPlugin } from './tools/site-build-info';
import { bookStudioOffline } from './tools/book-studio-offline.ts';
import { pdfWorkspaceAssets } from './tools/pdf-workspace-assets.ts';

const demoSlugs = [
  'react-article',
  'plain-dom-notes',
  'web-component-cms',
  'vue-runbook',
  'svelte-report',
  'angular-media',
  'node-markdown',
  'python-content-api',
  'go-docs-service',
  'java-approval-workflow',
] as const;

export default defineConfig({
  root: fileURLToPath(new URL('./examples/react-app', import.meta.url)),
  plugins: [gitlabVue2BridgePlugin(), angularLinker(), react(), svelte({ configFile: false }), bookStudioOffline(), pdfWorkspaceAssets(), siteBuildInfoPlugin([
    '/', '/index.html', '/developers.html', '/demos.html', '/conversion-lab.html', '/book-studio.html', '/pdf-workspace.html',
    '/workflows.html', '/gitlab.html', '/outline.html', '/task-workflow.html', '/issue-editor.html',
    '/math-renderer.html', '/math-references.html', '/block-reordering.html', '/prosemirror-alternative.html', '/whiteboard.html',
    '/whiteboard-collaboration.html',
    ...demoSlugs.map(slug => `/demos/${slug}.html`),
  ])],
  // The optional Vue demo uses render functions, not the template compiler.
  define: { __VUE_OPTIONS_API__: false, __VUE_PROD_DEVTOOLS__: false, __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false },
  // Export diagnostics and registered HTML recovery load their server adapters
  // lazily. Include their dependencies before first use: discovering these only
  // during an import can re-optimize the graph and reload an active document.
  optimizeDeps: {
    include: [
      '@mathjax/src/js/adaptors/liteAdaptor.js',
      // The conversion lab's independent DOCX preview and package-backed
      // archive/HTML adapters are otherwise discovered after first import.
      // A cold trace records these three triggering a draft-destroying reload.
      'docx-preview', 'fflate', 'entities/decode',
      'yjs',
      'rxjs', 'rxjs/operators', 'css-select', 'parse5', 'parse5-htmlparser2-tree-adapter', 'fountainjs-editor/html/inert',
    ],
    exclude: ['fountainjs-editor/angular', 'fountainjs-editor/angular/forms', '@angular/core', '@angular/common', '@angular/forms', '@angular/platform-browser'],
  },
  // This lab explicitly selects the bundled TeX font. Avoid also shipping
  // MathJax's unused NewCM default font through SVG's fallback import.
  resolve: { alias: [{
    find: '#default-font/svg/default.js',
    replacement: fileURLToPath(new URL('./node_modules/@mathjax/mathjax-tex-font/mjs/svg/default.js', import.meta.url)),
  }] },
  server: { port: 5173, open: true },
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./examples/react-app/index.html', import.meta.url)),
        bookStudio: fileURLToPath(new URL('./examples/react-app/book-studio.html', import.meta.url)),
        pdfWorkspace: fileURLToPath(new URL('./examples/react-app/pdf-workspace.html', import.meta.url)),
        developers: fileURLToPath(new URL('./examples/react-app/developers.html', import.meta.url)),
        demos: fileURLToPath(new URL('./examples/react-app/demos.html', import.meta.url)),
        conversionLab: fileURLToPath(new URL('./examples/react-app/conversion-lab.html', import.meta.url)),
        workflows: fileURLToPath(new URL('./examples/react-app/workflows.html', import.meta.url)),
        gitlab: fileURLToPath(new URL('./examples/react-app/gitlab.html', import.meta.url)),
        outline: fileURLToPath(new URL('./examples/react-app/outline.html', import.meta.url)),
        comparison: fileURLToPath(new URL('./examples/react-app/prosemirror-alternative.html', import.meta.url)),
        taskWorkflow: fileURLToPath(new URL('./examples/react-app/task-workflow.html', import.meta.url)),
        issueEditor: fileURLToPath(new URL('./examples/react-app/issue-editor.html', import.meta.url)),
        mathRenderer: fileURLToPath(new URL('./examples/react-app/math-renderer.html', import.meta.url)),
        mathReferences: fileURLToPath(new URL('./examples/react-app/math-references.html', import.meta.url)),
        blockReordering: fileURLToPath(new URL('./examples/react-app/block-reordering.html', import.meta.url)),
        whiteboard: fileURLToPath(new URL('./examples/react-app/whiteboard.html', import.meta.url)),
        whiteboardCollaboration: fileURLToPath(new URL('./examples/react-app/whiteboard-collaboration.html', import.meta.url)),
        ...Object.fromEntries(demoSlugs.map((slug) => [
          `demo-${slug}`,
          fileURLToPath(new URL(`./examples/react-app/demos/${slug}.html`, import.meta.url)),
        ])),
      },
    },
  },
});
