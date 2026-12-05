/**
 * Puts a value into a dictionary text: «Лига «{league}»» → «Лига «Золото»».
 * Split and join, not String.replace: a name or condition the admin wrote may
 * hold «$&» or «$$», which replace() would read as patterns.
 */
export const put = (text: string, key: string, value: string): string =>
  text.split(`{${key}}`).join(value);
