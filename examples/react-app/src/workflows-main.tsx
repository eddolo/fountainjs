import React from 'react';
import ReactDOM from 'react-dom/client';
import { SiteHeader } from './SiteHeader';
import { WorkflowBreadcrumbs } from './WorkflowBreadcrumbs';
import './index.css';
import { loadSiteFonts } from './site-fonts';
import './workflows.css';
import stockOutline from '../../../artifacts/gitlab-compatibility/final-8991f40b-outline-new-firefox/original-2/reopened-outline.png';
import fountainOutline from '../../../artifacts/gitlab-compatibility/final-8991f40b-outline-new-firefox/fountain-2/reopened-outline.png';
import outlineComparison from '../../../artifacts/gitlab-compatibility/final-8991f40b-outline-new-firefox/final/report.md?url';
import directusPreview from '../../../artifacts/directus-handover/b2481bcf-720b-4299-958f-fa0ee9cb0228/fountain-published-preview.png';
import directusHandoff from '../../../artifacts/directus-handover/b2481bcf-720b-4299-958f-fa0ee9cb0228/fountain-shared-draft.png';

function Workflows() {
  return <main className="workflows-site">
    <SiteHeader page="Workflows" />
    <section className="workflow-heading"><WorkflowBreadcrumbs /><p>REAL-WORLD WORKFLOWS</p><h1>Familiar work.<br />Powered by FountainJS.</h1><p>See FountainJS inside GitLab, Directus, and Outline. Compare saved documents and reproduce the integrations locally.</p></section>
    <section className="workflow-grid workflow-grid--products" aria-label="Reference integrations">
      <article className="workflow-card"><span className="workflow-kind">GITLAB COMMUNITY EDITION · 19.5.3</span><h2>FountainJS inside GitLab</h2><p>Compare saved issues, merge requests, and collaborative wikis from the pinned GitLab installation. Follow a two-node rollback.</p><a className="workflow-open" href="./gitlab.html">Explore the GitLab integration ↗</a><div className="workflow-links"><a href="./issue-editor.html">Try the issue editor example ↗</a><a href="#gitlab-comparison">See the Firefox outline comparison ↓</a></div></article>
      <article className="workflow-card"><span className="workflow-kind">DIRECTUS DATA STUDIO · 12.7.0</span><h2>FountainJS inside Directus</h2><p>Edit a real item’s HTML field, recover drafts, compare saved versions, and verify that the original editor can reopen the saved content.</p><a className="workflow-open" href="#directus-comparison">Explore the Directus integration ↓</a></article>
      <article className="workflow-card"><span className="workflow-kind">OUTLINE · 1.13.0</span><h2>FountainJS inside Outline</h2><p>See authors collaborate with the stock editor, fill templates, and preserve a shared document through rollback. Inspect all 11 local checks on one build.</p><a className="workflow-open" href="./outline.html">Explore the Outline integration ↗</a></article>
    </section>
    <section className="workflow-grid workflow-grid--standalone" aria-label="Standalone editing example">
      <article className="workflow-card workflow-card--task"><span className="workflow-kind">TASKS &amp; PROJECTS</span><h2>Todoist-style task briefs</h2><p>Give each task a rich description. Switch tasks without losing drafts, complete work, and preview the description without author controls.</p><ul><li>Independent documents and undo histories</li><li>Task metadata beside editable content</li><li>Markdown draft download and reopen</li></ul><a className="workflow-open" href="./task-workflow.html">Try the task workspace ↗</a><p className="workflow-evidence">Doist publishes its Tiptap-based Typist editor. This local demo uses FountainJS, with no Todoist account, synchronization, or task API.</p><div className="workflow-links"><a href="https://github.com/eddolo/fountainjs/blob/master/docs/WORKFLOW_DEMOS.md">Implementation guide ↗</a><a href="https://github.com/Doist/typist">Original editor ↗</a></div></article>
    </section>
    <section id="gitlab-comparison" className="workflow-more" aria-labelledby="gitlab-comparison-title">
      <h2 id="gitlab-comparison-title">What survives an issue edit in GitLab?</h2>
      <p>All six local qualification gates passed on editor build <code>1f16e1b0</code>, including saving through an application-node outage and returning both nodes to the stock editor. Hosted staging and physical mobile testing remain open. <a href="https://github.com/eddolo/fountainjs/blob/v0.5.0-beta.3/integrations/gitlab/COMPATIBILITY_SUITE_PLAN.md">Read the GitLab acceptance ledger ↗</a></p>
      <p>In GitLab CE 19.5.3, an author inserted a table of contents before writing any headings, saved the issue, reopened it and added a paragraph. They then added a heading and reopened the issue again. These Firefox 153 captures show the result.</p>
      <div className="workflow-comparison-images">
        <figure><figcaption>Original GitLab editor</figcaption><img src={stockOutline} loading="lazy" alt="Reopened issue shows the release handoff heading and prose. The outline is missing." /></figure>
        <figure><figcaption>FountainJS inside GitLab</figcaption><img src={fountainOutline} loading="lazy" alt="The reopened issue includes a table of contents linking to Release handoff above the same prose." /></figure>
      </div>
      <p>Fountain retained the outline directive when the author saved the first paragraph. Both editors retained the heading and prose. <a href={outlineComparison} download="gitlab-firefox-outline-comparison.md">Download the 13 checks and exact build IDs</a></p>
    </section>
    <section id="directus-comparison" className="workflow-more" aria-labelledby="directus-comparison-title">
      <h2 id="directus-comparison-title">FountainJS inside Directus Data Studio</h2>
      <p>All 57 local desktop Chromium workflows passed on editor build <code>868171f</code> in Directus 12.7.0. Authors edited and saved HTML, recovered drafts, handed off fields between sessions, and continued editing after restoring the stock editor.</p>
      <div className="workflow-comparison-images">
        <figure><figcaption>Published preview after saving</figcaption><img src={directusPreview} loading="lazy" width="1280" height="900" alt="The edited release calendar and its published preview show the same saved text in Directus Data Studio." /></figure>
        <figure><figcaption>Two authors editing separate fields</figcaption><img src={directusHandoff} loading="lazy" width="1280" height="900" alt="One author’s locked publication brief is visible while a second author edits the section name." /></figure>
      </div>
      <p>Hosted staging, physical-device checks, and entitled per-file permission rules still need verification. <a href="https://github.com/eddolo/fountainjs/blob/master/integrations/directus/README.md#local-qualification-for-the-html-field">Installation, rollback, and comparison evidence ↗</a></p>
    </section>
    <section className="workflow-more"><h2>Choose the kind of proof you need.</h2><p>Product workflows show complete editing journeys. The integration gallery shows framework and backend boundaries. Capability labs explore specialist work in more depth.</p><div><a href="./demos.html#gallery">10 integration demos →</a><a href="./math-renderer.html">Math and paper-table lab →</a><a href="./math-references.html">Equation references and print lab →</a><a href="./developers.html#starter-templates">Download the template workspace →</a><a href="./developers.html">Developer guide →</a></div><p>No speed or feature-superiority claims are implied by a familiar layout. The demos label what is active, and the guides explain the boundaries.</p></section>
  </main>;
}
loadSiteFonts();

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><Workflows /></React.StrictMode>);
