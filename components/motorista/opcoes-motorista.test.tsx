import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { Select, SelectContent, SelectTrigger } from "@/components/ui/select"
import { OpcoesMotoristaPrincipal, ValorMotoristaSelecionado, type OpcaoMotorista } from "./opcoes-motorista"

const OPCOES: OpcaoMotorista[] = [
  {
    id: 1,
    nome: "CARLOS",
    tipo: "MOTORISTA",
    situacao: "SEM_DESCANSO",
    motivo: "Descanso até 07/10 09:00 (viagem a partir de 07/10 10:00)",
  },
  { id: 2, nome: "ANA", tipo: "MOTORISTA", situacao: "OK", motivo: "Checklist reduzido: descanso até 07/10 07:30" },
  { id: 3, nome: "BRUNO", tipo: "MOTORISTA", situacao: "OK", motivo: "5 dias disponíveis" },
  { id: 4, nome: "DIEGO", tipo: "MOTORISTA", situacao: "FORA_DA_REGRA", motivo: "Interjornada em 07/10" },
  { id: 5, nome: "EDU", tipo: "TREINAMENTO", situacao: "OK", motivo: null },
]

/**
 * O seletor aberto, como o escalador vê ao clicar. Aberto, o Radix esconde o
 * resto da página do leitor de tela — por isso as consultas usam `hidden`.
 * Os nomes aparecem formatados (ANA → Ana, ver formatarNomeProprio).
 */
function abrir(selecionadoId: number | null = null) {
  render(
    <Select open value={selecionadoId === null ? undefined : String(selecionadoId)}>
      <SelectTrigger aria-label="Motorista">
        <ValorMotoristaSelecionado opcoes={OPCOES} selecionadoId={selecionadoId} mostrarSituacao placeholder="Escolha" />
      </SelectTrigger>
      <SelectContent>
        <OpcoesMotoristaPrincipal motoristas={OPCOES} selecionadoId={selecionadoId} />
      </SelectContent>
    </Select>,
  )
}

describe("seletor de motorista principal", () => {
  it("separa Disponíveis de Com restrição, cada grupo em ordem de gravidade e nome", () => {
    abrir()

    const [disponiveis, comRestricao] = screen.getAllByRole("group", { hidden: true })
    expect(
      within(disponiveis)
        .getAllByRole("option", { hidden: true })
        .map((opcao) => opcao.textContent),
    ).toEqual([expect.stringContaining("Ana"), expect.stringContaining("Bruno")])
    expect(
      within(comRestricao)
        .getAllByRole("option", { hidden: true })
        .map((opcao) => opcao.textContent),
    ).toEqual([expect.stringContaining("Carlos"), expect.stringContaining("Diego")])
  })

  it("mostra o motivo ao lado do nome (checklist reduzido, descanso, Interjornada)", () => {
    abrir()

    expect(screen.getByRole("option", { name: /Ana/, hidden: true })).toHaveTextContent("Checklist reduzido: descanso até 07/10 07:30")
    expect(screen.getByRole("option", { name: /Carlos/, hidden: true })).toHaveTextContent("Descanso até 07/10 09:00")
    expect(screen.getByRole("option", { name: /Diego/, hidden: true })).toHaveTextContent("Interjornada em 07/10")
  })

  it("quem está em treinamento não aparece como principal", () => {
    abrir()
    expect(screen.queryByRole("option", { name: /Edu/, hidden: true })).not.toBeInTheDocument()
  })

  it("mas aparece se já for o escolhido (viagem antiga), pra o seletor não ficar vazio", () => {
    abrir(5)
    expect(screen.getByRole("option", { name: /Edu/, hidden: true })).toBeInTheDocument()
  })

  it("sem ninguém escolhido, mostra o texto de escolher", () => {
    abrir()
    expect(screen.getByRole("combobox", { name: "Motorista", hidden: true })).toHaveTextContent("Escolha")
  })
})
