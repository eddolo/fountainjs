type MessageValues = Readonly<Record<string, string | number>>;

export type FountainTranslate = (source: string, values?: MessageValues) => string | undefined;

export function formatMessages<Source extends string>(translate?: FountainTranslate) {
  return (source: Source, values?: MessageValues): string => {
    const message = translate?.(source, values) ?? source;
    return values ? message.replace(/\{([a-zA-Z]+)\}/g, (token, name: string) =>
      Object.hasOwn(values, name) ? String(values[name]) : token) : message;
  };
}
