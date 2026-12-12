import type { AttributeSpec, Attributes } from './node-spec';

const stableRules = new WeakMap<AttributeSpec, AttributeSpec>();

/** Record library-owned rules whose validators depend only on their input. */
export function stableAttribute<T extends AttributeSpec>(rule: T): T {
  stableRules.set(rule, { ...rule });
  return rule;
}

export function hasStableAttributeRule(rule: AttributeSpec): boolean {
  const initial = stableRules.get(rule);
  const fallback = Object.getOwnPropertyDescriptor(rule, 'default');
  const validate = Object.getOwnPropertyDescriptor(rule, 'validate');
  return !!initial && fallback !== undefined && 'value' in fallback && fallback.value === initial.default
    && validate !== undefined && 'value' in validate && validate.value === initial.validate;
}

// Schema validation checks an existing immutable snapshot. Only factories
// need a new attribute object containing defaults and undeclared fields.
export function checkAttrs(specs: Record<string, AttributeSpec> | undefined, supplied: Attributes, result?: Attributes): void {
  if (specs === undefined) return;
  for (const [name, spec] of Object.entries(specs)) {
    const value = Object.hasOwn(supplied, name) ? supplied[name] : spec.default;
    if (value === undefined && !('default' in spec)) throw new Error(`Missing required attribute: ${name}`);
    if (spec.validate && !spec.validate(value)) throw new Error(`Invalid value for attribute: ${name}`);
    // An explicitly undefined default declares an optional attribute. Absence
    // must stay absence: persisting undefined breaks portable JSON/Yjs values.
    if (result && value !== undefined) result[name] = value;
  }
}

/** Internal attribute processing shared by factories and checked projections. */
export function computeAttrs(
  specs: Record<string, { default?: unknown; validate?: (value: unknown) => boolean }> = {},
  supplied: Attributes = {},
): Attributes {
  // Attribute names are data, including "__proto__" and "constructor".
  // Use an inert scratch object; freezeAttributes supplies the public clone.
  const result: Attributes = Object.create(null);
  checkAttrs(specs, supplied, result);
  for (const [name, value] of Object.entries(supplied)) {
    if (!Object.hasOwn(specs, name)) result[name] = value;
  }
  return result;
}

export function isDeeplyImmutable(value: unknown, ancestors?: ReadonlySet<object>): boolean {
  if (value === null) return true;
  if (typeof value !== 'object') {
    const kind = typeof value;
    return kind === 'string' || kind === 'number' || kind === 'boolean' || kind === 'undefined';
  }
  if (ancestors?.has(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) return false;
  if (!Object.isFrozen(value)) return false;
  // Most attribute bags contain only scalars. Track the active path only
  // when descending into a child object, where a cycle can occur.
  let nextAncestors: Set<object> | undefined;
  for (const entry of Object.values(value)) {
    if (entry !== null && typeof entry === 'object') nextAncestors ??= new Set(ancestors).add(value);
    if (!isDeeplyImmutable(entry, nextAncestors)) return false;
  }
  return true;
}
