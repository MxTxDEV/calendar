import { Check, Repeat } from 'lucide-react';
import type { Category, Occurrence } from '../lib/types';
import { relativeDay } from '../lib/dates';
import { describeRecurrence } from '../lib/dates';
import { LEVELS } from '../lib/level';

export function ReminderRow({
  task, category, today, onOpen, onToggle, showDate, showList, index = 0,
}: {
  task: Occurrence; category?: Category; today: string; onOpen: () => void; onToggle: () => void; showDate?: boolean; showList?: boolean; index?: number;
}) {
  const done = task.status === 'done';
  const lvl = LEVELS[task.level - 1];
  const late = !done && (task.overdue ?? false);
  const when = [showDate || task.date !== today ? relativeDay(task.date, today) : null, task.startTime ? `${task.startTime}${task.endTime ? `–${task.endTime}` : ''}` : null].filter(Boolean).join(', ');
  const ring = category?.color ?? 'var(--accent)';
  return (
    <div className={`rem ${done ? 'is-done' : ''}`} onClick={onOpen} tabIndex={0} style={{ animationDelay: `${Math.min(index, 8) * 20}ms` }}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen())}>
      <button className={`check ${done ? 'done' : task.status === 'in_progress' ? 'prog' : ''}`} style={{ ['--ring' as any]: ring }}
        onClick={(e) => { e.stopPropagation(); onToggle(); }} aria-label={done ? 'Marcar como pendente' : 'Concluir lembrete'}>
        <Check size={15} strokeWidth={3} />
      </button>
      <div className="body">
        <div className="title">
          {task.level > 1 && !done && <span className={`lvl l${task.level}`} title={`Urgência ${task.level} · ${lvl.label}`}>{lvl.mark}</span>}
          {task.title}
        </div>
        {(task.description || task.notes) && <div className="sub"><span className="truncate" style={{ maxWidth: '100%' }}>{task.description || task.notes}</span></div>}
        <div className="sub">
          {when && <span className={late ? 'late' : ''}>{when}</span>}
          {task.recurring && <span className="row" style={{ gap: 3 }}><Repeat size={12} /> {describeRecurrence(task.recurrence).split(',')[0]}</span>}
          {showList && category && <span style={{ color: category.color }}>{category.name}</span>}
          {task.subtasks.length > 0 && <span>{task.subtasks.filter((s) => s.done).length}/{task.subtasks.length}</span>}
          {task.status === 'in_progress' && <span style={{ color: 'var(--warn)' }}>Em andamento</span>}
        </div>
      </div>
    </div>
  );
}
