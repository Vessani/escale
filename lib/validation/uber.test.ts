import { describe, expect, it } from "vitest"
import { esquemaUberEscalador, esquemaUberMotorista } from "./uber"

const pedido = (parcial: Record<string, unknown> = {}) => ({
  viagemId: null,
  origem: "Posto Graal",
  destino: "Hotel Ibis",
  motivo: "Carreta na oficina, voltar ao hotel",
  ...parcial,
})

describe("esquemaUberMotorista", () => {
  it("aceita origem, destino e o motivo escrito por quem pede", () => {
    expect(esquemaUberMotorista.safeParse(pedido()).success).toBe(true)
  })

  it("motivo: obrigatório, de 10 a 300 caracteres", () => {
    expect(esquemaUberMotorista.safeParse(pedido({ motivo: undefined })).success).toBe(false)
    expect(esquemaUberMotorista.safeParse(pedido({ motivo: "   " })).success).toBe(false)
    const curto = esquemaUberMotorista.safeParse(pedido({ motivo: "Pernoite" }))
    expect(curto.success).toBe(false)
    expect(curto.error?.issues[0].message).toBe("Descreva o motivo (pelo menos 10 caracteres).")
    expect(esquemaUberMotorista.safeParse(pedido({ motivo: "x".repeat(300) })).success).toBe(true)
    expect(esquemaUberMotorista.safeParse(pedido({ motivo: "x".repeat(301) })).success).toBe(false)
  })

  it("motivo: tira os espaços das pontas e junta os repetidos (não conta pro mínimo)", () => {
    expect(esquemaUberMotorista.parse(pedido({ motivo: "  Voltar   ao\n\nhotel  " })).motivo).toBe("Voltar ao hotel")
    expect(esquemaUberMotorista.safeParse(pedido({ motivo: "a          b" })).success).toBe(false)
  })

  it("origem e destino: obrigatórios, até 150 caracteres e diferentes entre si", () => {
    expect(esquemaUberMotorista.safeParse(pedido({ origem: "  " })).success).toBe(false)
    expect(esquemaUberMotorista.safeParse(pedido({ destino: "x".repeat(151) })).success).toBe(false)
    const iguais = esquemaUberMotorista.safeParse(pedido({ origem: "Base Joinville", destino: " base joinville " }))
    expect(iguais.success).toBe(false)
    expect(iguais.error?.issues[0].message).toBe("Origem e destino estão iguais.")
  })

  it("tira os espaços das pontas", () => {
    expect(esquemaUberMotorista.parse(pedido({ origem: "  Posto Graal  " })).origem).toBe("Posto Graal")
  })
})

describe("esquemaUberEscalador", () => {
  it("exige o motorista", () => {
    expect(esquemaUberEscalador.safeParse(pedido()).success).toBe(false)
    expect(esquemaUberEscalador.safeParse(pedido({ motoristaId: 7 })).success).toBe(true)
  })
})
