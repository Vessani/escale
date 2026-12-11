import type { StatusViagem, Turno } from "@prisma/client"
import { STATUS_A_INICIAR, STATUS_EM_ANDAMENTO } from "@/lib/services/viagem-status.service"

/**
 * No Dashboard (painel de acompanhamento) só se muda o status do ciclo da
 * viagem em andamento — criar/alocar/editar fica na Gestão de Viagens.
 * Criada/Alocada saem sozinhas da alocação, não por escolha aqui.
 */
export const STATUS_ALTERAVEIS_NO_DASHBOARD = [
  "INICIADA",
  "RETORNANDO",
  "POSTERGADA",
  "FINALIZADA",
  "CANCELADA",
] as const satisfies readonly StatusViagem[]

/** O que ainda está acontecendo (vai sair, saiu, voltando, adiada) — é o que aparece na lista do painel. */
export const STATUS_ATIVOS_DASHBOARD = [
  "CRIADA",
  "ALOCADA",
  "INICIADA",
  "RETORNANDO",
  "POSTERGADA",
] as const satisfies readonly StatusViagem[]

/** Encerradas do dia: só contador, não ocupam a lista. */
export const STATUS_ENCERRADOS_DASHBOARD = ["FINALIZADA", "CANCELADA"] as const satisfies readonly StatusViagem[]

export function viagemEncerrada(status: StatusViagem): boolean {
  return (STATUS_ENCERRADOS_DASHBOARD as readonly StatusViagem[]).includes(status)
}

export type StatusAtivoDashboard = (typeof STATUS_ATIVOS_DASHBOARD)[number]

/**
 * Filtro de status da lista do Dashboard, vindo da URL (`?status=INICIADA,RETORNANDO`).
 * Ignora o que não é status ativo (encerradas não estão na lista) e repetidos;
 * vazio = sem filtro, todas as ativas. Na ordem de STATUS_ATIVOS_DASHBOARD.
 */
export function lerFiltroStatusDashboard(parametro: string | string[] | undefined): StatusAtivoDashboard[] {
  const pedidos = new Set(
    (Array.isArray(parametro) ? parametro.join(",") : (parametro ?? "")).split(",").map((valor) => valor.trim().toUpperCase()),
  )
  return STATUS_ATIVOS_DASHBOARD.filter((status) => pedidos.has(status))
}

/** Liga/desliga um status no filtro; o resultado já sai na ordem padrão. */
export function alternarStatusNoFiltro(filtro: StatusAtivoDashboard[], status: StatusAtivoDashboard): StatusAtivoDashboard[] {
  const marcados = new Set(filtro)
  if (marcados.has(status)) marcados.delete(status)
  else marcados.add(status)
  return STATUS_ATIVOS_DASHBOARD.filter((s) => marcados.has(s))
}

/** URL do Dashboard com o filtro de status, mantendo o dia escolhido (`data`). */
export function hrefDoFiltro(filtro: StatusAtivoDashboard[], data?: string) {
  const parametros = new URLSearchParams()
  if (data) parametros.set("data", data)
  if (filtro.length) parametros.set("status", filtro.join(","))
  const busca = parametros.toString()
  return busca ? `/?${busca.replace(/%2C/g, ",")}` : "/"
}

/** As viagens da lista que passam no filtro (vazio = todas). */
export function filtrarPorStatusDashboard<T extends { status: StatusViagem }>(viagens: T[], filtro: StatusAtivoDashboard[]): T[] {
  if (filtro.length === 0) return viagens
  const marcados = new Set<StatusViagem>(filtro)
  return viagens.filter((viagem) => marcados.has(viagem.status))
}

/** Viagem que não saiu fica no painel por até tantos dias depois do início previsto (depois disso é lixo antigo, não pendência). */
export const DIAS_NAO_SAIU_NO_DASHBOARD = 30

/**
 * Viagem ativa que vem de um dia anterior ao mostrado — o painel marca pra
 * não passar batido:
 * - EM_ANDAMENTO: saiu num dia anterior e não encerrou ("desde 01/10");
 *   `atrasada` quando o fim previsto também já passou.
 * - NAO_SAIU: era pra sair num dia anterior e continua Criada/Alocada/Postergada.
 */
export function pendenciaDeOutroDia(
  viagem: { status: StatusViagem; inicioPrevisto: Date | string; fimPrevisto: Date | string; horarioRealSaida?: Date | string | null },
  inicioDia: Date,
): { tipo: "EM_ANDAMENTO"; desde: Date; atrasada: boolean } | { tipo: "NAO_SAIU"; desde: Date } | null {
  const inicio = new Date(viagem.inicioPrevisto)
  if (STATUS_EM_ANDAMENTO.includes(viagem.status)) {
    const desde = new Date(viagem.horarioRealSaida ?? inicio)
    if (desde.getTime() >= inicioDia.getTime()) return null
    return { tipo: "EM_ANDAMENTO", desde, atrasada: new Date(viagem.fimPrevisto).getTime() < inicioDia.getTime() }
  }
  if (STATUS_A_INICIAR.includes(viagem.status) && inicio.getTime() < inicioDia.getTime()) return { tipo: "NAO_SAIU", desde: inicio }
  return null
}

/**
 * Organiza as viagens do dia pro painel: contagem por status (dia inteiro,
 * encerradas inclusive) e a lista só com as ativas, em ordem de início.
 */
export function organizarViagensDoDashboard<T extends { status: StatusViagem; inicioPrevisto: Date | string }>(viagens: T[]) {
  const contagem = {} as Record<StatusViagem, number>
  for (const viagem of viagens) {
    contagem[viagem.status] = (contagem[viagem.status] ?? 0) + 1
  }

  const ativas = viagens
    .filter((viagem) => !viagemEncerrada(viagem.status))
    .sort((a, b) => new Date(a.inicioPrevisto).getTime() - new Date(b.inicioPrevisto).getTime())

  return { ativas, contagem }
}

type ResumoTurno = { viagens: number; entregas: number }

/**
 * Programação do dia por turno: viagens que começam no dia (as canceladas
 * não contam; Retornando de dias anteriores também não — é de outro dia) e
 * quantas entregas cada turno tem. Turno = o da viagem (Dia 04:00–15:59,
 * Noite 16:00–03:59, ver lib/services/turno.ts).
 */
export function resumoPorTurno<T extends { status: StatusViagem; turno: Turno; inicioPrevisto: Date | string; entregas: unknown[] }>(
  viagens: T[],
  inicioDia: Date,
  fimDia: Date,
) {
  const resumo: Record<Turno, ResumoTurno> = { MANHA: { viagens: 0, entregas: 0 }, NOITE: { viagens: 0, entregas: 0 } }
  for (const viagem of viagens) {
    const inicio = new Date(viagem.inicioPrevisto).getTime()
    if (viagem.status === "CANCELADA" || inicio < inicioDia.getTime() || inicio > fimDia.getTime()) continue
    resumo[viagem.turno].viagens += 1
    resumo[viagem.turno].entregas += viagem.entregas.length
  }
  return {
    dia: resumo.MANHA,
    noite: resumo.NOITE,
    total: { viagens: resumo.MANHA.viagens + resumo.NOITE.viagens, entregas: resumo.MANHA.entregas + resumo.NOITE.entregas },
  }
}
