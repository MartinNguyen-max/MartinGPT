/** Minimal robots.txt support (RFC 9309): user-agent groups, allow/disallow, `*` and `$`. */
export interface Robots {
  allows(pathAndQuery: string): boolean;
  sitemaps: string[];
}

interface Rule {
  allow: boolean;
  path: string;
}

function toRegExp(path: string): RegExp {
  const anchored = path.endsWith('$');
  const source = (anchored ? path.slice(0, -1) : path)
    .split(/\*+/)
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${source}${anchored ? '$' : ''}`);
}

export function parseRobots(text: string, agent: string): Robots {
  const groups = new Map<string, Rule[]>();
  const sitemaps: string[] = [];
  let agents: string[] = [];
  let readingAgents = false;

  for (const raw of text.split(/\r?\n/)) {
    const match = /^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i.exec(raw.replace(/#.*$/, ''));
    if (!match) continue;
    const key = match[1]!.toLowerCase();
    const value = match[2]!;
    if (key === 'sitemap') sitemaps.push(value);
    else if (key === 'user-agent') {
      if (!readingAgents) agents = [];
      readingAgents = true;
      agents.push(value.toLowerCase());
      if (!groups.has(value.toLowerCase())) groups.set(value.toLowerCase(), []);
    } else if (key === 'allow' || key === 'disallow') {
      readingAgents = false;
      if (value) for (const a of agents) groups.get(a)!.push({ allow: key === 'allow', path: value });
    }
  }

  const name = agent.split('/')[0]!.toLowerCase();
  const rules = (groups.get(name) ?? groups.get('*') ?? []).map((rule) => ({
    ...rule,
    pattern: toRegExp(rule.path),
  }));

  return {
    sitemaps,
    allows(pathAndQuery) {
      let best: (typeof rules)[number] | undefined;
      for (const rule of rules) {
        if (!rule.pattern.test(pathAndQuery)) continue;
        if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) {
          best = rule;
        }
      }
      return best?.allow ?? true;
    },
  };
}
