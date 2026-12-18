import { describe, expect, it } from "vitest"
import { esquemaSolicitacaoMotorista } from "./estouro-jornada"

const pedido = (parcial: Record<string, unknown> = {}) => ({
  viagemId: null,
  minutosExtras: 60,
  motivo: "Cliente ABC só libera a descarga às 19h",
  ...parcial,
})

describe("esquemaSolicitacaoMotorista", () => {
  it("aceita o motivo escrito por quem pede", () => {
    expect(esquemaSolicitacaoMotorista.parse(pedido()).motivo).toBe("Cliente ABC só libera a descarga às 19h")
  })

  it("recusa sem motivo, curto demais ou acima de 300 caracteres", () => {
    expect(esquemaSolicitacaoMotorista.safeParse(pedido({ motivo: undefined })).success).toBe(false)
    expect(esquemaSolicitacaoMotorista.safeParse(pedido({ motivo: "Trânsito" })).success).toBe(false)
    expect(esquemaSolicitacaoMotorista.safeParse(pedido({ motivo: "x".repeat(301) })).success).toBe(false)
    // As opções fixas antigas não valem mais como lista.
    expect(esquemaSolicitacaoMotorista.safeParse(pedido({ motivo: ["ABASTECER"] })).success).toBe(false)
  })

  it("horas extras: só de 30 em 30 minutos, até 2h", () => {
    expect(esquemaSolicitacaoMotorista.safeParse(pedido({ minutosExtras: 120 })).success).toBe(true)
    expect(esquemaSolicitacaoMotorista.safeParse(pedido({ minutosExtras: 150 })).success).toBe(false)
    expect(esquemaSolicitacaoMotorista.safeParse(pedido({ minutosExtras: 45 })).success).toBe(false)
  })
})
