import { MAX_DIAS_SEM_FOLGA } from "./dias-sem-folga"

/**
 * Códigos de jornada do calendário. De 1 a 6 o código é o próprio dia do ciclo
 * de trabalho; daí em diante é um status. Sem dependências — usado também em
 * telas do navegador.
 */
export const CODIGO_FOLGA = 7
export const CODIGO_FERIAS = 8
export const CODIGO_EXAMES = 9
export const CODIGO_INTERNO = 10
export const CODIGO_MANUTENCAO = 11
/**
 * Interjornada: estava escalado e a viagem caiu no dia. Não pode virar Folga
 * (escalado não folga), então descansa a interjornada. Conta como dia de
 * trabalho no ciclo, igual ao Interno (ver contaComoTrabalhoNoCiclo), mas
 * não pega viagem no dia (fica fora da regra, como Férias/Exames).
 */
export const CODIGO_INTERJORNADA = 12

const CODIGO_JORNADA_MIN = 1

/** Rótulo de quem não está trabalhando no ciclo. */
export const ROTULO_CODIGO_PARADO: Record<number, string> = {
  [CODIGO_FOLGA]: "Folga",
  [CODIGO_FERIAS]: "Férias",
  [CODIGO_EXAMES]: "Exames",
  [CODIGO_INTERNO]: "Interno",
  [CODIGO_MANUTENCAO]: "Manutenção",
  [CODIGO_INTERJORNADA]: "Interjornada",
}

/** Maior código válido do calendário — o último status da tabela acima. */
export const CODIGO_JORNADA_MAX = Math.max(...Object.keys(ROTULO_CODIGO_PARADO).map(Number))

export function ehDiaDeTrabalho(codigo: number) {
  return codigo >= CODIGO_JORNADA_MIN && codigo <= MAX_DIAS_SEM_FOLGA
}

export function ehCodigoJornadaValido(codigo: number) {
  return Number.isInteger(codigo) && codigo >= CODIGO_JORNADA_MIN && codigo <= CODIGO_JORNADA_MAX
}

/**
 * Status que o calendário mostra com nome, mas que no ciclo de 6 dias vale
 * como dia trabalhado: não zera o ciclo (não é folga) e ocupa uma posição
 * dele — 4º → Interno/Interjornada (vale 5º) → 6º → Folga.
 */
export function contaComoTrabalhoNoCiclo(codigo: number) {
  return codigo === CODIGO_INTERNO || codigo === CODIGO_INTERJORNADA
}
