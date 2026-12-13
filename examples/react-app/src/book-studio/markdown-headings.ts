// Keep generated fragments within the same subset recognized on import.
export const slug = (title: string) => title.trim().toLowerCase().replace(/ /gu, '-');
export const simpleTitle = (title: string) => /^[\p{L}\p{N}_-]+(?: [\p{L}\p{N}_-]+)*$/u.test(title);
