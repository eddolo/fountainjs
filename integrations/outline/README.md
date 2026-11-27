# Outline integration

The reference is Outline v1.13.0 at `f1f5fd364842916af8c4996c75ee3bed3b30aad4`. The stock baseline runs the official self-hosted image with PostgreSQL, Redis, and a local Dex OIDC provider. This is an integration against the existing Outline application. Outline publishes this release under the Business Source License 1.1, with a separate restriction on commercial document services. [Pinned release](https://github.com/outline/outline/releases/tag/v1.13.0) · [Pinned license](https://github.com/outline/outline/blob/f1f5fd364842916af8c4996c75ee3bed3b30aad4/LICENSE)

## Editor integration boundaries

| Surface | Outline contract |
| --- | --- |
| Document authoring | The document scene owns title and collection metadata, editor mode, saving and publication. The body editor supplies the structured document to that scene. [Document scene](https://github.com/outline/outline/blob/f1f5fd364842916af8c4996c75ee3bed3b30aad4/app/scenes/Document/components/Document.tsx) · [Save hook](https://github.com/outline/outline/blob/f1f5fd364842916af8c4996c75ee3bed3b30aad4/app/scenes/Document/hooks/useDocumentSave.ts) |
| Collaboration and recovery | The browser uses Hocuspocus and IndexedDB. The server uses Outline's ProseMirror schema to read the existing Yjs `default` fragment and stores the resulting content. A replacement must account for existing Yjs state, server-generated content and stock clients. [Browser editor](https://github.com/outline/outline/blob/f1f5fd364842916af8c4996c75ee3bed3b30aad4/app/scenes/Document/components/MultiplayerEditor.tsx) · [Server persistence](https://github.com/outline/outline/blob/f1f5fd364842916af8c4996c75ee3bed3b30aad4/server/collaboration/PersistenceExtension.ts) |
| Read and review surfaces | Outline has a separate comment editor. Its document API presents structured data to the app and can provide Markdown to older clients. Preserve the document and comment representations through reads, saves and rollback. [Comment editor](https://github.com/outline/outline/blob/f1f5fd364842916af8c4996c75ee3bed3b30aad4/app/scenes/Document/components/Comments/CommentEditor.tsx) · [Document presenter](https://github.com/outline/outline/blob/f1f5fd364842916af8c4996c75ee3bed3b30aad4/server/presenters/document.ts) |

## Run the stock baseline

Use a local Docker daemon with Compose, Node and the repository dependencies, Playwright Chromium, and Python with the `bcrypt` package. Pull the four image digests declared in [the audit runner](audit-stock.mjs). Then run `node integrations/outline/audit-stock.mjs` from the repository root.

The runner generates a disposable workspace and OIDC account. It binds the application and identity provider to IPv4 loopback and uses a dedicated Docker Compose project. It signs in through Outline, creates a collection and a document through the authenticated API, edits the document in the browser, then compares the structured record before and after restarting Outline. The runner removes its containers and volumes on exit and writes its receipt under `artifacts/outline-stock/`.

The stock rate limiter stays enabled. The disposable container sets its shared request budget to 4,000 because both cold browser sessions and their client assets arrive from the same loopback address.

The stock baseline passed on Chromium 151.0.7922.34. An OIDC-authenticated author edited the release handoff, and Outline saved the level-two heading and updated paragraph as structured content. The API returned identical data before and after restarting Outline, and a fresh authenticated browser opened the saved document by URL. [Receipt](../../artifacts/outline-stock/cb8b1ece-1b53-468d-843d-0ace8e7f54b6/report.json) · [Reopened Outline document](../../artifacts/outline-stock/cb8b1ece-1b53-468d-843d-0ace8e7f54b6/reopened-stock.png)

The [document adapter](document.js) reads and writes the supported Outline JSON types and reports unsupported content and attributes before saving. The [room adapter](room.js) projects Outline’s native Yjs XML to the same Fountain schema and applies text replacements, paragraph and heading splits, and joins between adjacent text blocks. A split or join keeps the left block and its leading Yjs text. The adapter transfers the text and formatting that move between blocks to their new location. The focused tests use a room captured from the disposable PostgreSQL database, compare it with Outline’s authenticated API response, and apply Fountain changes to the room and a second Yjs peer. [Native room receipt](../../artifacts/outline-stock/83d0e808-51fd-469a-832b-3d284f0cd22b/report.json)

## Verify text editing in a live collaboration room

```sh
node integrations/outline/build.mjs
node integrations/outline/audit-stock.mjs --fountain
```

The build uses the Hocuspocus client from the pinned Outline image. The browser audit checks the bundle hash before starting and verifies the mounted build ID in the real Outline document page. The local comparison uses three cold browser sessions, so the disposable server’s rate limiter is set to 6,000.

On Fountain build `1170a169d539` at source commit `e8d8acb`, two separate Chromium 151.0.7922.34 sessions signed in as the same user. Fountain and stock Outline each appended text and saw the other editor’s change. The Fountain session then added a paragraph with Enter, joined it to the previous paragraph with Backspace, and typed at the join. The stock editor and authenticated API showed both paragraph structures. The API returned identical structured content before and after restart, and a fresh stock session reopened the final document. The browser check also verifies that Outline’s heading badges stay off the Fountain surface. [Comparison report](../../artifacts/outline-handover/ec3389f7-8628-4621-8fb1-d3dbd942c2f5/report.json) · [Paragraph split in Fountain](../../artifacts/outline-handover/ec3389f7-8628-4621-8fb1-d3dbd942c2f5/fountain-paragraph-split.png) · [Reopened stock editor](../../artifacts/outline-handover/ec3389f7-8628-4621-8fb1-d3dbd942c2f5/reopened-stock.png)

The browser harness mounts Fountain in the document scene while the original editor remains mounted as a hidden peer in that tab. List restructuring, multiline range edits, simultaneous edits to the same text, shared undo, comment anchors, distinct-user permissions, and installation through the normal application lifecycle remain open.
