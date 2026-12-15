import './studio-navigation.css';

export function StudioTrail({ pdf = false }: { pdf?: boolean }) {
  return <nav className="studio-trail" aria-label="Breadcrumb">
    <a href="./"><b aria-hidden="true">F</b> FountainJS</a>
    <span aria-hidden="true">/</span>
    {pdf ? <h1 aria-current="page">PDF Studio</h1> : <strong aria-current="page">Book Studio</strong>}
  </nav>;
}

export function StudioSwitch({ to }: { to: 'book' | 'pdf' }) {
  const name = to === 'pdf' ? 'PDF Studio' : 'Book Studio';
  return <a className="studio-switch" href={to === 'pdf' ? './pdf-workspace.html' : './book-studio.html'}
    target="_blank" rel="noopener" title={name + ' (opens in a new tab)'} aria-label={name + ' (opens in a new tab)'}>
    {name} <span aria-hidden="true">↗</span>
  </a>;
}
