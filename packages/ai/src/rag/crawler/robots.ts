export interface RobotsRules {
  isAllowed(url: string): boolean;
  /** Seconds between requests asked for by the site, if any. */
  crawlDelay?: number;
}

interface Rule {
  allow: boolean;
  pattern: RegExp;
  length: number;
}

interface Group {
  agents: string[];
  rules: Rule[];
  crawlDelay?: number;
}

const ALLOW_ALL: RobotsRules = { isAllowed: () => true };
export const DISALLOW_ALL: RobotsRules = { isAllowed: () => false };

/** `*` matches anything, a trailing `$` anchors the end (Google's robots.txt syntax). */
function compile(path: string): RegExp {
  const anchored = path.endsWith('$');
  const body = (anchored ? path.slice(0, -1) : path)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`);
}

function parseGroups(text: string): Group[] {
  const groups: Group[] = [];
  let current: Group | undefined;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const match = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!match) continue;
    const [, field, value] = match as unknown as [string, string, string];
    const key = field.toLowerCase();
    if (key === 'user-agent') {
      if (!current || !lastWasAgent) groups.push((current = { agents: [], rules: [] }));
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if ((key === 'allow' || key === 'disallow') && value)
      current.rules.push({ allow: key === 'allow', pattern: compile(value), length: value.length });
    if (key === 'crawl-delay' && Number.isFinite(Number(value))) current.crawlDelay = Number(value);
  }
  return groups;
}

/**
 * robots.txt rules for one user agent: the group naming the agent wins over `*`;
 * the longest matching path wins, and Allow wins a tie.
 */
export function parseRobots(text: string | null, userAgent: string): RobotsRules {
  if (!text) return ALLOW_ALL;
  const groups = parseGroups(text);
  const token = userAgent.toLowerCase().split('/')[0]!;
  const group =
    groups.find((g) => g.agents.some((agent) => agent !== '*' && token.includes(agent))) ??
    groups.find((g) => g.agents.includes('*'));
  if (!group) return ALLOW_ALL;
  return {
    crawlDelay: group.crawlDelay,
    isAllowed(url) {
      const { pathname, search } = new URL(url);
      const path = decodeURI(pathname) + search;
      let best: Rule | undefined;
      for (const rule of group.rules) {
        if (!rule.pattern.test(path)) continue;
        if (!best || rule.length > best.length || (rule.length === best.length && rule.allow))
          best = rule;
      }
      return best?.allow ?? true;
    },
  };
}
