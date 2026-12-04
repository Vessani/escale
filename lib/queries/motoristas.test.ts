import { describe, expect, it, vi, beforeEach } from "vitest"

vi.mock("@/lib/prisma", () => ({
  prisma: {
    motorista: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    // Âncora do histórico (completarHistoricoComAncora): nenhuma.
    $queryRaw: vi.fn().mockResolvedValue([]),
  },
}))

import { prisma } from "@/lib/prisma"
import {
  HORAS_FINALIZADA_RELEVANTE,
  limiteFinalizadaRelevante,
  buscarMotoristas,
  buscarMotoristaPorId,
  buscarMotoristasParaSelect,
  buscarMotoristasComAgenda,
  buscarMotoristasSemProdutoAutorizado,
  buscarMotoristasSemViagemNoDia,
  filtroAtividadeNoDia,
} from "./motoristas"

const FILIAL_ID = 3

describe("buscarMotoristasSemViagemNoDia", () => {
  const bsb = (iso: string) => new Date(`${iso}-03:00`)
  const dia = bsb("2026-10-06T12:00:00")
  const motorista = (id: number, viagens: unknown[], viagensComoAcompanhante: unknown[] = []) => ({
    id,
    nome: `M${id}`,
    seva: null,
    turno: "NOITE",
    tipo: "MOTORISTA",
    registrosJornada: [],
    viagens,
    viagensComoAcompanhante,
  })
  const viagem = (inicio: string, fim: string) => ({
    inicioPrevisto: bsb(inicio),
    fimPrevisto: bsb(fim),
    status: "ALOCADA",
    finalizadoEm: null,
  })

  it("pré-filtra no banco com a mesma definição de atividade da reconciliação de folga, com viagem finalizada contando", async () => {
    vi.mocked(prisma.motorista.findMany).mockResolvedValue([])

    await buscarMotoristasSemViagemNoDia(FILIAL_ID, dia)

    const filtro = filtroAtividadeNoDia(dia)
    expect(filtro.OR.map((grupo) => grupo.status)).toContain("FINALIZADA")
    expect(vi.mocked(prisma.motorista.findMany).mock.calls[0][0]?.select).toMatchObject({
      viagens: { where: filtro },
      viagensComoAcompanhante: { where: filtro },
    })
  })

  it("confirma no código: o noturno que chegou hoje de manhã (viagem de uma jornada) está sem viagem hoje", async () => {
    vi.mocked(prisma.motorista.findMany).mockResolvedValue([
      motorista(1, [viagem("2026-10-05T20:00:00", "2026-10-06T08:00:00")]),
      motorista(2, [viagem("2026-10-06T08:00:00", "2026-10-06T18:00:00")]),
      motorista(3, [], [viagem("2026-10-06T20:00:00", "2026-10-07T06:00:00")]),
      motorista(4, []),
    ] as never)

    const resultado = await buscarMotoristasSemViagemNoDia(FILIAL_ID, dia)

    expect(resultado.map((m) => m.id)).toEqual([1, 4])
    expect(resultado[0]).not.toHaveProperty("viagens")
  })
})

describe("limiteFinalizadaRelevante", () => {
  it("subtrai HORAS_FINALIZADA_RELEVANTE horas do instante informado", () => {
    const agora = new Date("2026-07-10T12:00:00")
    const limite = limiteFinalizadaRelevante(agora)

    expect(limite.getTime()).toBe(agora.getTime() - HORAS_FINALIZADA_RELEVANTE * 60 * 60 * 1000)
  })

  it("a margem é maior que o maior descanso legal (35h), pra não cortar uma viagem FINALIZADA ainda relevante", () => {
    expect(HORAS_FINALIZADA_RELEVANTE).toBeGreaterThan(35)
  })
})

type ViagemWhere = { OR?: Array<Record<string, unknown>> }

function filtroViagemDaChamada(where: { viagens?: { where: ViagemWhere } }) {
  return where.viagens!.where
}

describe("lib/queries/motoristas — isolamento por filial e filtro de viagem ativa", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.motorista.findMany).mockResolvedValue([] as never)
    vi.mocked(prisma.motorista.findFirst).mockResolvedValue(null as never)
  })

  it("buscarMotoristas filtra por filialId", async () => {
    await buscarMotoristas(FILIAL_ID)

    const chamada = vi.mocked(prisma.motorista.findMany).mock.calls[0][0] as { where: Record<string, unknown> }
    expect(chamada.where).toMatchObject({ filialId: FILIAL_ID, deletadoEm: null })
  })

  it("buscarMotoristas exclui CANCELADA da agenda considerada", async () => {
    await buscarMotoristas(FILIAL_ID)

    const chamada = vi.mocked(prisma.motorista.findMany).mock.calls[0][0] as { include: { viagens: { where: ViagemWhere } } }
    const filtro = filtroViagemDaChamada(chamada.include as never)
    const condicaoStatus = filtro.OR![0] as { status: { notIn: string[] } }
    expect(condicaoStatus.status.notIn).toContain("CANCELADA")
  })

  it("buscarMotoristas ainda considera FINALIZADA recente (dentro da margem de HORAS_FINALIZADA_RELEVANTE) na agenda", async () => {
    await buscarMotoristas(FILIAL_ID)

    const chamada = vi.mocked(prisma.motorista.findMany).mock.calls[0][0] as { include: { viagens: { where: ViagemWhere } } }
    const filtro = filtroViagemDaChamada(chamada.include as never)
    const condicaoFinalizada = filtro.OR!.find((c) => (c as { status?: string }).status === "FINALIZADA") as
      { status: string; OR: Array<{ fimPrevisto?: { gte: Date }; finalizadoEm?: { gte: Date } }> } | undefined

    // Pelo previsto ou pelo fim real: quem atrasou ainda precisa descansar.
    expect(condicaoFinalizada!.OR[0].fimPrevisto?.gte).toBeInstanceOf(Date)
    expect(condicaoFinalizada!.OR[1].finalizadoEm?.gte).toBeInstanceOf(Date)
  })

  it("buscarMotoristaPorId usa findFirst com id + filialId", async () => {
    await buscarMotoristaPorId(FILIAL_ID, 10)

    const chamada = vi.mocked(prisma.motorista.findFirst).mock.calls[0][0] as { where: Record<string, unknown> }
    expect(chamada.where).toMatchObject({ id: 10, filialId: FILIAL_ID, deletadoEm: null })
  })

  it("buscarMotoristasParaSelect filtra por filialId e, quando informado, por turno", async () => {
    await buscarMotoristasParaSelect(FILIAL_ID, "NOITE")

    const chamada = vi.mocked(prisma.motorista.findMany).mock.calls[0][0] as { where: Record<string, unknown> }
    expect(chamada.where).toMatchObject({ filialId: FILIAL_ID, deletadoEm: null, turno: "NOITE" })
  })

  it("buscarMotoristasParaSelect não filtra por turno quando ele não é informado", async () => {
    await buscarMotoristasParaSelect(FILIAL_ID)

    const chamada = vi.mocked(prisma.motorista.findMany).mock.calls[0][0] as { where: Record<string, unknown> }
    expect(chamada.where).not.toHaveProperty("turno")
  })

  it("buscarMotoristasComAgenda filtra por filialId", async () => {
    await buscarMotoristasComAgenda(FILIAL_ID, new Date("2026-08-01"), new Date("2026-08-31"))

    const chamada = vi.mocked(prisma.motorista.findMany).mock.calls[0][0] as { where: Record<string, unknown> }
    expect(chamada.where).toMatchObject({ filialId: FILIAL_ID, deletadoEm: null })
  })
})

describe("buscarMotoristasSemProdutoAutorizado", () => {
  beforeEach(() => vi.clearAllMocks())

  it("busca só na filial, sem apagados e com a lista de produtos vazia — e devolve só id e nome", async () => {
    vi.mocked(prisma.motorista.findMany).mockResolvedValue([
      { id: 2, nome: "ZECA", tipo: "MOTORISTA", produtosAutorizados: [] },
      { id: 3, nome: "DUDA", tipo: "ENCHEDOR", produtosAutorizados: [] },
      { id: 1, nome: "ANA", tipo: "INSTRUTOR", produtosAutorizados: [] },
    ] as never)

    const lista = await buscarMotoristasSemProdutoAutorizado(FILIAL_ID)

    expect(vi.mocked(prisma.motorista.findMany).mock.calls[0][0]).toMatchObject({
      where: { filialId: FILIAL_ID, deletadoEm: null, produtosAutorizados: { isEmpty: true } },
    })
    expect(lista).toEqual([
      { id: 1, nome: "ANA" },
      { id: 2, nome: "ZECA" },
    ])
  })
})
