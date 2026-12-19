import type { Bot } from '../../../shared/types.ts';

function readable(url: string): string {
  try {
    const { hostname, pathname } = new URL(url);
    return decodeURIComponent(hostname.replace(/^www\./, '') + (pathname === '/' ? '' : pathname));
  } catch {
    return url;
  }
}

export function CrawlProgress({ bot }: { bot: Bot }) {
  const { progress } = bot;
  const indexing = progress?.phase === 'indexing';
  const text = !progress
    ? `Banker på hos ${bot.host}`
    : indexing
      ? 'Lærer indholdet at kende'
      : `Læser ${readable(progress.current ?? bot.url)}`;
  return (
    <div className="crawl" role="status">
      <p>{text}</p>
      <progress aria-label="Fremskridt" {...(progress ? { value: progress.done, max: Math.max(progress.found, 1) } : {})} />
      <p className="muted">{progress && !indexing ? `${progress.done} af ${progress.found} sider læst` : 'Det tager normalt under et minut'}</p>
    </div>
  );
}
