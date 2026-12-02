/**
 * Name formatting shared by the surfaces that credit more than one person.
 *
 * A shared chore can be completed by several flatmates, so the UI should read
 * "Adarsh & Anmol" (or "Adarsh, Anmol & Ankit") instead of listing only the
 * person the database happened to record as the performer.
 */

/** "Adarsh", "Adarsh & Anmol", "Adarsh, Anmol & Ankit". */
export function joinNames(names: string[]): string {
  if (names.length === 0) return 'Unknown';
  if (names.length === 1) return names[0] ?? 'Unknown';
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}
