import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useForm, useWatch } from "react-hook-form"
import { describe, expect, it } from "vitest"
import { Form } from "@/components/ui/form"
import EntregasFieldArray from "./entregas-field-array"

type Entrega = { id?: number; cliente: string; sapcode: string; codewhite: string }

/** Como na edição: viagem já criada, com uma parada salva (id). */
function Edicao({ entregasComChegada = [] }: { entregasComChegada?: number[] }) {
  const form = useForm<{ entregas: Entrega[] }>({
    defaultValues: { entregas: [{ id: 10, cliente: "CLIENTE A", sapcode: "123", codewhite: "456" }] },
  })
  const entregas = useWatch({ control: form.control, name: "entregas" })
  return (
    <Form {...form}>
      <EntregasFieldArray control={form.control} entregasComChegada={entregasComChegada} />
      <output data-testid="valores">{JSON.stringify(entregas)}</output>
    </Form>
  )
}

describe("EntregasFieldArray", () => {
  it("parada nova numa viagem já criada recebe SAP Code e Code White", async () => {
    const usuario = userEvent.setup()
    render(<Edicao />)

    await usuario.click(screen.getByRole("button", { name: /Nova Parada/ }))

    const sap = screen.getAllByPlaceholderText("Código SAP")
    const white = screen.getAllByPlaceholderText("Código CW")
    expect(sap).toHaveLength(2)
    expect(white).toHaveLength(2)

    await usuario.type(sap[1], "789")
    await usuario.type(white[1], "321")
    const valores = JSON.parse(screen.getByTestId("valores").textContent!) as Entrega[]
    expect(valores[1]).toMatchObject({ sapcode: "789", codewhite: "321" })
  })

  it("parada com chegada registrada: códigos à mostra, mas travados", () => {
    render(<Edicao entregasComChegada={[10]} />)
    const parada = screen.getByText("Parada 1").parentElement!
    expect(within(parada).getByPlaceholderText("Código SAP")).toHaveAttribute("readonly")
    expect(within(parada).getByPlaceholderText("Código CW")).toHaveAttribute("readonly")
  })
})
