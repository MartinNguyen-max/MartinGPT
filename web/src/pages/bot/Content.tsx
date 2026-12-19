import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import type { BotPage, Faq, Stats } from '../../../../shared/types.ts';
import { ConfirmButton, ErrorText, Field, Loading } from '../../components/ui.tsx';
import { api, useAction, useApi } from '../../lib/api.ts';
import { formatDateTime, formatNumber } from '../../lib/format.ts';
import { useBot } from '../BotPage.tsx';

function FaqForm({ initial, onSave, onCancel }: { initial: Omit<Faq, 'id'>; onSave: (faq: Omit<Faq, 'id'>) => Promise<void>; onCancel?: () => void }) {
  const { busy, error, run } = useAction();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form)) as unknown as Omit<Faq, 'id'>;
    void run(async () => {
      await onSave(data);
      form.reset();
    });
  };
  return (
    <form className="form" onSubmit={submit}>
      <Field label="Spørgsmål"><input name="question" defaultValue={initial.question} placeholder="Må jeg tage min hund med?" required maxLength={200} /></Field>
      <Field label="Svar"><textarea name="answer" defaultValue={initial.answer} rows={3} required maxLength={1000} autoFocus={Boolean(initial.question)} /></Field>
      <ErrorText>{error}</ErrorText>
      <div className="actions">
        <button className="button" disabled={busy}>Gem svar</button>
        {onCancel && <button type="button" className="button quiet" onClick={onCancel}>Fortryd</button>}
      </div>
    </form>
  );
}

export function Content() {
  const { bot, reload: reloadBot } = useBot();
  const [params, setParams] = useSearchParams();
  const asked = params.get('spoergsmaal') ?? '';
  const { data, error, reload } = useApi<{ pages: BotPage[]; faqs: Faq[] }>(`/bots/${bot.id}/content`);
  const [editing, setEditing] = useState<string>();
  const action = useAction();
  const stats = useApi<{ stats: Stats }>(`/bots/${bot.id}/stats`);
  if (!data) return error ? <ErrorText>{error}</ErrorText> : <Loading />;

  const base = `/bots/${bot.id}/faqs`;
  const answered = new Set(data.faqs.map((faq) => faq.question.trim().toLowerCase()));
  const missing = (stats.data?.stats.unanswered ?? []).filter((u) => !answered.has(u.question.trim().toLowerCase()));
  return (
    <>
      {missing.length > 0 && (
        <section>
          <h2>Det kunne botten ikke svare på</h2>
          <ul className="questions">
            {missing.slice(0, 6).map(({ question, count }) => (
              <li key={question}>
                <span>{question}{count > 1 && <span className="muted"> {count} gange</span>}</span>
                <button type="button" className="button quiet" onClick={() => setParams({ spoergsmaal: question }, { replace: true })}>Skriv svaret</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2>Dine egne svar</h2>
        <p className="muted">Til det, der ikke står på hjemmesiden. Botten bruger dem med det samme.</p>
        <FaqForm
          key={asked}
          initial={{ question: asked, answer: '' }}
          onSave={async (faq) => {
            await api(base, 'POST', faq);
            setParams({}, { replace: true });
            await Promise.all([reload(), stats.reload()]);
          }}
        />
        <ErrorText>{action.error}</ErrorText>
        <ul className="faq-list">
          {data.faqs.map((faq) => (
            <li key={faq.id}>
              {editing === faq.id ? (
                <FaqForm
                  initial={faq}
                  onCancel={() => setEditing(undefined)}
                  onSave={async (changed) => {
                    await api(`${base}/${faq.id}`, 'PUT', changed);
                    setEditing(undefined);
                    await reload();
                  }}
                />
              ) : (
                <>
                  <strong>{faq.question}</strong>
                  <p>{faq.answer}</p>
                  <div className="actions">
                    <button type="button" className="button quiet" onClick={() => setEditing(faq.id)}>Ret</button>
                    <ConfirmButton confirm="Slet svaret" onConfirm={() => void action.run(async () => {
                      await api(`${base}/${faq.id}`, 'DELETE');
                      await reload();
                    })}>Slet</ConfirmButton>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <details>
          <summary>Sider, botten har læst ({formatNumber(data.pages.length)})</summary>
          <p className="actions">
            <span className="muted">Læst {formatDateTime(bot.lastIndexedAt!)}. Den læser siden igen hver uge.</span>
            <button type="button" className="button small outline" disabled={action.busy || bot.status !== 'ready'} onClick={() => void action.run(async () => {
              await api(`/bots/${bot.id}/reindex`, 'POST');
              await reloadBot();
            })}>Læs siden igen</button>
          </p>
          <ul className="page-list">
            {data.pages.map((page) => (
              <li key={page.id}><a href={page.url} target="_blank" rel="noopener">{page.title}</a></li>
            ))}
          </ul>
        </details>
      </section>
    </>
  );
}
