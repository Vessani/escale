import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { prisma } from "@/lib/prisma"
import { atualizarStatusViagem, criarViagemAvulsa, criarViagensEmLoteComAlocacao, deletarViagem } from "@/lib/actions/viagens"
import type { NovaViagemFormValues } from "@/lib/validation/viagens"
import { entrarComo, sair } from "@/tests/integracao/sessao"
import { bsb, codigoNoDia, criarFilial, criarMotorista, dadosViagem, viagemPorNumero } from "@/tests/integracao/fabrica"

// "Hoje" fixo: terça, 06/10/2026, meio-dia em Brasília. Só o relógio (Date) é
// falso — o driver do Postgres continua com timers de verdade.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(bsb("2026-10-06T12:00"))
})
afterEach(() => {
  vi.useRealTimers()
})

describe("criarViagemAvulsa", () => {
  it("sem login, não cria nada", async () => {
    sair()
    const resposta = await criarViagemAvulsa(dadosViagem("V1", "2026-10-07T08:00", "2026-10-07T18:00"))

    expect(resposta.sucesso).toBe(false)
    expect(await prisma.viagem.count()).toBe(0)
  })

  it("cria a viagem na filial da sessão, aloca o motorista compatível e audita", async () => {
    const filial = await criarFilial()
    const ana = await criarMotorista(filial.id, { jornada: [{ dia: "2026-10-05", codigo: 2 }] })
    entrarComo("DESPACHANTE", filial.id)

    const resposta = await criarViagemAvulsa(dadosViagem("V1", "2026-10-07T08:00", "2026-10-07T18:00"))

    expect(resposta).toEqual({ sucesso: true })
    const viagem = await viagemPorNumero("V1")
    expect(viagem).toMatchObject({ filialId: filial.id, motoristaId: ana.id, status: "ALOCADA", avisoInterjornada: null })
    expect(viagem.inicioPrevisto).toEqual(bsb("2026-10-07T08:00"))
    expect(await prisma.registroAuditoria.count({ where: { entidade: "Viagem", acao: "CRIACAO" } })).toBe(1)
  })

  it("prefere quem descansou até a apresentação; quem só fica livre depois dela fica pra última opção", async () => {
    const filial = await criarFilial()
    // Viagem 07/10 08:00 → apresentação 07:00. ANA parou 20:30 (livre 07:30),
    // BRUNO parou 19:00 (livre 06:00).
    await criarMotorista(filial.id, {
      nome: "ANA",
      seva: 1,
      jornada: [{ dia: "2026-10-06", codigo: 2, inicio: "2026-10-06T09:00", fim: "2026-10-06T20:30" }],
    })
    const bruno = await criarMotorista(filial.id, {
      nome: "BRUNO",
      seva: 2,
      jornada: [{ dia: "2026-10-06", codigo: 2, inicio: "2026-10-06T08:00", fim: "2026-10-06T19:00" }],
    })
    entrarComo("DESPACHANTE", filial.id)

    await criarViagemAvulsa(dadosViagem("V1", "2026-10-07T08:00", "2026-10-07T18:00"))

    expect(await viagemPorNumero("V1")).toMatchObject({ motoristaId: bruno.id, avisoInterjornada: null })
  })

  it("se só sobra quem tem checklist reduzido, aloca e grava o aviso", async () => {
    const filial = await criarFilial()
    const ana = await criarMotorista(filial.id, {
      jornada: [{ dia: "2026-10-06", codigo: 2, inicio: "2026-10-06T09:00", fim: "2026-10-06T20:30" }],
    })
    entrarComo("DESPACHANTE", filial.id)

    await criarViagemAvulsa(dadosViagem("V1", "2026-10-07T08:00", "2026-10-07T18:00"))

    expect(await viagemPorNumero("V1")).toMatchObject({
      motoristaId: ana.id,
      avisoInterjornada: "Checklist reduzido: motorista termina o descanso às 07/10 07:30, 30min antes da viagem (ideal: 1h).",
    })
  })

  it("quem só fica livre depois do horário da viagem não é alocado", async () => {
    const filial = await criarFilial()
    await criarMotorista(filial.id, {
      jornada: [{ dia: "2026-10-06", codigo: 2, inicio: "2026-10-06T10:00", fim: "2026-10-06T21:30" }],
    })
    entrarComo("DESPACHANTE", filial.id)

    await criarViagemAvulsa(dadosViagem("V1", "2026-10-07T08:00", "2026-10-07T18:00"))

    expect(await viagemPorNumero("V1")).toMatchObject({ motoristaId: null, status: "CRIADA" })
  })
})

describe("atualizarStatusViagem", () => {
  async function viagemDeHojeComAna() {
    const filial = await criarFilial()
    const ana = await criarMotorista(filial.id, { jornada: [{ dia: "2026-10-05", codigo: 3 }] })
    entrarComo("DESPACHANTE", filial.id)
    await criarViagemAvulsa(dadosViagem("V1", "2026-10-06T14:00", "2026-10-06T22:00"))
    const viagem = await viagemPorNumero("V1")
    expect(viagem.motoristaId).toBe(ana.id)
    return { filial, ana, viagem }
  }

  it("cancelar a viagem de hoje põe o motorista em Interjornada (12), não em Folga", async () => {
    const { ana, viagem } = await viagemDeHojeComAna()

    expect(await atualizarStatusViagem(viagem.id, "CANCELADA")).toEqual({ sucesso: true })

    expect((await prisma.viagem.findUniqueOrThrow({ where: { id: viagem.id } })).status).toBe("CANCELADA")
    expect(await codigoNoDia(ana.id, "2026-10-06")).toBe(12)
  })

  it("cancelar a viagem de amanhã não mexe no dia de hoje", async () => {
    const filial = await criarFilial()
    const ana = await criarMotorista(filial.id, { jornada: [{ dia: "2026-10-05", codigo: 3 }] })
    entrarComo("DESPACHANTE", filial.id)
    await criarViagemAvulsa(dadosViagem("V1", "2026-10-07T08:00", "2026-10-07T18:00"))

    await atualizarStatusViagem((await viagemPorNumero("V1")).id, "CANCELADA")

    expect(await codigoNoDia(ana.id, "2026-10-06")).toBeNull()
  })

  it("postergar exige a nova data", async () => {
    const { viagem } = await viagemDeHojeComAna()

    const resposta = await atualizarStatusViagem(viagem.id, "POSTERGADA")

    expect(resposta.sucesso).toBe(false)
    expect((await prisma.viagem.findUniqueOrThrow({ where: { id: viagem.id } })).status).toBe("ALOCADA")
  })

  it("despachante de outra filial não mexe na viagem", async () => {
    const { viagem } = await viagemDeHojeComAna()
    const outra = await criarFilial("Outra")
    entrarComo("DESPACHANTE", outra.id)

    expect((await atualizarStatusViagem(viagem.id, "CANCELADA")).sucesso).toBe(false)
    expect((await prisma.viagem.findUniqueOrThrow({ where: { id: viagem.id } })).status).toBe("ALOCADA")
  })

  it("finalizar cedo a viagem anterior tira o aviso de descanso da seguinte", async () => {
    const filial = await criarFilial()
    const ana = await criarMotorista(filial.id, { jornada: [{ dia: "2026-10-05", codigo: 2 }] })
    entrarComo("DESPACHANTE", filial.id)
    // Hoje 06:00–22:00, amanhã 08:00: termina 22:00 → livre 09:00 (depois da viagem).
    await criarViagemAvulsa(dadosViagem("HOJE", "2026-10-06T06:00", "2026-10-06T22:00"))
    // A de amanhã já com a ANA escolhida (como na revisão do import).
    await criarViagensEmLoteComAlocacao([
      { dados: dadosViagem("AMANHA", "2026-10-07T08:00", "2026-10-07T18:00") as unknown as NovaViagemFormValues, motoristaId: ana.id },
    ])
    await atualizarStatusViagem((await viagemPorNumero("HOJE")).id, "INICIADA")
    expect((await viagemPorNumero("AMANHA")).avisoInterjornada).toMatch(/^Interjornada: motorista disponível só a partir de 07\/10 09:00/)

    // Finaliza às 12:00 (agora): livre 23:00, bem antes da apresentação.
    expect(await atualizarStatusViagem((await viagemPorNumero("HOJE")).id, "FINALIZADA")).toEqual({ sucesso: true })

    expect((await viagemPorNumero("AMANHA")).avisoInterjornada).toBeNull()
  })
})

describe("deletarViagem", () => {
  it("só ADMIN apaga", async () => {
    const filial = await criarFilial()
    entrarComo("DESPACHANTE", filial.id)
    await criarViagemAvulsa(dadosViagem("V1", "2026-10-07T08:00", "2026-10-07T18:00"))
    const { id } = await viagemPorNumero("V1")

    expect((await deletarViagem(id)).sucesso).toBe(false)

    entrarComo("ADMIN", filial.id)
    expect(await deletarViagem(id)).toEqual({ sucesso: true })
  })
})
