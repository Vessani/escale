import { describe, expect, it } from "vitest"
import {
  alternarStatusNoFiltro,
  filtrarPorStatusDashboard,
  hrefDoFiltro,
  lerFiltroStatusDashboard,
  organizarViagensDoDashboard,
  pendenciaDeOutroDia,
  resumoPorTurno,
} from "./dashboard.service"

type Status = "INICIADA" | "FINALIZADA" | "CANCELADA" | "CRIADA" | "RETORNANDO" | "POSTERGADA"
const v = (id: number, status: Status, inicio: string) => ({ id, status, inicioPrevisto: new Date(`${inicio}:00-03:00`) })

describe("organizarViagensDoDashboard", () => {
  const viagens = [
    v(1, "FINALIZADA", "2026-09-30T05:00"),
    v(2, "INICIADA", "2026-09-30T07:00"),
    v(3, "CANCELADA", "2026-09-30T06:00"),
    v(4, "CRIADA", "2026-09-30T06:30"),
    v(5, "RETORNANDO", "2026-09-29T20:00"),
  ]

  it("a lista só tem as ativas (finalizada e cancelada viram só contador), em ordem de início", () => {
    const { ativas } = organizarViagensDoDashboard(viagens)
    expect(ativas.map((viagem) => viagem.id)).toEqual([5, 4, 2])
  })

  it("a contagem é do dia inteiro, encerradas inclusive", () => {
    const { contagem } = organizarViagensDoDashboard(viagens)
    expect(contagem).toMatchObject({ FINALIZADA: 1, INICIADA: 1, CANCELADA: 1, CRIADA: 1, RETORNANDO: 1 })
  })
})

describe("resumoPorTurno", () => {
  const inicioDia = new Date("2026-09-30T00:00:00-03:00")
  const fimDia = new Date("2026-09-30T23:59:59.999-03:00")
  const t = (status: Status, turno: "MANHA" | "NOITE", inicio: string, entregas: number) => ({
    status,
    turno,
    inicioPrevisto: new Date(`${inicio}:00-03:00`),
    entregas: Array.from({ length: entregas }),
  })

  it("conta viagens e entregas por turno; cancelada e retorno de ontem ficam fora; finalizada conta (fez parte da programação)", () => {
    const resumo = resumoPorTurno(
      [
        t("CRIADA", "MANHA", "2026-09-30T06:00", 2),
        t("FINALIZADA", "MANHA", "2026-09-30T08:00", 3),
        t("CANCELADA", "MANHA", "2026-09-30T09:00", 4),
        t("INICIADA", "NOITE", "2026-09-30T18:00", 1),
        t("POSTERGADA", "NOITE", "2026-09-30T22:00", 2),
        t("RETORNANDO", "NOITE", "2026-09-29T20:00", 5),
      ],
      inicioDia,
      fimDia,
    )
    expect(resumo.dia).toEqual({ viagens: 2, entregas: 5 })
    expect(resumo.noite).toEqual({ viagens: 2, entregas: 3 })
    expect(resumo.total).toEqual({ viagens: 4, entregas: 8 })
  })
})

describe("pendenciaDeOutroDia", () => {
  const hoje = new Date("2026-10-05T03:00:00Z") // 05/10 00:00 em Brasília
  const v = (status: string, inicio: string, fim: string, saida: string | null = null) =>
    ({ status, inicioPrevisto: new Date(inicio), fimPrevisto: new Date(fim), horarioRealSaida: saida && new Date(saida) }) as never

  it("saiu em 01/10 e não encerrou: desde a saída; atrasada quando o fim previsto passou", () => {
    expect(pendenciaDeOutroDia(v("INICIADA", "2026-10-01T13:00:00Z", "2026-10-01T23:00:00Z", "2026-10-01T13:15:00Z"), hoje)).toEqual({
      tipo: "EM_ANDAMENTO",
      desde: new Date("2026-10-01T13:15:00Z"),
      atrasada: true,
    })
    // viagem longa planejada até amanhã: marca a data, sem atraso
    expect(pendenciaDeOutroDia(v("RETORNANDO", "2026-10-04T13:00:00Z", "2026-10-06T13:00:00Z"), hoje)).toMatchObject({
      tipo: "EM_ANDAMENTO",
      atrasada: false,
    })
  })

  it("não saiu quando devia: Criada/Alocada/Postergada com início antes do dia", () => {
    expect(pendenciaDeOutroDia(v("ALOCADA", "2026-10-01T13:00:00Z", "2026-10-01T23:00:00Z"), hoje)).toEqual({
      tipo: "NAO_SAIU",
      desde: new Date("2026-10-01T13:00:00Z"),
    })
    expect(pendenciaDeOutroDia(v("CRIADA", "2026-10-04T23:00:00Z", "2026-10-05T09:00:00Z"), hoje)).toMatchObject({ tipo: "NAO_SAIU" })
  })

  it("do próprio dia ou encerrada: sem marca", () => {
    expect(pendenciaDeOutroDia(v("INICIADA", "2026-10-05T10:00:00Z", "2026-10-05T20:00:00Z", "2026-10-05T10:05:00Z"), hoje)).toBeNull()
    expect(pendenciaDeOutroDia(v("ALOCADA", "2026-10-05T10:00:00Z", "2026-10-05T20:00:00Z"), hoje)).toBeNull()
    expect(pendenciaDeOutroDia(v("FINALIZADA", "2026-10-01T13:00:00Z", "2026-10-01T23:00:00Z"), hoje)).toBeNull()
  })
})

describe("filtro de status do Dashboard", () => {
  it("lê a URL na ordem padrão, sem repetidos, ignorando encerradas e lixo", () => {
    expect(lerFiltroStatusDashboard("retornando,INICIADA,INICIADA,FINALIZADA,xyz")).toEqual(["INICIADA", "RETORNANDO"])
    expect(lerFiltroStatusDashboard(["RETORNANDO", "CRIADA"])).toEqual(["CRIADA", "RETORNANDO"])
    expect(lerFiltroStatusDashboard(undefined)).toEqual([])
    expect(lerFiltroStatusDashboard("")).toEqual([])
  })

  it("liga e desliga um status", () => {
    expect(alternarStatusNoFiltro(["RETORNANDO"], "INICIADA")).toEqual(["INICIADA", "RETORNANDO"])
    expect(alternarStatusNoFiltro(["INICIADA", "RETORNANDO"], "INICIADA")).toEqual(["RETORNANDO"])
  })

  it("monta a URL mantendo o dia; sem nada, volta pra raiz", () => {
    expect(hrefDoFiltro(["INICIADA", "RETORNANDO"], "2026-12-10")).toBe("/?data=2026-12-10&status=INICIADA,RETORNANDO")
    expect(hrefDoFiltro(["INICIADA"])).toBe("/?status=INICIADA")
    expect(hrefDoFiltro([], "2026-12-10")).toBe("/?data=2026-12-10")
    expect(hrefDoFiltro([])).toBe("/")
  })

  it("filtra as viagens; sem filtro, todas", () => {
    const viagens = [{ status: "INICIADA" as const }, { status: "ALOCADA" as const }, { status: "RETORNANDO" as const }]
    expect(filtrarPorStatusDashboard(viagens, ["INICIADA", "RETORNANDO"]).map((v) => v.status)).toEqual(["INICIADA", "RETORNANDO"])
    expect(filtrarPorStatusDashboard(viagens, [])).toHaveLength(3)
  })
})
