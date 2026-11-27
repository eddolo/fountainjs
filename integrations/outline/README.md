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

That browser harness mounts Fountain alongside a hidden stock editor. Use the installed-client workflow below to test an Outline page that mounts only Fountain for the document body.

## Build and evaluate the installed Outline client

Check out the pinned Outline source in `../outline-reference-1.13.0`, or pass the path to your pinned checkout as the first argument to the build command. Use the same Docker image and local test dependencies as the stock baseline.

```sh
node integrations/outline/build-host.mjs
node integrations/outline/audit-stock.mjs --mounted artifacts/outline-host/candidate-XXXXXX
```

Use the candidate directory printed by the build. The build archives the pinned source, adds the document-body component, and compiles the client with the existing Outline image and networking disabled. The build uses Vite’s default browser target and omits build statistics because the two corresponding build-only packages are absent from the official runtime image. The source checkout stays clean.

The audit mounts the candidate’s `app` directory over `/opt/outline/build/app` read-only and verifies the SHA-256 of the frontend tree. Opening a document with `?editor=fountain` loads the Fountain body on demand. Outline’s own component remains responsible for the collaboration connection and IndexedDB. The same document URL without the parameter opens stock Outline. Rollback removes the frontend mount and recreates only the Outline application container, retaining its database and storage.

Build `3d763350367d` at source commit `5562af6` passed the installed-client workflow on local Chromium 151.0.7922.34. The Fountain tab had one document socket and no stock editing body. The stock tab did not request the Fountain editor bundle. Both tabs exchanged text edits and observed paragraph splits and joins. After the frontend mount was removed, a fresh stock session reopened the same URL with identical saved document data. [Installed comparison and rollback report](../../artifacts/outline-deployment/6beb7abe-3e02-45f1-901b-3c9cb0f3ae2c/report.json) · [Fountain mounted in Outline](../../artifacts/outline-deployment/6beb7abe-3e02-45f1-901b-3c9cb0f3ae2c/fountain-live-outline.png) · [Stock after rollback](../../artifacts/outline-deployment/6beb7abe-3e02-45f1-901b-3c9cb0f3ae2c/reopened-stock.png)

Build `6e051429979b` at source commit `74d6213` also passed independent undo and redo. In separate browser sessions using one account, each editor undid its own insertion while preserving the other editor’s text. Both editors redid their insertions, and the final structured document survived rollback. An adapter test also verifies that undoing and redoing a split preserves text another peer added to the new paragraph. [Undo, redo, and rollback report](../../artifacts/outline-deployment/cc8150a3-efcb-4705-99a1-8d4c40721b2b/report.json)

Run the access-control workflow on the installed candidate with `node integrations/outline/audit-stock.mjs --mounted <candidate-directory> --permissions`. Build `6e051429979b` passed with three local OIDC accounts. A workspace member received HTTP 403 for the private document before sharing, saved through Fountain after receiving edit access, and became read-only while the document was open after the owner reduced the grant. A separate viewer received the edit live and could neither type into the body nor save through Outline’s API. Stock Outline reopened the same saved data after rollback. [Permissions report](../../artifacts/outline-deployment/591cd3d6-17ba-4b2d-a4b7-d684670a5f7e/report.json) · [Viewer screenshot](../../artifacts/outline-deployment/591cd3d6-17ba-4b2d-a4b7-d684670a5f7e/fountain-viewer.png)

Run the existing-comment workflow with `node integrations/outline/audit-stock.mjs --mounted <candidate-directory> --comments`. Build `38da9176d675` at source commit `b1ee76a` passed in Chromium. Two overlapping comments created through Outline’s API kept their IDs, authors, and exact anchor text when Fountain split and rejoined the paragraph and edited beside the anchors. Clicking the highlight opened the original thread in Outline’s sidebar. Stock Outline returned the same anchors and document after rollback. [Comment verification](../../artifacts/outline-deployment/ec7bd557-5b6a-4d3c-afcd-64cc24cb757b/report.json) · [Fountain with Outline’s thread](../../artifacts/outline-deployment/ec7bd557-5b6a-4d3c-afcd-64cc24cb757b/fountain-comment-thread.png)

With permission to comment, select text and choose **Comment on selection** to open Outline’s native composer. Build `3a237ccdbb16` at source commit `5e6a467` passed `node integrations/outline/audit-stock.mjs --mounted <candidate-directory> --create-comment` in Chromium. A read-only viewer cancelled a draft without writing a comment or a mark, then posted on the second occurrence of a repeated phrase. The first occurrence and the document text stayed intact. The stock editor received the anchor live, and the original thread and anchor survived rollback. [Creation report](../../artifacts/outline-deployment/338f15a5-ae86-4745-823f-ad35a11cce46/report.json) · [Viewer and native thread](../../artifacts/outline-deployment/338f15a5-ae86-4745-823f-ad35a11cce46/fountain-new-comment.png)

Build `5ae876f75a7d` at source commit `38984f4` passed `node integrations/outline/audit-stock.mjs --mounted <candidate-directory> --range-edits` in Chromium. A backward selection across three paragraphs was deleted, restored with undo, and replaced by typing. The bold suffix and the following paragraph survived, the stock editor showed the change live, and both the text and formatting survived rollback. Local adapter tests also verify that these edits keep the leading Yjs block and preserve unselected inline text after a deleted hard break. [Range edit report](../../artifacts/outline-deployment/ffbc6237-0a02-4d1e-8271-65fff6eee354/report.json) · [Replacement screenshot](../../artifacts/outline-deployment/ffbc6237-0a02-4d1e-8271-65fff6eee354/fountain-range-replacement.png)

Build `80f0d12e7894` at source commit `11fc7bd` passed `node integrations/outline/audit-stock.mjs --mounted <candidate-directory> --paste` in Chromium. A real clipboard paste replaced a selection with CRLF-separated text, kept the blank paragraph and bold suffix, and supported one-step undo and redo. A second paste inserted a bold paragraph and a bulleted list with italic text from HTML. Both editors showed the changes, and stock Outline reopened the saved structure after rollback. [Paste verification](../../artifacts/outline-deployment/8e96a597-0dca-4378-8eed-05123fc806fb/report.json) · [Screenshot](../../artifacts/outline-deployment/8e96a597-0dca-4378-8eed-05123fc806fb/fountain-multiline-paste.png)

Single-block rich paste, list restructuring, ranges that cross different block parents, overlapping edits to the same text, and Outline’s document-level editor commands remain open.
