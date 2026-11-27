// Directus stores a configured token on assets picked from its file library.
// Existing HTML is left intact. Drawers use the current token for their previews.
export function withAssetToken(src, apiRoot, token) {
  let url;
  try { url = new URL(src); }
  catch { return src; }

  const assetPath = apiRoot.pathname.replace(/\/?$/, '/') + 'assets/';
  const fileName = url.pathname.slice(assetPath.length);
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== apiRoot.origin
    || url.username || url.password || !url.pathname.startsWith(assetPath)
    || !/^[\w-]+(?:\.[a-z0-9]+)?$/i.test(fileName)) return src;

  const params = url.searchParams;
  if (!token && !params.has('access_token')) return src;
  if (token && params.getAll('access_token').length === 1 && params.get('access_token') === token) return src;
  if (token) params.set('access_token', token);
  else params.delete('access_token');
  return url.href;
}
