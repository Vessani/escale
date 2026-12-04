import { buscarCoberturaRelatorioJornada } from "@/lib/queries/filiais"
import { DIAS_ANTES_PARA_CICLO, buscarAutorizacoesEstouro, carregarDadosJornada } from "@/lib/queries/relatorios/jornada"
import { ciclosDe72h, estourosDeJornada, quebrasDeIntersticio } from "@/lib/services/relatorios/jornada-analise"
import type { Periodo } from "@/lib/relatorios/periodo"
import { anexarAutorizacoes } from "@/lib/queries/autorizacao-ocorrencia"

const UM_DIA_MS = 24 * 60 * 60 * 1000

/** Relatório de estouro de jornada (tela e Excel): jornadas acima do limite, com quem autorizou (link e escalador). */
export async function carregarEstourosDeJornada(filialId: number, periodo: Periodo, limiteHoras: number) {
  const [dados, autorizacoes] = await Promise.all([
    carregarDadosJornada(filialId, periodo.de, periodo.ate),
    buscarAutorizacoesEstouro(filialId, periodo.de, periodo.ate),
  ])
  const estouros = estourosDeJornada(dados.motoristas, dados.jornadas, dados.viagens, periodo.de, periodo.ate, limiteHoras, autorizacoes)
  return anexarAutorizacoes(
    filialId,
    estouros,
    () => "ESTOURO_JORNADA",
    (o) => o.inicio,
  )
}

/** Relatório de quebra de interstício (tela e Excel), com a autorização do escalador. */
export async function carregarQuebrasDeIntersticio(filialId: number, periodo: Periodo) {
  const dados = await carregarDadosJornada(filialId, periodo.de, periodo.ate)
  const quebras = quebrasDeIntersticio(dados.motoristas, dados.jornadas, dados.viagens, periodo.de, periodo.ate)
  return anexarAutorizacoes(
    filialId,
    quebras,
    () => "QUEBRA_INTERSTICIO",
    (q) => q.inicioSeguinte,
  )
}

/** Relatório de ciclo de 72h (tela e Excel): ciclos perto ou acima das 72h, com os estouros autorizados dentro. */
export async function carregarCiclos72h(filialId: number, periodo: Periodo, alertaHoras: number) {
  const desde = new Date(periodo.de.getTime() - DIAS_ANTES_PARA_CICLO * UM_DIA_MS)
  const [dados, autorizacoes, coberturaAte] = await Promise.all([
    carregarDadosJornada(filialId, periodo.de, periodo.ate, { diasAntes: DIAS_ANTES_PARA_CICLO }),
    buscarAutorizacoesEstouro(filialId, desde, periodo.ate),
    buscarCoberturaRelatorioJornada(filialId),
  ])
  const ciclos = ciclosDe72h(dados.motoristas, dados.jornadas, dados.viagens, periodo.de, periodo.ate, {
    alertaHoras,
    autorizacoes,
    coberturaAte,
  })
  return {
    ciclos: await anexarAutorizacoes(
      filialId,
      ciclos,
      () => "CICLO_72H",
      (c) => c.inicio,
    ),
    coberturaAte,
  }
}
