import { useState, type ReactElement } from 'react';

// A controller swap starts a new panel session. Remount the form so late
// callbacks, including failed sends, only hold setters for the old session.
export function controllerPanel<P extends { controller: unknown }>(Panel: (props: P) => ReactElement | null) {
  return function ControllerPanel(props: P) {
    const [session, setSession] = useState({ owner: props.controller, key: 0 });
    if (session.owner !== props.controller) setSession({ owner: props.controller, key: session.key + 1 });
    return <Panel {...props} key={session.key} />;
  };
}
