import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { FiltroStatusDashboard } from "./filtro-status"

/**
 * HTML do filtro como o servidor manda (é um componente de servidor, só links).
 * Cada botão vira { texto, href, ligado } pra comparar sem depender do markup.
 */
function botoes(...props: Parameters<typeof FiltroStatusDashboard>) {
  const html = renderToStaticMarkup(FiltroStatusDashboard(...props))
  return [...html.matchAll(/<a ([^>]*)>(.*?)<\/a>/g)].map(([, atributos, conteudo]) => ({
    texto: conteudo.replace(/<[^>]+>/g, ""),
    href: /href="([^"]*)"/.exec(atributos)?.[1].replace(/&amp;/g, "&"),
    ligado: /aria-pressed="true"|aria-current="true"/.test(atributos),
  }))
}

const CONTAGEM = { CRIADA: 1, ALOCADA: 3, INICIADA: 2, RETORNANDO: 4 }

describe("FiltroStatusDashboard", () => {
  it("sem filtro: Todas ligado, um botão por status ativo com a quantidade", () => {
    expect(botoes({ filtro: [], contagem: CONTAGEM, data: undefined })).toEqual([
      { texto: "Todas", href: "/", ligado: true },
      { texto: "Criadas1", href: "/?status=CRIADA", ligado: false },
      { texto: "Alocadas3", href: "/?status=ALOCADA", ligado: false },
      { texto: "Iniciadas2", href: "/?status=INICIADA", ligado: false },
      { texto: "Retornando4", href: "/?status=RETORNANDO", ligado: false },
      { texto: "Postergadas0", href: "/?status=POSTERGADA", ligado: false },
    ])
  })

  it("com Iniciadas ligado: o link de Iniciadas desliga, o de Retornando soma, e o dia escolhido vai junto", () => {
    const resultado = botoes({ filtro: ["INICIADA"], contagem: CONTAGEM, data: "2026-10-06" })
    const porTexto = Object.fromEntries(resultado.map((botao) => [botao.texto.replace(/\d+$/, ""), botao]))

    expect(porTexto.Todas).toEqual({ texto: "Todas", href: "/?data=2026-10-06", ligado: false })
    expect(porTexto.Iniciadas).toMatchObject({ href: "/?data=2026-10-06", ligado: true })
    expect(porTexto.Retornando).toMatchObject({ href: "/?data=2026-10-06&status=INICIADA,RETORNANDO", ligado: false })
  })

  it("some no modo TV", () => {
    expect(renderToStaticMarkup(FiltroStatusDashboard({ filtro: [], contagem: {}, data: undefined }))).toMatch(
      /^<nav aria-label="Filtrar por status" class="fora-do-modo-tv /,
    )
  })
})
