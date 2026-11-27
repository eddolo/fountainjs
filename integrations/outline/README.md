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

The [document adapter](document.js) reads and writes the supported Outline JSON types and reports unsupported content and attributes before saving. The [room adapter](room.js) projects Outline’s native Yjs XML to the same Fountain schema and can apply a single text replacement to the existing Yjs run. The focused tests read a room captured from the disposable PostgreSQL database after the browser edit and restart, compare its projection with Outline’s authenticated API response, and apply a Fountain edit to that room and a second Yjs peer. Live Hocuspocus transport, structural edits, comment anchors and the editor mount remain open. [Native room receipt](../../artifacts/outline-stock/83d0e808-51fd-469a-832b-3d284f0cd22b/report.json)

The first replacement workflow is to reopen that same stock-authored document inside Outline, edit it with Fountain, and reopen the saved result in the stock editor. The comparison must identify both builds and verify that the host preserves the document’s structured content.
