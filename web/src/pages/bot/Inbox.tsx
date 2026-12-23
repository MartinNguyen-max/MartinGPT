import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { ChatMessage, ConversationDetail, ConversationSummary, Lead } from '../../../../shared/types.ts';
import { ConfirmButton, ErrorText, Loading } from '../../components/ui.tsx';
import { api, useAction, useApi } from '../../lib/api.ts';
import { plural } from '../../lib/format.ts';
import { guest, guestNames } from '../../lib/guest.ts';
import { useSession } from '../../lib/session.tsx';
import { useBot } from '../BotPage.tsx';

const zone = { timeZone: 'Europe/Copenhagen' } as const;
const clock = new Intl.DateTimeFormat('da-DK', { ...zone, hour: '2-digit', minute: '2-digit' });
const weekday = new Intl.DateTimeFormat('da-DK', { ...zone, weekday: 'short' });
const dayMonth = new Intl.DateTimeFormat('da-DK', { ...zone, day: 'numeric', month: 'short' });
const fullDay = new Intl.DateTimeFormat('da-DK', { ...zone, weekday: 'long', day: 'numeric', month: 'long' });
const dayKey = new Intl.DateTimeFormat('en-CA', zone);

/** "12:04" today, "i går", "man." this week, then "17. dec." */
function when(iso: string): string {
  const date = new Date(iso);
  const days = Math.round((Date.parse(dayKey.format(new Date())) - Date.parse(dayKey.format(date))) / 86_400_000);
  if (days === 0) return clock.format(date);
  if (days === 1) return 'i går';
  if (days < 7) return weekday.format(date);
  return dayMonth.format(date);
}

type Tone = 'good' | 'bad' | 'none';

/** Green or red: the visitor's own thumbs count first, otherwise whether the bot found an answer. */
function verdict(c: Pick<ConversationSummary, 'helpful' | 'hasUnknown' | 'answered'>): { tone: Tone; label: string } {
  if (c.helpful === true) return { tone: 'good', label: 'Kunden: det hjalp' };
  if (c.helpful === false) return { tone: 'bad', label: 'Kunden: det hjalp ikke' };
  if (c.hasUnknown) return { tone: 'bad', label: 'Manglede et svar' };
  if (c.answered) return { tone: 'good', label: 'Fandt svar' };
  return { tone: 'none', label: 'Ingen svar fra botten' };
}

function Avatar({ id, source }: { id: string; source?: string }) {
  const { initials, colour } = guest(id, source);
  return <span className="avatar" style={{ background: colour }} aria-hidden="true">{initials}</span>;
}

function Bubble({ message, previous }: { message: ChatMessage; previous?: ChatMessage | undefined }) {
  const time = clock.format(new Date(message.createdAt));
  if (message.role === 'user') {
    if (message.kind === 'menu') return <li className="click" title={time}>Trykkede på “{message.content}”</li>;
    return (
      <li className={`bubble them ${message.kind === 'lead' ? 'lead' : ''}`} title={time}>
        {message.kind === 'lead' && <span className="label">Skrev i formularen</span>}
        {message.content}
      </li>
    );
  }
  if (message.kind === 'owner') {
    return <li className="bubble us owner" title={time}><span className="label">Dit svar, sendt på mail</span>{message.content}</li>;
  }
  if (message.kind === 'limit') return <li className="click us" title={time}>{message.content}</li>;
  return (
    <li className={`bubble us ${message.kind === 'unknown' ? 'unknown' : ''}`} title={time}>
      <span className="sr-only">Bot: </span>
      {message.content}
      {message.sources.length > 0 && (
        <span className="sources">
          Fra {message.sources.map((s, i) => (
            <Fragment key={s.url}>{i > 0 && ', '}<a href={s.url} target="_blank" rel="noopener">{s.title}</a></Fragment>
          ))}
        </span>
      )}
      {message.kind === 'unknown' && previous && (
        <Link className="teach" to={`svar?spoergsmaal=${encodeURIComponent(previous.content)}`}>Lær botten svaret</Link>
      )}
    </li>
  );
}

function Reply({ botId, lead, onSent }: { botId: string; lead: Lead; onSent: () => Promise<void> }) {
  const { config } = useSession();
  const { bot } = useBot();
  const { busy, error, run } = useAction();
  const [text, setText] = useState('');
  const [sent, setSent] = useState<string>();
  const send = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const result = await api<{ sent: boolean }>(`/bots/${botId}/leads/${lead.id}/reply`, 'POST', { text });
      setText('');
      setSent(result.sent ? `Sendt til ${lead.email}.` : 'Gemt. Mail er ikke sat op på serveren endnu, så kunden har ikke fået det.');
      await onSent();
    });
  };
  const close = () =>
    run(async () => {
      await api(`/bots/${botId}/leads/${lead.id}`, 'PATCH', { handled: true });
      await onSent();
    });
  return (
    <form className="reply" onSubmit={send}>
      <div className="reply-head">
        <label htmlFor={`reply-${lead.id}`}>
          {lead.handled ? `Skriv igen til ${lead.email}` : `Kunden venter på svar på ${lead.email}`}
        </label>
        {!lead.handled && <button type="button" className="link" disabled={busy} onClick={() => void close()}>Klaret uden svar</button>}
      </div>
      <div className="reply-row">
        <textarea id={`reply-${lead.id}`} value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={4000} required placeholder="Skriv dit svar" />
        <button className="button small" disabled={busy || !text.trim()}>Send</button>
      </div>
      {sent && <p className="muted" role="status">{sent}</p>}
      {/* At most one hint, so the conversation keeps the room. */}
      {sent ? null : config && !config.mail ? (
        <p className="muted">Mail er ikke sat op på serveren endnu, så svar bliver kun gemt her.</p>
      ) : !bot.notifyEmail ? (
        <p className="muted">Skriv din mail under <Link to="udseende">Udseende</Link>, så kunden kan svare dig.</p>
      ) : null}
      <ErrorText>{error}</ErrorText>
    </form>
  );
}

function Thread({ botId, id, name, summary, onBack, onChanged }: {
  botId: string; id: string; name: string | undefined; summary: ConversationSummary | undefined; onBack: () => void; onChanged: () => Promise<void>;
}) {
  const { data, error, reload } = useApi<{ conversation: ConversationDetail }>(`/bots/${botId}/conversations/${id}`, 30_000);
  const remove = useAction();
  const article = useRef<HTMLElement>(null);
  const loaded = Boolean(data);
  useEffect(() => {
    // On a phone the list is hidden and the conversation takes its place, so bring it into view.
    if (loaded && !matchMedia('(min-width: 860px)').matches) article.current?.scrollIntoView({ block: 'start' });
    const bubbles = article.current?.querySelector('.bubbles');
    if (bubbles) bubbles.scrollTop = bubbles.scrollHeight;
  }, [loaded]);
  if (!data) return error ? <ErrorText>{error}</ErrorText> : <Loading />;
  const { conversation } = data;
  const who = { name: name ?? guest(conversation.id, conversation.source).name };
  const emails = [...new Set(conversation.leads.map((l) => l.email))];
  const lead = conversation.leads.at(-1);
  const status = summary && verdict(summary);
  return (
    <article ref={article} className="thread" aria-label={`Samtale med ${who.name}`}>
      <header>
        <button type="button" className="back" onClick={onBack} aria-label="Tilbage til listen">‹</button>
        <Avatar id={conversation.id} source={conversation.source} />
        <div>
          <h2>{who.name}</h2>
          <p className="muted">
            {emails.length ? `${emails.join(', ')} · ` : ''}
            {fullDay.format(new Date(conversation.createdAt))}
            {` · ${plural(conversation.messages.length, 'besked', 'beskeder')}`}
            {conversation.source === 'demo' && ' · prøvebot'}
          </p>
        </div>
        {status && <span className={`pill ${status.tone}`}>{status.label}</span>}
        <ConfirmButton confirm="Slet for altid" disabled={remove.busy} onConfirm={() => void remove.run(async () => {
          await api(`/bots/${botId}/conversations/${id}`, 'DELETE');
          await onChanged();
          onBack();
        })}>Slet</ConfirmButton>
      </header>
      <ErrorText>{remove.error}</ErrorText>
      <ol className="bubbles">
        {conversation.messages.map((message, i) => {
          const previous = conversation.messages[i - 1];
          const newDay = !previous || dayKey.format(new Date(previous.createdAt)) !== dayKey.format(new Date(message.createdAt));
          return (
            <Fragment key={message.id}>
              {newDay && <li className="day">{fullDay.format(new Date(message.createdAt))}</li>}
              <Bubble message={message} previous={previous} />
            </Fragment>
          );
        })}
      </ol>
      {lead && <Reply key={lead.id} botId={botId} lead={lead} onSent={async () => { await reload(); await onChanged(); }} />}
    </article>
  );
}

type Filter = 'all' | 'waiting' | 'bad' | 'good';
const FILTERS: [Filter, string][] = [['all', 'Alle'], ['waiting', 'Venter på dig'], ['bad', 'Røde'], ['good', 'Grønne']];

function matches(c: ConversationSummary, filter: Filter): boolean {
  if (filter === 'waiting') return c.waiting;
  if (filter === 'all') return true;
  return verdict(c).tone === filter;
}

export function Inbox() {
  const { bot } = useBot();
  // The inbox fills the window, so only the messages scroll, not the page around them.
  useEffect(() => {
    document.documentElement.classList.add('fill-screen');
    return () => document.documentElement.classList.remove('fill-screen');
  }, []);
  const [params, setParams] = useSearchParams();
  const { data, error, reload } = useApi<{ conversations: ConversationSummary[] }>(`/bots/${bot.id}/conversations`, 30_000);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  if (!data) return error ? <ErrorText>{error}</ErrorText> : <Loading />;

  if (!data.conversations.length) {
    return (
      <div className="empty">
        <h2>Ingen beskeder endnu</h2>
        <p>Når kunderne skriver med botten på din side, kommer samtalerne her. Du kan svare dem, der skriver til dig.</p>
        <Link className="button" to="udseende">Prøv botten, og sæt den på din side</Link>
      </div>
    );
  }

  const names = guestNames(data.conversations);
  const needle = query.trim().toLowerCase();
  const sorted = [...data.conversations].sort((a, b) => Number(b.waiting) - Number(a.waiting) || b.lastAt.localeCompare(a.lastAt));
  const shown = sorted.filter((c) =>
    matches(c, filter) &&
    (!needle || [c.firstQuestion, c.preview, c.leadEmail, names.get(c.id)].some((t) => t?.toLowerCase().includes(needle))));
  // Nothing is opened until the owner picks a conversation.
  const active = params.get('samtale') ?? undefined;
  const open = (id?: string) => setParams(id ? { samtale: id } : {}, { replace: !id });

  return (
    <>
      <div className={`inbox ${params.get('samtale') ? 'reading' : ''}`}>
        <div className="inbox-list">
          <input type="search" placeholder="Søg i samtaler" aria-label="Søg i samtaler" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="chips" role="group" aria-label="Vis">
            {FILTERS.map(([id, label]) => {
              const count = data.conversations.filter((c) => matches(c, id)).length;
              return (
                <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
                  {label} <span>{count}</span>
                </button>
              );
            })}
          </div>
          <ul>
            {shown.map((c) => {
              const who = { name: names.get(c.id)! };
              const { tone, label } = verdict(c);
              return (
                <li key={c.id}>
                  <button type="button" aria-current={active === c.id} onClick={() => open(c.id)}>
                    <Avatar id={c.id} source={c.source} />
                    <span className="who">
                      <span className="name"><strong>{who.name}</strong> <span className="count">{plural(c.messageCount, 'besked', 'beskeder')}</span></span>
                      <span className="preview">{c.preview}</span>
                    </span>
                    <span className="meta">
                      <time dateTime={c.lastAt}>{when(c.lastAt)}</time>
                      {c.waiting ? <span className="pill waiting">Venter</span> : <i className={`dot ${tone}`} title={label} aria-label={label} />}
                    </span>
                  </button>
                </li>
              );
            })}
            {!shown.length && <li className="muted none">Ingen samtaler her.</li>}
          </ul>
        </div>
        <div className="inbox-thread">
          {active ? (
            <Thread
              key={active} botId={bot.id} id={active} name={names.get(active)} summary={data.conversations.find((c) => c.id === active)}
              onBack={() => open()} onChanged={reload}
            />
          ) : (
            <p className="muted pick">Tryk på en samtale for at læse den.</p>
          )}
        </div>
      </div>
    </>
  );
}
