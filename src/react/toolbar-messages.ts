import type { ToolbarMessage } from '../locales/he';

export type FountainToolbarTranslate = (
  source: string,
  values?: Readonly<Record<string, string | number>>,
) => string | undefined;

export function toolbarMessages(translate?: FountainToolbarTranslate) {
  return (source: ToolbarMessage, values?: Readonly<Record<string, string | number>>): string => {
    const message = translate?.(source, values) ?? source;
    return values ? message.replace(/\{([a-zA-Z]+)\}/g, (token, name: string) =>
      Object.hasOwn(values, name) ? String(values[name]) : token) : message;
  };
}
