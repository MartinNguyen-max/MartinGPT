import type { Stats } from '../../../../shared/types.ts';
import { ErrorText, Loading } from '../../components/ui.tsx';
import { useApi } from '../../lib/api.ts';
import { formatNumber, plural } from '../../lib/format.ts';
import { useBot } from '../BotPage.tsx';

const shortDay = new Intl.DateTimeFormat('da-DK', { day: 'numeric', month: 'numeric', timeZone: 'UTC' });
const longDay = new Intl.DateTimeFormat('da-DK', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

function DayChart({ days }: { days: Stats['perDay'] }) {
  const max = Math.max(...days.map((d) => d.questions), 1);
  return (
    <ol className="chart" aria-label="Spørgsmål pr. dag de seneste 14 dage">
      {days.map(({ day, questions }, i) => {
        const date = new Date(`${day}T00:00:00Z`);
        const label = `${longDay.format(date)}: ${plural(questions, 'spørgsmål', 'spørgsmål')}`;
        return (
          <li key={day} tabIndex={0} aria-label={label}>
            <span className="tip" aria-hidden="true">{label}</span>
            <i style={{ height: `${(questions / max) * 100}%` }}>{questions > 0 && <b aria-hidden="true">{questions}</b>}</i>
            <small aria-hidden="true">{i % 3 === 1 ? shortDay.format(date) : ''}</small>
          </li>
        );
      })}
    </ol>
  );
}

/** The four numbers that matter, with the rest one click away. */
export function Statistics() {
  const { bot } = useBot();
  const { data, error } = useApi<{ stats: Stats }>(`/bots/${bot.id}/stats`, 30_000);
  if (!data) return error ? <ErrorText>{error}</ErrorText> : <Loading />;
  if (!data.stats.conversations) return <p className="muted">Der er ingen samtaler endnu.</p>;
  const { stats } = data;
  const found = stats.questions ? Math.round((stats.answered / stats.questions) * 100) : 0;
  return (
    <div className="overview">
      <dl className="tiles">
        <div><dt>Samtaler</dt><dd>{formatNumber(stats.conversations)}</dd></div>
        <div><dt>Botten fandt svar</dt><dd>{found} %</dd></div>
        <div>
          <dt>Kunderne syntes</dt>
          <dd><span aria-label={`${stats.helpful} syntes det hjalp`}>👍 {stats.helpful}</span> <span aria-label={`${stats.notHelpful} syntes det ikke hjalp`}>👎 {stats.notHelpful}</span></dd>
        </div>
        <div className={stats.waiting ? 'alert' : ''}><dt>Venter på dit svar</dt><dd>{stats.waiting}</dd></div>
      </dl>
      {stats.questions > 0 && (
        <>
          <h2>Spørgsmål de seneste 14 dage</h2>
          <DayChart days={stats.perDay} />
          <h2>Det spørger de mest om</h2>
          <ul className="questions">
            {stats.topQuestions.map(({ question, count }) => (
              <li key={question}><span>{question}</span><span className="muted">{plural(count, 'gang', 'gange')}</span></li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

