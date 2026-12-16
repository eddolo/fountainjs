// Library style normalizers are pure. Keep one accepted string per rule,
// never an attribute bag or an invalid input. In particular, null means
// normalization failed and cannot itself be a canonical style.
export function styleValidator(normalize: (value: unknown) => string | null) {
  let previous: string | undefined;
  return (value: unknown): boolean => {
    if (typeof value !== 'string') return false;
    if (value === previous) return true;
    if (normalize(value) !== value) return false;
    previous = value;
    return true;
  };
}
