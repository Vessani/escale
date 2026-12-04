import { TipoProduto } from "@prisma/client"
import { colunaDateParaLocal, fimDoDia, formatarDiaMes, inicioDoDia } from "@/lib/utils/date-format"
import { ROTULO_CODIGO_PARADO } from "../codigo-jornada"
import { situacaoDoDia } from "../jornada.service"
import type { ContextoCompatibilidade, IntegracaoBase, MotoristaParaAlocacao } from "./tipos"
import { podeSerPrincipal } from "../tipo-motorista"
import { MAX_DIAS_SEM_FOLGA } from "../dias-sem-folga"
import { instanteDoUltimoDiaDeJornada } from "../turno"

/** Máximo de dias consecutivos de trabalho antes da folga obrigatória — mesmo limite usado pra capar o "Dias Sem Folga" importado do relatório (ver jornada-relatorio.service.ts). */
export const MAX_DIAS_CONSECUTIVOS = MAX_DIAS_SEM_FOLGA

function normalizarCliente(cliente: string) {
  return cliente.trim().toUpperCase()
}

/**
 * Número de dias de viagem (contagem INCLUSIVA — mesma escala de
 * `calcularDiasEntre`: uma viagem que começa e termina no mesmo dia é 1) que
 * o motorista ainda pode assumir a partir do código informado, sem invadir a
 * folga. No 6º dia o motorista ainda trabalha, então cabe uma viagem de 1 dia
 * que termina nesse mesmo 6º dia → retorna 1. No 5º dia cabem 2 dias (5º + 6º),
 * e assim por diante; qualquer viagem que estenda além do 6º dia é barrada por
 * `motoristaEhCompativel`. Códigos fora de 1-6 (Folga, Férias, Exames,
 * Interno) retornam 0: o motorista só volta a ficar disponível no dia
 * seguinte, quando a rotação o traz de volta ao início do ciclo (ver
 * `jornada.service.ts`).
 */
export function calcularDiasDisponiveis(codigo: number) {
  if (codigo < 1 || codigo > MAX_DIAS_CONSECUTIVOS) {
    return 0
  }

  return MAX_DIAS_CONSECUTIVOS - codigo + 1
}

/** Separador dos SAP Codes em Viagem.integracaoExigida quando a viagem tem mais de um cliente que exige integração. */
const SEPARADOR_INTEGRACOES = ", "

/**
 * `numerosSapQueExigemIntegracao` é o conjunto de numeroSap dos clientes com
 * exigeIntegracao: true — ver buscarNumerosSapQueExigemIntegracao
 * (lib/queries/clientes.ts), que substituiu a antiga lista fixa no código.
 * O casamento com a entrega é pelo SAP Code (Entrega.sapcode), não pelo nome
 * do cliente: o nome é digitado de forma inconsistente, o SAP Code é a chave
 * estável que também identifica o cliente no cadastro (Cliente.numeroSap).
 *
 * Devolve TODOS os SAP Codes da viagem que exigem integração, sem repetir, na
 * ordem das entregas e separados por vírgula — é o valor gravado em
 * Viagem.integracaoExigida (ver integracoesDaViagem). Antes devolvia só o
 * primeiro: numa viagem com dois clientes que exigem integração, o motorista
 * integrado só no primeiro passava direto pelo segundo.
 */
export function calcularIntegracaoExigida(entregas: Array<{ sapcode: string | null }>, numerosSapQueExigemIntegracao: Set<string>) {
  const exigidas = new Set<string>()
  for (const entrega of entregas) {
    const sapCode = (entrega.sapcode ?? "").trim()
    if (sapCode && numerosSapQueExigemIntegracao.has(sapCode)) exigidas.add(sapCode)
  }

  return exigidas.size > 0 ? [...exigidas].join(SEPARADOR_INTEGRACOES) : null
}

/** SAP Codes gravados em Viagem.integracaoExigida (um ou vários — ver calcularIntegracaoExigida). */
export function integracoesDaViagem(integracaoExigida: string | null | undefined): string[] {
  if (!integracaoExigida) return []
  return [
    ...new Set(
      integracaoExigida
        .split(",")
        .map((codigo) => codigo.trim())
        .filter(Boolean),
    ),
  ]
}

/**
 * Clientes (SAP Code) exigidos pela viagem em que o motorista NÃO tem
 * integração válida: ATIVO e com validade até o último dia de jornada da
 * viagem (`ultimoDiaDeJornada`, ver instanteDoUltimoDiaDeJornada) — a
 * integração que vence no meio da viagem não cobre a entrega. Integração
 * PENDENTE/INATIVO não vale, nem a ATIVO vencida. [] = pode ir.
 */
export function integracoesFaltando(
  integracoes: readonly IntegracaoBase[],
  integracaoExigida: string | null | undefined,
  ultimoDiaDeJornada: Date,
): string[] {
  return integracoesDaViagem(integracaoExigida).filter(
    (cliente) =>
      !integracoes.some((integracao) => {
        const fimValidadeBrasilia = fimDoDia(colunaDateParaLocal(new Date(integracao.dataValidade)))
        return (
          normalizarCliente(integracao.cliente) === normalizarCliente(cliente) &&
          integracao.status === "ATIVO" &&
          fimValidadeBrasilia >= ultimoDiaDeJornada
        )
      }),
  )
}

/** Último dia de jornada da viagem do contexto: o fim real quando há, senão o início (viagem de uma jornada). */
function ultimoDiaDeJornadaDoContexto(contexto: ContextoCompatibilidade): Date {
  return contexto.fimViagem ? instanteDoUltimoDiaDeJornada(contexto.dataInicioViagem, contexto.fimViagem) : contexto.dataInicioViagem
}

/**
 * Código de jornada do motorista projetado para a data real de início da
 * viagem (não o cache de "hoje"). Exportada porque priorizacao.ts também
 * precisa dela pra desempatar por dias disponíveis (ver filtrarMotoristasCompativeis).
 */
export function codigoJornadaNaViagem(motorista: MotoristaParaAlocacao, contexto: ContextoCompatibilidade) {
  return situacaoDoDia(motorista, contexto.dataInicioViagem, contexto.hoje).codigo
}

/**
 * Bloqueio rígido de produto — mesmo nível de turno acima, não é aviso
 * (comparar com avisoInterjornada/avisoFrotaIndisponivel, que só sinalizam).
 * null/undefined = viagem sem produto definido, sem restrição. Extraída de
 * motoristaEhCompativel pra ser reaplicada no momento de *gravar* a
 * alocação (criar/editar viagem, alocação rápida do dashboard), não só na
 * sugestão — sem isso, dava pra contornar o bloqueio editando a viagem ou
 * alocando manualmente um motorista que a tela de sugestão nunca ofereceria.
 */
export function motoristaAutorizadoParaProduto(produtosAutorizados: TipoProduto[], produtoExigido?: TipoProduto | null): boolean {
  return !produtoExigido || produtosAutorizados.includes(produtoExigido)
}

const UM_DIA_MS = 24 * 60 * 60 * 1000

/**
 * Quantos dias de jornada a viagem ocupa: do dia em que começa até o último
 * dia de jornada (chegada antes das 04:00 conta no dia anterior — ver
 * instanteDoUltimoDiaDeJornada). Com o fim real, conta pelo calendário, não
 * pela duração em horas: 04/10 02:00 → 07/10 03:00 são 73h, mas 3 dias de
 * jornada (04, 05 e 06). Sem o fim, usa diasViagem gravado na viagem.
 */
function contarDiasDeJornada(contexto: ContextoCompatibilidade): number {
  if (!contexto.fimViagem) return contexto.diasViagem
  const ultimoDia = instanteDoUltimoDiaDeJornada(contexto.dataInicioViagem, contexto.fimViagem)
  return Math.max(1, Math.round((inicioDoDia(ultimoDia).getTime() - inicioDoDia(contexto.dataInicioViagem).getTime()) / UM_DIA_MS) + 1)
}

/** Por que a viagem não cabe no ciclo de trabalho do motorista (null = cabe). */
function motivoForaDoCiclo(motorista: MotoristaParaAlocacao, contexto: ContextoCompatibilidade): string | null {
  const codigoNaViagem = codigoJornadaNaViagem(motorista, contexto)
  const parado = ROTULO_CODIGO_PARADO[codigoNaViagem]
  if (parado) return `${parado} em ${formatarDiaMes(contexto.dataInicioViagem)}`

  // Garante que a viagem inteira cabe dentro do ciclo de trabalho: mesmo com
  // diasViagem consistente, o caminho de gravação manual (alocação de
  // emergência) reaplica esta função com um contexto montado à mão, onde
  // diasViagem pode não bater com o intervalo real. Usa o fim real da viagem
  // (ou o fim estimado desde a data de início) para projetar o código de
  // jornada no último dia calendário coberto — o motorista pode iniciar no 6º
  // dia, mas nunca terminar no 7º (folga obrigatória).
  // A chegada de madrugada (antes das 04:00) ainda é da jornada do dia
  // anterior — ver instanteDoUltimoDiaDeJornada.
  const fimViagem = contexto.fimViagem
    ? instanteDoUltimoDiaDeJornada(contexto.dataInicioViagem, contexto.fimViagem)
    : new Date(contexto.dataInicioViagem.getTime() + Math.max(contexto.diasViagem - 1, 0) * 24 * 60 * 60 * 1000)
  const codigoNoUltimoDia = situacaoDoDia(motorista, fimViagem, contexto.hoje).codigo
  const folgaNoFim =
    codigoNoUltimoDia > MAX_DIAS_CONSECUTIVOS
      ? `${ROTULO_CODIGO_PARADO[codigoNoUltimoDia] ?? "Folga"} em ${formatarDiaMes(fimViagem)} (fim da viagem)`
      : null
  const diasDeJornada = contarDiasDeJornada(contexto)
  const naoCabem =
    calcularDiasDisponiveis(codigoNaViagem) < diasDeJornada ? `${codigoNaViagem}º dia: não cabem ${diasDeJornada} dias de viagem` : null
  // Com o fim real, "Folga em 07/10 (fim da viagem)" explica melhor; sem ele, a contagem de dias.
  return contexto.fimViagem ? (folgaNoFim ?? naoCabem) : (naoCabem ?? folgaNoFim)
}

/**
 * Por que o motorista NÃO cabe na regra pra esta viagem (null = cabe) — o
 * mesmo texto aparece no seletor ao lado do nome "fora da regra", pra quem
 * escala não ter que adivinhar. Fonte única: motoristaEhCompativel é
 * `motivoForaDaRegra(...) === null`.
 */
export function motivoForaDaRegra(motorista: MotoristaParaAlocacao, contexto: ContextoCompatibilidade): string | null {
  // Em treinamento/enchedor nunca vão como principal (ver tipo-motorista.ts).
  // Instrutor e interno PODEM — só não entram na sugestão automática, filtro
  // aplicado em filtrarMotoristasCompativeis, não aqui: esta função também
  // responde "cabe na regra?" pra escolha manual (Dashboard, edição).
  if (!podeSerPrincipal(motorista.tipo)) return "Não vai como principal"

  if (motorista.turno !== contexto.turnoViagem) return `Turno ${motorista.turno === "NOITE" ? "Noite" : "Dia"}`

  // Dia antes de tudo que se sabe do motorista: não bloqueia por palpite.
  const motivoDoCiclo = situacaoDoDia(motorista, contexto.dataInicioViagem, contexto.hoje).conhecido
    ? motivoForaDoCiclo(motorista, contexto)
    : null
  if (motivoDoCiclo) return motivoDoCiclo

  if (!motoristaAutorizadoParaProduto(motorista.produtosAutorizados, contexto.produtoExigido)) {
    return "Produto não autorizado"
  }

  const semIntegracao = integracoesFaltando(motorista.integracao, contexto.integracaoExigida, ultimoDiaDeJornadaDoContexto(contexto))
  if (semIntegracao.length > 0) {
    return `Sem integração válida (${semIntegracao.join(SEPARADOR_INTEGRACOES)})`
  }

  return null
}

export function motoristaEhCompativel(motorista: MotoristaParaAlocacao, contexto: ContextoCompatibilidade) {
  return motivoForaDaRegra(motorista, contexto) === null
}
