import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import AlocacaoViagensClient from "./viagens-alocacao-client"
import { editarViagem } from "@/lib/actions/viagens"
import type { MotoristaCompativel, ViagemAlocacao } from "@/lib/types/alocacao"

const refresh = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))
vi.mock("@/lib/actions/viagens", () => ({ editarViagem: vi.fn() }))

function motorista(id: number, nome: string, parcial: Partial<MotoristaCompativel> = {}): MotoristaCompativel {
  return {
    id,
    nome,
    tipo: "MOTORISTA",
    diasDisponiveis: 4,
    turno: "MANHA",
    horarioHabitual: "07:00",
    proximoInicioDisponivel: null,
    liberadoEm: null,
    avisoDescanso: null,
    ...parcial,
  }
}

const ANA = motorista(1, "ANA")
const BRUNO = motorista(2, "BRUNO")
// Livre 07:30 pra viagem das 08:00: checklist reduzido.
const CARLOS = motorista(3, "CARLOS", {
  liberadoEm: "2026-10-07T10:30:00.000Z",
  avisoDescanso: "Checklist reduzido: motorista termina o descanso às 07/10 07:30, 30min antes da viagem (ideal: 1h).",
})

function viagem(id: number, parcial: Partial<ViagemAlocacao> = {}): ViagemAlocacao {
  return {
    id,
    numViagem: `V${id}`,
    carreta: "CAR0001",
    cavalo: "CAV0001",
    tanque: "TQ1",
    diasViagem: 1,
    inicioPrevisto: "2026-10-07T11:00:00.000Z",
    fimPrevisto: "2026-10-07T21:00:00.000Z",
    turno: "MANHA",
    produto: "CO2",
    motoristaId: null,
    integracaoExigida: null,
    entregas: [
      {
        id: 9,
        dataEntrega: "2026-10-07T13:00:00.000Z",
        cliente: "Cliente",
        cidade: "Campinas",
        uf: "SP",
        kg: 1,
        m3: 1,
        obs: "",
        sapcode: "",
        codewhite: "",
      },
    ],
    motoristaSugerido: { id: 1, nome: "ANA" },
    motoristasCompativeis: [ANA, BRUNO, CARLOS],
    avisoInterjornada: null,
    avisoFrotaIndisponivel: null,
    avisoFrotaProdutoIncompativel: null,
    ...parcial,
  }
}

beforeEach(() => {
  vi.mocked(editarViagem).mockReset()
  refresh.mockReset()
})

describe("tela de Alocação", () => {
  it("sem pendências, diz que está tudo alocado", () => {
    render(<AlocacaoViagensClient viagens={[]} />)
    expect(screen.getByText("Nenhuma viagem pendente")).toBeInTheDocument()
  })

  it("já vem com o sugerido escolhido e Alocar grava o motorista com os dados da viagem", async () => {
    vi.mocked(editarViagem).mockResolvedValue({ sucesso: true })
    render(<AlocacaoViagensClient viagens={[viagem(10)]} />)

    expect(screen.getByRole("combobox")).toHaveTextContent("Ana")
    await userEvent.setup().click(screen.getByRole("button", { name: "Alocar" }))

    expect(editarViagem).toHaveBeenCalledWith(10, expect.objectContaining({ numViagem: "V10", motoristaId: 1, produto: "CO2" }))
    expect(await screen.findByText("Viagem V10 alocada com sucesso.")).toBeInTheDocument()
    expect(refresh).toHaveBeenCalled()
  })

  it("escolher quem tem checklist reduzido mostra o aviso dele, e dá pra voltar pra sugestão", async () => {
    const usuario = userEvent.setup()
    render(<AlocacaoViagensClient viagens={[viagem(10)]} />)

    await usuario.click(screen.getByRole("combobox"))
    await usuario.click(await screen.findByRole("option", { name: /Carlos/ }))

    expect(screen.getByText(/^Checklist reduzido: motorista termina o descanso às 07\/10 07:30/)).toBeInTheDocument()
    await usuario.click(screen.getByRole("button", { name: "usar sugestão" }))
    expect(screen.getByRole("combobox")).toHaveTextContent("Ana")
    expect(screen.queryByText(/^Checklist reduzido/)).not.toBeInTheDocument()
  })

  it("quem está escolhido numa viagem no mesmo horário some da lista da outra", async () => {
    const usuario = userEvent.setup()
    render(<AlocacaoViagensClient viagens={[viagem(10), viagem(20, { motoristaSugerido: { id: 2, nome: "BRUNO" } })]} />)

    const [, seletorDaSegunda] = screen.getAllByRole("combobox")
    await usuario.click(seletorDaSegunda)

    expect(await screen.findByRole("option", { name: /Bruno/ })).toBeInTheDocument()
    expect(screen.queryByRole("option", { name: /Ana/ })).not.toBeInTheDocument()
  })

  it("viagem antiga sem produto não salva: pede pra editar primeiro", async () => {
    render(<AlocacaoViagensClient viagens={[viagem(10, { produto: null })]} />)

    await userEvent.setup().click(screen.getByRole("button", { name: "Alocar" }))

    expect(screen.getByText(/ainda não tem produto definido/)).toBeInTheDocument()
    expect(editarViagem).not.toHaveBeenCalled()
  })

  it("sem nenhum compatível, avisa e não deixa alocar", () => {
    render(<AlocacaoViagensClient viagens={[viagem(10, { motoristasCompativeis: [], motoristaSugerido: null })]} />)

    expect(screen.getByText(/Nenhum motorista compatível/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Alocar" })).toBeDisabled()
  })

  it("erro do servidor aparece na tela", async () => {
    vi.mocked(editarViagem).mockResolvedValue({ sucesso: false, erro: "Motorista sem integração do cliente." })
    render(<AlocacaoViagensClient viagens={[viagem(10)]} />)

    await userEvent.setup().click(screen.getByRole("button", { name: "Alocar" }))

    expect(await screen.findByText("Motorista sem integração do cliente.")).toBeInTheDocument()
    expect(refresh).not.toHaveBeenCalled()
  })
})
