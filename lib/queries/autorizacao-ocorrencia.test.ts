import { describe, expect, it, vi, beforeEach } from "vitest"

vi.mock("@/lib/prisma", () => ({
  prisma: { autorizacaoOcorrencia: { findMany: vi.fn() } },
}))

import { prisma } from "@/lib/prisma"
import { anexarAutorizacoes } from "./autorizacao-ocorrencia"

const bsb = (iso: string) => new Date(`${iso}-03:00`)
const registro = (tipo: string, motoristaId: number, referencia: Date, autorizadoPor: string) => ({
  tipo,
  motoristaId,
  referencia,
  autorizadoPor,
  motivo: `motivo ${autorizadoPor}`,
  registradoPorNome: "Ana",
  atualizadoEm: bsb("2026-12-03T10:00:00"),
})

describe("anexarAutorizacoes", () => {
  beforeEach(() => vi.clearAllMocks())

  it("sem linhas não consulta o banco", async () => {
    expect(
      await anexarAutorizacoes(
        3,
        [],
        () => "CIRCADIANO",
        () => new Date(),
      ),
    ).toEqual([])
    expect(prisma.autorizacaoOcorrencia.findMany).not.toHaveBeenCalled()
  })

  it("por dia: casa a ocorrência do mesmo motorista no mesmo dia, em qualquer horário; consulta só a filial e o intervalo", async () => {
    vi.mocked(prisma.autorizacaoOcorrencia.findMany).mockResolvedValue([
      registro("CIRCADIANO", 5, bsb("2026-12-02T00:00:00"), "Carlos"),
      registro("CIRCADIANO", 6, bsb("2026-12-02T00:00:00"), "Outro motorista"),
    ] as never)
    const linhas = [
      { motoristaId: 5, dia: bsb("2026-12-02T00:00:00"), inicio: bsb("2026-12-02T23:10:00") },
      { motoristaId: 5, dia: bsb("2026-12-03T00:00:00"), inicio: bsb("2026-12-03T23:10:00") },
    ]

    const resultado = await anexarAutorizacoes(
      3,
      linhas,
      () => "CIRCADIANO",
      (l) => l.inicio,
    )

    expect(resultado[0].autorizacao).toMatchObject({ autorizadoPor: "Carlos", motivo: "motivo Carlos" })
    expect(resultado[0].ocorrencia).toEqual({ tipo: "CIRCADIANO", motoristaId: 5, referencia: bsb("2026-12-02T00:00:00") })
    expect(resultado[1].autorizacao).toBeNull()
    expect(prisma.autorizacaoOcorrencia.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          filialId: 3,
          tipo: { in: ["CIRCADIANO"] },
          motoristaId: { in: [5] },
          referencia: { gte: bsb("2026-12-02T00:00:00"), lte: bsb("2026-12-03T00:00:00") },
        },
      }),
    )
  })

  it("tipos diferentes na mesma tabela (7º dia e folga curta) não se misturam", async () => {
    vi.mocked(prisma.autorizacaoOcorrencia.findMany).mockResolvedValue([
      registro("FOLGA_CURTA", 5, bsb("2026-12-02T00:00:00"), "Só a folga"),
    ] as never)
    const linhas = [
      { motoristaId: 5, tipo: "SETIMO_DIA" as const, dia: bsb("2026-12-02T00:00:00") },
      { motoristaId: 5, tipo: "FOLGA_CURTA" as const, dia: bsb("2026-12-02T00:00:00") },
    ]

    const resultado = await anexarAutorizacoes(
      3,
      linhas,
      (l) => l.tipo,
      (l) => l.dia,
    )

    expect(resultado.map((l) => l.autorizacao?.autorizadoPor ?? null)).toEqual([null, "Só a folga"])
  })

  it("por instante (72h, interstício): outro horário no mesmo dia é outra ocorrência", async () => {
    vi.mocked(prisma.autorizacaoOcorrencia.findMany).mockResolvedValue([
      registro("QUEBRA_INTERSTICIO", 5, bsb("2026-12-02T06:00:00"), "Carlos"),
    ] as never)
    const linhas = [
      { motoristaId: 5, inicioSeguinte: bsb("2026-12-02T06:00:00") },
      { motoristaId: 5, inicioSeguinte: bsb("2026-12-02T18:00:00") },
    ]

    const resultado = await anexarAutorizacoes(
      3,
      linhas,
      () => "QUEBRA_INTERSTICIO",
      (l) => l.inicioSeguinte,
    )

    expect(resultado.map((l) => l.autorizacao?.autorizadoPor ?? null)).toEqual(["Carlos", null])
  })
})
