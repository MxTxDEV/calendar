import type { Level, Priority } from './types';

export const LEVELS: { n: Level; mark: string; label: string; color: string; priority: Priority }[] = [
  { n: 1, mark: '!', label: 'Baixa', color: 'var(--accent)', priority: 'low' },
  { n: 2, mark: '!!', label: 'Média', color: 'var(--warn)', priority: 'medium' },
  { n: 3, mark: '!!!', label: 'Urgente', color: 'var(--danger)', priority: 'urgent' },
];
export const levelToPriority = (n: Level): Priority => LEVELS[n - 1].priority;
export const priorityToLevel = (p: Priority): Level => (p === 'low' ? 1 : p === 'medium' ? 2 : 3);
