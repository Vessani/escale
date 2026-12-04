import type { TipoOcorrenciaJornada } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import {
  chaveOcorrencia,
  juntarAutorizacoes,
  referenciaDaOcorrencia,
  type AutorizacaoDoEscalador,
  type ComAutorizacao,
} from "@/lib/services/autorizacao-ocorrencia"

/**
 * Linhas de um relatório de jornada com a autorização do escalador de cada
 * uma (ver juntarAutorizacoes). Uma consulta só, pelo intervalo de
 * referências das linhas.
 */
export async function anexarAutorizacoes<T extends { motoristaId: number }>(
  filialId: number,
  linhas: T[],
  tipoDaLinha: (linha: T) => TipoOcorrenciaJornada,
  instanteDaLinha: (linha: T) => Date,
): Promise<ComAutorizacao<T>[]> {
  if (linhas.length === 0) return []

  const referencias = linhas.map((linha) => referenciaDaOcorrencia(tipoDaLinha(linha), instanteDaLinha(linha)).getTime())
  const registros = await prisma.autorizacaoOcorrencia.findMany({
    where: {
      filialId,
      tipo: { in: [...new Set(linhas.map(tipoDaLinha))] },
      motoristaId: { in: [...new Set(linhas.map((linha) => linha.motoristaId))] },
      referencia: { gte: new Date(Math.min(...referencias)), lte: new Date(Math.max(...referencias)) },
    },
    select: {
      tipo: true,
      motoristaId: true,
      referencia: true,
      autorizadoPor: true,
      motivo: true,
      registradoPorNome: true,
      atualizadoEm: true,
    },
  })

  const mapa = new Map<string, AutorizacaoDoEscalador>(
    registros.map(({ tipo, motoristaId, referencia, ...autorizacao }) => [chaveOcorrencia(tipo, motoristaId, referencia), autorizacao]),
  )
  return juntarAutorizacoes(linhas, tipoDaLinha, instanteDaLinha, mapa)
}
