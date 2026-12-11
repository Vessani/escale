import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import CalendarioMotoristas from "./calendario-motoristas"
import { atualizarJornadaMotoristaNoCalendario } from "@/lib/actions/motoristas"

const roteador = { replace: vi.fn(), refresh: vi.fn() }
vi.mock("next/navigation", () => ({ useRouter: () => roteador }))
vi.mock("@/lib/actions/motoristas", () => ({ atualizarJornadaMotoristaNoCalendario: vi.fn(), deletarMotorista: vi.fn() }))

/** Coluna @db.Date como chega do servidor: meia-noite UTC do dia. */
const dia = (data: string) => `${data}T00:00:00.000Z`

const ANA = {
  id: 1,
  nome: "ANA",
  turno: "MANHA" as const,
  seva: 815,
  tipo: "MOTORISTA" as const,
  viagens: [
    {
      id: 50,
      numViagem: "V500",
      inicioPrevisto: "2026-10-07T11:00:00.000Z",
      fimPrevisto: "2026-10-07T21:00:00.000Z",
      status: "ALOCADA",
      finalizadoEm: null,
    },
  ],
  registrosJornada: [
    { data: dia("2026-10-05"), codigo: 2, inicioJornada: "2026-10-05T10:00:00.000Z", fimJornada: "2026-10-05T20:30:00.000Z" },
    { data: dia("2026-10-06"), codigo: 3, inicioJornada: null, fimJornada: null },
  ],
}
const BRUNO = {
  id: 2,
  nome: "BRUNO",
  turno: "NOITE" as const,
  seva: 816,
  tipo: "MOTORISTA" as const,
  viagens: [],
  registrosJornada: [{ data: dia("2026-10-06"), codigo: 12, inicioJornada: null, fimJornada: null }],
}

function renderizar() {
  render(
    <CalendarioMotoristas
      inicioParam="2026-10-05"
      hojeIso="2026-10-06T15:00:00.000Z"
      relatorioJornadaAteIso={null}
      dias={["2026-10-05", "2026-10-06", "2026-10-07"]}
      motoristas={[ANA, BRUNO]}
      podeExcluir={false}
    />,
  )
}

/** Linha do motorista na grade (pelo nome original, no title). */
function linhaDe(nome: string) {
  return screen.getByTitle(nome).closest("tr") as HTMLElement
}

beforeEach(() => {
  vi.mocked(atualizarJornadaMotoristaNoCalendario).mockReset()
  roteador.replace.mockReset()
  roteador.refresh.mockReset()
})

describe("calendário de motoristas", () => {
  it("mostra o código de cada dia, o de hoje em destaque, com Interjornada pelo nome", () => {
    renderizar()

    const ana = within(linhaDe("ANA"))
    expect(ana.getByText("Hoje: 3º dia")).toBeInTheDocument()
    expect(ana.getAllByTitle("Clique pra trocar o status do dia").map((botao) => botao.textContent)).toEqual(["2º dia", "3º dia", "4º dia"])
    expect(within(linhaDe("BRUNO")).getByText("Hoje: Interjornada")).toBeInTheDocument()
  })

  it("dia seguinte à Interjornada continua o ciclo, sem zerar", () => {
    renderizar()
    // Bruno: Interjornada em 06/10 sem nada antes → vale 1º dia → 07/10 é o 2º.
    expect(within(linhaDe("BRUNO")).getAllByTitle("Clique pra trocar o status do dia")[2]).toHaveTextContent("2º dia")
  })

  it("mostra a jornada real do relatório e a viagem do dia com o horário", () => {
    renderizar()
    const ana = within(linhaDe("ANA"))

    expect(ana.getByTitle("Jornada real (relatório de jornada)")).toHaveTextContent("07:00–17:30")
    expect(ana.getByRole("link", { name: /V500/ })).toHaveAttribute("title", "Viagem V500 · 08:00–18:00")
  })

  it("trocar o status do dia grava na hora e recarrega a grade", async () => {
    vi.mocked(atualizarJornadaMotoristaNoCalendario).mockResolvedValue({ sucesso: true })
    const usuario = userEvent.setup()
    renderizar()

    await usuario.click(within(linhaDe("ANA")).getAllByTitle("Clique pra trocar o status do dia")[2])
    const seletor = within(linhaDe("ANA")).getByRole("combobox")
    expect(within(seletor).getByRole("option", { name: "Interjornada" })).toBeInTheDocument()
    await usuario.selectOptions(seletor, "Interjornada")

    expect(atualizarJornadaMotoristaNoCalendario).toHaveBeenCalledWith(1, "2026-10-07", 12)
    expect(roteador.replace).toHaveBeenCalledWith("/motorista?inicio=2026-10-05")
    expect(roteador.refresh).toHaveBeenCalled()
  })

  it("recusa do servidor (ex. Folga com viagem) aparece na tela", async () => {
    const erro = "Motorista escalado nesse dia não pode ficar de folga. Marque Interno ou Interjornada, ou tire ele da viagem."
    vi.mocked(atualizarJornadaMotoristaNoCalendario).mockResolvedValue({ sucesso: false, erro })
    const usuario = userEvent.setup()
    renderizar()

    await usuario.click(within(linhaDe("ANA")).getAllByTitle("Clique pra trocar o status do dia")[2])
    await usuario.selectOptions(within(linhaDe("ANA")).getByRole("combobox"), "Folga")

    expect(await screen.findByText(erro)).toBeInTheDocument()
    expect(roteador.refresh).not.toHaveBeenCalled()
  })

  it("filtro 12 Interjornada deixa só quem está em interjornada hoje", async () => {
    const usuario = userEvent.setup()
    renderizar()

    await usuario.click(screen.getByRole("button", { name: "12 Interjornada" }))

    expect(screen.queryByTitle("ANA")).not.toBeInTheDocument()
    expect(screen.getByTitle("BRUNO")).toBeInTheDocument()
  })
})

describe("cabeçalho do calendário", () => {
  it("datas e dias da semana de Brasília, renderize onde renderizar (servidor em UTC ou navegador)", () => {
    renderizar()
    const cabecalhos = screen.getAllByRole("columnheader").slice(1)

    expect(cabecalhos.map((celula) => celula.textContent)).toEqual(["05/10seg", "06/10Hoje", "07/10qua"])
  })
})
