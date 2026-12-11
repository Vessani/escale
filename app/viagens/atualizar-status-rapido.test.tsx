import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import AtualizarStatusRapido from "./atualizar-status-rapido"
import { atualizarStatusViagem } from "@/lib/actions/viagens"
import { STATUS_ALTERAVEIS_NO_DASHBOARD } from "@/lib/services/dashboard.service"

const refresh = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))
vi.mock("@/lib/actions/viagens", () => ({ atualizarStatusViagem: vi.fn() }))

function renderizar(statusAtual: "ALOCADA" | "INICIADA" = "ALOCADA") {
  render(
    <AtualizarStatusRapido
      viagemId={7}
      statusAtual={statusAtual}
      inicioPrevisto="2026-10-06T11:00:00.000Z"
      fimPrevisto="2026-10-06T21:00:00.000Z"
      opcoesPermitidas={STATUS_ALTERAVEIS_NO_DASHBOARD}
    />,
  )
}

async function escolher(status: string) {
  const usuario = userEvent.setup()
  await usuario.click(screen.getByRole("combobox", { name: "Status da viagem" }))
  await usuario.click(await screen.findByRole("option", { name: status }))
  return usuario
}

beforeEach(() => {
  vi.mocked(atualizarStatusViagem).mockReset()
  refresh.mockReset()
})

describe("AtualizarStatusRapido", () => {
  it("mostra o status atual como etiqueta do seletor", () => {
    renderizar("INICIADA")
    expect(screen.getByRole("combobox", { name: "Status da viagem" })).toHaveTextContent("Iniciada")
  })

  it("no Dashboard, Criada e Alocada aparecem mas não podem ser escolhidas", async () => {
    renderizar("INICIADA")
    await userEvent.setup().click(screen.getByRole("combobox", { name: "Status da viagem" }))

    expect(await screen.findByRole("option", { name: "Cancelada" })).not.toHaveAttribute("aria-disabled", "true")
    expect(screen.queryByRole("option", { name: "Alocada" })).not.toBeInTheDocument()
  })

  it("cancelar chama a action e atualiza a tela", async () => {
    vi.mocked(atualizarStatusViagem).mockResolvedValue({ sucesso: true })
    renderizar()

    await escolher("Cancelada")

    expect(atualizarStatusViagem).toHaveBeenCalledWith(7, "CANCELADA", undefined)
    expect(refresh).toHaveBeenCalled()
  })

  it("erro da action aparece na tela, sem atualizar", async () => {
    vi.mocked(atualizarStatusViagem).mockResolvedValue({ sucesso: false, erro: "Viagem não encontrada." })
    renderizar()

    await escolher("Cancelada")

    expect(await screen.findByText("Viagem não encontrada.")).toBeInTheDocument()
    expect(refresh).not.toHaveBeenCalled()
  })

  it("servidor fora do ar vira mensagem, não página de erro", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.mocked(atualizarStatusViagem).mockRejectedValue(new TypeError("Failed to fetch"))
    renderizar()

    await escolher("Cancelada")

    expect(await screen.findByText(/Sem conexão com o servidor/)).toBeInTheDocument()
  })

  it("postergar abre o diálogo com as datas e só grava ao confirmar", async () => {
    vi.mocked(atualizarStatusViagem).mockResolvedValue({ sucesso: true })
    renderizar()

    const usuario = await escolher("Postergada")

    expect(await screen.findByRole("dialog", { name: "Postergar viagem" })).toBeInTheDocument()
    expect(atualizarStatusViagem).not.toHaveBeenCalled()
    await usuario.click(screen.getByRole("button", { name: "Confirmar nova data" }))
    expect(atualizarStatusViagem).toHaveBeenCalledWith(7, "POSTERGADA", {
      inicioPrevisto: "2026-10-06T08:00",
      fimPrevisto: "2026-10-06T18:00",
    })
  })

  it("cancelar o diálogo de postergar volta o seletor pro status real", async () => {
    renderizar()

    const usuario = await escolher("Postergada")
    await usuario.click(await screen.findByRole("button", { name: "Cancelar" }))

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(screen.getByRole("combobox", { name: "Status da viagem" })).toHaveTextContent("Alocada")
    expect(atualizarStatusViagem).not.toHaveBeenCalled()
  })
})
