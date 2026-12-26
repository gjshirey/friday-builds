import { useState } from 'react';
import type { FormEvent } from 'react';
import { Archive, CalendarPlus, Check, Dices } from 'lucide-react';
import type { Jam, ThemeNomination } from '@shared/types/domain';
import { useSnapshot } from '../state/AppContext';
import { listInput } from '../state/presentation';
import { playSfx } from '../utils/sfx';
import { rollRandomTheme } from '../utils/themeIdeas';
import { Button, ErrorBanner, Field, Modal } from './ui';

function localDate(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function WeekForm({ jam, theme, close, onCreated }: {
  jam?: Jam;
  theme?: ThemeNomination;
  close: () => void;
  onCreated?: () => void;
}) {
  const { data, actions, pending } = useSnapshot();
  const [error, setError] = useState('');
  const [themeValue, setThemeValue] = useState(jam?.theme ?? theme?.title ?? '');
  const [descriptionValue, setDescriptionValue] = useState(jam?.description ?? theme?.pitch ?? '');
  const [detailsOpen, setDetailsOpen] = useState(Boolean(jam) || Boolean(theme?.pitch));
  const number = jam?.number ?? Math.max(0, ...data.config.jams.map((week) => week.number)) + 1;
  const active = data.config.jams.find((week) => week.id === data.config.activeJamId);
  const busy = pending.has(jam ? 'update-jam:' + jam.id : 'create-jam');
  const defaultDeadline = new Date();
  defaultDeadline.setDate(defaultDeadline.getDate() + 7);
  const existingDeadline = jam && new Date(jam.deadlineAt);

  function rollTheme() {
    const rolled = rollRandomTheme(themeValue);
    setThemeValue(rolled.title);
    setDescriptionValue(rolled.pitch);
    setDetailsOpen(true);
    playSfx('roll');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? '').trim();
    const title = field('title') || 'Week ' + number;
    const themeName = themeValue.trim();
    const deadline = new Date(field('deadline'));
    const startsAt = new Date();
    if (themeName.length < 2 || title.length < 2) {
      setError('Enter a theme and use at least two characters for the week name.');
      return;
    }
    if (!Number.isFinite(deadline.getTime()) || deadline <= (jam ? new Date(jam.startsAt) : startsAt)) {
      setError('Choose a submission deadline after the week starts.');
      return;
    }
    setError('');
    const fields = { title, theme: themeName, description: descriptionValue.trim(), rules: listInput(field('rules')), deadlineAt: deadline.toISOString() };
    const result = jam
      ? await actions.updateJam({ jamId: jam.id, ...fields })
      : await actions.createJam({ ...fields, startsAt: startsAt.toISOString(), setAsActive: true, developers: [], recommendedEngines: [] });
    if (result) {
      close();
      if (!jam) onCreated?.();
    }
  }

  return <Modal title={(jam ? 'Edit Week #' : 'Start Week #') + number} onClose={close} closeDisabled={busy}>
    <form className="stack" onSubmit={submit}>
      <div className="theme-roll-row">
        <Field label="Theme"><input name="theme" autoFocus required minLength={2} maxLength={120} value={themeValue} onChange={(e) => setThemeValue(e.target.value)} placeholder="Give this week a theme" /></Field>
        <Button variant="secondary" disabled={busy} onClick={rollTheme} title="Roll a random game jam theme"><Dices /> Roll Theme</Button>
      </div>
      <Field label="Submission deadline">
        <input name="deadline" type="datetime-local" required defaultValue={localDate(existingDeadline && Number.isFinite(existingDeadline.getTime()) ? existingDeadline : defaultDeadline)} />
      </Field>
      <details className="workflow-details" open={detailsOpen} onToggle={(e) => setDetailsOpen(e.currentTarget.open)}>
        <summary>Week details</summary>
        <div className="stack">
          <Field label="Week name"><input name="title" maxLength={120} defaultValue={jam?.title} placeholder={'Week ' + number} /></Field>
          <Field label="Brief"><textarea name="description" rows={3} maxLength={4000} value={descriptionValue} onChange={(e) => setDescriptionValue(e.target.value)} /></Field>
          <Field label="Rules" hint="One rule per line."><textarea name="rules" rows={3} defaultValue={jam?.rules.join('\n')} /></Field>
        </div>
      </details>
      {!jam && active && <p className="muted">Week #{active.number} will move out of This Week. Its games and votes stay in the Library.</p>}
      {error && <ErrorBanner>{error}</ErrorBanner>}
      <div className="button-row end">
        <Button onClick={close} disabled={busy}>Cancel</Button>
        <Button type="submit" variant="primary" busy={busy}>{jam ? <Check /> : <CalendarPlus />}{jam ? 'Save Week' : 'Start Week'}</Button>
      </div>
    </form>
  </Modal>;
}

export function ArchiveWeekModal({ jam, close }: { jam: Jam; close: () => void }) {
  const { actions, pending } = useSnapshot();
  const busy = pending.has('archive:' + jam.id);
  return <Modal title={'Archive Week #' + jam.number + '?'} onClose={close} closeDisabled={busy} footer={<>
    <Button disabled={busy} onClick={close}>Cancel</Button>
    <Button variant="primary" busy={busy} onClick={async () => { if (await actions.archiveJam(jam.id)) close(); }}><Archive /> Archive Week</Button>
  </>}>
    <p>{jam.theme} will move to Past Weeks. Its games, installs, and votes will stay available.</p>
  </Modal>;
}
