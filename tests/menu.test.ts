import { describe, expect, it } from 'vitest';
import { buildMenu, menuNode, pageLabel, shortText } from '../server/rag/menu.ts';

const site = (pages: { url: string; title: string; sections: [heading: string | null, text: string][] }[]) => ({
  company: 'Kop & Kande',
  pages: pages.map(({ url, title }) => ({ url, title })),
  chunks: [
    { url: 'https://kop.example/', content: '## Kontakt og åbningstider for Kop & Kande\nTelefon: 12 34 56 78\nÅbningstider:\nMandag-fredag: 10-17' },
    ...pages.flatMap(({ url, sections }) => sections.map(([heading, text]) => ({ url, content: heading ? `## Forside > ${heading}\n${text}` : text }))),
  ],
  faqs: [],
});

describe('button bot', () => {
  it('names pages the way a visitor would', () => {
    expect(pageLabel('Kopper og krus | Kop & Kande', 'https://kop.example/kopper', 'Kop & Kande')).toBe('Kopper og krus');
    expect(pageLabel('Kop & Kande - Levering', 'https://kop.example/levering', 'Kop & Kande')).toBe('Levering');
    expect(pageLabel('Velkommen', 'https://kop.example/', 'Kop & Kande')).toBe('Om Kop & Kande');
    expect(pageLabel('Kop & Kande', 'https://kop.example/om-os', 'Kop & Kande')).toBe('Om os');
  });

  it('cuts long answers after a whole sentence', () => {
    const text = `${'Kopperne er lavet i Danmark. '.repeat(40)}Slut.`;
    const short = shortText(text, 200);
    expect(short.length).toBeLessThan(205);
    expect(short).toMatch(/Danmark\. …$/);
  });

  it('puts hours and contact first, then pages with their sections', () => {
    const menu = buildMenu(site([
      { url: 'https://kop.example/', title: 'Forside | Kop & Kande', sections: [[null, 'Vi sælger kopper, krus og kander fra små værksteder.']] },
      {
        url: 'https://kop.example/kopper', title: 'Kopper | Kop & Kande',
        sections: [['Espressokop', 'En espressokop koster 89 kr. og tager 8 cl.'], ['Tekop', 'En tekop koster 129 kr. og tager 30 cl.']],
      },
    ]));
    const root = menuNode(menu, '')!;
    expect(root.children.map((c) => c.label)).toEqual(['Åbningstider', 'Kontakt og adresse', 'Om Kop & Kande', 'Kopper']);
    expect(menuNode(menu, '0')!.text).toBe('Mandag-fredag: 10-17');
    const cups = menuNode(menu, '3')!;
    expect(cups.children.map((c) => c.label)).toEqual(['Espressokop', 'Tekop']);
    expect(menuNode(menu, cups.children[1]!.id)).toMatchObject({ text: 'En tekop koster 129 kr. og tager 30 cl.', url: 'https://kop.example/kopper' });
  });

  it('never shows more than eight buttons at once', () => {
    const pages = Array.from({ length: 30 }, (_, i) => ({
      url: `https://kop.example/side-${i}`, title: `Side ${i}`, sections: [[null, `Her står der noget om emne nummer ${i}.`]] as [null, string][],
    }));
    const menu = buildMenu(site(pages));
    let node = menuNode(menu, '')!;
    let seen = 0;
    while (node) {
      expect(node.children.length).toBeLessThanOrEqual(8);
      seen += node.children.filter((c) => c.label !== 'Flere emner').length;
      const more = node.children.find((c) => c.label === 'Flere emner');
      if (!more) break;
      node = menuNode(menu, more.id)!;
    }
    expect(seen).toBe(32);
  });

  it('groups pages from the same folder', () => {
    const products = Array.from({ length: 9 }, (_, i) => ({
      url: `https://kop.example/produkter/kop-${i}`, title: `Kop ${i}`, sections: [[null, `Kop nummer ${i} er en fin kop.`]] as [null, string][],
    }));
    const about = ['historie', 'folk'].map((name) => ({
      url: `https://kop.example/om-os/${name}`, title: `Vores ${name}`, sections: [[null, `Lidt om vores ${name} og værkstedet.`]] as [null, string][],
    }));
    const menu = buildMenu(site([{ url: 'https://kop.example/produkter', title: 'Produkter', sections: [[null, 'Alle vores produkter.']] }, ...products, ...about]));
    const labels = menuNode(menu, '')!.children.map((c) => c.label);
    expect(labels).toEqual(['Åbningstider', 'Kontakt og adresse', 'Produkter', 'Om os']);
    expect(menuNode(menu, '2')!.children).toHaveLength(8);
  });

  it('refuses ids that do not exist', () => {
    const menu = buildMenu(site([]));
    expect(menuNode(menu, '7')).toBeNull();
    expect(menuNode(menu, 'x')).toBeNull();
  });
});
