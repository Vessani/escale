import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { prisma } from "@/lib/prisma"
import { atualizarJornadaMotoristaNoCalendario, atualizarJornadaRelatorio } from "@/lib/actions/motoristas"
import { criarViagemAvulsa } from "@/lib/actions/viagens"
import type { RegistroJornadaRelatorio } from "@/lib/parsers/jornada-relatorio-parser"
import { entrarComo } from "@/tests/integracao/sessao"
import { bsb, codigoNoDia, criarFilial, criarMotorista, dadosViagem } from "@/tests/integracao/fabrica"

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(bsb("2026-10-06T12:00"))
})
afterEach(() => {
  vi.useRealTimers()
})

describe("calendário (atualizarJornadaMotoristaNoCalendario)", () => {
  async function anaComViagemHoje() {
    const filial = await criarFilial()
    const ana = await criarMotorista(filial.id, { jornada: [{ dia: "2026-10-05", codigo: 3 }] })
    entrarComo("DESPACHANTE", filial.id)
    await criarViagemAvulsa(dadosViagem("V1", "2026-10-06T14:00", "2026-10-06T22:00"))
    return { filial, ana }
  }

  it("escalado no dia não pode ficar de Folga", async () => {
    const { ana } = await anaComViagemHoje()

    const resposta = await atualizarJornadaMotoristaNoCalendario(ana.id, "2026-10-06", 7)

    expect(resposta).toEqual({
      sucesso: false,
      erro: "Motorista escalado nesse dia não pode ficar de folga. Marque Interno ou Interjornada, ou tire ele da viagem.",
    })
    expect(await codigoNoDia(ana.id, "2026-10-06")).toBeNull()
  })

  it("escalado no dia pode ficar em Interjornada (12)", async () => {
    const { ana } = await anaComViagemHoje()

    expect(await atualizarJornadaMotoristaNoCalendario(ana.id, "2026-10-06", 12)).toEqual({ sucesso: true })
    expect(await codigoNoDia(ana.id, "2026-10-06")).toBe(12)
  })

  it("recusa código fora de 1 a 12", async () => {
    const { ana } = await anaComViagemHoje()

    expect(await atualizarJornadaMotoristaNoCalendario(ana.id, "2026-10-08", 13)).toEqual({
      sucesso: false,
      erro: "Código de jornada inválido.",
    })
  })

  it("não mexe em motorista de outra filial", async () => {
    const { ana } = await anaComViagemHoje()
    entrarComo("DESPACHANTE", (await criarFilial("Outra")).id)

    expect((await atualizarJornadaMotoristaNoCalendario(ana.id, "2026-10-08", 7)).sucesso).toBe(false)
    expect(await codigoNoDia(ana.id, "2026-10-08")).toBeNull()
  })
})

describe("import do Relatório de Jornada (atualizarJornadaRelatorio)", () => {
  /** Linha do relatório: dia de calendário e horários de Brasília. */
  function linha(matricula: number, dia: string, inicio: string, fim: string, diasSemFolga: number): RegistroJornadaRelatorio {
    return {
      matricula,
      nome: "ANA",
      dia: bsb(`${dia}T00:00`).toISOString(),
      inicioJornada: bsb(inicio).toISOString(),
      fimJornada: bsb(fim).toISOString(),
      diasSemFolga,
      diasSemFolgaRelatorio: diasSemFolga,
      correcao: null,
    }
  }

  it("grava o código e os horários de cada dia, por matrícula", async () => {
    const filial = await criarFilial()
    const ana = await criarMotorista(filial.id, { seva: 815 })
    entrarComo("DESPACHANTE", filial.id)

    const resposta = await atualizarJornadaRelatorio([
      linha(815, "2026-10-04", "2026-10-04T07:00", "2026-10-04T17:00", 2),
      linha(815, "2026-10-05", "2026-10-05T07:00", "2026-10-05T18:30", 3),
      linha(999, "2026-10-05", "2026-10-05T07:00", "2026-10-05T18:00", 1),
    ])

    expect(resposta).toMatchObject({ sucesso: true, resultado: { naoEncontrados: [999] } })
    expect(await codigoNoDia(ana.id, "2026-10-04")).toBe(2)
    expect(await codigoNoDia(ana.id, "2026-10-05")).toBe(3)
    const dia05 = await prisma.registroJornada.findFirstOrThrow({ where: { motoristaId: ana.id, codigo: 3 } })
    expect(dia05.fimJornada).toEqual(bsb("2026-10-05T18:30"))
  })

  it("Interjornada marcada à mão continua Interjornada, com os horários do relatório", async () => {
    const filial = await criarFilial()
    const ana = await criarMotorista(filial.id, { seva: 815, jornada: [{ dia: "2026-10-05", codigo: 12 }] })
    entrarComo("DESPACHANTE", filial.id)

    await atualizarJornadaRelatorio([linha(815, "2026-10-05", "2026-10-05T07:00", "2026-10-05T11:00", 4)])

    const registro = await prisma.registroJornada.findFirstOrThrow({ where: { motoristaId: ana.id } })
    expect(registro).toMatchObject({ codigo: 12, fimJornada: bsb("2026-10-05T11:00") })
  })

  it("Férias marcadas à mão não são sobrescritas", async () => {
    const filial = await criarFilial()
    const ana = await criarMotorista(filial.id, { seva: 815, jornada: [{ dia: "2026-10-05", codigo: 8 }] })
    entrarComo("DESPACHANTE", filial.id)

    await atualizarJornadaRelatorio([linha(815, "2026-10-05", "2026-10-05T07:00", "2026-10-05T11:00", 4)])

    expect(await codigoNoDia(ana.id, "2026-10-05")).toBe(8)
  })

  it("o fim de jornada importado gera o aviso de descanso na viagem seguinte já gravada", async () => {
    const filial = await criarFilial()
    const ana = await criarMotorista(filial.id, { seva: 815, jornada: [{ dia: "2026-10-05", codigo: 2 }] })
    entrarComo("DESPACHANTE", filial.id)
    await criarViagemAvulsa(dadosViagem("V1", "2026-10-07T08:00", "2026-10-07T18:00"))
    expect((await prisma.viagem.findFirstOrThrow()).motoristaId).toBe(ana.id)

    // Parou 21:30 de 06/10: só livre 08:30, depois da viagem das 08:00.
    await atualizarJornadaRelatorio([linha(815, "2026-10-06", "2026-10-06T10:00", "2026-10-06T21:30", 3)])

    expect((await prisma.viagem.findFirstOrThrow()).avisoInterjornada).toBe(
      "Interjornada: motorista disponível só a partir de 07/10 08:30, 30min depois do horário da viagem (10.5h de descanso até a viagem, mínimo 11h).",
    )
  })
})
