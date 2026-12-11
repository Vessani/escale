import { describe, expect, it } from "vitest"
import {
  completarFolgasDoRelatorio,
  calcularCodigoJornadaNoDia,
  diferencaEmDias,
  encontrarJornadaAnterior,
  mapearRegistrosJornada,
  obterStatusJornada,
  situacaoDoDia,
  posicaoNoCiclo,
  codigoTrabalhandoNoDia,
  viagemEhTrabalhoNoDia,
  type PontoRegistroJornada,
} from "@/lib/services/jornada.service"

const projetarCodigoNoDia = (registrosJornada: PontoRegistroJornada[], dia: Date, hoje: Date) =>
  situacaoDoDia({ registrosJornada }, dia, hoje).codigo

describe("jornada.service", () => {
  describe("situacaoDoDia", () => {
    const bsb = (iso: string) => new Date(`${iso}-03:00`)
    const hoje = bsb("2026-10-10T12:00:00")
    const dia = (d: string) => bsb(`2026-10-${d}T12:00:00`)
    const registro = (d: string, codigo: number, extra: Partial<PontoRegistroJornada> = {}): PontoRegistroJornada => ({
      data: bsb(`2026-10-${d}T00:00:00`),
      codigo,
      fimJornada: null,
      ...extra,
    })
    const jornada = (...registrosJornada: PontoRegistroJornada[]) => ({ registrosJornada })

    it("dia com horário do relatório vale o relatório", () => {
      const situacao = situacaoDoDia(jornada(registro("05", 3, { fimJornada: dia("05") })), dia("05"), hoje)

      expect(situacao).toEqual({ codigo: 3, fonte: "RELATORIO", conhecido: true })
    })

    it("dia sem horário é marcação manual", () => {
      expect(situacaoDoDia(jornada(registro("05", 7)), dia("05"), hoje)).toEqual({ codigo: 7, fonte: "MANUAL", conhecido: true })
    })

    it("Férias em dia com horário importado segue sendo marcação manual", () => {
      expect(situacaoDoDia(jornada(registro("05", 8, { fimJornada: dia("05") })), dia("05"), hoje).fonte).toBe("MANUAL")
    })

    it("folga deduzida do relatório vem como relatório", () => {
      expect(situacaoDoDia(jornada(registro("05", 7, { inferido: true })), dia("05"), hoje).fonte).toBe("RELATORIO")
    })

    it("sem registro no dia, projeta a partir do registro anterior", () => {
      expect(situacaoDoDia(jornada(registro("05", 2)), dia("07"), hoje)).toEqual({ codigo: 4, fonte: "PROJECAO", conhecido: true })
    })

    it("antes de tudo que se sabe, o código é palpite", () => {
      expect(situacaoDoDia(jornada(registro("06", 1)), dia("05"), hoje).conhecido).toBe(false)
    })

    it("sem nenhum registro, não se sabe: nem hoje, nem pra frente", () => {
      const semHistorico = jornada()

      expect(situacaoDoDia(semHistorico, dia("10"), hoje)).toEqual({ codigo: 1, fonte: "PROJECAO", conhecido: false })
      expect(situacaoDoDia(semHistorico, dia("12"), hoje).conhecido).toBe(false)
    })

    describe("com viagem no dia", () => {
      it("marcação manual prevalece sobre a viagem", () => {
        expect(situacaoDoDia(jornada(registro("05", 7)), dia("05"), hoje, { temViagem: true })).toEqual({
          codigo: 7,
          fonte: "MANUAL",
          conhecido: true,
        })
      })

      it("dia projetado como Folga depois do 6º dia fica em 6, sem esconder o 7º dia seguido", () => {
        const situacao = situacaoDoDia(jornada(registro("04", 6)), dia("05"), hoje, { temViagem: true })

        expect(situacao).toMatchObject({ codigo: 6, fonte: "VIAGEM" })
      })

      it("dia de trabalho projetado mantém o código", () => {
        expect(situacaoDoDia(jornada(registro("04", 2)), dia("05"), hoje, { temViagem: true })).toMatchObject({
          codigo: 3,
          fonte: "VIAGEM",
        })
      })

      it("sem a viagem informada, a Folga projetada continua Folga: é o que a alocação usa", () => {
        expect(situacaoDoDia(jornada(registro("04", 6)), dia("05"), hoje).codigo).toBe(7)
      })
    })

    describe("Interno é dia de trabalho: conta no ciclo e não zera", () => {
      it("no 3º dia ontem, Interno hoje é o 4º: amanhã é o 5º", () => {
        const comInterno = jornada(registro("04", 3), registro("05", 10))

        expect(situacaoDoDia(comInterno, dia("06"), hoje).codigo).toBe(5)
        expect(situacaoDoDia(comInterno, dia("07"), hoje).codigo).toBe(6)
        expect(situacaoDoDia(comInterno, dia("08"), hoje).codigo).toBe(7)
      })

      it("Interno no 6º dia: o dia seguinte é Folga", () => {
        expect(situacaoDoDia(jornada(registro("04", 5), registro("05", 10)), dia("06"), hoje).codigo).toBe(7)
      })

      it("dois Internos seguidos contam dois dias", () => {
        expect(situacaoDoDia(jornada(registro("03", 2), registro("04", 10), registro("05", 10)), dia("06"), hoje).codigo).toBe(5)
      })

      it("Interno logo depois da Folga é o 1º dia", () => {
        expect(situacaoDoDia(jornada(registro("04", 7), registro("05", 10)), dia("06"), hoje).codigo).toBe(2)
      })

      it("sem saber de antes, o Interno é o 1º dia", () => {
        expect(situacaoDoDia(jornada(registro("05", 10)), dia("06"), hoje).codigo).toBe(2)
      })

      it("dois Internos sem nada antes não travam: viram 1º e 2º dia", () => {
        expect(situacaoDoDia(jornada(registro("04", 10), registro("05", 10)), dia("06"), hoje).codigo).toBe(3)
      })

      it("o próprio dia continua aparecendo como Interno", () => {
        expect(situacaoDoDia(jornada(registro("04", 3), registro("05", 10)), dia("05"), hoje).codigo).toBe(10)
      })

      it("quem sai da Folga depois de um Interno segue a contagem", () => {
        expect(codigoTrabalhandoNoDia(jornada(registro("04", 3), registro("05", 10)), dia("06"), hoje)).toBe(5)
      })
    })

    describe("Interjornada (12): viagem caiu no dia — conta no ciclo como o Interno, não zera", () => {
      it("no 4º dia ontem, Interjornada hoje vale o 5º: amanhã é o 6º, depois Folga", () => {
        const comInterjornada = jornada(registro("04", 4), registro("05", 12))

        expect(situacaoDoDia(comInterjornada, dia("06"), hoje).codigo).toBe(6)
        expect(situacaoDoDia(comInterjornada, dia("07"), hoje).codigo).toBe(7)
      })

      it("o próprio dia continua aparecendo como Interjornada", () => {
        expect(situacaoDoDia(jornada(registro("04", 3), registro("05", 12)), dia("05"), hoje)).toMatchObject({
          codigo: 12,
          fonte: "MANUAL",
        })
      })

      it("Interjornada logo depois da Folga é o 1º dia", () => {
        expect(situacaoDoDia(jornada(registro("04", 7), registro("05", 12)), dia("06"), hoje).codigo).toBe(2)
      })

      it("posição no ciclo do dia de Interjornada é a do dia trabalhado", () => {
        expect(posicaoNoCiclo(jornada(registro("04", 3), registro("05", 12)), dia("05"), hoje)).toBe(4)
      })
    })

    describe("codigoTrabalhandoNoDia", () => {
      it("vindo do meio do ciclo, segue; vindo de folga ou sem saber de ontem, recomeça", () => {
        expect(codigoTrabalhandoNoDia(jornada(registro("04", 3)), dia("05"), hoje)).toBe(4)
        expect(codigoTrabalhandoNoDia(jornada(registro("04", 7)), dia("05"), hoje)).toBe(1)
        expect(codigoTrabalhandoNoDia(jornada(registro("05", 7)), dia("05"), hoje)).toBe(1)
      })
    })

    describe("viagemEhTrabalhoNoDia", () => {
      const viagem = (inicio: string, fim: string, status = "ALOCADA", finalizadoEm: Date | null = null) => ({
        inicioPrevisto: bsb(inicio),
        fimPrevisto: bsb(fim),
        status,
        finalizadoEm,
      })
      const dia06 = dia("06")

      it("começa no dia", () => {
        expect(viagemEhTrabalhoNoDia(viagem("2026-10-06T08:00:00", "2026-10-06T18:00:00"), dia06)).toBe(true)
      })

      it("cancelada nunca conta", () => {
        expect(viagemEhTrabalhoNoDia(viagem("2026-10-06T08:00:00", "2026-10-06T18:00:00", "CANCELADA"), dia06)).toBe(false)
      })

      it("viagem de amanhã não conta", () => {
        expect(viagemEhTrabalhoNoDia(viagem("2026-10-07T08:00:00", "2026-10-07T18:00:00"), dia06)).toBe(false)
      })

      it("viagem de uma jornada (até 24h) que vem de ontem nunca é trabalho hoje, chegue a hora que chegar", () => {
        expect(viagemEhTrabalhoNoDia(viagem("2026-10-05T20:00:00", "2026-10-06T03:59:00"), dia06)).toBe(false)
        expect(viagemEhTrabalhoNoDia(viagem("2026-10-05T20:00:00", "2026-10-06T08:00:00"), dia06)).toBe(false)
        expect(viagemEhTrabalhoNoDia(viagem("2026-10-05T20:00:00", "2026-10-06T20:00:00"), dia06)).toBe(false)
        expect(
          viagemEhTrabalhoNoDia(viagem("2026-10-05T20:00:00", "2026-10-06T08:00:00", "FINALIZADA", bsb("2026-10-06T09:00:00")), dia06),
        ).toBe(false)
      })

      it("viagem de mais de 24h: chegar de madrugada ainda é o dia anterior; às 04:00 já é o dia", () => {
        expect(viagemEhTrabalhoNoDia(viagem("2026-10-04T20:00:00", "2026-10-06T03:59:00"), dia06)).toBe(false)
        expect(viagemEhTrabalhoNoDia(viagem("2026-10-04T20:00:00", "2026-10-06T04:00:00"), dia06)).toBe(true)
        expect(viagemEhTrabalhoNoDia(viagem("2026-10-05T20:00:00", "2026-10-06T20:01:00"), dia06)).toBe(true)
        // atravessa o dia inteiro
        expect(viagemEhTrabalhoNoDia(viagem("2026-10-05T08:00:00", "2026-10-07T18:00:00"), dia06)).toBe(true)
      })

      it("prevista pra ontem, finalizada hoje: o trabalho foi até hoje", () => {
        expect(
          viagemEhTrabalhoNoDia(viagem("2026-10-05T08:00:00", "2026-10-05T18:00:00", "FINALIZADA", bsb("2026-10-06T09:00:00")), dia06),
        ).toBe(true)
      })

      it("finalizada vale pelo fim efetivo", () => {
        const prevista = ["2026-10-04T08:00:00", "2026-10-06T18:00:00", "FINALIZADA"] as const

        expect(viagemEhTrabalhoNoDia(viagem(...prevista, bsb("2026-10-05T16:00:00")), dia06)).toBe(false)
        expect(viagemEhTrabalhoNoDia(viagem(...prevista, bsb("2026-10-06T10:00:00")), dia06)).toBe(true)
      })
    })
  })

  describe("mapearRegistrosJornada", () => {
    it("converte a data de coluna @db.Date (meia-noite UTC) para meia-noite local", () => {
      // Instante exato de meia-noite UTC do dia 9 — em fusos negativos, aplicar
      // uma conversão ingênua pra local desloca isso pro dia 8.
      const dataColunaUtc = new Date(Date.UTC(2026, 6, 9, 0, 0, 0))

      const [registro] = mapearRegistrosJornada([{ data: dataColunaUtc, codigo: 3 }])

      expect(registro.data.getFullYear()).toBe(2026)
      expect(registro.data.getMonth()).toBe(6)
      expect(registro.data.getDate()).toBe(9)
      expect(registro.codigo).toBe(3)
    })

    it("resultado é o instante absoluto de meia-noite de BRASÍLIA (UTC-3), não meia-noite do fuso do processo — bug real: com getters locais assíncronos ao fuso do processo, essa checagem passaria mesmo com a conversão errada, mascarando o bug em produção (servidor UTC)", () => {
      const dataColunaUtc = new Date(Date.UTC(2026, 6, 9, 0, 0, 0))

      const [registro] = mapearRegistrosJornada([{ data: dataColunaUtc, codigo: 3 }])

      // Meia-noite de Brasília do dia 9 = 03:00 UTC do dia 9 — um instante fixo,
      // verificável independente do fuso de quem roda o teste.
      expect(registro.data.getTime()).toBe(Date.UTC(2026, 6, 9, 3, 0, 0))
    })

    it("aceita tanto Date quanto string já serializada (vinda do cliente)", () => {
      const viaDate = mapearRegistrosJornada([{ data: new Date(Date.UTC(2026, 6, 9)), codigo: 5 }])
      const viaString = mapearRegistrosJornada([{ data: "2026-07-09T00:00:00.000Z", codigo: 5 }])

      expect(viaString[0].data.getTime()).toBe(viaDate[0].data.getTime())
    })

    it("preserva a ordem e a quantidade de registros", () => {
      const registros = mapearRegistrosJornada([
        { data: new Date(Date.UTC(2026, 6, 1)), codigo: 1 },
        { data: new Date(Date.UTC(2026, 6, 5)), codigo: 5 },
      ])

      expect(registros).toHaveLength(2)
      expect(registros[0].codigo).toBe(1)
      expect(registros[1].codigo).toBe(5)
    })
  })

  describe("encontrarJornadaAnterior", () => {
    const inicioViagem = new Date("2026-07-08T09:00:00")
    const dia = new Date("2026-07-01")
    const comFim = (fimJornada: Date | null) => ({ data: dia, fimJornada })
    const fimAnterior = (registros: Array<{ data: Date; fimJornada?: Date | null }>) =>
      encontrarJornadaAnterior(registros, inicioViagem)?.fim

    it("retorna null quando não há nenhum registro", () => {
      expect(encontrarJornadaAnterior([], inicioViagem)).toBeNull()
    })

    it("retorna null quando só há registros de origem manual (fimJornada nulo/ausente)", () => {
      const registros = [
        comFim(null),
        { data: new Date("2026-07-07"), codigo: 3 }, // sem a chave fimJornada — mesmo caso, edição manual
      ]
      expect(encontrarJornadaAnterior(registros, inicioViagem)).toBeNull()
    })

    it("encontra a jornada mais recente estritamente anterior ao início da viagem, com o dia dela", () => {
      const registros = [
        { data: new Date("2026-07-05"), fimJornada: new Date("2026-07-05T18:00:00") },
        { data: new Date("2026-07-07"), fimJornada: new Date("2026-07-08T02:15:00") }, // o mais recente: terminou na data seguinte
        { data: new Date("2026-07-06"), fimJornada: new Date("2026-07-06T10:00:00") },
      ]
      expect(encontrarJornadaAnterior(registros, inicioViagem)).toEqual({
        dia: new Date("2026-07-07"),
        fim: new Date("2026-07-08T02:15:00"),
      })
    })

    it("ignora jornadas posteriores (ou exatamente iguais) ao início da viagem — a causa raiz do aviso de interjornada incorreto", () => {
      const registros = [
        comFim(new Date("2026-07-07T20:00:00")), // anterior — deve ser escolhido
        comFim(new Date("2026-07-08T15:38:00")), // posterior ao início da viagem — deve ser ignorado
        comFim(inicioViagem), // exatamente igual — também ignorado (não é "anterior")
      ]
      expect(fimAnterior(registros)).toEqual(new Date("2026-07-07T20:00:00"))
    })

    it("ignora registros de origem manual mesmo misturados com jornadas reais válidas", () => {
      const registros = [
        comFim(new Date("2026-07-06T10:00:00")),
        comFim(null), // edição manual do calendário / reconciliação de folga
        comFim(new Date("2026-07-07T18:00:00")),
      ]
      expect(fimAnterior(registros)).toEqual(new Date("2026-07-07T18:00:00"))
    })

    it("é indiferente à ordem dos registros na lista de entrada", () => {
      const registrosEmOrdem = [comFim(new Date("2026-07-05T18:00:00")), comFim(new Date("2026-07-07T20:15:00"))]
      const registrosForaDeOrdem = [...registrosEmOrdem].reverse()

      expect(fimAnterior(registrosForaDeOrdem)).toEqual(fimAnterior(registrosEmOrdem))
    })
  })

  describe("diferencaEmDias", () => {
    it("conta dias inteiros ignorando a hora do dia", () => {
      expect(diferencaEmDias(new Date("2026-07-10T23:59:00-03:00"), new Date("2026-07-08T00:01:00-03:00"))).toBe(2)
    })

    it("retorna 0 para o mesmo dia calendário, mesmo com horas diferentes", () => {
      expect(diferencaEmDias(new Date("2026-07-10T23:00:00-03:00"), new Date("2026-07-10T01:00:00-03:00"))).toBe(0)
    })

    it("retorna negativo quando a primeira data é anterior à segunda", () => {
      expect(diferencaEmDias(new Date("2026-07-08T00:00:00-03:00"), new Date("2026-07-10T00:00:00-03:00"))).toBe(-2)
    })
  })

  describe("calcularCodigoJornadaNoDia", () => {
    const hoje = new Date("2026-07-08T10:00:00")

    it("avança o código conforme os dias entre hoje e o dia alvo", () => {
      expect(calcularCodigoJornadaNoDia(3, new Date("2026-07-09T10:00:00"), hoje)).toBe(4)
      expect(calcularCodigoJornadaNoDia(3, new Date("2026-07-10T10:00:00"), hoje)).toBe(5)
    })

    it("volta o código para dias anteriores a hoje", () => {
      expect(calcularCodigoJornadaNoDia(3, new Date("2026-07-07T10:00:00"), hoje)).toBe(2)
    })

    it("reinicia o ciclo em 1 no dia seguinte a uma Folga (código 7)", () => {
      expect(calcularCodigoJornadaNoDia(7, new Date("2026-07-09T10:00:00"), hoje)).toBe(1)
    })

    it("faz o ciclo dar a volta completa em 7 dias", () => {
      const seteDiasDepois = new Date("2026-07-15T10:00:00")
      expect(calcularCodigoJornadaNoDia(4, seteDiasDepois, hoje)).toBe(4)
    })

    it("não rotaciona o código especial 11 (Manutenção) — sem prazo, precisa ser encerrado manualmente", () => {
      const bemDepois = new Date("2026-08-01T10:00:00")
      expect(calcularCodigoJornadaNoDia(11, bemDepois, hoje)).toBe(11)
    })

    it("Interno (10) dura só 1 dia, como Exames — no dia seguinte já retoma o ciclo normal a partir do código 1", () => {
      expect(calcularCodigoJornadaNoDia(10, hoje, hoje)).toBe(10)
      expect(calcularCodigoJornadaNoDia(10, new Date("2026-07-09T10:00:00"), hoje)).toBe(1)
      expect(calcularCodigoJornadaNoDia(10, new Date("2026-07-10T10:00:00"), hoje)).toBe(2)
      expect(calcularCodigoJornadaNoDia(10, new Date("2026-08-01T10:00:00"), hoje)).not.toBe(10)
    })

    it("Interjornada (12) dura só 1 dia, como o Interno", () => {
      expect(calcularCodigoJornadaNoDia(12, hoje, hoje)).toBe(12)
      expect(calcularCodigoJornadaNoDia(12, new Date("2026-07-09T10:00:00"), hoje)).toBe(1)
    })

    it("Exames (9) dura só 1 dia — no dia seguinte já retoma o ciclo normal a partir do código 1", () => {
      expect(calcularCodigoJornadaNoDia(9, hoje, hoje)).toBe(9)
      expect(calcularCodigoJornadaNoDia(9, new Date("2026-07-09T10:00:00"), hoje)).toBe(1)
      expect(calcularCodigoJornadaNoDia(9, new Date("2026-07-10T10:00:00"), hoje)).toBe(2)
    })

    it("Férias (8) dura 30 dias — continua 8 durante o período e retoma o ciclo em 1 assim que termina", () => {
      const dia29Depois = new Date("2026-07-08T10:00:00")
      dia29Depois.setDate(dia29Depois.getDate() + 29)
      expect(calcularCodigoJornadaNoDia(8, dia29Depois, hoje)).toBe(8)

      const dia30Depois = new Date("2026-07-08T10:00:00")
      dia30Depois.setDate(dia30Depois.getDate() + 30)
      expect(calcularCodigoJornadaNoDia(8, dia30Depois, hoje)).toBe(1)

      const dia31Depois = new Date("2026-07-08T10:00:00")
      dia31Depois.setDate(dia31Depois.getDate() + 31)
      expect(calcularCodigoJornadaNoDia(8, dia31Depois, hoje)).toBe(2)
    })

    it("repassa sem alteração códigos fora da faixa 1-12 (dado inválido)", () => {
      expect(calcularCodigoJornadaNoDia(0, new Date("2026-07-09T10:00:00"), hoje)).toBe(0)
      expect(calcularCodigoJornadaNoDia(13, new Date("2026-07-09T10:00:00"), hoje)).toBe(13)
    })
  })

  describe("obterStatusJornada", () => {
    it("rotula os dias de trabalho de 1 a 6 com o número do dia", () => {
      for (let dia = 1; dia <= 6; dia++) {
        expect(obterStatusJornada(dia).texto).toBe(`${dia}º dia`)
      }
    })

    it("rotula os códigos especiais", () => {
      expect(obterStatusJornada(7).texto).toBe("Folga")
      expect(obterStatusJornada(8).texto).toBe("Férias")
      expect(obterStatusJornada(9).texto).toBe("Exames")
      expect(obterStatusJornada(10).texto).toBe("Interno")
      expect(obterStatusJornada(12).texto).toBe("Interjornada")
      expect(obterStatusJornada(11).texto).toBe("Manutenção")
    })

    it("usa o próprio número como texto para um código desconhecido", () => {
      expect(obterStatusJornada(99).texto).toBe("99")
    })
  })

  describe("projetarCodigoNoDia", () => {
    const hoje = new Date("2026-07-08T10:00:00")

    it("usa o registro exato do dia quando ele existe", () => {
      const registros = [{ data: new Date("2026-07-08T00:00:00"), codigo: 3 }]
      expect(projetarCodigoNoDia(registros, new Date("2026-07-08T00:00:00"), hoje)).toBe(3)
    })

    it("projeta pra frente a partir do registro mais recente igual ou anterior ao dia pedido", () => {
      const registros = [{ data: new Date("2026-07-08T00:00:00"), codigo: 3 }]
      expect(projetarCodigoNoDia(registros, new Date("2026-07-10T00:00:00"), hoje)).toBe(5)
    })

    it("projeta pra trás quando o dia pedido é anterior ao registro mais antigo", () => {
      const registros = [{ data: new Date("2026-07-08T00:00:00"), codigo: 3 }]
      expect(projetarCodigoNoDia(registros, new Date("2026-07-06T00:00:00"), hoje)).toBe(1)
    })

    it("escolhe o registro mais próximo (não necessariamente o último) quando há vários no histórico", () => {
      const registros = [
        { data: new Date("2026-07-01T00:00:00"), codigo: 5 },
        { data: new Date("2026-07-08T00:00:00"), codigo: 3 },
        { data: new Date("2026-07-20T00:00:00"), codigo: 2 },
      ]
      // Dia 10 fica entre o registro de dia 8 e o de dia 20: âncora é o de dia 8.
      expect(projetarCodigoNoDia(registros, new Date("2026-07-10T00:00:00"), hoje)).toBe(5)
    })

    it("editar um dia futuro não muda a projeção de hoje nem de dias anteriores", () => {
      // Caso relatado pelo usuário: hoje é dia 3, e amanhã é marcado manualmente como Folga.
      const registros = [
        { data: new Date("2026-07-08T00:00:00"), codigo: 3 },
        { data: new Date("2026-07-09T00:00:00"), codigo: 7 },
      ]

      expect(projetarCodigoNoDia(registros, new Date("2026-07-08T00:00:00"), hoje)).toBe(3)
      expect(projetarCodigoNoDia(registros, new Date("2026-07-07T00:00:00"), hoje)).toBe(2)
    })

    it("reinicia o ciclo no dia seguinte a uma folga inserida manualmente no meio da semana", () => {
      const registros = [
        { data: new Date("2026-07-08T00:00:00"), codigo: 3 },
        { data: new Date("2026-07-09T00:00:00"), codigo: 7 },
      ]

      expect(projetarCodigoNoDia(registros, new Date("2026-07-09T00:00:00"), hoje)).toBe(7)
      expect(projetarCodigoNoDia(registros, new Date("2026-07-10T00:00:00"), hoje)).toBe(1)
      expect(projetarCodigoNoDia(registros, new Date("2026-07-11T00:00:00"), hoje)).toBe(2)
    })

    it("é indiferente à ordem dos registros na lista de entrada", () => {
      const registrosEmOrdem = [
        { data: new Date("2026-07-01T00:00:00"), codigo: 5 },
        { data: new Date("2026-07-08T00:00:00"), codigo: 3 },
      ]
      const registrosForaDeOrdem = [...registrosEmOrdem].reverse()

      const dia = new Date("2026-07-10T00:00:00")
      expect(projetarCodigoNoDia(registrosForaDeOrdem, dia, hoje)).toBe(projetarCodigoNoDia(registrosEmOrdem, dia, hoje))
    })

    it("de ponta a ponta com dados vindos do banco (@db.Date, via mapearRegistrosJornada) — não projeta um motorista de folga amanhã como se ele estivesse fresco (código 1), bug real em produção quando o processo roda em UTC", () => {
      // Registros como o Prisma devolve de uma coluna @db.Date: sempre meia-noite UTC.
      const registrosDoBanco = [
        { data: new Date(Date.UTC(2026, 8, 2, 0, 0, 0)), codigo: 3 }, // hoje: 3º dia
        { data: new Date(Date.UTC(2026, 8, 3, 0, 0, 0)), codigo: 7 }, // amanhã: Folga
      ]
      const registrosProjetados = mapearRegistrosJornada(registrosDoBanco)

      // Instantes de referência construídos direto em UTC (independentes do
      // fuso de quem roda o teste) — meio-dia UTC cai dentro do dia calendário
      // certo tanto em Brasília quanto em UTC, evitando ambiguidade na borda.
      const hojeReal = new Date(Date.UTC(2026, 8, 2, 12, 0, 0))
      const amanhaReal = new Date(Date.UTC(2026, 8, 3, 12, 0, 0))

      expect(projetarCodigoNoDia(registrosProjetados, hojeReal, hojeReal)).toBe(3)
      expect(projetarCodigoNoDia(registrosProjetados, amanhaReal, hojeReal)).toBe(7)
    })
  })
})

describe("completarFolgasDoRelatorio (dia coberto pelo relatório sem registro = folga)", () => {
  const d = (dia: string) => new Date(`${dia}T00:00:00-03:00`)
  const trabalhou = (dia: string, codigo: number) => ({ data: d(dia), codigo, fimJornada: new Date(`${dia}T18:00:00-03:00`) })
  const hoje = d("2026-10-05")

  it("caso real: 4º dia em 03/10, não apareceu em 04/10 → no 06/10 está no 1º dia, não em Folga", () => {
    const registros = [trabalhou("2026-10-01", 2), trabalhou("2026-10-02", 3), trabalhou("2026-10-03", 4)]
    // sem a cobertura, a projeção supunha que ele seguiu trabalhando
    expect(projetarCodigoNoDia(registros, d("2026-10-06"), hoje)).toBe(7)

    const completos = completarFolgasDoRelatorio(registros, d("2026-10-05"))
    // 04/10 vira Folga; 05/10 (último dia do relatório) fica de fora
    expect(completos.filter((r) => r.fimJornada === null).map((r) => r.data)).toEqual([d("2026-10-04")])
    expect(projetarCodigoNoDia(completos, d("2026-10-05"), hoje)).toBe(1)
    expect(projetarCodigoNoDia(completos, d("2026-10-06"), hoje)).toBe(2)
  })

  it("último dia do relatório é incompleto (noturno entra às 20h): a ausência ali segue a projeção normal", () => {
    const registros = [trabalhou("2026-10-04", 3)]
    const completos = completarFolgasDoRelatorio(registros, d("2026-10-05"))
    expect(completos).toBe(registros)
    expect(projetarCodigoNoDia(completos, d("2026-10-05"), hoje)).toBe(4)
  })

  it("depois de um Interno, dia sem registro coberto pelo relatório também é folga", () => {
    const completos = completarFolgasDoRelatorio([{ data: d("2026-10-01"), codigo: 10 }], d("2026-10-04"))

    expect(completos.filter((r) => r.codigo === 7).map((r) => r.data.getTime())).toEqual(
      [d("2026-10-02"), d("2026-10-03")].map((x) => x.getTime()),
    )
  })

  it("não mexe: sem cobertura, sem histórico, Férias/Exames/Manutenção, dias já registrados", () => {
    expect(completarFolgasDoRelatorio([trabalhou("2026-10-01", 2)], null)).toHaveLength(1)
    expect(completarFolgasDoRelatorio([], d("2026-10-05"))).toEqual([])
    expect(completarFolgasDoRelatorio([{ data: d("2026-10-01"), codigo: 8 }], d("2026-10-05"))).toHaveLength(1)
    const comFolgaManual = [trabalhou("2026-10-01", 5), { data: d("2026-10-03"), codigo: 7 }]
    const completos = completarFolgasDoRelatorio(comFolgaManual, d("2026-10-05"))
    expect(completos.map((r) => r.data.getTime()).sort()).toEqual(
      [d("2026-10-01"), d("2026-10-03"), d("2026-10-04")].map((x) => x.getTime()),
    )
  })
})
