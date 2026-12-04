import type { Turno } from "@prisma/client"

/**
 * Uma regra só de turno pelo horário de início (Brasília), usada na escala
 * (viagem, import da planilha, formulários) e no ciclo circadiano:
 * Dia de 04:00 a 15:59, Noite de 16:00 a 03:59 — quem sai de madrugada
 * ainda é do turno da noite. Sem dependências, roda também no navegador.
 */
export const HORA_INICIO_TURNO_DIA = 4
const HORA_CORTE_TURNO_NOITE = 16

const OFFSET_BRASILIA_MS = 3 * 60 * 60 * 1000

export function turnoPorHora(hora: number): Turno {
  return hora >= HORA_INICIO_TURNO_DIA && hora < HORA_CORTE_TURNO_NOITE ? "MANHA" : "NOITE"
}

/**
 * Turno de uma jornada pro ciclo circadiano. Vale pra cada jornada, não pro
 * motorista — quem é cadastrado no dia e faz uma viagem à noite é cobrado
 * pelo limite da noite, e vice-versa.
 */
export function turnoDaJornada(inicio: Date): Turno {
  return turnoPorHora(new Date(inicio.getTime() - OFFSET_BRASILIA_MS).getUTCHours())
}

const HORA_MS = 60 * 60 * 1000

/**
 * Até quantas horas uma viagem é UMA jornada só — e conta só no dia em que
 * começou, chegue a hora que chegar no dia seguinte (ver
 * instanteDoUltimoDiaDeJornada). Caso real: o noturno no 6º dia sai às 20:00 e
 * chega às 08:00 do 7º; a jornada é do 6º dia, e as 35h de folga contam da
 * chegada (regra de descanso, à parte).
 */
const HORAS_MAXIMAS_UMA_JORNADA = 24

/**
 * Instante que cai no último DIA DE JORNADA da viagem (pra projetar o código
 * de jornada daquele dia). A jornada é do dia em que começou:
 * - viagem de até HORAS_MAXIMAS_UMA_JORNADA é uma jornada só: o último dia é o
 *   do início, mesmo chegando de manhã no dia seguinte (que pode ser folga);
 * - viagem mais longa conta pelo calendário até a chegada, e chegar de
 *   madrugada (antes das 04:00, mesma virada do turno) ainda é o dia anterior.
 */
export function instanteDoUltimoDiaDeJornada(inicio: Date, fim: Date): Date {
  if (fim.getTime() - inicio.getTime() <= HORAS_MAXIMAS_UMA_JORNADA * HORA_MS) return inicio
  const local = (data: Date) => new Date(data.getTime() - OFFSET_BRASILIA_MS)
  const fimLocal = local(fim)
  const inicioLocal = local(inicio)
  const outroDia = fimLocal.toISOString().slice(0, 10) !== inicioLocal.toISOString().slice(0, 10)
  if (outroDia && fimLocal.getUTCHours() < HORA_INICIO_TURNO_DIA) {
    // Qualquer instante antes das 04:00 menos 4h cai no dia anterior.
    return new Date(fim.getTime() - HORA_INICIO_TURNO_DIA * HORA_MS)
  }
  return fim
}

/** Turno de um instante (Date, ISO ou "YYYY-MM-DDTHH:MM" do datetime-local, que já é horário de Brasília). */
export function turnoPorHorario(inicio: Date | string): Turno | null {
  if (typeof inicio === "string") {
    const local = inicio.match(/^\d{4}-\d{2}-\d{2}T(\d{2}):\d{2}/)
    if (local && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(inicio)) return turnoPorHora(Number(local[1]))
  }
  const data = new Date(inicio)
  if (Number.isNaN(data.getTime())) return null
  return turnoPorHora(new Date(data.getTime() - OFFSET_BRASILIA_MS).getUTCHours())
}
