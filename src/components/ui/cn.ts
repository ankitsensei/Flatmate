/**
 * Tiny class-name joiner so components can do
 * `cn('px-4', isActive && 'bg-primary-500')`.
 * No dependency — falsy values are dropped.
 */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}
