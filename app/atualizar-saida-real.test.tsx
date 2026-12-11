import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import AtualizarSaidaReal from "./atualizar-saida-real"
import { atualizarSaidaReal } from "@/lib/actions/viagens"

const refresh = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))
vi.mock("@/lib/actions/viagens", () => ({ atualizarSaidaReal: vi.fn() }))

// Viagem prevista pras 08:00 de Brasília.
const INICIO = "2026-10-06T11:00:00.000Z"

beforeEach(() => {
  vi.mocked(atualizarSaidaReal).mockReset()
  refresh.mockReset()
})

describe("AtualizarSaidaReal", () => {
  it("sem saída registrada, mostra o botão de registrar", () => {
    render(<AtualizarSaidaReal viagemId={3} inicioPrevisto={INICIO} horarioRealSaidaInicial={null} motivoAtrasoInicial={null} />)
    expect(screen.getByRole("button", { name: /Registrar saída/ })).toBeInTheDocument()
  })

  it("saída atrasada mostra a hora e o atraso; dentro da tolerância, não destaca", () => {
    const { unmount } = render(
      <AtualizarSaidaReal
        viagemId={3}
        inicioPrevisto={INICIO}
        horarioRealSaidaInicial="2026-10-06T12:10:00.000Z"
        motivoAtrasoInicial="Troca de frota"
      />,
    )
    expect(screen.getByRole("button", { name: "Editar saída real" })).toHaveTextContent("09:10")
    expect(screen.getByText("+1h 10")).toBeInTheDocument()
    expect(screen.getByText("Troca de frota")).toBeInTheDocument()
    unmount()

    render(
      <AtualizarSaidaReal
        viagemId={3}
        inicioPrevisto={INICIO}
        horarioRealSaidaInicial="2026-10-06T11:05:00.000Z"
        motivoAtrasoInicial={null}
      />,
    )
    expect(screen.getByText("+5 min")).toHaveAttribute("title", expect.stringMatching(/^No horário/))
  })

  it("registrar: digita horário e motivo, salva e atualiza a tela", async () => {
    vi.mocked(atualizarSaidaReal).mockResolvedValue({ sucesso: true })
    const usuario = userEvent.setup()
    render(<AtualizarSaidaReal viagemId={3} inicioPrevisto={INICIO} horarioRealSaidaInicial={null} motivoAtrasoInicial={null} />)

    await usuario.click(screen.getByRole("button", { name: /Registrar saída/ }))
    const campoHorario = await screen.findByLabelText("Saída real")
    await usuario.clear(campoHorario)
    await usuario.type(campoHorario, "2026-10-06T08:40")
    // Passou da tolerância: o campo vira "Motivo do atraso".
    await usuario.type(screen.getByLabelText("Motivo do atraso"), "Fila no cliente")
    await usuario.click(screen.getByRole("button", { name: "Salvar" }))

    expect(atualizarSaidaReal).toHaveBeenCalledWith(3, { horarioRealSaida: "2026-10-06T08:40", motivoAtraso: "Fila no cliente" })
    expect(refresh).toHaveBeenCalled()
  })

  it("Agora preenche a hora atual", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-10-06T11:20:00.000Z"))
    const usuario = userEvent.setup()
    render(<AtualizarSaidaReal viagemId={3} inicioPrevisto={INICIO} horarioRealSaidaInicial={null} motivoAtrasoInicial={null} />)

    await usuario.click(screen.getByRole("button", { name: /Registrar saída/ }))
    await usuario.click(await screen.findByRole("button", { name: "Agora" }))

    expect(screen.getByLabelText("Saída real")).toHaveValue("2026-10-06T08:20")
    vi.useRealTimers()
  })

  it("limpar apaga horário e motivo", async () => {
    vi.mocked(atualizarSaidaReal).mockResolvedValue({ sucesso: true })
    const usuario = userEvent.setup()
    render(
      <AtualizarSaidaReal
        viagemId={3}
        inicioPrevisto={INICIO}
        horarioRealSaidaInicial="2026-10-06T11:05:00.000Z"
        motivoAtrasoInicial="ok"
      />,
    )

    await usuario.click(screen.getByRole("button", { name: "Editar saída real" }))
    await usuario.click(await screen.findByRole("button", { name: "Limpar" }))

    expect(atualizarSaidaReal).toHaveBeenCalledWith(3, { horarioRealSaida: null, motivoAtraso: null })
  })
})
