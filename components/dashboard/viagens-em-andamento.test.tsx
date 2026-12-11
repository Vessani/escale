import { render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { ViagensEmAndamentoCards, ViagensEmAndamentoTabela } from "./viagens-em-andamento"
import type { ItemDashboard } from "@/lib/queries/dashboard"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("@/lib/actions/viagens", () => ({ atualizarStatusViagem: vi.fn(), atualizarSaidaReal: vi.fn() }))

function item(parcial: Partial<ItemDashboard["viagem"]> = {}, pendencia: ItemDashboard["pendencia"] = null): ItemDashboard {
  return {
    pendencia,
    viagem: {
      id: 1,
      numViagem: "V100",
      status: "ALOCADA",
      cavalo: "ABC1234",
      carreta: "XYZ9876",
      inicioPrevisto: "2026-10-06T11:00:00.000Z",
      fimPrevisto: "2026-10-06T21:00:00.000Z",
      horarioRealSaida: null,
      motivoAtraso: null,
      avisoInterjornada: null,
      avisoFrotaIndisponivel: null,
      avisoFrotaProdutoIncompativel: null,
      problemaMecanico: null,
      motorista: { nome: "ANA", tipo: "MOTORISTA" },
      motoristaAcompanhante: null,
      entregas: [
        { cidade: "Campinas", uf: "SP", cliente: "Cliente A", dataEntrega: "2026-10-06T13:00:00.000Z", sapcode: "1", codewhite: "2" },
      ],
      ...parcial,
    },
  } as unknown as ItemDashboard
}

describe("viagens em andamento do Dashboard", () => {
  it("uma linha por viagem, com motorista, número e status", () => {
    render(<ViagensEmAndamentoTabela itens={[item(), item({ id: 2, numViagem: "V200", status: "INICIADA" })]} diaMostrado="2026-10-06" />)

    const linhas = screen.getAllByRole("row").slice(1)
    expect(linhas).toHaveLength(2)
    expect(within(linhas[0]).getByTitle("ANA")).toHaveTextContent("Ana")
    expect(within(linhas[0]).getByText("V100")).toBeInTheDocument()
    expect(within(linhas[1]).getByRole("combobox", { name: "Status da viagem" })).toHaveTextContent("Iniciada")
  })

  it("sinaliza descanso, problema mecânico e falta de motorista, com o detalhe no título", () => {
    render(
      <ViagensEmAndamentoTabela
        itens={[
          item({
            avisoInterjornada: "Checklist reduzido: motorista termina o descanso às 06/10 07:30, 30min antes da viagem (ideal: 1h).",
          }),
          item({ id: 2, numViagem: "V200", motorista: null, problemaMecanico: "Pneu furado" }),
        ]}
        diaMostrado="2026-10-06"
      />,
    )

    // O detalhe fica no title do alerta (passar o mouse), o texto curto na célula.
    const alerta = (texto: string) => screen.getByText(texto).closest('[data-slot="alert"]')
    expect(alerta("Interjornada")).toHaveAttribute("title", expect.stringMatching(/^Checklist reduzido/))
    expect(screen.getByText("Sem motorista")).toBeInTheDocument()
    expect(alerta("Problema mecânico")).toHaveAttribute("title", "Pneu furado")
  })

  it("viagem de outro dia: mostra a data no início e a pendência", () => {
    render(
      <ViagensEmAndamentoTabela
        itens={[
          item({ inicioPrevisto: "2026-10-05T11:00:00.000Z" }, {
            tipo: "NAO_SAIU",
            desde: "2026-10-05T11:00:00.000Z",
            atrasada: false,
          } as never),
        ]}
        diaMostrado="2026-10-06"
      />,
    )

    expect(screen.getByText(/Não saiu \(05\/10\)/)).toBeInTheDocument()
    expect(screen.getByTitle(/05\/10\/2026/)).toHaveTextContent("05/10")
  })

  it("no celular, cada viagem vira um cartão com o link da ordem de viagem", () => {
    render(<ViagensEmAndamentoCards itens={[item()]} />)

    expect(screen.getByRole("link", { name: "Baixar ordem de viagem (Excel)" })).toHaveAttribute("href", "/api/viagens/1/excel")
  })
})
