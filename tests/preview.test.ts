import { describe, expect, it } from 'vitest';
import { lookOnly } from '../server/routes/preview.ts';

describe('front page preview', () => {
  const page = lookOnly(
    `<html><head><base href="https://ond.example/"><meta http-equiv="refresh" content="0;url=https://ond.example">
     <link rel="stylesheet" href="/style.css"><link rel="modulepreload" href="/app.js"><script>alert(1)</script></head>
     <body onload="alert(2)"><a href="javascript:alert(3)">Klik</a><a href="/priser">Priser</a>
     <img data-src="/billede.jpg" src="data:image/gif;base64,R0lGOD"><iframe src="https://ond.example"></iframe>
     <form action="/send"><button onclick="alert(4)">Send</button></form><noscript><img src="/spor.gif"></noscript></body></html>`,
    'https://salon.example/',
  );

  it('takes out everything that could run or move the page', () => {
    expect(page).not.toMatch(/alert|<script|<iframe|<noscript|modulepreload|http-equiv|ond\.example/);
  });
  it('keeps the look: styles, pictures and links, read from the customer’s site', () => {
    expect(page).toContain('<base href="https://salon.example/">');
    expect(page).toContain('<link rel="stylesheet" href="/style.css">');
    expect(page).toContain('src="/billede.jpg"');
    expect(page).toContain('<a href="/priser">Priser</a>');
    expect(page).toMatch(/a,button,[^}]*pointer-events:none/);
  });

  it('takes away cookie banners and empty video players', () => {
    const clean = lookOnly(
      '<body><div id="CybotCookiebotDialog">Denne hjemmeside bruger cookies</div><video autoplay></video><video src="/film.mp4" controls></video><p>Velkommen</p></body>',
      'https://salon.example/',
    );
    expect(clean).not.toContain('cookies');
    expect(clean.match(/<video/g)).toHaveLength(1);
    expect(clean).not.toMatch(/<video[^>]*controls/);
    expect(clean).toContain('Velkommen');
  });
});
