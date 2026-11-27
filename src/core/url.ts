export interface SafeURLOptions {
  readonly allowDataImage?: boolean;
  /** Accept the empty URL used by semantic links such as CommonMark `[]()`. */
  readonly allowEmpty?: boolean;
}

const DATA_IMAGE = /^data:image\/(?:png|gif|jpe?g|webp);base64,[a-z\d+/=\s]+$/i;
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;
const EXPLICIT_SCHEME = /^[A-Za-z][A-Za-z\d+.-]*:/u;

// Host configuration can opt in to application handlers. Built-in schemes
// keep their own validators; script, document and local-resource URLs stay blocked.
const RESERVED_LINK_SCHEME = /^(?:https?|mailto|tel|xmpp|javascript|vbscript|data|file|filesystem|blob|about|resource|chrome(?:-extension)?|moz-extension|edge|view-source|intent|shell)$/i;

export function isSafeLinkHref(value: unknown, protocols?: readonly string[], allowEmpty = false): value is string {
  if (isSafeURL(value, { allowEmpty })) return true;
  if (!protocols?.length || typeof value !== 'string' || CONTROL_CHARACTER.test(value)) return false;
  const scheme = EXPLICIT_SCHEME.exec(value.trim())?.[0].slice(0, -1).toLowerCase();
  return !!scheme && !RESERVED_LINK_SCHEME.test(scheme) && protocols.includes(scheme);
}

/** Shared URL gate for persisted content, DOM rendering, and format boundaries. */
export function isSafeURL(value: unknown, options: SafeURLOptions = {}): value is string {
  if (typeof value !== 'string') return false;
  const url = value.trim();
  if (!url) return options.allowEmpty === true;
  if (CONTROL_CHARACTER.test(url)) return false;
  if (options.allowDataImage && DATA_IMAGE.test(url)) return true;
  if (url.startsWith('#')) return true;
  if (url.startsWith('/')) return !url.startsWith('//') && !url.startsWith('/\\');
  if (url.startsWith('./') || url.startsWith('../')) return true;
  if (/^mailto:/i.test(url)) return /^mailto:[^\s]+$/i.test(url);
  if (/^tel:/i.test(url)) return /^tel:[+\d][\d().\- ]*$/i.test(url);
  if (/^xmpp:/i.test(url)) return /^xmpp:[^\s<>]+$/i.test(url);
  if (!EXPLICIT_SCHEME.test(url)) return !url.startsWith('\\');
  if (!/^https?:\/\//i.test(url)) return false;
  try {
    const URLConstructor = (globalThis as unknown as {
      URL?: new (value: string) => { protocol: string; hostname: string };
    }).URL;
    if (!URLConstructor) return false;
    const parsed = new URLConstructor(url);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}
