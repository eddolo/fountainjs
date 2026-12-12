const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/;
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);

export function reservedRetainedKey(key: string): boolean { return UNSAFE.has(key); }

export function validRetainedId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_ID.test(value) && !reservedRetainedKey(value);
}
