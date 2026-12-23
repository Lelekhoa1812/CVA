/** A lookup table with nothing inherited, so a word such as "constructor" is simply not in it. */
export const table = <T>(entries: Record<string, T>): Record<string, T> => Object.assign(Object.create(null) as Record<string, T>, entries);
