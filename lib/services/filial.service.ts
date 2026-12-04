import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { FilialEmUsoError, FilialNaoEncontradaError, FilialNomeRepetidoError, UltimaFilialError } from "@/lib/errors"
import type { FilialFormValues } from "@/lib/validation/filiais"
import { registrarAuditoria, type Ator } from "./auditoria.service"

type Tx = Prisma.TransactionClient

/** Nome já usado por OUTRA filial, sem diferenciar maiúsculas (ex: "joinville" x "Joinville"). */
async function garantirNomeLivre(tx: Tx, nome: string, ignorarId?: number) {
  const outra = await tx.filial.findFirst({
    where: { nome: { equals: nome, mode: "insensitive" }, ...(ignorarId ? { id: { not: ignorarId } } : {}) },
    select: { id: true },
  })
  if (outra) throw new FilialNomeRepetidoError(nome)
}

export async function criarFilialService(dados: FilialFormValues, ator: Ator | null) {
  return prisma.$transaction(async (tx) => {
    await garantirNomeLivre(tx, dados.nome)
    const criada = await tx.filial.create({ data: dados })
    await registrarAuditoria(tx, { entidade: "Filial", entidadeId: criada.id, acao: "CRIACAO", depois: criada, ator, filialId: criada.id })
    return criada
  })
}

export async function renomearFilialService(id: number, dados: FilialFormValues, ator: Ator | null) {
  return prisma.$transaction(async (tx) => {
    const antes = await tx.filial.findUnique({ where: { id } })
    if (!antes) throw new FilialNaoEncontradaError()
    await garantirNomeLivre(tx, dados.nome, id)
    const depois = await tx.filial.update({ where: { id }, data: { nome: dados.nome } })
    await registrarAuditoria(tx, { entidade: "Filial", entidadeId: id, acao: "ATUALIZACAO", antes, depois, ator, filialId: id })
    return depois
  })
}

/**
 * Tudo que prende a filial no banco (FKs com ON DELETE RESTRICT, e Usuario,
 * que ficaria sem filial com SET NULL). Conta as linhas de verdade, inclusive
 * as "excluídas" no sistema (deletadoEm preenchido): elas continuam no banco
 * e também travam a exclusão.
 */
async function contarDadosDaFilial(tx: Tx, filialId: number) {
  const where = { filialId }
  const [usuarios, motoristas, viagens, frotas, manutencoes, estouros, ubers, hoteis, autorizacoes] = await Promise.all([
    tx.usuario.count({ where }),
    tx.motorista.count({ where }),
    tx.viagem.count({ where }),
    tx.frota.count({ where }),
    tx.manutencao.count({ where }),
    tx.estouroJornada.count({ where }),
    tx.solicitacaoUber.count({ where }),
    tx.solicitacaoHotel.count({ where }),
    tx.autorizacaoOcorrencia.count({ where }),
  ])
  const itens: Array<[number, string, string]> = [
    [usuarios, "usuário", "usuários"],
    [motoristas, "motorista", "motoristas"],
    [viagens, "viagem", "viagens"],
    [frotas, "frota", "frotas"],
    [manutencoes, "manutenção", "manutenções"],
    [estouros, "estouro de jornada", "estouros de jornada"],
    [ubers, "pedido de Uber", "pedidos de Uber"],
    [hoteis, "pedido de hotel", "pedidos de hotel"],
    [autorizacoes, "autorização de relatório", "autorizações de relatório"],
  ]
  return itens.filter(([qtd]) => qtd > 0).map(([qtd, um, varios]) => `${qtd} ${qtd === 1 ? um : varios}`)
}

/**
 * Exclui de verdade (não há soft delete de filial), só filial vazia: com
 * qualquer dado ligado, recusa listando o que ainda tem. O recado do quadro
 * (uma linha por filial, sem histórico) vai junto, guardado na auditoria.
 */
export async function excluirFilialService(id: number, ator: Ator | null) {
  return prisma.$transaction(async (tx) => {
    const filial = await tx.filial.findUnique({ where: { id }, include: { quadroObservacao: true } })
    if (!filial) throw new FilialNaoEncontradaError()
    if ((await tx.filial.count()) <= 1) throw new UltimaFilialError()

    const emUso = await contarDadosDaFilial(tx, id)
    if (emUso.length > 0) throw new FilialEmUsoError(filial.nome, emUso)

    if (filial.quadroObservacao) await tx.quadroObservacao.delete({ where: { filialId: id } })
    await tx.filial.delete({ where: { id } })
    await registrarAuditoria(tx, { entidade: "Filial", entidadeId: id, acao: "EXCLUSAO", antes: filial, ator, filialId: id })
  })
}
