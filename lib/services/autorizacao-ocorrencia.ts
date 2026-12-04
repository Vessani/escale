import type { TipoOcorrenciaJornada } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { ErroDeDominio } from "@/lib/errors"
import { inicioDoDia } from "@/lib/utils/date-format"
import type { AutorizacaoOcorrenciaInput } from "@/lib/validation/autorizacao-ocorrencia"
import { registrarAuditoria, type Ator } from "./auditoria.service"

/** O que a tela e o Excel mostram da autorização do escalador. */
export type AutorizacaoDoEscalador = {
  autorizadoPor: string
  motivo: string
  registradoPorNome: string | null
  atualizadoEm: Date
}

/** Linha de relatório com a autorização do escalador e a chave pra editá-la. */
export type ComAutorizacao<T> = T & {
  autorizacao: AutorizacaoDoEscalador | null
  /** Identifica a ocorrência na hora de salvar (ver autorizacaoOcorrenciaSchema). */
  ocorrencia: { tipo: TipoOcorrenciaJornada; motoristaId: number; referencia: Date }
}

/**
 * O que identifica cada ocorrência, por tipo — estável entre uma leitura e
 * outra do relatório, pra autorização não "sumir":
 * - por DIA da jornada (estouro de jornada, 7º dia, folga curta, circadiano):
 *   uma ocorrência por motorista por dia. No circadiano, a autorização dada no
 *   previsto (viagem agendada) vale também pro realizado do mesmo dia;
 * - pelo INSTANTE de início (ciclo de 72h: início do ciclo; interstício:
 *   início da jornada seguinte, a que veio sem o descanso).
 */
const REFERENCIA_POR_DIA: Record<TipoOcorrenciaJornada, boolean> = {
  ESTOURO_JORNADA: true,
  SETIMO_DIA: true,
  FOLGA_CURTA: true,
  CIRCADIANO: true,
  CICLO_72H: false,
  QUEBRA_INTERSTICIO: false,
}

export function referenciaDaOcorrencia(tipo: TipoOcorrenciaJornada, instante: Date): Date {
  return REFERENCIA_POR_DIA[tipo] ? inicioDoDia(instante) : new Date(instante)
}

export function chaveOcorrencia(tipo: TipoOcorrenciaJornada, motoristaId: number, referencia: Date): string {
  return `${tipo}:${motoristaId}:${referencia.getTime()}`
}

/**
 * Junta a autorização (de `mapa`, por chaveOcorrencia) a cada linha. Função
 * pura — a busca no banco é anexarAutorizacoes (lib/queries/autorizacao-ocorrencia.ts).
 */
export function juntarAutorizacoes<T extends { motoristaId: number }>(
  linhas: T[],
  tipoDaLinha: (linha: T) => TipoOcorrenciaJornada,
  instanteDaLinha: (linha: T) => Date,
  mapa: Map<string, AutorizacaoDoEscalador>,
): ComAutorizacao<T>[] {
  return linhas.map((linha) => {
    const tipo = tipoDaLinha(linha)
    const referencia = referenciaDaOcorrencia(tipo, instanteDaLinha(linha))
    return {
      ...linha,
      autorizacao: mapa.get(chaveOcorrencia(tipo, linha.motoristaId, referencia)) ?? null,
      ocorrencia: { tipo, motoristaId: linha.motoristaId, referencia },
    }
  })
}

/**
 * Registra, troca ou apaga (os dois campos vazios) a autorização do
 * escalador numa ocorrência. O motorista precisa ser da filial da sessão; a
 * referência é normalizada pelo tipo (ver referenciaDaOcorrencia), então
 * mandar o instante exato ou o dia dá no mesmo. Tudo vai pro histórico.
 */
export async function salvarAutorizacaoOcorrenciaService(filialId: number, dados: AutorizacaoOcorrenciaInput, ator: Ator | null) {
  const motorista = await prisma.motorista.findFirst({ where: { id: dados.motoristaId, filialId }, select: { id: true } })
  if (!motorista) throw new ErroDeDominio("MOTORISTA_NAO_ENCONTRADO", "Motorista não encontrado nesta filial.")

  const chave = {
    filialId,
    tipo: dados.tipo,
    motoristaId: dados.motoristaId,
    referencia: referenciaDaOcorrencia(dados.tipo, dados.referencia),
  }
  const apagar = !dados.autorizadoPor && !dados.motivo

  return prisma.$transaction(async (tx) => {
    const antes = await tx.autorizacaoOcorrencia.findUnique({ where: { filialId_tipo_motoristaId_referencia: chave } })

    if (apagar) {
      if (!antes) return null
      await tx.autorizacaoOcorrencia.delete({ where: { id: antes.id } })
      await registrarAuditoria(tx, { entidade: "AutorizacaoOcorrencia", entidadeId: antes.id, acao: "EXCLUSAO", antes, ator, filialId })
      return null
    }

    const campos = {
      autorizadoPor: dados.autorizadoPor,
      motivo: dados.motivo,
      registradoPorId: ator?.usuarioId ?? null,
      registradoPorNome: ator?.usuarioNome ?? null,
    }
    const depois = await tx.autorizacaoOcorrencia.upsert({
      where: { filialId_tipo_motoristaId_referencia: chave },
      create: { ...chave, ...campos },
      update: campos,
    })
    await registrarAuditoria(tx, {
      entidade: "AutorizacaoOcorrencia",
      entidadeId: depois.id,
      acao: antes ? "ATUALIZACAO" : "CRIACAO",
      antes,
      depois,
      ator,
      filialId,
    })
    return depois
  })
}
