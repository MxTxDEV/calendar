/**
 * Plano de despertar do agendador.
 *
 * O agendador externo (cron-job.org) chama /api/cron/tick a cada minuto. Se toda chamada consultar o banco,
 * o Postgres do Neon nunca chega aos 5 minutos ociosos que ele precisa para desligar, e a cota mensal de
 * compute do plano gratuito acaba. Por isso, depois de cada rodada completa, guardamos na memória da
 * instância quando será o próximo compromisso (lembrete, resumo diário/semanal ou sincronização pendente).
 * Até lá, as chamadas do minuto respondem sem tocar no banco.
 *
 * - Instância nova (sem plano): roda completo e monta o plano.
 * - Qualquer alteração feita pelo app nesta instância apaga o plano, então a próxima chamada roda completo.
 * - Mesmo sem nada marcado, o banco é consultado no máximo a cada MAX_SLEEP_MINUTES (rede de segurança
 *   para alterações que chegaram por outra instância e para a sincronização com o Google).
 */
export const MAX_SLEEP_MINUTES = 30;

let nextCheckAt: number | null = null;

/** Próxima vez em que o banco precisa ser consultado (ms desde a época), ou null se ainda não há plano. */
export function getNextCheckAt() {
  return nextCheckAt;
}

/** Guarda o plano montado pela última rodada completa, limitado a MAX_SLEEP_MINUTES a partir de `now`. */
export function setPlan(now: number, candidate: number | null) {
  const cap = now + MAX_SLEEP_MINUTES * 60_000;
  nextCheckAt = candidate == null ? cap : Math.min(Math.max(candidate, now), cap);
  return nextCheckAt;
}

/** Descarta o plano: a próxima chamada do agendador consulta o banco. */
export function invalidatePlan() {
  nextCheckAt = null;
}

/** true quando a chamada do minuto pode responder sem consultar o banco. */
export function canSkipTick(now: number) {
  return nextCheckAt != null && now < nextCheckAt;
}

/** Junta candidatos, guardando o menor. */
export class NextAt {
  value: number | null = null;
  add(at: number | null | undefined) {
    if (at == null || !Number.isFinite(at)) return;
    if (this.value == null || at < this.value) this.value = at;
  }
}
