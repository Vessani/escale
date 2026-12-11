import type { Prisma } from "@prisma/client"
import { filtroJanelaJornada, completarHistoricoComAncora, inicioJanelaJornada } from "@/lib/queries/jornada-historico"
import { SELECT_VIAGEM_ATIVIDADE, filtroAtividadeNoDia } from "@/lib/queries/motoristas"
import { fimDoDia, inicioDoDia } from "@/lib/utils/date-format"
import { CODIGO_FOLGA, CODIGO_INTERJORNADA, ehDiaDeTrabalho } from "./codigo-jornada"
import { codigoTrabalhandoNoDia, prepararJornadaDoMotorista, situacaoDoDia, viagemEhTrabalhoNoDia } from "./jornada.service"
import { registrarJornadaNoDia } from "./motorista.service"

export function deveRetirarMotoristaDaFolga(codigo: number, possuiViagemAtivaHoje: boolean) {
  return codigo === CODIGO_FOLGA && possuiViagemAtivaHoje
}

/**
 * Tira da Folga os motoristas informados (tipicamente os envolvidos na viagem
 * que acabou de ser criada/editada/excluída) que têm trabalho hoje. Não
 * escaneia a tabela inteira — do contrário, qualquer alteração numa única
 * viagem alterava a jornada de motoristas sem nenhuma relação com essa viagem.
 *
 * NUNCA marca Folga: "sem viagem hoje" não prova folga (pode ser interno, troca
 * de escala, viagem cancelada). Folga vem do Relatório de Jornada ou de quem
 * escala, pelo calendário ou pela sugestão da tela de motoristas sem viagem.
 *
 * `janelasRelevantes` é a janela (ou janelas, se a data mudou numa edição —
 * passe a de antes e a de depois) da viagem que disparou essa chamada. Se
 * nenhuma delas tocar "hoje", a função não faz nada.
 *
 * Sem RegistroAuditoria própria de propósito: é um efeito colateral
 * automático de uma escrita de Viagem, não uma decisão de alguém — a viagem
 * que disparou essa reconciliação já tem sua própria auditoria.
 */
export async function reconciliarFolgaMotoristasNoDiaAtual(
  tx: Prisma.TransactionClient,
  motoristaIds: Array<number | null | undefined>,
  janelasRelevantes: Array<{ inicioPrevisto: Date; fimPrevisto: Date }>,
  dataReferencia = new Date(),
) {
  const idsRelevantes = [...new Set(motoristaIds.filter((id): id is number => id != null))]

  if (idsRelevantes.length === 0) {
    return
  }

  const inicioHoje = inicioDoDia(dataReferencia)
  const fimHoje = fimDoDia(dataReferencia)

  const algumaJanelaTocaHoje = janelasRelevantes.some((janela) => janela.inicioPrevisto <= fimHoje && janela.fimPrevisto >= inicioHoje)
  if (!algumaJanelaTocaHoje) {
    return
  }

  const motoristas = await carregarSituacaoDeHoje(tx, idsRelevantes, dataReferencia)

  for (const { id, jornada, codigoHoje, temAtividadeHoje } of motoristas) {
    if (deveRetirarMotoristaDaFolga(codigoHoje, temAtividadeHoje)) {
      await registrarJornadaNoDia(tx, id, dataReferencia, codigoTrabalhandoNoDia(jornada, dataReferencia, dataReferencia))
    }
  }
}

/**
 * Quem estava escalado hoje e ficou sem viagem não vira Folga: fica em
 * Interjornada. Escalado não folga no dia — se a viagem caiu, ele descansa a
 * interjornada, que conta como dia de trabalho no ciclo e o deixa fora de
 * outra viagem no dia (ver CODIGO_INTERJORNADA). Antes ficava Interno.
 * Chamada ao cancelar, excluir ou editar a viagem, com o estado de
 * ANTES dela. Fora disso de propósito: a troca durante a viagem (quem saiu já
 * trabalhou na estrada, o dia dele não muda) e a finalização (é trabalho no
 * dia). Só vale pro próprio dia: cancelar a viagem de amanhã não muda nada.
 */
export async function marcarInterjornadaQuemSaiuDaEscala(
  tx: Prisma.TransactionClient,
  motoristaIds: Array<number | null | undefined>,
  viagemAntes: Parameters<typeof viagemEhTrabalhoNoDia>[0],
  dataReferencia = new Date(),
) {
  const idsRelevantes = [...new Set(motoristaIds.filter((id): id is number => id != null))]
  if (idsRelevantes.length === 0 || !viagemEhTrabalhoNoDia(viagemAntes, dataReferencia)) {
    return
  }

  for (const { id, codigoHoje, temAtividadeHoje } of await carregarSituacaoDeHoje(tx, idsRelevantes, dataReferencia)) {
    if (!temAtividadeHoje && (ehDiaDeTrabalho(codigoHoje) || codigoHoje === CODIGO_FOLGA)) {
      await registrarJornadaNoDia(tx, id, dataReferencia, CODIGO_INTERJORNADA)
    }
  }
}

/** Código de hoje e se há trabalho hoje, de cada motorista — o que as duas regras acima precisam. */
async function carregarSituacaoDeHoje(tx: Prisma.TransactionClient, ids: number[], dataReferencia: Date) {
  const atividadeHoje = filtroAtividadeNoDia(dataReferencia)
  const desde = inicioJanelaJornada(dataReferencia)
  const motoristasBrutos = await tx.motorista.findMany({
    where: { id: { in: ids }, deletadoEm: null },
    select: {
      id: true,
      filial: { select: { relatorioJornadaAte: true } },
      registrosJornada: {
        where: filtroJanelaJornada(desde),
        select: { data: true, codigo: true, fimJornada: true },
        orderBy: { data: "asc" },
      },
      // Conta como "atividade hoje" tanto como motorista principal quanto acompanhante.
      // Pré-filtro do banco; quem confirma é viagemEhTrabalhoNoDia (ver filtroAtividadeNoDia).
      viagens: { where: atividadeHoje, select: SELECT_VIAGEM_ATIVIDADE },
      viagensComoAcompanhante: { where: atividadeHoje, select: SELECT_VIAGEM_ATIVIDADE },
    },
  })
  const motoristas = await completarHistoricoComAncora(motoristasBrutos, desde, tx)

  return motoristas.map((motorista) => {
    const jornada = prepararJornadaDoMotorista(motorista)
    return {
      id: motorista.id,
      jornada,
      codigoHoje: situacaoDoDia(jornada, dataReferencia, dataReferencia).codigo,
      temAtividadeHoje: [...motorista.viagens, ...motorista.viagensComoAcompanhante].some((viagem) =>
        viagemEhTrabalhoNoDia(viagem, dataReferencia),
      ),
    }
  })
}
