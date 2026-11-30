import { CalendarClock, CalendarDays, Check, Inbox, type LucideIcon } from 'lucide-react';
import type { Occurrence, RemindersData } from './types';

export type SmartId = 'hoje' | 'agendados' | 'todos' | 'urgentes' | 'concluidos';

export const SMART: Record<SmartId, { title: string; color: string; icon: LucideIcon | null; countKey: keyof RemindersData['counts'] }> = {
  hoje: { title: 'Hoje', color: '#007aff', icon: CalendarDays, countKey: 'today' },
  agendados: { title: 'Agendados', color: '#ff3b30', icon: CalendarClock, countKey: 'scheduled' },
  todos: { title: 'Todos', color: '#636366', icon: Inbox, countKey: 'all' },
  urgentes: { title: 'Urgentes', color: '#ff9500', icon: null, countKey: 'urgent' },
  concluidos: { title: 'Concluídos', color: '#8e8e93', icon: Check, countKey: 'completed' },
};

export const isSmart = (id: string): id is SmartId => id in SMART;

export function smartItems(id: SmartId, data: RemindersData): Occurrence[] {
  const { open, completed, today } = data;
  switch (id) {
    case 'hoje': return open.filter((o) => o.date <= today);
    case 'agendados': return open.filter((o) => o.date > today);
    case 'todos': return open;
    case 'urgentes': return open.filter((o) => o.level === 3);
    case 'concluidos': return completed;
  }
}
