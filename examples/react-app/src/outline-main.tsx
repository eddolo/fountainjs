import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { SiteHeader } from './SiteHeader';
import { WorkflowBreadcrumbs } from './WorkflowBreadcrumbs';
import { loadSiteFonts } from './site-fonts';
import qualification from '../../../artifacts/outline-qualification/ccb52c4d2428/qualification.json';
import qualificationDownload from '../../../artifacts/outline-qualification/ccb52c4d2428/qualification.json?url&no-inline';
import installed from '../../../artifacts/outline-deployment/67c0a367-2158-4f39-ad1b-ca43c4d2ce17/fountain-live-outline.png';
import reopened from '../../../artifacts/outline-deployment/67c0a367-2158-4f39-ad1b-ca43c4d2ce17/reopened-stock.png';
import viewer from '../../../artifacts/outline-deployment/c6e60602-e748-466e-9add-ebfcff84907a/fountain-viewer.png';
import table from '../../../artifacts/outline-deployment/0db74d1f-be4c-4276-8fae-7d9b11b6e0c2/fountain-outline-table-controls.png';
import template from '../../../artifacts/outline-deployment/507eb92d-390b-4c93-a087-9f95edf72c91/fountain-template-insertion.png';
import chromium from '../../../artifacts/outline-deployment/67c0a367-2158-4f39-ad1b-ca43c4d2ce17/report.json?url&no-inline';
import permissions from '../../../artifacts/outline-deployment/c6e60602-e748-466e-9add-ebfcff84907a/report.json?url&no-inline';
import range from '../../../artifacts/outline-deployment/4ba11139-4aea-44f9-9a27-0a06fbdb90dc/report.json?url&no-inline';
import comments from '../../../artifacts/outline-deployment/0b018a31-4ca0-46d1-b858-017d784acafa/report.json?url&no-inline';
import paste from '../../../artifacts/outline-deployment/46ec8b6c-f150-4727-85ea-fa982e5a81f5/report.json?url&no-inline';
import publication from '../../../artifacts/outline-deployment/1fee8a4d-7bf1-41d1-89d5-f5506dbdf122/report.json?url&no-inline';
import revision from '../../../artifacts/outline-deployment/10efe30e-1683-41b7-9787-748b42ce05e0/report.json?url&no-inline';
import tables from '../../../artifacts/outline-deployment/0db74d1f-be4c-4276-8fae-7d9b11b6e0c2/report.json?url&no-inline';
import templates from '../../../artifacts/outline-deployment/507eb92d-390b-4c93-a087-9f95edf72c91/report.json?url&no-inline';
import firefox from '../../../artifacts/outline-deployment/bd6feaa1-b440-47e2-9688-cd035e37fda8/report.json?url&no-inline';
import webkit from '../../../artifacts/outline-deployment/685a1e60-3fe4-4f2d-be69-3f8e7b8b4227/report.json?url&no-inline';
import './index.css';
import './workflows.css';
import './outline-showcase.css';

const repository = 'https://github.com/eddolo/fountainjs';
const runbook = repository + '/blob/9c1e8c6/integrations/outline/README.md';
const build = qualification.candidate.buildId.slice(0, 12);
const receipts: Record<string, { title: string; url: string }> = {
  'installed-chromium': { title: 'Install, collaborate, and roll back', url: chromium },
  permissions: { title: 'Permissions and live access revocation', url: permissions },
  'range-edits': { title: 'Backward selection and range edits', url: range },
  comments: { title: 'Existing comment anchors', url: comments },
  paste: { title: 'Rich copy and paste', url: paste },
  'draft-publication': { title: 'Draft editing and publication', url: publication },
  'restore-revision': { title: 'Revision restore', url: revision },
  tables: { title: 'Table editing and structural changes', url: tables },
  templates: { title: 'Template prompts and indented code', url: templates },
  'installed-firefox': { title: 'Install, collaborate, and roll back', url: firefox },
  'installed-webkit': { title: 'Install, collaborate, and roll back', url: webkit },
};
const browserNames: Record<string, string> = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' };
const highlights = [
  { title: 'Access changes while the document is open', image: viewer, report: permissions, id: 'permissions',
    text: 'An owner gave a collaborator write access and later revoked it. The open editor became read-only. A viewer received live updates and was denied write access by Outline’s API.',
    alt: 'A real Outline session shows the shared release handoff with Fountain in read-only mode.' },
  { title: 'Edit a table that already has merged cells', image: table, report: tables, id: 'tables',
    text: 'The original spans, cell color, alignment, and widths survived edits. The author also made a second table, changed its rows and columns, merged and split cells, and undid a deletion.',
    alt: 'The Outline release document shows a styled table and Fountain’s controls for editing rows and columns.' },
  { title: 'Fill a template and keep its code intact', image: template, report: templates, id: 'templates',
    text: 'An author typed an owner, pasted a due date, and undid and redid the fill. A second template added indented code that stayed editable and retained its native type after rollback.',
    alt: 'A draft in Outline shows the filled owner and date alongside the edited indented code from the appendix template.' },
];

function OutlineShowcase() {
  const [stock, showStock] = useState(false);
  const currentImage = stock ? reopened : installed;
  return <main className="workflows-site outline-showcase">
    <SiteHeader page="Workflows" />
    <div className="outline-wrap">
      <WorkflowBreadcrumbs current="Outline integration" />
      <header className="outline-intro">
        <div>
          <p className="outline-context">OUTLINE 1.13.0 · LOCAL QUALIFICATION</p>
          <h1><span>FountainJS</span>{' '}<span>inside Outline</span></h1>
          <p>Two browser sessions edited one real Outline document, one with FountainJS and one with the stock editor. After removing Fountain, the same saved document reopened in stock Outline.</p>
          <div className="outline-actions">
            <a className="outline-primary" href="#outline-captures">Compare the captures ↓</a>
            <a href="#outline-run">Run it locally ↓</a>
          </div>
        </div>
        <figure className="outline-cover">
          <a href={installed} aria-label="Open the full Outline integration screenshot"><img src={installed} width="1280" height="900" alt="FountainJS editing the Release handoff document inside the real Outline application." /></a>
          <figcaption>Release handoff in Outline · Fountain build <code>{build}</code></figcaption>
        </figure>
      </header>
      <section className="outline-section" id="outline-captures" aria-labelledby="outline-captures-heading">
        <h2 id="outline-captures-heading">One shared document, before and after rollback</h2>
        <p>Both sessions contributed text. Switch between the installed Fountain editor and the stock editor that reopened the saved result after the frontend mount was removed.</p>
        <div className="outline-compare" role="group" aria-label="Outline captures">
          <button type="button" aria-pressed={!stock} onClick={() => showStock(false)}>FountainJS installed</button>
          <button type="button" aria-pressed={stock} onClick={() => showStock(true)}>Stock after rollback</button>
        </div>
        <figure className="outline-capture">
          <a href={currentImage} aria-label="Open the current Outline capture at full size"><img src={currentImage} loading="lazy" width="1280" height="900" alt={stock
            ? 'The stock editor reopened Release handoff with both sessions’ saved text after rollback.'
            : 'FountainJS inside Outline shows both sessions’ text in Release handoff.'} /></a>
          <figcaption>{stock ? 'Stock Outline after removing the frontend mount' : 'Installed FountainJS editor after both sessions saved'} · <a href={chromium}>Read the collaboration and rollback report</a></figcaption>
        </figure>
      </section>
      <section className="outline-section" aria-labelledby="outline-workflows-heading">
        <h2 id="outline-workflows-heading">What the integration can do</h2>
        <div className="outline-highlights">
          {highlights.map(item => <article key={item.id}>
            <a className="outline-preview" href={item.image} aria-label={'Open full-size capture for ' + item.title}><img src={item.image} width="1280" height="900" loading="lazy" alt={item.alt} /></a>
            <h3>{item.title}</h3><p>{item.text}</p><a href={item.report}>Open the browser report</a>
          </article>)}
        </div>
      </section>
      <section className="outline-section" aria-labelledby="outline-qualification-heading">
        <h2 id="outline-qualification-heading">{qualification.journeys.length} checks on one build</h2>
        <p>Chromium ran the desktop feature journeys. Chromium, Firefox, and WebKit each verified installation, live editing, persistence, and rollback. Hosted deployment, physical mobile devices, and live provider playback still need verification.</p>
        <table className="outline-results">
          <thead><tr><th scope="col">Workflow and report</th><th scope="col">Browser</th><th scope="col">Result</th></tr></thead>
          <tbody>{qualification.journeys.map(({ id, engine, browser, status }) => <tr key={id}>
            <td><a href={receipts[id]?.url}>{receipts[id]?.title ?? id}</a></td><td>{browserNames[engine]} {browser}</td><td>{status === 'passed' ? 'Passed' : status}</td>
          </tr>)}</tbody>
        </table>
        <p><a href={qualificationDownload} download="outline-qualification.json">Download the exact build manifest and receipt index</a></p>
      </section>
      <section className="outline-section" id="outline-run" aria-labelledby="outline-run-heading">
        <h2 id="outline-run-heading">Reproduce the installed integration</h2>
        <p>Use the pinned Outline v1.13.0 source checkout and local Docker images. The integration loads with <code>?editor=fountain</code>. Removing the frontend mount returns the application to its stock editor while keeping its data.</p>
        <pre><code>{'node integrations/outline/build-host.mjs\nnode integrations/outline/qualify.mjs artifacts/outline-host/candidate-XXXXXX'}</code></pre>
        <p>Use the candidate directory printed by the first command.</p>
        <div className="outline-actions"><a href={runbook + '#qualify-one-installed-build'}>Setup, dependencies, and rollback ↗</a><a href={repository + '/tree/' + qualification.candidate.source + '/integrations/outline'}>Browse the verified adapter source ↗</a></div>
      </section>
    </div>
  </main>;
}

loadSiteFonts();
createRoot(document.getElementById('root')!).render(<OutlineShowcase />);
