// run a rehearsal in dark mode with SUPPER_SCHEME=dark. its screenshots get their own folder.
export const colorScheme = process.env.SUPPER_SCHEME === 'dark' ? 'dark' : 'light';

export function shots(name: string) {
  return 'artifacts/' + name + (colorScheme === 'dark' ? '-dark' : '');
}
