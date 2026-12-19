import type { ChatMode, MenuNode, PublicBot, Source } from '../shared/types.ts';
import { ask, openMenu, sendFeedback, sendLead } from './api.ts';
import { styles } from './styles.ts';

export interface ChatOptions {
  bot: PublicBot;
  /** Origin of the MartinGPT server; empty on our own pages. */
  base: string;
  /** Overrides the bot's own mode, so the landing page can show both. */
  mode?: ChatMode | undefined;
  onClose?: () => void;
}

export interface MountedChat {
  focus(): void;
  destroy(): void;
}

type Child = Node | string | undefined;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c): c is Node | string => c !== undefined));
  return node;
}

/** Black or white, whichever reads best on the customer's colour (WCAG relative luminance). */
export function textOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const value = parseInt(color.slice(i, i + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000' : '#fff';
}

export function createRoot(host: HTMLElement, color: string): ShadowRoot {
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  root.replaceChildren(el('style', { textContent: styles }));
  host.style.setProperty('--accent', color);
  host.style.setProperty('--on-accent', textOn(color));
  return root;
}

const LINK = /(https?:\/\/[^\s<>()]+[^\s<>().,!?;:]|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?:\+45 ?)?\b\d{2} \d{2} \d{2} \d{2}\b)/g;

/** Builds nodes instead of HTML, so nothing in an answer can ever run as markup. */
function linkify(text: string): Node[] {
  return text.split(LINK).map((part, index) => {
    if (index % 2 === 0) return document.createTextNode(part);
    if (part.startsWith('http')) return el('a', { href: part, textContent: part, target: '_blank', rel: 'noopener' });
    return el('a', { href: part.includes('@') ? `mailto:${part}` : `tel:${part.replace(/ /g, '')}`, textContent: part });
  });
}

const safeHref = (url: string) => (/^https?:\/\//.test(url) ? url : '#');

/**
 * A bar that fills while the answer is on its way. The server's events push it forward;
 * between them it creeps on, slower and slower, so it never claims to be done before it is.
 */
function progress(): { node: HTMLElement; at(share: number): void; stop(): void } {
  const fill = el('i');
  const node = el('div', { className: 'msg bot wait' }, el('span', { className: 'bar' }, fill));
  node.setAttribute('role', 'progressbar');
  node.setAttribute('aria-label', 'Svaret er på vej');
  let share = 0.06;
  const draw = () => {
    fill.style.width = `${Math.round(share * 100)}%`;
    node.setAttribute('aria-valuenow', String(Math.round(share * 100)));
  };
  const timer = setInterval(() => {
    share += (0.94 - share) * 0.03;
    draw();
  }, 150);
  draw();
  return {
    node,
    at: (next) => {
      share = Math.max(share, next);
      draw();
    },
    stop: () => clearInterval(timer),
  };
}

/** Renders the chat into a shadow root. Used by the widget, the landing page demo and the dashboard. */
export function mountChat(root: ShadowRoot, container: HTMLElement, { bot, base, mode = bot.mode, onClose }: ChatOptions): MountedChat {
  let conversationId: string | undefined;
  let lastQuestion = '';
  let busy = false;
  const abort = new AbortController();

  const log = el('div', { className: 'log' });
  log.setAttribute('role', 'log');
  log.setAttribute('aria-live', 'polite');
  const scroll = () => (log.scrollTop = log.scrollHeight);
  const add = <T extends HTMLElement>(node: T): T => {
    log.append(node);
    scroll();
    return node;
  };
  /** Keeps the visitor's last choice or question at the top when a long answer arrives. */
  const showFromLastQuestion = () => {
    const asked = [...log.querySelectorAll('.user')].at(-1);
    if (asked) log.scrollTop += asked.getBoundingClientRect().top - log.getBoundingClientRect().top - 12;
  };
  const failed = (error: unknown) => {
    if (!abort.signal.aborted) add(el('p', { className: 'error', textContent: (error as Error).message }));
  };

  const input = el('input', { type: 'text', maxLength: 500, placeholder: 'Skriv dit spørgsmål', autocomplete: 'off', enterKeyHint: 'send' });
  input.setAttribute('aria-label', 'Skriv dit spørgsmål');
  const form = el('form', { className: 'ask' }, input, el('button', { type: 'submit', textContent: 'Send' }));

  function showSources(sources: Source[]): void {
    if (!sources.length) return;
    const links = sources.flatMap((source, i) => [
      i ? ' og ' : '',
      el('a', { href: safeHref(source.url), target: '_blank', rel: 'noopener', textContent: source.title }),
    ]);
    add(el('div', { className: 'sources' }, 'Fra siden ', ...links));
  }

  /** One small question under the newest answer; the owner sees the answer as green or red. */
  function askFeedback(): void {
    log.querySelector('.feedback')?.remove();
    if (!conversationId) return;
    const id = conversationId;
    const vote = (helpful: boolean, text: string, label: string) => {
      const button = el('button', { type: 'button', textContent: text, onclick: () => {
        box.replaceChildren(helpful ? 'Tak!' : 'Tak. Du kan også skrive til os.');
        void sendFeedback(base, { siteKey: bot.siteKey, conversationId: id, helpful }).catch(() => undefined);
      } });
      button.setAttribute('aria-label', label);
      return button;
    };
    const box = el('div', { className: 'feedback' }, 'Fik du svar?', vote(true, '👍', 'Ja, det hjalp'), vote(false, '👎', 'Nej, det hjalp ikke'));
    add(box);
  }

  function showLeadForm(prefill = lastQuestion): void {
    log.querySelector('.lead')?.remove();
    const email = el('input', { type: 'email', required: true, autocomplete: 'email', maxLength: 200 });
    const message = el('textarea', { required: true, maxLength: 2000, value: prefill });
    const error = el('p', { className: 'error', hidden: true });
    const button = el('button', { type: 'submit', textContent: 'Send besked' });
    error.setAttribute('role', 'alert');
    const lead = el('form', { className: 'lead' }, el('label', {}, 'Din e-mail', email), el('label', {}, 'Din besked', message), error, button);
    lead.onsubmit = async (event) => {
      event.preventDefault();
      button.disabled = true;
      error.hidden = true;
      try {
        await sendLead(base, { siteKey: bot.siteKey, conversationId, email: email.value, message: message.value });
        lead.replaceWith(el('div', { className: 'msg bot' }, `Beskeden er sendt. ${bot.company} svarer dig på ${email.value}.`));
        scroll();
        if (mode === 'menu') void showMenu('', false);
      } catch (e) {
        error.textContent = (e as Error).message;
        error.hidden = false;
        button.disabled = false;
      }
    };
    add(lead);
    showFromLastQuestion();
    if (mode === 'menu') email.focus();
  }

  // The button bot: one set of choices at a time, fetched when clicked.
  const trail: MenuNode[] = [];

  function choices(node: MenuNode): void {
    log.querySelector('.choices')?.remove();
    const pick = (id: string, label: string) => el('button', { type: 'button', className: 'choice', textContent: label, onclick: () => void showMenu(id, true, label) });
    const nav = (label: string, action: () => void) => el('button', { type: 'button', className: 'nav', textContent: label, onclick: action });
    const depth = trail.length;
    const group = el(
      'div',
      { className: 'choices' },
      ...node.children.map((child) => pick(child.id, child.label)),
      el(
        'div',
        { className: 'navs' },
        depth > 1 ? nav('Tilbage', () => { trail.pop(); choices(trail.at(-1)!); }) : undefined,
        depth > 2 ? nav('Forfra', () => { trail.splice(1); choices(trail[0]!); }) : undefined,
        nav('Skriv til os', () => {
          log.querySelector('.choices')?.remove();
          showLeadForm(node.id ? `Om “${node.label}”: ` : '');
        }),
      ),
    );
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Vælg et emne');
    add(group);
  }

  async function showMenu(id: string, record: boolean, label?: string): Promise<void> {
    if (busy) return;
    busy = true;
    log.querySelector('.choices')?.remove();
    if (label) add(el('div', { className: 'msg user', textContent: label }));
    const bar = progress();
    add(bar.node);
    try {
      const result = await openMenu(base, { siteKey: bot.siteKey, node: record ? id : '', conversationId }, abort.signal);
      conversationId = result.conversationId ?? conversationId;
      const { node } = result;
      bar.node.remove();
      if (!id) trail.splice(0);
      trail.push(node);
      if (node.text) {
        add(el('div', { className: 'msg bot' }, ...linkify(node.text)));
        if (node.url) add(el('div', { className: 'sources' }, el('a', { href: safeHref(node.url), target: '_blank', rel: 'noopener', textContent: 'Læs mere på siden' })));
        askFeedback();
      }
      // A topic with no subtopics leads back to where the visitor came from.
      choices(node.children.length ? node : (trail.length > 1 ? (trail.splice(-1), trail.at(-1)!) : node));
      if (label) showFromLastQuestion();
      (log.querySelector('.choices button') as HTMLButtonElement | null)?.focus({ preventScroll: true });
    } catch (error) {
      failed(error);
    } finally {
      bar.stop();
      bar.node.remove();
      busy = false;
    }
  }

  function switchToMenu(): void {
    mode = 'menu';
    form.remove();
    void showMenu('', false);
  }

  async function submit(text: string): Promise<void> {
    const message = text.trim();
    if (!message || busy) return;
    busy = true;
    lastQuestion = message;
    log.querySelector('.suggestions')?.remove();
    input.value = '';
    add(el('div', { className: 'msg user', textContent: message }));

    const bar = progress();
    add(bar.node);
    let bubble: HTMLElement | undefined;
    let answer = '';
    let menuNext = false;
    try {
      for await (const event of ask(base, { siteKey: bot.siteKey, message, conversationId }, abort.signal)) {
        if (event.type === 'start') {
          conversationId = event.conversationId;
          bar.at(0.18);
        } else if (event.type === 'reading') bar.at(0.45);
        else if (event.type === 'error') throw new Error(event.message);
        else if (event.type === 'text') {
          bar.node.remove();
          bubble ??= add(el('div', { className: 'msg bot' }));
          answer += event.text;
          bubble.replaceChildren(...linkify(answer.trimEnd()));
          scroll();
        } else {
          showSources(event.sources);
          if (event.kind === 'answer') askFeedback();
          if (event.askForEmail) showLeadForm();
          menuNext = Boolean(event.showMenu);
        }
      }
    } catch (error) {
      failed(error);
    } finally {
      bar.stop();
      bar.node.remove();
      busy = false;
    }
    if (menuNext) switchToMenu();
  }

  form.onsubmit = (event) => {
    event.preventDefault();
    void submit(input.value);
  };

  const close = onClose && el('button', { type: 'button', textContent: '×', onclick: onClose });
  close?.setAttribute('aria-label', 'Luk chatten');
  const chat = el(
    'section',
    { className: 'chat' },
    el('header', {}, el('div', {}, el('strong', { textContent: bot.name }), el('span', { textContent: bot.company })), close),
    log,
    mode === 'ai' ? form : undefined,
    el(
      'footer',
      {},
      mode === 'ai' ? 'Svarene er lavet af AI og kan være forkerte. ' : 'Svarene kommer fra hjemmesiden. ',
      el('a', { href: bot.privacyUrl, target: '_blank', rel: 'noopener', textContent: 'Privatliv' }),
      ...(bot.branding ? [' · ', el('a', { href: new URL(bot.privacyUrl).origin, target: '_blank', rel: 'noopener', textContent: 'MartinGPT' })] : []),
    ),
  );
  chat.setAttribute('aria-label', `Chat med ${bot.name}`);
  container.replaceChildren(chat);
  if (!container.isConnected) root.append(container);

  add(el('div', { className: 'msg bot', textContent: mode === 'ai' ? bot.welcome : 'Hej! Vælg et emne, så finder jeg svaret på hjemmesiden.' }));
  if (mode === 'ai') {
    if (bot.suggestions.length) {
      const suggestions = el('div', { className: 'suggestions' });
      for (const text of bot.suggestions) suggestions.append(el('button', { type: 'button', textContent: text, onclick: () => void submit(text) }));
      add(suggestions);
    }
  } else void showMenu('', false);

  return {
    focus: () => (mode === 'ai' ? input : (log.querySelector('.choices button') as HTMLButtonElement | null))?.focus(),
    destroy: () => {
      abort.abort();
      chat.remove();
    },
  };
}
