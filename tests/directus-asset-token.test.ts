import { expect, it } from 'vitest';
// @ts-expect-error Standalone Directus interface code is JavaScript.
import { withAssetToken } from '../integrations/directus/asset-token.js';

const root = new URL('https://directus.example/cms/');
const image = root.href + 'assets/file-id.png';

it('uses a single configured token while retaining the transform and fragment', () => {
  const result = withAssetToken(image + '?key=thumb&access_token=old&access_token=older#figure', root, 'demo+token');
  expect(result).toBe(image + '?key=thumb&access_token=demo%2Btoken#figure');
  expect(withAssetToken(result, root, 'demo+token')).toBe(result);
  expect(withAssetToken(result, root, '')).toBe(image + '?key=thumb#figure');
  expect(withAssetToken(image + '?access_token=old', root, undefined)).toBe(image);
});

it.each([
  'https://media.example/cms/assets/file-id.png',
  'https://directus.example/elsewhere/assets/file-id.png',
  'https://directus.example/cms/items?page=1',
  'https://directus.example/cms/assets/',
  'https://directus.example/cms/assets/path/file-id.png',
  'https://directus.example/cms/assets/path%2Ffile-id.png',
  'https://directus.example/cms/assets/../items',
  'http://directus.example/cms/assets/file-id.png',
  'https://lease@directus.example/cms/assets/file-id.png',
  '/cms/assets/file-id.png',
])('does not add a configured token to %s', url => {
  expect(withAssetToken(url, root, 'demo-token')).toBe(url);
});
