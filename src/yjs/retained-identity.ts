const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;

export function reservedRetainedKey(key: string): boolean { return key === '__proto__' || key === 'constructor' || key === 'prototype'; }

export function validRetainedId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 200 && SAFE_ID.test(value) && !reservedRetainedKey(value);
}
