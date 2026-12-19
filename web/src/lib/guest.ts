/**
 * Visitors are anonymous, so each conversation gets a made-up name like "Grøn Ugle" from its id.
 * The same conversation always gets the same name and colour, so the owner can tell them apart.
 */
const COLOURS: [string, string][] = [
  ['Blå', '#2f6fb0'], ['Grøn', '#2e7d4f'], ['Gul', '#b58a00'], ['Rød', '#c0392b'], ['Lilla', '#7b4fa0'],
  ['Orange', '#c8641e'], ['Brun', '#7a5232'], ['Grå', '#5f6f6b'], ['Rosa', '#c2507f'], ['Turkis', '#1f8a8a'],
];
const ANIMALS = [
  'Odder', 'Ugle', 'Ræv', 'Kat', 'Hare', 'Sæl', 'Mus', 'Ged', 'Hval', 'Spurv', 'Ørn', 'Bjørn', 'Ulv', 'And',
  'Gås', 'Krage', 'Måge', 'Panda', 'Elg', 'Hjort', 'Frø', 'Delfin', 'Pingvin', 'Løve', 'Tiger', 'Zebra', 'Giraf', 'Egern',
];

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  // Mix the bits, so ids that differ only at the end still get different colours.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export interface Guest {
  name: string;
  initials: string;
  colour: string;
}

/** Two conversations can draw the same name; the newer one gets a number, oldest first. */
export function guestNames(conversations: { id: string; source: string; createdAt: string }[]): Map<string, string> {
  const names = new Map<string, string>();
  const seen = new Map<string, number>();
  for (const c of [...conversations].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const name = guest(c.id, c.source).name;
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    names.set(c.id, count > 1 && c.source !== 'test' ? `${name} ${count}` : name);
  }
  return names;
}

export function guest(id: string, source?: string): Guest {
  if (source === 'test') return { name: 'Din egen prøve', initials: 'Du', colour: '#143d33' };
  const h = hash(id);
  const [colourName, colour] = COLOURS[h % COLOURS.length]!;
  const animal = ANIMALS[Math.floor(h / COLOURS.length) % ANIMALS.length]!;
  return { name: `${colourName} ${animal}`, initials: `${colourName[0]}${animal[0]}`, colour };
}
