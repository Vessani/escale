import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { prisma } from "@/lib/prisma"
import { criarViagemAvulsa, criarViagensEmLoteComAlocacao, deletarViagem, sugerirAlocacaoParaViagens } from "@/lib/actions/viagens"
import { buscarItensDoDashboard } from "@/lib/queries/dashboard"
import type { NovaViagemFormValues } from "@/lib/validation/viagens"
import { entrarComo } from "@/tests/integracao/sessao"
import { bsb, criarFilial, criarMotorista, dadosViagem, viagemPorNumero } from "@/tests/integracao/fabrica"

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(bsb("2026-10-06T12:00"))
})
afterEach(() => {
  vi.useRealTimers()
})

const comoFormulario = (dados: ReturnType<typeof dadosViagem>) => dados as unknown as NovaViagemFormValues

describe("importação em lote", () => {
  it("duas viagens no mesmo horário recebem motoristas diferentes na sugestão", async () => {
    const filial = await criarFilial()
    await criarMotorista(filial.id, { nome: "ANA", seva: 1, jornada: [{ dia: "2026-10-05", codigo: 2 }] })
    await criarMotorista(filial.id, { nome: "BRUNO", seva: 2, jornada: [{ dia: "2026-10-05", codigo: 2 }] })
    entrarComo("DESPACHANTE", filial.id)

    const sugestoes = await sugerirAlocacaoParaViagens([
      comoFormulario(dadosViagem("L1", "2026-10-07T08:00", "2026-10-07T18:00")),
      comoFormulario(dadosViagem("L2", "2026-10-07T09:00", "2026-10-07T19:00")),
    ])

    const sugeridos = sugestoes.map((sugestao) => sugestao.motoristaSugerido?.id)
    expect(sugeridos.every(Boolean)).toBe(true)
    expect(new Set(sugeridos).size).toBe(2)
  })

  it("cria as viagens com o motorista confirmado e reporta as inválidas sem derrubar o lote", async () => {
    const filial = await criarFilial()
    const ana = await criarMotorista(filial.id, { jornada: [{ dia: "2026-10-05", codigo: 2 }] })
    entrarComo("DESPACHANTE", filial.id)

    const resultado = await criarViagensEmLoteComAlocacao([
      { dados: comoFormulario(dadosViagem("L1", "2026-10-07T08:00", "2026-10-07T18:00")), motoristaId: ana.id },
      { dados: comoFormulario(dadosViagem("L2", "2026-10-07T18:00", "2026-10-07T08:00")), motoristaId: null },
    ])

    expect(resultado).toMatchObject({ sucesso: false, criadas: 1, falhas: [{ numViagem: "L2" }] })
    expect(await viagemPorNumero("L1")).toMatchObject({ motoristaId: ana.id, status: "ALOCADA" })
  })
})

describe("número de viagem único por filial (índice parcial do banco)", () => {
  it("repetido na mesma filial falha; em outra filial, ou depois de apagada, pode", async () => {
    const filial = await criarFilial()
    const outra = await criarFilial("Outra")
    entrarComo("ADMIN", filial.id)
    const viagem = dadosViagem("V1", "2026-10-07T08:00", "2026-10-07T18:00")

    expect(await criarViagemAvulsa(viagem)).toEqual({ sucesso: true })
    expect((await criarViagemAvulsa(viagem)).sucesso).toBe(false)

    entrarComo("ADMIN", outra.id)
    expect(await criarViagemAvulsa(viagem)).toEqual({ sucesso: true })

    entrarComo("ADMIN", filial.id)
    const original = await prisma.viagem.findFirstOrThrow({ where: { numViagem: "V1", filialId: filial.id } })
    expect(await deletarViagem(original.id)).toEqual({ sucesso: true })
    expect(await criarViagemAvulsa(viagem)).toEqual({ sucesso: true })
  })
})

describe("viagens do Dashboard (buscarItensDoDashboard)", () => {
  it("traz as do dia e as pendências de dias anteriores, só da filial", async () => {
    const filial = await criarFilial()
    const outra = await criarFilial("Outra")
    entrarComo("DESPACHANTE", filial.id)
    await criarViagemAvulsa(dadosViagem("HOJE", "2026-10-06T14:00", "2026-10-06T22:00"))
    await criarViagemAvulsa(dadosViagem("ONTEM", "2026-10-05T08:00", "2026-10-05T18:00"))
    await criarViagemAvulsa(dadosViagem("SEMANA", "2026-10-13T08:00", "2026-10-13T18:00"))
    entrarComo("DESPACHANTE", outra.id)
    await criarViagemAvulsa(dadosViagem("OUTRA", "2026-10-06T14:00", "2026-10-06T22:00"))

    const itens = await buscarItensDoDashboard(filial.id, new Date())

    expect(itens.map((item) => item.viagem.numViagem)).toEqual(["ONTEM", "HOJE"])
    expect(itens[0].pendencia).toMatchObject({ tipo: "NAO_SAIU" })
    expect(itens[1].pendencia).toBeNull()
  })
})
