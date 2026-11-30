import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { parseReminder } from '../src/lib/nlp.js';

// segunda-feira, 30/11/2026, 10:00 em São Paulo
const now = DateTime.fromISO('2026-11-30T10:00:00', { zone: 'America/Sao_Paulo' });
const categories = [
  { id: 'c-trab', name: 'Trabalho' },
  { id: 'c-pess', name: 'Pessoal' },
  { id: 'c-fin', name: 'Financeiro' },
  { id: 'c-saude', name: 'Saúde' },
];
const p = (t: string, at = now) => parseReminder(t, { now: at, categories });

describe('interpretador de lembretes (pt-BR)', () => {
  it('exemplo completo com urgência e aviso antecipado', () => {
    const r = p('Me lembra de ligar pro banco amanhã às 14h, urgência 3, me avisa 30 minutos antes');
    expect(r).toMatchObject({ title: 'Ligar pro banco', date: '2026-12-01', startTime: '14:00', level: 3 });
    expect(r.reminders).toEqual([0, 30]);
    expect(r.found).toMatchObject({ date: true, time: true, level: true, reminders: true });
  });

  it('sem data nem hora: hoje, dia todo, nível 1', () => {
    const r = p('Comprar pão');
    expect(r).toMatchObject({ title: 'Comprar pão', date: '2026-11-30', startTime: null, level: 1, reminders: [0] });
    expect(r.found.date).toBe(false);
  });

  it('níveis de urgência', () => {
    expect(p('pagar boleto urgente').level).toBe(3);
    expect(p('pagar boleto urgência 2').level).toBe(2);
    expect(p('pagar boleto nível 1').level).toBe(1);
    expect(p('pagar boleto prioridade alta').level).toBe(3);
    expect(p('pagar boleto prioridade média').level).toBe(2);
    expect(p('pagar boleto, é importante').level).toBe(2);
    expect(p('pagar boleto muito urgente').level).toBe(3);
    expect(p('pagar boleto !!!').level).toBe(3);
    expect(p('pagar boleto urgência três').level).toBe(3);
    expect(p('pagar boleto sem pressa').level).toBe(1);
  });

  it('o título não carrega a parte de urgência', () => {
    expect(p('reunião com fornecedor amanhã às 8 urgência 3').title).toBe('Reunião com fornecedor');
  });

  it('datas relativas', () => {
    expect(p('dentista hoje').date).toBe('2026-11-30');
    expect(p('dentista amanhã').date).toBe('2026-12-01');
    expect(p('dentista depois de amanhã').date).toBe('2026-12-02');
    expect(p('dentista em 3 dias').date).toBe('2026-12-03');
    expect(p('dentista daqui a duas semanas').date).toBe('2026-12-14');
    expect(p('dentista semana que vem').date).toBe('2026-12-07');
    expect(p('dentista mês que vem').date).toBe('2026-12-30');
  });

  it('dias da semana', () => {
    expect(p('dentista sexta').date).toBe('2026-12-04');
    expect(p('dentista na sexta-feira').date).toBe('2026-12-04');
    expect(p('dentista segunda').date).toBe('2026-12-07'); // hoje é segunda: próxima
    expect(p('dentista nesta segunda').date).toBe('2026-11-30');
    expect(p('dentista terça que vem').date).toBe('2026-12-01');
    expect(p('dentista no sábado').date).toBe('2026-12-05');
    expect(p('churrasco no fim de semana').date).toBe('2026-12-05');
  });

  it('datas numéricas e por extenso', () => {
    expect(p('prova dia 15').date).toBe('2026-12-15');
    expect(p('prova dia 30').date).toBe('2026-11-30');
    expect(p('prova dia 10').date).toBe('2026-12-10');
    expect(p('prova 15/12').date).toBe('2026-12-15');
    expect(p('prova 05/01/2027').date).toBe('2027-01-05');
    expect(p('prova 20 de dezembro').date).toBe('2026-12-20');
    expect(p('prova dia 3 de março').date).toBe('2027-03-03');
    expect(p('prova 1 de dezembro de 2027').date).toBe('2027-12-01');
  });

  it('horários', () => {
    expect(p('reunião amanhã às 14h').startTime).toBe('14:00');
    expect(p('reunião amanhã às 14h30').startTime).toBe('14:30');
    expect(p('reunião amanhã 14:45').startTime).toBe('14:45');
    expect(p('reunião amanhã às 9 da noite').startTime).toBe('21:00');
    expect(p('reunião amanhã às 9 da manhã').startTime).toBe('09:00');
    expect(p('reunião amanhã às 2 da tarde').startTime).toBe('14:00');
    expect(p('reunião amanhã 2 da tarde').startTime).toBe('14:00');
    expect(p('reunião amanhã às 3').startTime).toBe('15:00');
    expect(p('reunião amanhã às 10').startTime).toBe('10:00');
    expect(p('reunião amanhã ao meio-dia').startTime).toBe('12:00');
    expect(p('reunião amanhã meio dia e meia').startTime).toBe('12:30');
    expect(p('reunião amanhã à meia-noite').startTime).toBe('00:00');
    expect(p('reunião amanhã às 18 horas').startTime).toBe('18:00');
  });

  it('intervalo de horário', () => {
    const r = p('workshop amanhã das 14h às 16h');
    expect(r).toMatchObject({ startTime: '14:00', endTime: '16:00', title: 'Workshop' });
  });

  it('só horário: hoje se ainda não passou, senão amanhã', () => {
    expect(p('tomar remédio às 15h').date).toBe('2026-11-30');
    expect(p('tomar remédio às 8h').date).toBe('2026-12-01');
    expect(p('tomar remédio às 8 da noite').date).toBe('2026-11-30');
  });

  it('tempo relativo', () => {
    const r = p('tirar o bolo do forno daqui a 30 minutos');
    expect(r).toMatchObject({ date: '2026-11-30', startTime: '10:30', title: 'Tirar o bolo do forno' });
    expect(p('ligar para a mãe em 2 horas').startTime).toBe('12:00');
    expect(p('ligar para a mãe daqui meia hora').startTime).toBe('10:30');
    expect(p('desligar o forno em uma hora e meia').startTime).toBe('11:30');
  });

  it('períodos do dia', () => {
    expect(p('academia amanhã de manhã')).toMatchObject({ date: '2026-12-01', startTime: '09:00' });
    expect(p('jantar hoje à noite')).toMatchObject({ date: '2026-11-30', startTime: '20:00' });
    expect(p('estudar amanhã à tarde')).toMatchObject({ date: '2026-12-01', startTime: '15:00' });
  });

  it('recorrência', () => {
    expect(p('tomar vitamina todo dia às 8h').recurrence).toMatchObject({ freq: 'daily', interval: 1 });
    expect(p('tomar vitamina todos os dias').recurrence).toMatchObject({ freq: 'daily' });
    expect(p('reunião toda segunda às 9h')).toMatchObject({ date: '2026-12-07', startTime: '09:00', recurrence: { freq: 'weekly', byWeekday: [1] } });
    expect(p('academia toda segunda, quarta e sexta às 18h').recurrence).toMatchObject({ freq: 'weekly', byWeekday: [1, 3, 5] });
    expect(p('academia toda segunda quarta e sexta às 18h')).toMatchObject({ title: 'Academia', recurrence: { byWeekday: [1, 3, 5] } });
    expect(p('relatório de segunda a sexta às 17h').recurrence).toMatchObject({ freq: 'weekly', byWeekday: [1, 2, 3, 4, 5] });
    expect(p('limpar a casa toda semana').recurrence).toMatchObject({ freq: 'weekly' });
    expect(p('pagar aluguel todo dia 5')).toMatchObject({ date: '2026-12-05', recurrence: { freq: 'monthly' }, title: 'Pagar aluguel' });
    expect(p('revisão do carro todo ano').recurrence).toMatchObject({ freq: 'yearly' });
    expect(p('regar plantas a cada 3 dias').recurrence).toMatchObject({ freq: 'daily', interval: 3 });
    expect(p('fatura todo mês').recurrence).toMatchObject({ freq: 'monthly' });
  });

  it('avisos antecipados', () => {
    expect(p('reunião amanhã às 10h me avise 1 hora antes').reminders).toEqual([0, 60]);
    expect(p('reunião amanhã às 10h avisar 15 minutos antes e 1 dia antes').reminders).toEqual([0, 15, 1440]);
    expect(p('reunião amanhã às 10h meia hora antes').reminders).toEqual([0, 30]);
    expect(p('reunião amanhã às 10h').reminders).toEqual([0]);
  });

  it('avisos padrão crescem com a urgência', () => {
    expect(p('reunião amanhã às 10h urgência 2').reminders).toEqual([0, 15]);
    expect(p('reunião amanhã às 10h urgência 3').reminders).toEqual([0, 15, 60]);
    expect(p('entregar documento urgente amanhã').reminders).toEqual([0, 1440]);
  });

  it('lista (categoria)', () => {
    expect(p('reunião amanhã na lista trabalho')).toMatchObject({ categoryId: 'c-trab', title: 'Reunião' });
    expect(p('consulta de saúde sexta')).toMatchObject({ categoryId: 'c-saude' });
    expect(p('comprar pão').categoryId).toBeNull();
  });

  it('comandos de voz comuns são removidos do título', () => {
    expect(p('Lembrar de comprar leite').title).toBe('Comprar leite');
    expect(p('Anota aí: pagar a conta de luz').title).toBe('Pagar a conta de luz');
    expect(p('Preciso ir ao mercado amanhã').title).toBe('Ir ao mercado');
    expect(p('Criar lembrete para ligar pro João às 16h').title).toBe('Ligar pro João');
    expect(p('Não esquecer de levar o documento').title).toBe('Levar o documento');
    expect(p('Tenho que entregar o relatório sexta').title).toBe('Entregar o relatório');
  });

  it('frase longa e natural', () => {
    const r = p('Anota aí que eu preciso pagar o cartão de crédito dia 10 às 9 da manhã, é urgente, na lista financeiro');
    expect(r).toMatchObject({ title: 'Pagar o cartão de crédito', date: '2026-12-10', startTime: '09:00', level: 3, categoryId: 'c-fin' });
  });

  it('não confunde o número de um horário com o dia', () => {
    const r = p('reunião às 14h');
    expect(r.date).toBe('2026-11-30');
    expect(r.startTime).toBe('14:00');
  });

  it('texto vazio ou só espaços mantém o texto original como título', () => {
    expect(p('amanhã').title).toBe('Amanhã');
  });
});
