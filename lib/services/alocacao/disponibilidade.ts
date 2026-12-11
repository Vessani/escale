import { formatarDiaMesHora, inicioDoDia } from "@/lib/utils/date-format"
import { codigoTrabalhandoNoDia, encontrarJornadaAnterior, posicaoNoCiclo, situacaoDoDia } from "../jornada.service"
import { ehDiaDeTrabalho } from "../codigo-jornada"
import { instanteDoUltimoDiaDeJornada } from "../turno"
import { MAX_DIAS_CONSECUTIVOS } from "./compatibilidade"
import {
  calcularHorarioIdealChegada,
  calcularInicioViagemPelaApresentacao,
  MINIMO_HORAS_ENTRE_FOLGAS,
  MINIMO_HORAS_ENTRE_JORNADAS,
} from "../descanso-minimo"
import type { MotoristaComAgenda, MotoristaParaAlocacao, ViagemParaDisponibilidade } from "./tipos"

// Reexportadas: o resto da alocação e os relatórios importam daqui.
export { MINIMO_HORAS_ENTRE_FOLGAS, MINIMO_HORAS_ENTRE_JORNADAS }

/** Até quando o descanso precisa ter terminado: a apresentação (1h antes, o ideal) ou o horário da viagem (o limite). */
type DescansoAte = "apresentacao" | "viagem"

export function periodoConflita(inicioA: Date, fimA: Date, inicioB: Date, fimB: Date) {
  return inicioA < fimB && fimA > inicioB
}

/**
 * CANCELADA nunca conta (a viagem não aconteceu, não há descanso a cumprir
 * por causa dela). FINALIZADA conta como qualquer viagem ativa — uma viagem
 * já concluída ainda define quando o motorista pode iniciar a próxima, a
 * partir do fim efetivo (ver fimEfetivoViagem), não do fim previsto (ver
 * MINIMO_HORAS_ENTRE_JORNADAS/MINIMO_HORAS_ENTRE_FOLGAS); a consulta que
 * carrega `motorista.viagens` (lib/queries/motoristas.ts) já limita
 * viagens FINALIZADA às recentes, então esta função não precisa repetir esse
 * corte por tempo.
 */
export function viagemBloqueiaAgenda(viagem: ViagemParaDisponibilidade) {
  if (viagem.deletadoEm) {
    return false
  }

  return viagem.status !== "CANCELADA"
}

/**
 * O Relatório de Jornada (rastreador) prevalece sobre o Escale nos dias que
 * ele cobre: se a viagem caiu inteira em dias já cobertos pelo relatório e
 * ele não mostra o motorista trabalhando em NENHUM desses dias, a viagem não
 * aconteceu (ou foi com outro motorista) e não conta como trabalho — nem pro
 * descanso de 11h/35h, nem como agenda ocupada. Caso real: viagem esquecida
 * como "Alocada" num dia de folga gerava aviso de interjornada no primeiro
 * dia de trabalho seguinte.
 *
 * Só vale com evidência: a filial precisa ter relatório importado cobrindo o
 * último dia da viagem, e o motorista precisa aparecer no relatório (algum
 * dia com horário real) desde antes da viagem — senão "não aparecer" pode
 * ser só "não é rastreado" ou "relatório de antes dele entrar".
 */
export function viagemDesmentidaPeloRelatorio(
  motorista: Pick<MotoristaParaAlocacao, "registrosJornada" | "relatorioJornadaAte">,
  viagem: ViagemParaDisponibilidade,
): boolean {
  if (!motorista.relatorioJornadaAte) return false

  const primeiroDia = inicioDoDia(new Date(viagem.inicioPrevisto))
  const ultimoDia = inicioDoDia(fimEfetivoViagem(viagem))
  if (ultimoDia > inicioDoDia(motorista.relatorioJornadaAte)) return false

  let apareceAntes = false
  for (const registro of motorista.registrosJornada) {
    if (!registro.fimJornada) continue
    const dia = inicioDoDia(registro.data)
    if (dia >= primeiroDia && dia <= ultimoDia) return false
    if (dia < primeiroDia) apareceAntes = true
  }

  return apareceAntes
}

/**
 * Quando o motorista de fato ficou livre de uma viagem: a hora em que ela foi
 * finalizada (`finalizadoEm`), antes ou depois do fim previsto. Chegar mais
 * cedo libera antes; atrasar empurra o descanso, sem limite — a viagem pode ter
 * vários problemas e o descanso conta do fim real. O mínimo (11h/35h) sempre
 * conta a partir daqui. Nunca antes do início previsto (finalizar por engano
 * antes de a viagem começar não cria um "fim" anterior ao início). Viagem não
 * finalizada, ou finalizada antes da coluna existir, usa o fim previsto.
 */
export function fimEfetivoViagem(viagem: ViagemParaDisponibilidade): Date {
  if (viagem.status !== "FINALIZADA" || !viagem.finalizadoEm) {
    return new Date(viagem.fimPrevisto)
  }

  const finalizadoEm = new Date(viagem.finalizadoEm)
  const inicioPrevisto = new Date(viagem.inicioPrevisto)
  return finalizadoEm < inicioPrevisto ? inicioPrevisto : finalizadoEm
}

/**
 * Duas viagens conflitam por descanso se elas se sobrepõem no tempo, ou se o
 * intervalo entre o fim de uma e o início da outra é menor que o mínimo de
 * descanso exigido (`minimoHoras`, 11h de interjornada por padrão — mesmo
 * valor de MINIMO_HORAS_ENTRE_JORNADAS/calcularAvisoInterjornada; passe
 * MINIMO_HORAS_ENTRE_FOLGAS quando a viagem anterior encerra o 6º dia
 * consecutivo do motorista, ver descansoMinimoNecessarioApos). Comparação por
 * hora exata, não por dia calendário: antes disso, uma viagem terminando
 * 23h59 "liberava" o motorista a partir de 00h01 do dia seguinte — pouco mais
 * de 2 minutos de descanso real, mesmo contando como "1 dia" de folga.
 * Por padrão o descanso vai até a APRESENTAÇÃO da viagem seguinte (1h antes
 * dela, ver calcularHorarioIdealChegada). Com `descansoAte = "viagem"` vai até
 * o horário da viagem: é o limite rígido da agenda (motivoIndisponivel), em
 * que o motorista que descansa até depois da apresentação, mas antes da
 * viagem, ainda pode ser escalado com checklist reduzido (ver
 * calcularAvisoDescanso).
 */
export function periodosConflitamComDescanso(
  inicioA: Date,
  fimA: Date,
  inicioB: Date,
  fimB: Date,
  minimoHoras: number = MINIMO_HORAS_ENTRE_JORNADAS,
  descansoAte: DescansoAte = "apresentacao",
) {
  if (periodoConflita(inicioA, fimA, inicioB, fimB)) {
    return true
  }

  // Sem sobreposição real: como só se toca em um dos dois sentidos, o
  // intervalo entre elas é a diferença entre o fim da que veio antes e o
  // início da que veio depois (a ordem cronológica é confiável aqui, já que
  // periodoConflita já descartou qualquer sobreposição).
  const limite = (inicio: Date) => (descansoAte === "viagem" ? inicio : calcularHorarioIdealChegada(inicio))
  const gapMs = inicioA <= inicioB ? limite(inicioB).getTime() - fimA.getTime() : limite(inicioA).getTime() - fimB.getTime()

  return gapMs < minimoHoras * 60 * 60 * 1000
}

/**
 * Descanso mínimo (11h ou 35h) exigido depois de um trabalho do motorista, a
 * partir do código de jornada do ÚLTIMO DIA DE JORNADA dele (`ultimoDia`):
 * - viagem: instanteDoUltimoDiaDeJornada(início, fim) — viagem de uma jornada só é do dia em que
 *   começou, mesmo chegando no dia seguinte (ver instanteDoUltimoDiaDeJornada);
 * - Relatório de Jornada: o dia da própria linha. A jornada do noturno que
 *   começa no 5º dia e termina às 07:00 do dia seguinte é do 5º dia — deduzir
 *   o dia pela hora do fim cobrava 35h como se fosse o 6º e deixava o motorista
 *   sem a noite do 6º dia.
 * Sem isso, o reset da rotação (código 7 → 1 na virada pro dia seguinte à
 * Folga) somado ao mínimo de 11h deixaria passar uma viagem nova horas depois
 * da meia-noite seguinte à Folga, bem antes das 35h reais desde que o
 * motorista realmente parou de trabalhar.
 *
 * Exportada porque sugestao.ts e descanso.ts também precisam dela.
 */
export function descansoMinimoNecessarioApos(motorista: Pick<MotoristaParaAlocacao, "registrosJornada">, ultimoDia: Date, hoje: Date) {
  // 35h só quando se SABE que o dia em que ele parou era o 6º (ou além) —
  // sem histórico até aquele dia, vale a interjornada de 11h (ver SituacaoDoDia.conhecido).
  const { conhecido } = situacaoDoDia(motorista, ultimoDia, hoje)
  if (!conhecido) return MINIMO_HORAS_ENTRE_JORNADAS

  // Ele TRABALHOU no último dia: se o calendário marca dia parado (Folga,
  // Férias, Exames, Manutenção — códigos 7+, que comparados direto com o 6º
  // dia cobravam 35h de quem vinha descansado), a posição real continua do
  // dia anterior — 1º dia vindo de folga, 6º (teto) vindo do 6º.
  const posicao = posicaoNoCiclo(motorista, ultimoDia, hoje)
  const posicaoTrabalhada = ehDiaDeTrabalho(posicao) ? posicao : codigoTrabalhandoNoDia(motorista, ultimoDia, hoje)
  return posicaoTrabalhada >= MAX_DIAS_CONSECUTIVOS ? MINIMO_HORAS_ENTRE_FOLGAS : MINIMO_HORAS_ENTRE_JORNADAS
}

const HORA_MS = 60 * 60 * 1000

/**
 * Por que o motorista NÃO está livre pra este período (null = livre): outra
 * viagem no meio, ou descanso (11h, ou 35h depois do 6º dia) que ainda não
 * acabou — antes ou depois desta viagem, venha o fim do trabalho de uma viagem
 * ou do Relatório de Jornada: é a mesma regra. Aparece no seletor ao lado do nome
 * (bolinha laranja). Fonte única: motoristaEstaDisponivelNoPeriodo é
 * `motivoIndisponivel(...) === null`.
 *
 * O limite é o HORÁRIO DA VIAGEM, não a apresentação: quem termina o descanso
 * entre a apresentação e a viagem está livre, com checklist reduzido — entra
 * na sugestão como última opção (ver filtrarMotoristasCompativeis) e a viagem
 * ganha o aviso (ver calcularAvisoDescanso).
 */
export function motivoIndisponivel(motorista: MotoristaComAgenda, inicioViagem: Date, fimViagem: Date, hoje: Date): string | null {
  for (const viagem of motorista.viagens) {
    if (!viagemBloqueiaAgenda(viagem) || viagemDesmentidaPeloRelatorio(motorista, viagem)) continue

    const inicioExistente = new Date(viagem.inicioPrevisto)
    const fimExistente = fimEfetivoViagem(viagem)
    const minimoHoras = descansoMinimoNecessarioApos(motorista, instanteDoUltimoDiaDeJornada(inicioExistente, fimExistente), hoje)
    if (!periodosConflitamComDescanso(inicioExistente, fimExistente, inicioViagem, fimViagem, minimoHoras, "viagem")) continue

    if (periodoConflita(inicioExistente, fimExistente, inicioViagem, fimViagem)) {
      return inicioExistente <= inicioViagem
        ? `Em viagem até ${formatarDiaMesHora(fimExistente)}`
        : `Outra viagem às ${formatarDiaMesHora(inicioExistente)}`
    }
    return inicioExistente <= inicioViagem
      ? textoDescansoAte(fimExistente, minimoHoras)
      : `Viagem às ${formatarDiaMesHora(inicioExistente)} sem ${minimoHoras}h de descanso depois desta`
  }

  const jornada = encontrarJornadaAnterior(motorista.registrosJornada, inicioViagem)
  if (jornada) {
    const minimoHoras = descansoMinimoNecessarioApos(motorista, jornada.dia, hoje)
    if (jornada.fim.getTime() + minimoHoras * HORA_MS > inicioViagem.getTime()) {
      return textoDescansoAte(jornada.fim, minimoHoras)
    }
  }

  return null
}

/** O descanso acaba na apresentação; a viagem só pode ser 1h depois (checklist). */
function textoDescansoAte(fimTrabalho: Date, minimoHoras: number) {
  const fimDescanso = new Date(fimTrabalho.getTime() + minimoHoras * HORA_MS)
  const horas = minimoHoras === MINIMO_HORAS_ENTRE_FOLGAS ? ` (${MINIMO_HORAS_ENTRE_FOLGAS}h após o 6º dia)` : ""
  return `Descanso até ${formatarDiaMesHora(fimDescanso)}${horas} (viagem a partir de ${formatarDiaMesHora(calcularInicioViagemPelaApresentacao(fimDescanso))})`
}

export function motoristaEstaDisponivelNoPeriodo(motorista: MotoristaComAgenda, inicioViagem: Date, fimViagem: Date, hoje: Date) {
  return motivoIndisponivel(motorista, inicioViagem, fimViagem, hoje) === null
}

export function filtrarMotoristasDisponiveisNoPeriodo(motoristas: MotoristaComAgenda[], inicioViagem: Date, fimViagem: Date, hoje: Date) {
  return motoristas.filter((motorista) => motoristaEstaDisponivelNoPeriodo(motorista, inicioViagem, fimViagem, hoje))
}

type ViagemEmRevisao = { chave: string; inicioPrevisto: Date | string; fimPrevisto: Date | string }

/**
 * Pra cada viagem de uma lista em revisão (lote importado, tela de
 * alocação), os motoristas escolhidos AGORA em outra viagem da lista com
 * horário em choque — mesma regra do aviso de conflito (sobreposição ou
 * menos de 11h entre elas). "0" (sem motorista) e vazio não ocupam ninguém.
 */
export function motoristasOcupadosEmOutraViagem(
  viagens: ViagemEmRevisao[],
  escolhaPorViagem: Record<string, string>,
): Record<string, Set<string>> {
  const ocupados: Record<string, Set<string>> = {}
  for (const viagem of viagens) {
    ocupados[viagem.chave] = new Set(
      viagens
        .filter((outra) => {
          const escolhido = escolhaPorViagem[outra.chave]
          return (
            outra.chave !== viagem.chave &&
            Boolean(escolhido) &&
            escolhido !== "0" &&
            periodosConflitamComDescanso(
              new Date(viagem.inicioPrevisto),
              new Date(viagem.fimPrevisto),
              new Date(outra.inicioPrevisto),
              new Date(outra.fimPrevisto),
            )
          )
        })
        .map((outra) => escolhaPorViagem[outra.chave]),
    )
  }
  return ocupados
}

/**
 * Lista de compatíveis de uma viagem sem quem está escolhido em outra com
 * horário em choque. Quem está escolhido NESTA viagem fica sempre — senão o
 * seletor perde o valor; o conflito, se houver, aparece no aviso.
 */
export function semOcupadosEmOutraViagem<T extends { id: number }>(
  compativeis: T[],
  ocupados: Set<string> | undefined,
  escolhidoAqui: string | undefined,
): T[] {
  if (!ocupados || ocupados.size === 0) return compativeis
  return compativeis.filter((motorista) => String(motorista.id) === escolhidoAqui || !ocupados.has(String(motorista.id)))
}
