# FountainJS 0.5.0-beta.6

See FountainJS editing real documents inside three open-source applications.
The showcases link to source, recordings, exact build identities and local
reproduction instructions. [Integration showcases](https://eddolo.github.io/fountainjs/workflows.html).

| Integration | Verified workflows |
| --- | --- |
| GitLab CE 19.5.3 | Six local gates, including saving issues and merge requests and recovering through a two-node deployment and rollback. [GitLab showcase](https://eddolo.github.io/fountainjs/gitlab.html) |
| Directus 12.7.0 | 57 local desktop Chromium workflows in the Data Studio HTML field, including save and reopen, draft recovery, permissions and rollback. [Directus showcase](https://eddolo.github.io/fountainjs/workflows.html#directus-comparison) |
| Outline 1.13.0 | 11 local journeys on one installed build, including shared editing with stock Outline and reopening saved content after rollback in Chromium, Firefox and WebKit. [Outline showcase](https://eddolo.github.io/fountainjs/outline.html) |

The integration results apply to the app versions, workflows and builds
recorded in each showcase. GitLab hosted staging and physical mobile remain
open. This package is an early beta.

The package adds an optional whiteboard editor, optional Word, Writer and EPUB
conversion improvements, richer review comments and accessible comment controls,
reusable template fields, and chart annotations. Font, document and review
fidelity depend on the source format and supported features. Word export reports
when a shaded chart range is represented in the title. [Full changelog](../CHANGELOG.md#050-beta6--2026-11-30).

Existing Yjs XML rooms still require the legacy entry or a planned migration.
[Collaboration upgrade guide](YJS_DEFAULT_ADOPTION.md).
