import { describe, expect, it } from "vitest"
import { calcularDiasEntre, inicioDoDia } from "@/lib/utils/date-format"
import type { StatusIntegracao, TipoMotorista, TipoProduto, Turno } from "@prisma/client"
import {
  motoristasOcupadosEmOutraViagem,
  semOcupadosEmOutraViagem,
  calcularAvisoInterjornada,
  calcularDiasDisponiveis,
  calcularFolgaAteIdeal,
  calcularHorarioIdealChegada,
  calcularIntegracaoExigida,
  integracoesDaViagem,
  integracoesFaltando,
  calcularAvisoDescanso,
  calcularDescansoAntesDaViagem,
  filtrarMotoristasCompativeis,
  motoristaChegaATempo,
  filtrarMotoristasDisponiveisNoPeriodo,
  motoristaEhCompativel,
  motivoForaDaRegra,
  motivoChecklistReduzido,
  motivoIndisponivel,
  motoristaEstaDisponivelNoPeriodo,
  periodoConflita,
  periodosConflitamComDescanso,
  sugerirAlocacoesEmLote,
  sugerirMotoristaAutomatico,
} from "@/lib/services/alocacao.service"

type MotoristaMock = {
  id: number
  nome: string
  turno: Turno
  tipo: TipoMotorista
  integracao: Array<{ cliente: string; status: StatusIntegracao; dataValidade: Date }>
  registrosJornada: Array<{ data: Date; codigo: number; fimJornada?: Date | string | null }>
  jornadaRelatorioInicio: Date | string | null
  produtosAutorizados: TipoProduto[]
}

/** O "hoje" da maioria dos testes. */
const DIA_DOS_TESTES = new Date("2026-07-08T00:00:00")

type ParcialMotorista = Partial<MotoristaMock> & { codigoHoje?: number; diaDoCodigo?: Date }

/** `codigoHoje` vira um registro de jornada em `diaDoCodigo`: é de onde o sistema tira o código. */
function criarMotorista({ codigoHoje, diaDoCodigo = DIA_DOS_TESTES, ...parcial }: ParcialMotorista): MotoristaMock {
  return {
    id: 1,
    nome: "Motorista Teste",
    turno: "MANHA",
    tipo: "MOTORISTA" as const,
    integracao: [],
    registrosJornada: codigoHoje === undefined ? [] : [{ data: inicioDoDia(diaDoCodigo), codigo: codigoHoje, fimJornada: null }],
    jornadaRelatorioInicio: null,
    produtosAutorizados: [],
    ...parcial,
  }
}

/**
 * Simula o histórico de jornada real de um motorista já carregado (mesmo
 * formato que buscarMotoristasParaSelect/buscarMotoristas trazem hoje) — usado
 * pra testar a ordenação/aviso a partir de `encontrarJornadaAnterior`.
 */
function comFimJornadaAnterior(fim: Date): MotoristaMock["registrosJornada"] {
  return [{ data: fim, codigo: 1, fimJornada: fim }]
}

describe("alocacao.service", () => {
  describe("calcularDiasDisponiveis", () => {
    it("conta dias inclusivos disponíveis até a folga para códigos de trabalho (1-6)", () => {
      expect(calcularDiasDisponiveis(1)).toBe(6)
      expect(calcularDiasDisponiveis(3)).toBe(4)
      // 6º dia: o motorista ainda trabalha, cabe uma viagem de 1 dia.
      expect(calcularDiasDisponiveis(6)).toBe(1)
    })

    it("bloqueia (0 disponíveis) em Folga, Férias, Exames e Interno", () => {
      expect(calcularDiasDisponiveis(7)).toBe(0)
      expect(calcularDiasDisponiveis(8)).toBe(0)
      expect(calcularDiasDisponiveis(9)).toBe(0)
      expect(calcularDiasDisponiveis(10)).toBe(0)
    })

    it("bloqueia códigos inválidos (0 ou negativos)", () => {
      expect(calcularDiasDisponiveis(0)).toBe(0)
      expect(calcularDiasDisponiveis(-3)).toBe(0)
    })
  })

  describe("calcularIntegracaoExigida", () => {
    const SAP_CODES_TESTE = new Set(["9981234", "4521087"])

    it("retorna null quando nenhuma entrega tem SAP Code que exija integração", () => {
      expect(calcularIntegracaoExigida([{ sapcode: "0" }, { sapcode: "OUTRO" }], SAP_CODES_TESTE)).toBeNull()
    })

    it("detecta o SAP Code da entrega que bate com o numeroSap de um cliente que exige integração, com espaços ao redor", () => {
      expect(calcularIntegracaoExigida([{ sapcode: "  9981234  " }], SAP_CODES_TESTE)).toBe("9981234")
      expect(calcularIntegracaoExigida([{ sapcode: "4521087" }], SAP_CODES_TESTE)).toBe("4521087")
    })

    it("retorna TODOS os SAP Codes que exigem integração, na ordem das entregas e sem repetir", () => {
      const resultado = calcularIntegracaoExigida(
        [{ sapcode: "0" }, { sapcode: "4521087" }, { sapcode: "9981234" }, { sapcode: "4521087" }, { sapcode: null }],
        SAP_CODES_TESTE,
      )
      expect(resultado).toBe("4521087, 9981234")
    })
  })

  describe("integração: viagem com vários clientes e validade", () => {
    const bsb = (iso: string) => new Date(`${iso}-03:00`)
    const hoje = bsb("2026-12-03T00:00:00")
    const integ = (cliente: string, validade: string, status: StatusIntegracao = "ATIVO") => ({
      cliente,
      status,
      dataValidade: new Date(`${validade}T00:00:00Z`), // coluna @db.Date
    })
    const contexto = (parcial = {}) => ({
      turnoViagem: "MANHA" as const,
      diasViagem: 1,
      dataInicioViagem: bsb("2026-12-05T08:00:00"),
      fimViagem: bsb("2026-12-05T18:00:00"),
      integracaoExigida: "111, 222",
      hoje,
      ...parcial,
    })

    it("integracoesDaViagem lê um ou vários códigos (inclusive o formato antigo, de um só)", () => {
      expect(integracoesDaViagem(null)).toEqual([])
      expect(integracoesDaViagem("111")).toEqual(["111"])
      expect(integracoesDaViagem("111, 222,222 , ")).toEqual(["111", "222"])
    })

    it("integrado só no primeiro cliente: barrado pelo segundo", () => {
      const motorista = criarMotorista({ integracao: [integ("111", "2027-01-01")] })
      expect(motivoForaDaRegra(motorista, contexto())).toBe("Sem integração válida (222)")
      expect(
        motoristaEhCompativel(criarMotorista({ integracao: [integ("111", "2027-01-01"), integ("222", "2027-01-01")] }), contexto()),
      ).toBe(true)
    })

    it("ATIVO mas vencida, PENDENTE ou INATIVO não valem", () => {
      expect(integracoesFaltando([integ("111", "2026-12-04")], "111", bsb("2026-12-05T08:00:00"))).toEqual(["111"])
      expect(integracoesFaltando([integ("111", "2027-01-01", "PENDENTE")], "111", bsb("2026-12-05T08:00:00"))).toEqual(["111"])
      expect(integracoesFaltando([integ("111", "2027-01-01", "INATIVO")], "111", bsb("2026-12-05T08:00:00"))).toEqual(["111"])
      // vence no próprio dia: vale até 23:59 de Brasília
      expect(integracoesFaltando([integ("111", "2026-12-05")], "111", bsb("2026-12-05T23:00:00"))).toEqual([])
      // compara o cliente sem diferença de caixa/espaço
      expect(integracoesFaltando([{ ...integ("abc1", "2027-01-01"), cliente: " ABC1 " }], "abc1", bsb("2026-12-05T08:00:00"))).toEqual([])
    })

    it("viagem de vários dias: a integração precisa valer até o último dia de jornada", () => {
      const venceNoMeio = criarMotorista({ integracao: [integ("111", "2026-12-06")] })
      const varios = contexto({ integracaoExigida: "111", diasViagem: 3, fimViagem: bsb("2026-12-07T18:00:00") })
      expect(motivoForaDaRegra(venceNoMeio, varios)).toBe("Sem integração válida (111)")
      // uma jornada só (chega de manhã no dia seguinte): basta valer no dia do início
      const noturna = contexto({
        integracaoExigida: "111",
        dataInicioViagem: bsb("2026-12-06T20:00:00"),
        fimViagem: bsb("2026-12-07T07:00:00"),
      })
      expect(integracoesFaltando(venceNoMeio.integracao, "111", bsb("2026-12-06T20:00:00"))).toEqual([])
      expect(motivoForaDaRegra({ ...venceNoMeio, turno: "MANHA" }, { ...noturna, turnoViagem: "MANHA" })).toBeNull()
    })
  })

  describe("motivoForaDaRegra (texto ao lado do nome no seletor)", () => {
    const hoje = new Date("2026-07-08T00:00:00-03:00")
    const contexto = (parcial = {}) => ({
      turnoViagem: "MANHA" as const,
      diasViagem: 1,
      dataInicioViagem: hoje,
      integracaoExigida: null,
      hoje,
      ...parcial,
    })

    it("diz o motivo de cada regra; null quando cabe", () => {
      expect(motivoForaDaRegra(criarMotorista({ diaDoCodigo: hoje, codigoHoje: 3 }), contexto())).toBeNull()
      expect(motivoForaDaRegra(criarMotorista({ turno: "NOITE" }), contexto())).toBe("Turno Noite")
      expect(motivoForaDaRegra(criarMotorista({ tipo: "ENCHEDOR" }), contexto())).toBe("Não vai como principal")
      expect(motivoForaDaRegra(criarMotorista({ diaDoCodigo: hoje, codigoHoje: 7 }), contexto())).toBe("Folga em 08/07")
      expect(motivoForaDaRegra(criarMotorista({ diaDoCodigo: hoje, codigoHoje: 5 }), contexto({ diasViagem: 3 }))).toBe(
        "5º dia: não cabem 3 dias de viagem",
      )
      expect(motivoForaDaRegra(criarMotorista({ produtosAutorizados: [] }), contexto({ produtoExigido: "NITROGENIO" }))).toBe(
        "Produto não autorizado",
      )
      expect(motivoForaDaRegra(criarMotorista({}), contexto({ integracaoExigida: "2001" }))).toBe("Sem integração válida (2001)")
    })
  })

  describe("viagem da noite que vira o dia, com folga no dia seguinte", () => {
    // 05/10 é o 6º dia, 06/10 é folga. Viagem 05/10 20:00 → 06/10 03:00: a
    // jornada é do dia 05 (começou nele) — a madrugada não é trabalho no dia 06.
    const bsb = (iso: string) => new Date(`${iso}-03:00`)
    const hoje = bsb("2026-10-05T00:00:00")
    const noturno = criarMotorista({
      turno: "NOITE",
      codigoHoje: 6,
      registrosJornada: [
        { data: bsb("2026-10-05T00:00:00"), codigo: 6 },
        { data: bsb("2026-10-06T00:00:00"), codigo: 7 },
      ],
    })
    const contexto = (inicio: string, fim: string) => ({
      turnoViagem: "NOITE" as const,
      diasViagem: 1,
      dataInicioViagem: bsb(inicio),
      fimViagem: bsb(fim),
      integracaoExigida: null,
      hoje,
    })

    it("termina de madrugada (antes das 04:00) no dia da folga: cabe", () => {
      expect(motivoForaDaRegra(noturno, contexto("2026-10-05T20:00:00", "2026-10-06T03:00:00"))).toBeNull()
      expect(motivoForaDaRegra(noturno, contexto("2026-10-05T22:00:00", "2026-10-06T03:59:00"))).toBeNull()
    })

    it("viagem de uma jornada (até 24h) que chega de manhã no dia da folga: cabe, é a jornada do 6º dia", () => {
      expect(motivoForaDaRegra(noturno, contexto("2026-10-05T20:00:00", "2026-10-06T04:30:00"))).toBeNull()
      expect(motivoForaDaRegra(noturno, contexto("2026-10-05T20:00:00", "2026-10-06T08:00:00"))).toBeNull()
      expect(motivoForaDaRegra(noturno, contexto("2026-10-05T19:00:00", "2026-10-06T19:00:00"))).toBeNull()
    })

    it("começa no dia da folga, ou passa de 24h e entra no dia da folga: não cabe", () => {
      expect(motivoForaDaRegra(noturno, contexto("2026-10-06T01:00:00", "2026-10-06T03:00:00"))).toBe("Folga em 06/10")
      expect(motivoForaDaRegra(noturno, contexto("2026-10-05T19:00:00", "2026-10-06T19:01:00"))).toBe("Folga em 06/10 (fim da viagem)")
    })
  })

  describe("noturno no 6º dia: caso real do relatório de jornada", () => {
    // 04/12 = 5º dia (relatório: 04/12 19:00 → 05/12 07:00), 05/12 = 6º, 06/12 = folga.
    // Viagem do 6º dia: 05/12 20:00 → 06/12 08:00.
    const bsb = (iso: string) => new Date(`${iso}-03:00`)
    const hoje = bsb("2026-12-05T10:00:00")
    const noturno = criarMotorista({
      turno: "NOITE",
      registrosJornada: [
        { data: bsb("2026-12-03T00:00:00"), codigo: 4, fimJornada: bsb("2026-12-04T07:00:00") },
        { data: bsb("2026-12-04T00:00:00"), codigo: 5, fimJornada: bsb("2026-12-05T07:00:00") },
      ],
    })
    const contexto = {
      turnoViagem: "NOITE" as const,
      diasViagem: 2,
      dataInicioViagem: bsb("2026-12-05T20:00:00"),
      fimViagem: bsb("2026-12-06T08:00:00"),
      integracaoExigida: null,
      hoje,
    }

    it("cabe na regra (a chegada no dia 06 é da jornada do 6º dia)", () => {
      expect(motivoForaDaRegra(noturno, contexto)).toBeNull()
    })

    it("a jornada do 5º dia que termina às 07:00 do dia seguinte exige 11h, não 35h", () => {
      expect(calcularDescansoAntesDaViagem(noturno, contexto.dataInicioViagem, hoje)?.minimoHoras).toBe(11)
      expect(motivoIndisponivel({ ...noturno, viagens: [] }, contexto.dataInicioViagem, contexto.fimViagem, hoje)).toBeNull()
    })

    it("é sugerido automaticamente", () => {
      expect(sugerirMotoristaAutomatico([{ ...noturno, viagens: [] }], contexto.fimViagem, contexto)?.id).toBe(noturno.id)
    })

    it("depois da viagem do 6º dia, as 35h contam da chegada", () => {
      const comViagem = {
        ...noturno,
        viagens: [{ id: 9, status: "ALOCADA" as const, inicioPrevisto: contexto.dataInicioViagem, fimPrevisto: contexto.fimViagem }],
      }
      // 06/12 08:00 + 35h = 07/12 19:00 → viagem ideal a partir de 07/12 20:00;
      // entre 19:00 e 20:00 está livre, com checklist reduzido.
      expect(calcularDescansoAntesDaViagem(comViagem, bsb("2026-12-07T20:00:00"), hoje)?.minimoHoras).toBe(35)
      expect(motivoIndisponivel(comViagem, bsb("2026-12-07T18:59:00"), bsb("2026-12-08T07:00:00"), hoje)).toMatch(
        /^Descanso até 07\/12 19:00/,
      )
      expect(motivoIndisponivel(comViagem, bsb("2026-12-07T19:00:00"), bsb("2026-12-08T07:00:00"), hoje)).toBeNull()
      expect(motivoChecklistReduzido(comViagem, bsb("2026-12-07T19:30:00"), hoje)).toBe("Checklist reduzido: descanso até 07/12 19:00")
      expect(motivoChecklistReduzido(comViagem, bsb("2026-12-07T20:00:00"), hoje)).toBeNull()
    })
  })

  describe("viagem de vários dias: conta dias de jornada, não horas", () => {
    // 04/10 = 4º dia, 05/10 = 5º, 06/10 = 6º, 07/10 = folga
    const bsb = (iso: string) => new Date(`${iso}-03:00`)
    const registrosJornada = [
      { data: bsb("2026-10-04T00:00:00"), codigo: 4 },
      { data: bsb("2026-10-05T00:00:00"), codigo: 5 },
      { data: bsb("2026-10-06T00:00:00"), codigo: 6 },
      { data: bsb("2026-10-07T00:00:00"), codigo: 7 },
    ]
    const motivo = (inicio: string, fim: string) => {
      const ini = bsb(inicio)
      const turno = Number(inicio.slice(11, 13)) >= 4 && Number(inicio.slice(11, 13)) < 16 ? ("MANHA" as const) : ("NOITE" as const)
      return motivoForaDaRegra(criarMotorista({ turno, codigoHoje: 4, registrosJornada }), {
        turnoViagem: turno,
        diasViagem: calcularDiasEntre(ini, bsb(fim)),
        dataInicioViagem: ini,
        fimViagem: bsb(fim),
        integracaoExigida: null,
        hoje: bsb("2026-10-04T00:00:00"),
      })
    }

    it("3 dias de jornada a partir do 4º dia cabem, mesmo chegando de madrugada no dia da folga", () => {
      expect(motivo("2026-10-04T08:00:00", "2026-10-06T20:00:00")).toBeNull()
      expect(motivo("2026-10-04T20:00:00", "2026-10-07T03:00:00")).toBeNull()
      // 73h de viagem, mas 3 dias de jornada (04, 05 e 06)
      expect(motivo("2026-10-04T02:00:00", "2026-10-07T03:00:00")).toBeNull()
      expect(motivo("2026-10-05T02:00:00", "2026-10-07T03:00:00")).toBeNull()
    })

    it("entrar na manhã da folga, ou passar do 6º dia, não cabe", () => {
      expect(motivo("2026-10-04T20:00:00", "2026-10-07T06:00:00")).toBe("Folga em 07/10 (fim da viagem)")
      expect(motivo("2026-10-05T08:00:00", "2026-10-07T20:00:00")).toBe("Folga em 07/10 (fim da viagem)")
    })
  })

  describe("35h só depois do 6º dia de TRABALHO — código de dia parado no último dia trabalhado não conta como 'depois do 6º'", () => {
    // Folga (7), Férias (8), Exames (9) e Manutenção (11) são números >= 6:
    // comparados direto com o 6º dia, cobravam 35h de quem só devia 11h.
    const bsb = (iso: string) => new Date(`${iso}-03:00`)
    const hoje = bsb("2026-10-05T00:00:00")
    const viagemDe06 = { inicioPrevisto: bsb("2026-10-06T08:00:00") }
    const trabalhouDia05Ate = (fim: string, codigo05: number, codigo04: number) =>
      criarMotorista({
        registrosJornada: [
          { data: bsb("2026-10-04T00:00:00"), codigo: codigo04, fimJornada: null },
          { data: bsb("2026-10-05T00:00:00"), codigo: codigo05, fimJornada: bsb(`2026-10-05T${fim}:00`) },
        ],
      })

    it("dia de Exames com jornada no relatório, vindo do 2º dia: exige 11h, não 35h", () => {
      const motorista = trabalhouDia05Ate("12:00", 9, 2)
      expect(calcularDescansoAntesDaViagem(motorista, viagemDe06.inicioPrevisto, hoje)?.minimoHoras).toBe(11)
      expect(calcularAvisoDescanso(motorista, viagemDe06, hoje)).toBeNull()
    })

    it("dia de Manutenção com jornada no relatório, vindo do 3º dia: exige 11h, não 35h", () => {
      const motorista = trabalhouDia05Ate("12:00", 11, 3)
      expect(calcularDescansoAntesDaViagem(motorista, viagemDe06.inicioPrevisto, hoje)?.minimoHoras).toBe(11)
      expect(calcularAvisoDescanso(motorista, viagemDe06, hoje)).toBeNull()
    })

    it("trabalhou num dia de Folga, vindo de outra Folga (descansado): é 1º dia, exige 11h", () => {
      const motorista = trabalhouDia05Ate("18:00", 7, 7)
      expect(calcularDescansoAntesDaViagem(motorista, viagemDe06.inicioPrevisto, hoje)?.minimoHoras).toBe(11)
      // 18:00 + 11h = 05:00, antes da apresentação das 07:00.
      expect(calcularAvisoDescanso(motorista, viagemDe06, hoje)).toBeNull()
    })

    it("viagem alocada à mão num dia projetado como Folga, vindo de Folga: exige 11h", () => {
      const motorista = {
        ...criarMotorista({ registrosJornada: [{ data: bsb("2026-10-04T00:00:00"), codigo: 7, fimJornada: null }] }),
        viagens: [
          { id: 1, status: "FINALIZADA" as const, inicioPrevisto: bsb("2026-10-05T08:00:00"), fimPrevisto: bsb("2026-10-05T18:00:00") },
        ],
      }
      // Projeção: 04/10 Folga → 05/10 ainda Folga? Seja qual for, ele vinha descansado.
      expect(calcularDescansoAntesDaViagem(motorista, viagemDe06.inicioPrevisto, hoje)?.minimoHoras).toBe(11)
    })

    it("Interjornada no 6º dia (vindo do 5º): vale como 6º, exige 35h depois do último trabalho", () => {
      const motorista = trabalhouDia05Ate("18:00", 12, 5)
      expect(calcularDescansoAntesDaViagem(motorista, viagemDe06.inicioPrevisto, hoje)?.minimoHoras).toBe(35)
    })

    it("Interjornada vindo do 2º dia: exige 11h", () => {
      const motorista = trabalhouDia05Ate("18:00", 12, 2)
      expect(calcularDescansoAntesDaViagem(motorista, viagemDe06.inicioPrevisto, hoje)?.minimoHoras).toBe(11)
    })

    it("no dia da Interjornada o motorista fica fora da regra (não pega viagem)", () => {
      const motorista = trabalhouDia05Ate("18:00", 12, 2)
      expect(
        motivoForaDaRegra(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 1,
          dataInicioViagem: bsb("2026-10-05T08:00:00"),
          fimViagem: bsb("2026-10-05T18:00:00"),
          integracaoExigida: null,
          hoje,
        }),
      ).toBe("Interjornada em 05/10")
    })

    it("controle: trabalhou na Folga logo depois do 6º dia (7º seguido): continua exigindo 35h", () => {
      const motorista = trabalhouDia05Ate("18:00", 7, 6)
      expect(calcularDescansoAntesDaViagem(motorista, viagemDe06.inicioPrevisto, hoje)?.minimoHoras).toBe(35)
      expect(calcularAvisoDescanso(motorista, viagemDe06, hoje)).toMatch(/^Descanso semanal:.*mínimo 35h\)\.$/)
    })
  })

  describe("descanso de 35h só quando se sabe que era o 6º dia", () => {
    const bsb = (iso: string) => new Date(`${iso}-03:00`)
    const hoje = bsb("2026-10-06T00:00:00")
    const viagemDe05 = {
      id: 1,
      inicioPrevisto: bsb("2026-10-05T08:00:00"),
      fimPrevisto: bsb("2026-10-05T17:04:00"),
      status: "FINALIZADA" as const,
      finalizadoEm: bsb("2026-10-05T17:04:00"),
    }
    const novaDe06 = { id: 2, inicioPrevisto: bsb("2026-10-06T07:58:00") }
    const aviso = (registrosJornada: Array<{ data: Date; codigo: number }>) =>
      calcularAvisoDescanso({ registrosJornada, viagens: [viagemDe05] }, novaDe06, hoje)

    it("Escalador só conhece o 06/10 (1º dia): não deduz 'folga em 05/10' e vale a interjornada de 11h", () => {
      expect(aviso([{ data: bsb("2026-10-06T00:00:00"), codigo: 1 }])).toBeNull()
      expect(aviso([])).toBeNull()
    })

    it("05/10 sabido como 6º dia (registro dele ou de antes): exige 35h", () => {
      expect(aviso([{ data: bsb("2026-10-05T00:00:00"), codigo: 6 }])).toBe(
        "Descanso semanal: motorista disponível só a partir de 07/10 04:04, 20h06 depois do horário da viagem (14.9h de descanso até a viagem, mínimo 35h).",
      )
      expect(aviso([{ data: bsb("2026-10-03T00:00:00"), codigo: 4 }])).toBe(
        "Descanso semanal: motorista disponível só a partir de 07/10 04:04, 20h06 depois do horário da viagem (14.9h de descanso até a viagem, mínimo 35h).",
      )
      expect(aviso([{ data: bsb("2026-10-04T00:00:00"), codigo: 1 }])).toBeNull()
    })
  })

  describe("descanso depois de um dia de Interno vale pela posição no ciclo", () => {
    const bsb = (iso: string) => new Date(`${iso}-03:00`)
    const hoje = bsb("2026-10-05T12:00:00")
    const noDia = (dia: string, codigo: number, fimJornada: Date | null = null) => ({ data: bsb(`${dia}T00:00:00`), codigo, fimJornada })
    const fim = bsb("2026-10-05T17:00:00")
    const proxima = bsb("2026-10-06T08:00:00")

    it("Interno no meio do ciclo exige 11h, não 35h", () => {
      const motorista = criarMotorista({ registrosJornada: [noDia("2026-10-04", 2), noDia("2026-10-05", 10, fim)] })

      expect(calcularDescansoAntesDaViagem(motorista, proxima, hoje)?.minimoHoras).toBe(11)
    })

    it("Interno que fecha o 6º dia exige 35h", () => {
      const motorista = criarMotorista({ registrosJornada: [noDia("2026-10-04", 5), noDia("2026-10-05", 10, fim)] })

      expect(calcularDescansoAntesDaViagem(motorista, proxima, hoje)?.minimoHoras).toBe(35)
    })
  })

  describe("descanso curto vale igual venha do relatório ou da viagem", () => {
    const b = (iso: string) => new Date(`${iso}-03:00`)
    const hoje = b("2026-11-04T00:00:00")
    const inicio = b("2026-11-05T08:00:00")
    const fim = b("2026-11-05T18:00:00")
    const contexto = {
      turnoViagem: "MANHA" as Turno,
      diasViagem: 1,
      dataInicioViagem: inicio,
      fimViagem: fim,
      integracaoExigida: null,
      hoje,
    }
    const pararamAs = (hora: string) => ({
      ...criarMotorista({ registrosJornada: comFimJornadaAnterior(b(`2026-11-04T${hora}:00`)) }),
      viagens: [],
    })
    const viagemDoDia = (fimPrevisto: string, extra = {}) => ({
      ...criarMotorista({}),
      viagens: [
        {
          id: 5,
          status: "ALOCADA" as const,
          inicioPrevisto: b("2026-11-04T08:00:00"),
          fimPrevisto: b(`2026-11-04T${fimPrevisto}:00`),
          ...extra,
        },
      ],
    })

    it("encerrou às 20:00, viagem às 08:00: exatamente 11h até a apresentação, passa", () => {
      const motorista = pararamAs("20:00")

      expect(motivoIndisponivel(motorista, inicio, fim, hoje)).toBeNull()
      expect(sugerirMotoristaAutomatico([motorista], fim, contexto)).not.toBeNull()
    })

    it("pelo relatório às 20:30 (livre 07:30): checklist reduzido, sugerido só como última opção, igual pela viagem", () => {
      const relatorio = pararamAs("20:30")
      const viagem = viagemDoDia("20:30")
      const aTempo = { ...pararamAs("19:00"), id: 2, nome: "Zé a tempo" }
      const lote = { id: 9, turno: "MANHA" as Turno, diasViagem: 1, inicioPrevisto: inicio, fimPrevisto: fim, integracaoExigida: null }

      expect(motivoIndisponivel(relatorio, inicio, fim, hoje)).toBeNull()
      expect(motivoIndisponivel(viagem, inicio, fim, hoje)).toBeNull()
      expect(sugerirMotoristaAutomatico([relatorio], fim, contexto)?.id).toBe(relatorio.id)
      expect(sugerirMotoristaAutomatico([relatorio, aTempo], fim, contexto)?.id).toBe(aTempo.id)
      expect(sugerirAlocacoesEmLote([lote], [relatorio, aTempo], hoje)[0].motoristasCompativeis.map((m) => m.id)).toEqual([
        aTempo.id,
        relatorio.id,
      ])
    })

    it("vem depois de quem não tem jornada importada", () => {
      const semJornada = { ...criarMotorista({ id: 3, nome: "Sem jornada" }), viagens: [] }
      const ordem = filtrarMotoristasCompativeis([pararamAs("20:30"), semJornada], contexto)
      expect(ordem.map((m) => m.id)).toEqual([semJornada.id, pararamAs("20:30").id])
    })

    it("pelo relatório às 21:30 (livre 08:30, depois da viagem das 08:00): sai da sugestão", () => {
      const relatorio = pararamAs("21:30")
      expect(motivoIndisponivel(relatorio, inicio, fim, hoje)).toMatch(/^Descanso até 05\/11 08:30/)
      expect(sugerirMotoristaAutomatico([relatorio], fim, contexto)).toBeNull()
    })

    it("livre entre a apresentação e a viagem: aviso de checklist reduzido", () => {
      expect(calcularAvisoDescanso(pararamAs("20:30"), { inicioPrevisto: inicio }, hoje)).toBe(
        "Checklist reduzido: motorista termina o descanso às 05/11 07:30, 30min antes da viagem (ideal: 1h).",
      )
      expect(calcularAvisoDescanso(pararamAs("21:00"), { inicioPrevisto: inicio }, hoje)).toBe(
        "Checklist reduzido: motorista termina o descanso às 05/11 08:00, no horário da viagem, sem tempo de checklist (ideal: 1h).",
      )
    })

    it("livre só depois da viagem: aviso de interjornada com a hora em que fica disponível, arredondando o descanso pra baixo", () => {
      expect(calcularAvisoDescanso(pararamAs("21:01"), { inicioPrevisto: inicio }, hoje)).toBe(
        "Interjornada: motorista disponível só a partir de 05/11 08:01, 1min depois do horário da viagem (10.9h de descanso até a viagem, mínimo 11h).",
      )
    })

    it("atraso conta: prevista até 18:00, finalizada às 21:30, sai da sugestão e ganha aviso", () => {
      const motorista = viagemDoDia("18:00", { status: "FINALIZADA" as const, finalizadoEm: b("2026-11-04T21:30:00") })

      expect(motivoIndisponivel(motorista, inicio, fim, hoje)).toMatch(/^Descanso até 05\/11 08:30/)
      expect(calcularAvisoDescanso(motorista, { inicioPrevisto: inicio }, hoje)).toBe(
        "Interjornada: motorista disponível só a partir de 05/11 08:30, 30min depois do horário da viagem (10.5h de descanso até a viagem, mínimo 11h).",
      )
    })
  })

  describe("viagem antes do primeiro registro: não bloqueia por palpite", () => {
    const bsb = (iso: string) => new Date(`${iso}-03:00`)
    const contexto = (dia: string) => ({
      turnoViagem: "MANHA" as Turno,
      diasViagem: 1,
      dataInicioViagem: bsb(`${dia}T08:00:00`),
      fimViagem: bsb(`${dia}T17:00:00`),
      integracaoExigida: null,
      hoje: bsb("2026-10-06T12:00:00"),
    })
    const conhecidoSo06 = criarMotorista({ registrosJornada: [{ data: bsb("2026-10-06T00:00:00"), codigo: 1, fimJornada: null }] })

    it("sabendo só que 06/10 é o 1º dia, não conclui 'Folga em 05/10'", () => {
      expect(motivoForaDaRegra(conhecidoSo06, contexto("2026-10-05"))).toBeNull()
    })

    it("de 06/10 em diante continua valendo o ciclo conhecido", () => {
      expect(motivoForaDaRegra(conhecidoSo06, contexto("2026-10-12"))).toBe("Folga em 12/10")
    })
  })

  describe("descanso depois de chegar de madrugada: vale o dia em que a jornada começou", () => {
    const bsb = (iso: string) => new Date(`${iso}-03:00`)
    const hoje = bsb("2026-10-05T12:00:00")
    const noDia = (dia: string, codigo: number, fimJornada: Date | null = null) => ({ data: bsb(`${dia}T00:00:00`), codigo, fimJornada })
    const daNoite = (fimPrevisto: Date) => ({
      id: 70,
      status: "ALOCADA" as const,
      inicioPrevisto: bsb("2026-10-05T20:00:00"),
      fimPrevisto,
    })
    const proximaInicio = bsb("2026-10-06T20:00:00")
    const proximaFim = bsb("2026-10-07T02:00:00")

    it("viagem do 5º dia que chega às 02:00 do dia seguinte exige 11h, não 35h", () => {
      const motorista = {
        ...criarMotorista({ registrosJornada: [noDia("2026-10-05", 5)] }),
        viagens: [daNoite(bsb("2026-10-06T02:00:00"))],
      }

      expect(calcularDescansoAntesDaViagem(motorista, proximaInicio, hoje)?.minimoHoras).toBe(11)
      expect(motivoIndisponivel(motorista, proximaInicio, proximaFim, hoje)).toBeNull()
    })

    it("jornada do relatório que termina de madrugada conta no dia dela", () => {
      const motorista = criarMotorista({ registrosJornada: [noDia("2026-10-05", 5, bsb("2026-10-06T02:00:00"))] })

      expect(calcularDescansoAntesDaViagem(motorista, proximaInicio, hoje)?.minimoHoras).toBe(11)
    })

    it("chegada de madrugada no fim do 6º dia continua exigindo 35h", () => {
      const motorista = {
        ...criarMotorista({ registrosJornada: [noDia("2026-10-05", 6)] }),
        viagens: [daNoite(bsb("2026-10-06T02:00:00"))],
      }

      expect(calcularDescansoAntesDaViagem(motorista, proximaInicio, hoje)?.minimoHoras).toBe(35)
    })

    it("viagem de uma jornada que chega de manhã continua sendo do 5º dia (11h)", () => {
      const motorista = {
        ...criarMotorista({ registrosJornada: [noDia("2026-10-05", 5)] }),
        viagens: [daNoite(bsb("2026-10-06T04:00:00"))],
      }

      expect(calcularDescansoAntesDaViagem(motorista, proximaInicio, hoje)?.minimoHoras).toBe(11)
    })

    it("viagem de mais de 24h que chega às 04:00 ou depois já é trabalho no dia seguinte (35h)", () => {
      const motorista = {
        ...criarMotorista({ registrosJornada: [noDia("2026-10-05", 5)] }),
        viagens: [daNoite(bsb("2026-10-06T20:01:00"))],
      }

      expect(calcularDescansoAntesDaViagem(motorista, bsb("2026-10-08T20:00:00"), hoje)?.minimoHoras).toBe(35)
    })

    it("jornada do relatório que termina de manhã no dia seguinte conta no dia dela", () => {
      const motorista = criarMotorista({ registrosJornada: [noDia("2026-10-05", 5, bsb("2026-10-06T07:00:00"))] })

      expect(calcularDescansoAntesDaViagem(motorista, proximaInicio, hoje)?.minimoHoras).toBe(11)
    })

    it("viagem que começa e termina na mesma madrugada fica no próprio dia", () => {
      const motorista = {
        ...criarMotorista({ registrosJornada: [noDia("2026-10-05", 5)] }),
        viagens: [
          { id: 71, status: "ALOCADA" as const, inicioPrevisto: bsb("2026-10-06T00:30:00"), fimPrevisto: bsb("2026-10-06T03:00:00") },
        ],
      }

      expect(calcularDescansoAntesDaViagem(motorista, proximaInicio, hoje)?.minimoHoras).toBe(35)
    })
  })

  describe("motoristaEhCompativel", () => {
    const hoje = new Date("2026-07-08T00:00:00")

    it("nega quando o turno do motorista diverge do turno da viagem", () => {
      const motorista = criarMotorista({ turno: "NOITE", codigoHoje: 1 })
      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 1,
          dataInicioViagem: hoje,
          integracaoExigida: null,
          hoje,
        }),
      ).toBe(false)
    })

    it("nega motorista em treinamento, mesmo compatível em tudo o mais", () => {
      const motorista = criarMotorista({ tipo: "TREINAMENTO" as const, codigoHoje: 1 })
      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 1,
          dataInicioViagem: hoje,
          integracaoExigida: null,
          hoje,
        }),
      ).toBe(false)
    })

    it.each(["INSTRUTOR", "INTERNO"] as const)("%s cabe na regra (escolha manual), mas não entra na sugestão automática", (tipo) => {
      const contexto = { turnoViagem: "MANHA" as Turno, diasViagem: 1, dataInicioViagem: hoje, integracaoExigida: null, hoje }
      const especial = criarMotorista({ id: 2, nome: "Especial", tipo, codigoHoje: 1 })
      const comum = criarMotorista({ id: 3, nome: "Comum", codigoHoje: 1 })

      expect(motoristaEhCompativel(especial, contexto)).toBe(true)
      expect(filtrarMotoristasCompativeis([especial, comum], contexto).map((m) => m.id)).toEqual([3])
    })

    it("nega enchedor — não faz viagem", () => {
      const motorista = criarMotorista({ tipo: "ENCHEDOR", codigoHoje: 1 })
      expect(
        motoristaEhCompativel(motorista, { turnoViagem: "MANHA", diasViagem: 1, dataInicioViagem: hoje, integracaoExigida: null, hoje }),
      ).toBe(false)
    })

    it("aceita quando os dias disponíveis no dia da viagem cobrem a duração pedida", () => {
      const motorista = criarMotorista({ codigoHoje: 3 })
      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 3,
          dataInicioViagem: hoje,
          integracaoExigida: null,
          hoje,
        }),
      ).toBe(true)
    })

    it("aceita a viagem que termina exatamente no 6º dia (3º dia + 4 dias = dias 3,4,5,6)", () => {
      const motorista = criarMotorista({ codigoHoje: 3 })
      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 4,
          dataInicioViagem: hoje,
          integracaoExigida: null,
          hoje,
        }),
      ).toBe(true)
    })

    it("nega quando a viagem invadiria a folga (3º dia + 5 dias passaria do 6º dia)", () => {
      const motorista = criarMotorista({ codigoHoje: 3 })
      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 5,
          dataInicioViagem: hoje,
          integracaoExigida: null,
          hoje,
        }),
      ).toBe(false)
    })

    it("aceita uma viagem de 1 dia iniciando no 6º dia (ainda trabalha, folga só no 7º)", () => {
      const motorista = criarMotorista({ codigoHoje: 6 })
      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 1,
          dataInicioViagem: hoje,
          integracaoExigida: null,
          hoje,
        }),
      ).toBe(true)
    })

    it("nega uma viagem de 2 dias iniciando no 6º dia (o 2º dia cairia na folga)", () => {
      const motorista = criarMotorista({ codigoHoje: 6 })
      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 2,
          dataInicioViagem: hoje,
          integracaoExigida: null,
          hoje,
        }),
      ).toBe(false)
    })

    it("bloqueia uma viagem que começaria no próprio dia de Folga do motorista", () => {
      const motorista = criarMotorista({ codigoHoje: 7 })
      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 1,
          dataInicioViagem: hoje,
          integracaoExigida: null,
          hoje,
        }),
      ).toBe(false)
    })

    it("libera o motorista no dia seguinte à Folga (ciclo reinicia em 1)", () => {
      const motorista = criarMotorista({ codigoHoje: 7 })
      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 5,
          dataInicioViagem: new Date("2026-07-09T00:00:00"),
          integracaoExigida: null,
          hoje,
        }),
      ).toBe(true)
    })

    it("projeta a jornada pela data real de início da viagem, não pelo dia de hoje", () => {
      // Hoje ele está no dia 3 (parece disponível), mas a viagem só começa daqui
      // a 4 dias — quando, pela rotação, ele já estaria de folga.
      const motorista = criarMotorista({ codigoHoje: 3 })
      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 1,
          dataInicioViagem: new Date("2026-07-12T00:00:00"),
          integracaoExigida: null,
          hoje,
        }),
      ).toBe(false)
    })

    it("libera motorista sem dias hoje quando a viagem começa depois do reset do ciclo", () => {
      // Hoje ele está no dia 6 (0 disponíveis agora), mas a viagem só começa
      // daqui a 2 dias, quando o ciclo já reseta pro dia 1.
      const motorista = criarMotorista({ codigoHoje: 6 })
      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 1,
          dataInicioViagem: new Date("2026-07-10T00:00:00"),
          integracaoExigida: null,
          hoje,
        }),
      ).toBe(true)
    })

    it("bloqueia motorista no 6º dia (hoje) pra uma viagem amanhã — amanhã ele estaria no 7º dia (Folga obrigatória)", () => {
      const motorista = criarMotorista({ codigoHoje: 6 })
      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 1,
          dataInicioViagem: new Date("2026-07-09T00:00:00"), // hoje + 1 dia
          integracaoExigida: null,
          hoje,
        }),
      ).toBe(false)
    })

    it("respeita um registro manual futuro (ex: Férias) na data em que ele existe, e libera depois de um registro que encerra o período", () => {
      const motorista = criarMotorista({
        codigoHoje: 3,
        registrosJornada: [
          { data: hoje, codigo: 3 },
          { data: new Date("2026-07-11T00:00:00"), codigo: 8 }, // Férias marcada manualmente
          { data: new Date("2026-07-20T00:00:00"), codigo: 1 }, // volta ao trabalho
        ],
      })

      const contextoBase = { turnoViagem: "MANHA" as Turno, diasViagem: 1, integracaoExigida: null, hoje }

      expect(motoristaEhCompativel(motorista, { ...contextoBase, dataInicioViagem: new Date("2026-07-11T00:00:00") })).toBe(false) // no meio das férias
      expect(motoristaEhCompativel(motorista, { ...contextoBase, dataInicioViagem: new Date("2026-07-15T00:00:00") })).toBe(false) // férias não rotacionam sozinhas, continua bloqueado
      expect(motoristaEhCompativel(motorista, { ...contextoBase, dataInicioViagem: new Date("2026-07-20T00:00:00") })).toBe(true) // registro explícito de volta ao trabalho
    })

    it("usa o fim real da viagem para bloquear a invasão da folga ao cruzar para o dia seguinte", () => {
      const hojeBrasilia = new Date("2026-07-08T00:00:00-03:00")
      const motoristaNoSextoDia = criarMotorista({ codigoHoje: 6, diaDoCodigo: hojeBrasilia })
      const saindoNoSextoDiaAsOito = (fim: string) =>
        motoristaEhCompativel(motoristaNoSextoDia, {
          turnoViagem: "MANHA",
          diasViagem: 1,
          dataInicioViagem: new Date("2026-07-08T20:00:00-03:00"),
          fimViagem: new Date(fim),
          integracaoExigida: null,
          hoje: hojeBrasilia,
        })

      // Viagem de uma jornada (até 24h) é do 6º dia, chegue a hora que chegar;
      // passando de 24h entra no 7º (folga).
      expect(saindoNoSextoDiaAsOito("2026-07-09T02:00:00-03:00")).toBe(true)
      expect(saindoNoSextoDiaAsOito("2026-07-09T05:00:00-03:00")).toBe(true)
      expect(saindoNoSextoDiaAsOito("2026-07-09T20:00:00-03:00")).toBe(true)
      expect(saindoNoSextoDiaAsOito("2026-07-09T20:30:00-03:00")).toBe(false)

      expect(
        motoristaEhCompativel(motoristaNoSextoDia, {
          turnoViagem: "MANHA",
          diasViagem: 1,
          dataInicioViagem: new Date("2026-07-08T08:00:00-03:00"),
          fimViagem: new Date("2026-07-08T20:00:00-03:00"),
          integracaoExigida: null,
          hoje: hojeBrasilia,
        }),
      ).toBe(true)
    })

    it("libera quando a viagem não exige integração", () => {
      const motorista = criarMotorista({ codigoHoje: 1 })
      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 1,
          dataInicioViagem: hoje,
          integracaoExigida: null,
          hoje,
        }),
      ).toBe(true)
    })

    it("nega quando a viagem exige integração e o motorista não tem nenhuma para o cliente", () => {
      const motorista = criarMotorista({ codigoHoje: 1, integracao: [] })
      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 1,
          dataInicioViagem: hoje,
          integracaoExigida: "AMBEV",
          hoje,
        }),
      ).toBe(false)
    })

    it("nega quando a integração existe mas está INATIVA", () => {
      const motorista = criarMotorista({
        codigoHoje: 1,
        integracao: [{ cliente: "AMBEV", status: "INATIVO", dataValidade: new Date("2027-01-01") }],
      })
      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 1,
          dataInicioViagem: hoje,
          integracaoExigida: "AMBEV",
          hoje,
        }),
      ).toBe(false)
    })

    it("nega quando a integração ATIVA já venceu antes do início da viagem", () => {
      const motorista = criarMotorista({
        codigoHoje: 1,
        integracao: [{ cliente: "AMBEV", status: "ATIVO", dataValidade: new Date("2026-07-01") }],
      })
      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 1,
          dataInicioViagem: hoje,
          integracaoExigida: "AMBEV",
          hoje,
        }),
      ).toBe(false)
    })

    it("aceita quando a integração está ATIVA e válida na data de início (mesmo com grafia diferente)", () => {
      const motorista = criarMotorista({
        codigoHoje: 1,
        integracao: [{ cliente: "ambev", status: "ATIVO", dataValidade: new Date("2027-01-01") }],
      })
      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 1,
          dataInicioViagem: hoje,
          integracaoExigida: "AMBEV",
          hoje,
        }),
      ).toBe(true)
    })

    it("vigora até o fim do dia de Brasília da validade da integração", () => {
      const motorista = criarMotorista({
        codigoHoje: 1,
        integracao: [{ cliente: "AMBEV", status: "ATIVO", dataValidade: new Date("2026-07-10T00:00:00Z") }],
      })

      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 1,
          dataInicioViagem: new Date("2026-07-10T08:00:00-03:00"),
          integracaoExigida: "AMBEV",
          hoje,
        }),
      ).toBe(true)

      expect(
        motoristaEhCompativel(motorista, {
          turnoViagem: "MANHA",
          diasViagem: 1,
          dataInicioViagem: new Date("2026-07-11T08:00:00-03:00"),
          integracaoExigida: "AMBEV",
          hoje,
        }),
      ).toBe(false)
    })
  })

  describe("motoristaEhCompativel — produto", () => {
    const hoje = new Date("2026-07-08T00:00:00")
    const contextoBase = {
      turnoViagem: "MANHA" as Turno,
      diasViagem: 1,
      dataInicioViagem: hoje,
      integracaoExigida: null,
      hoje,
    }

    it("bloqueia (não é só aviso) quando o motorista não está autorizado pro produto exigido", () => {
      const motorista = criarMotorista({ codigoHoje: 1, produtosAutorizados: ["NITROGENIO"] })
      expect(motoristaEhCompativel(motorista, { ...contextoBase, produtoExigido: "CO2" })).toBe(false)
    })

    it("aceita quando o produto exigido está entre os autorizados do motorista", () => {
      const motorista = criarMotorista({ codigoHoje: 1, produtosAutorizados: ["CO2"] })
      expect(motoristaEhCompativel(motorista, { ...contextoBase, produtoExigido: "CO2" })).toBe(true)
    })

    it("o exemplo literal do pedido: motorista autorizado só pra CO2 não pode ir numa viagem de Nitrogênio, mas pode numa de CO2", () => {
      const motoristaSoCO2 = criarMotorista({ codigoHoje: 1, produtosAutorizados: ["CO2"] })

      expect(motoristaEhCompativel(motoristaSoCO2, { ...contextoBase, produtoExigido: "NITROGENIO" })).toBe(false)
      expect(motoristaEhCompativel(motoristaSoCO2, { ...contextoBase, produtoExigido: "CO2" })).toBe(true)
    })

    it("motorista autorizado pra vários produtos é compatível com qualquer um deles", () => {
      const motorista = criarMotorista({ codigoHoje: 1, produtosAutorizados: ["CO2", "NITROGENIO", "ARGONIO"] })

      expect(motoristaEhCompativel(motorista, { ...contextoBase, produtoExigido: "NITROGENIO" })).toBe(true)
      expect(motoristaEhCompativel(motorista, { ...contextoBase, produtoExigido: "ARGONIO" })).toBe(true)
    })

    it("motorista sem nenhum produto autorizado (ex: cadastrado antes desse campo existir) não é compatível com nenhuma viagem que exija produto", () => {
      const motorista = criarMotorista({ codigoHoje: 1, produtosAutorizados: [] })
      expect(motoristaEhCompativel(motorista, { ...contextoBase, produtoExigido: "CO2" })).toBe(false)
    })

    it("viagem sem produto definido (histórico anterior a esse campo) não restringe — undefined/null se comporta como integracaoExigida", () => {
      const motorista = criarMotorista({ codigoHoje: 1, produtosAutorizados: [] })

      expect(motoristaEhCompativel(motorista, { ...contextoBase, produtoExigido: null })).toBe(true)
      expect(motoristaEhCompativel(motorista, contextoBase)).toBe(true)
    })
  })

  describe("filtrarMotoristasCompativeis", () => {
    const hoje = new Date("2026-07-08T00:00:00")
    const contexto = {
      turnoViagem: "MANHA" as Turno,
      diasViagem: 1,
      dataInicioViagem: hoje,
      integracaoExigida: null,
      hoje,
    }

    it("remove os incompatíveis e ordena os demais por dias disponíveis (mais livre primeiro)", () => {
      const ocupado = criarMotorista({ id: 1, nome: "Carlos", codigoHoje: 5 }) // 1 disponível
      const livre = criarMotorista({ id: 2, nome: "Ana", codigoHoje: 1 }) // 5 disponíveis
      const foraDeTurno = criarMotorista({ id: 3, nome: "Bruno", turno: "NOITE", codigoHoje: 1 })

      const resultado = filtrarMotoristasCompativeis([ocupado, livre, foraDeTurno], contexto)

      expect(resultado.map((m) => m.id)).toEqual([2, 1])
    })

    it("roster misto: só sobram os motoristas autorizados pro produto exigido, os demais são removidos como qualquer outro incompatível", () => {
      const soCO2 = criarMotorista({ id: 1, nome: "Só CO2", codigoHoje: 1, produtosAutorizados: ["CO2"] })
      const multiProduto = criarMotorista({ id: 2, nome: "Multi", codigoHoje: 1, produtosAutorizados: ["NITROGENIO", "CO2"] })
      const semProduto = criarMotorista({ id: 3, nome: "Sem Produto", codigoHoje: 1, produtosAutorizados: [] })
      const outroProduto = criarMotorista({ id: 4, nome: "Outro Produto", codigoHoje: 1, produtosAutorizados: ["ARGONIO"] })

      const resultado = filtrarMotoristasCompativeis([soCO2, multiProduto, semProduto, outroProduto], {
        ...contexto,
        produtoExigido: "CO2",
      })

      expect(resultado.map((m) => m.id).sort()).toEqual([1, 2])
    })

    it("em empate de disponibilidade, desempata por nome em ordem alfabética", () => {
      const zeca = criarMotorista({ id: 1, nome: "Zeca", codigoHoje: 1 })
      const ana = criarMotorista({ id: 2, nome: "Ana", codigoHoje: 1 })

      const resultado = filtrarMotoristasCompativeis([zeca, ana], contexto)

      expect(resultado.map((m) => m.nome)).toEqual(["Ana", "Zeca"])
    })

    it("prioriza quem libera mais perto do horário ideal (respeitando o descanso), mesmo com menos dias disponíveis", () => {
      // horário ideal = dataInicioViagem (08/07 00:00) - 1h = 07/07 23:00
      const liberaPerto = criarMotorista({
        id: 1,
        nome: "Libera Perto",
        codigoHoje: 5, // só 1 dia disponível
        registrosJornada: comFimJornadaAnterior(new Date("2026-07-07T10:00:00")), // +11h = 21:00, folga de 120min até o ideal
      })
      const semDadoDeRelatorio = criarMotorista({
        id: 2,
        nome: "Sem Relatorio",
        codigoHoje: 1, // 5 dias disponíveis
      })

      const resultado = filtrarMotoristasCompativeis([semDadoDeRelatorio, liberaPerto], contexto)

      expect(resultado.map((m) => m.id)).toEqual([1, 2])
    })

    it("motorista sem dado de relatório vai pro fim da lista, não é excluído", () => {
      const comDado = criarMotorista({ id: 1, nome: "Com Dado", registrosJornada: comFimJornadaAnterior(new Date("2026-07-07T10:00:00")) })
      const semDado = criarMotorista({ id: 2, nome: "Sem Dado" })

      const resultado = filtrarMotoristasCompativeis([semDado, comDado], contexto)

      expect(resultado.map((m) => m.id)).toEqual([1, 2])
    })

    it("em empate de folga até o ideal, desempata por dias disponíveis (critério anterior)", () => {
      const mesmaFolgaMenosLivre = criarMotorista({
        id: 1,
        nome: "Menos Livre",
        codigoHoje: 5,
        registrosJornada: comFimJornadaAnterior(new Date("2026-07-07T10:00:00")),
      })
      const mesmaFolgaMaisLivre = criarMotorista({
        id: 2,
        nome: "Mais Livre",
        codigoHoje: 1,
        registrosJornada: comFimJornadaAnterior(new Date("2026-07-07T10:00:00")), // mesmo fim = mesma folga até o ideal
      })

      const resultado = filtrarMotoristasCompativeis([mesmaFolgaMenosLivre, mesmaFolgaMaisLivre], contexto)

      expect(resultado.map((m) => m.id)).toEqual([2, 1])
    })

    it("interjornada nunca exclui: quem violaria o descanso ainda é sugerido, só fica depois de quem respeita", () => {
      const respeita = criarMotorista({
        id: 1,
        nome: "Respeita",
        registrosJornada: comFimJornadaAnterior(new Date("2026-07-07T10:00:00")), // +11h = 21:00, antes do ideal (23:00) — respeita
      })
      const viola = criarMotorista({
        id: 2,
        nome: "Viola",
        registrosJornada: comFimJornadaAnterior(new Date("2026-07-07T20:00:00")), // +11h = 07:00 do dia 08 — depois do ideal (23:00) — viola
      })

      const resultado = filtrarMotoristasCompativeis([viola, respeita], contexto)

      expect(resultado.map((m) => m.id)).toEqual([1, 2])
    })

    it("prioriza motoristas que chegam 1h antes do início da viagem e usa o código projetado da última jornada para o descanso de 35h", () => {
      const hoje = new Date("2026-10-10T00:00:00-03:00")
      const consegueChegar = criarMotorista({
        id: 1,
        nome: "Chega",
        codigoHoje: 3,
        registrosJornada: [{ data: new Date("2026-10-10T00:00:00-03:00"), codigo: 1, fimJornada: new Date("2026-10-10T17:00:00-03:00") }],
      })
      const naoChega = criarMotorista({
        id: 2,
        nome: "Não Chega",
        codigoHoje: 3,
        registrosJornada: [{ data: new Date("2026-10-10T00:00:00-03:00"), codigo: 1, fimJornada: new Date("2026-10-10T20:00:00-03:00") }],
      })
      const noSextoDia = criarMotorista({
        id: 3,
        nome: "Sexto",
        codigoHoje: 3,
        registrosJornada: [{ data: new Date("2026-10-09T00:00:00-03:00"), codigo: 6, fimJornada: new Date("2026-10-09T20:00:00-03:00") }],
      })

      const contextoViagem = {
        turnoViagem: "MANHA" as Turno,
        diasViagem: 1,
        dataInicioViagem: new Date("2026-10-11T05:30:00-03:00"),
        integracaoExigida: null,
        hoje,
      }

      expect(motoristaChegaATempo(consegueChegar, contextoViagem)).toBe(true)
      expect(motoristaChegaATempo(naoChega, contextoViagem)).toBe(false)
      expect(motoristaChegaATempo(noSextoDia, contextoViagem)).toBe(false)

      const resultado = filtrarMotoristasCompativeis([naoChega, noSextoDia, consegueChegar], contextoViagem)
      expect(resultado.map((m) => m.id)).toEqual([1, 3, 2])
    })
  })

  describe("periodoConflita", () => {
    it("detecta sobreposição real de horário", () => {
      expect(
        periodoConflita(
          new Date("2026-07-10T08:00:00"),
          new Date("2026-07-10T12:00:00"),
          new Date("2026-07-10T10:00:00"),
          new Date("2026-07-10T14:00:00"),
        ),
      ).toBe(true)
    })

    it("não considera conflito quando os períodos só se tocam na borda", () => {
      expect(
        periodoConflita(
          new Date("2026-07-10T08:00:00"),
          new Date("2026-07-10T12:00:00"),
          new Date("2026-07-10T12:00:00"),
          new Date("2026-07-10T14:00:00"),
        ),
      ).toBe(false)
    })

    it("não considera conflito quando os períodos são totalmente separados", () => {
      expect(
        periodoConflita(
          new Date("2026-07-10T08:00:00"),
          new Date("2026-07-10T09:00:00"),
          new Date("2026-07-11T08:00:00"),
          new Date("2026-07-11T09:00:00"),
        ),
      ).toBe(false)
    })
  })

  describe("periodosConflitamComDescanso", () => {
    it("detecta conflito quando os períodos se sobrepõem no tempo", () => {
      expect(
        periodosConflitamComDescanso(
          new Date("2026-07-10T08:00:00"),
          new Date("2026-07-10T12:00:00"),
          new Date("2026-07-10T10:00:00"),
          new Date("2026-07-10T14:00:00"),
        ),
      ).toBe(true)
    })

    it("exige 11h reais de descanso entre o fim de uma viagem e o início da outra", () => {
      // Termina 03h; a próxima começa 09h do mesmo dia — só 6h de intervalo.
      expect(
        periodosConflitamComDescanso(
          new Date("2026-07-08T08:00:00"),
          new Date("2026-07-09T03:00:00"),
          new Date("2026-07-09T09:00:00"),
          new Date("2026-07-10T03:00:00"),
        ),
      ).toBe(true)
    })

    it("não conflita quando o intervalo é de exatamente 11h (mínimo legal)", () => {
      expect(
        periodosConflitamComDescanso(
          new Date("2026-07-08T08:00:00"),
          new Date("2026-07-09T03:00:00"),
          new Date("2026-07-09T15:00:00"), // apresentação às 14:00 = 03:00 + 11h
          new Date("2026-07-09T20:00:00"),
        ),
      ).toBe(false)
    })

    it("conflita mesmo cruzando a meia-noite quando o intervalo real é bem menor que 11h", () => {
      // Termina 23h50 de um dia; a próxima começa 00h10 do dia seguinte —
      // calendário "libera no dia seguinte", mas só 20 minutos de descanso real.
      expect(
        periodosConflitamComDescanso(
          new Date("2026-07-08T08:00:00"),
          new Date("2026-07-08T23:50:00"),
          new Date("2026-07-09T00:10:00"),
          new Date("2026-07-09T10:00:00"),
        ),
      ).toBe(true)
    })

    it("não conflita com um intervalo de vários dias entre as viagens", () => {
      expect(
        periodosConflitamComDescanso(
          new Date("2026-07-08T08:00:00"),
          new Date("2026-07-09T03:00:00"),
          new Date("2026-07-15T05:00:00"),
          new Date("2026-07-15T20:00:00"),
        ),
      ).toBe(false)
    })

    it("é simétrica: a ordem dos argumentos (qual viagem é 'A' ou 'B') não muda o resultado", () => {
      const inicioA = new Date("2026-07-08T08:00:00")
      const fimA = new Date("2026-07-09T03:00:00")
      const inicioB = new Date("2026-07-09T09:00:00")
      const fimB = new Date("2026-07-10T03:00:00")

      expect(periodosConflitamComDescanso(inicioA, fimA, inicioB, fimB)).toBe(periodosConflitamComDescanso(inicioB, fimB, inicioA, fimA))
    })
  })

  describe("motoristaEstaDisponivelNoPeriodo", () => {
    const hoje = new Date("2026-07-08T00:00:00")
    const inicioNovaViagem = new Date("2026-07-10T09:00:00")
    const fimNovaViagem = new Date("2026-07-11T09:00:00")

    it("fica indisponível se já tem viagem ativa sobreposta (considerando o dia de descanso)", () => {
      const motorista = {
        ...criarMotorista({}),
        viagens: [
          {
            id: 1,
            inicioPrevisto: new Date("2026-07-10T08:00:00"),
            fimPrevisto: new Date("2026-07-10T12:00:00"),
            status: "ALOCADA" as const,
            deletadoEm: null,
          },
        ],
      }

      expect(motoristaEstaDisponivelNoPeriodo(motorista, inicioNovaViagem, fimNovaViagem, hoje)).toBe(false)
    })

    it("ignora viagens CANCELADA ao calcular disponibilidade (a viagem não aconteceu)", () => {
      const motorista = {
        ...criarMotorista({}),
        viagens: [
          {
            id: 1,
            inicioPrevisto: new Date("2026-07-10T08:00:00"),
            fimPrevisto: new Date("2026-07-10T12:00:00"),
            status: "CANCELADA" as const,
            deletadoEm: null,
          },
        ],
      }

      expect(motoristaEstaDisponivelNoPeriodo(motorista, inicioNovaViagem, fimNovaViagem, hoje)).toBe(true)
    })

    it("considera viagens FINALIZADA ao calcular disponibilidade (o descanso ainda se aplica a uma viagem já concluída)", () => {
      const motorista = {
        ...criarMotorista({}),
        viagens: [
          {
            id: 1,
            inicioPrevisto: new Date("2026-07-10T08:00:00"),
            fimPrevisto: new Date("2026-07-10T12:00:00"),
            status: "FINALIZADA" as const,
            deletadoEm: null,
          },
        ],
      }

      expect(motoristaEstaDisponivelNoPeriodo(motorista, inicioNovaViagem, fimNovaViagem, hoje)).toBe(false)
    })

    it("ignora viagens com deletadoEm preenchido (soft delete)", () => {
      const motorista = {
        ...criarMotorista({}),
        viagens: [
          {
            id: 1,
            inicioPrevisto: new Date("2026-07-10T08:00:00"),
            fimPrevisto: new Date("2026-07-10T12:00:00"),
            status: "ALOCADA" as const,
            deletadoEm: new Date("2026-07-01T00:00:00"),
          },
        ],
      }

      expect(motoristaEstaDisponivelNoPeriodo(motorista, inicioNovaViagem, fimNovaViagem, hoje)).toBe(true)
    })

    it("exige 35h (não 11h) quando a viagem anterior encerra o 6º dia consecutivo do motorista", () => {
      // Motorista no 6º dia hoje (08/07); a última viagem (já FINALIZADA —
      // e ainda assim considerada, ver viagemBloqueiaAgenda) termina às 19h
      // do próprio dia 08 — amanhã (09/07) é Folga por rotação, mas isso
      // sozinho não garante 35h reais: só bloqueia o calendário do dia de Folga.
      const motorista = {
        ...criarMotorista({ codigoHoje: 6 }),
        viagens: [
          {
            id: 1,
            inicioPrevisto: new Date("2026-07-08T07:00:00"),
            fimPrevisto: new Date("2026-07-08T19:00:00"),
            status: "FINALIZADA" as const,
            deletadoEm: null,
          },
        ],
      }

      // 19h (08/07) + 24h de Folga + 11h de interjornada = 35h → só libera 06h do dia 10/07.
      // Uma viagem pouco depois da virada do dia 10 (~29h de intervalo) ainda viola.
      expect(motoristaEstaDisponivelNoPeriodo(motorista, new Date("2026-07-10T00:30:00"), new Date("2026-07-10T12:00:00"), hoje)).toBe(
        false,
      )

      // Viagem às 05h59: o descanso só acaba às 06h, depois da viagem.
      expect(motoristaEstaDisponivelNoPeriodo(motorista, new Date("2026-07-10T05:59:00"), new Date("2026-07-10T18:00:00"), hoje)).toBe(
        false,
      )
      // Viagem às 06h (apresentação às 05h): livre no horário da viagem, com checklist reduzido.
      expect(motoristaEstaDisponivelNoPeriodo(motorista, new Date("2026-07-10T06:00:00"), new Date("2026-07-10T18:00:00"), hoje)).toBe(true)
      // Viagem às 07h = apresentação às 06h, exatamente 35h: respeita o descanso.
      expect(motoristaEstaDisponivelNoPeriodo(motorista, new Date("2026-07-10T07:00:00"), new Date("2026-07-10T18:00:00"), hoje)).toBe(true)
    })
  })

  describe("filtrarMotoristasDisponiveisNoPeriodo", () => {
    it("mantém apenas quem não tem conflito de agenda no período", () => {
      const hoje = new Date("2026-07-08T00:00:00")
      const inicioNovaViagem = new Date("2026-07-10T09:00:00")
      const fimNovaViagem = new Date("2026-07-11T09:00:00")

      const ocupado = {
        ...criarMotorista({ id: 1, nome: "Ocupado" }),
        viagens: [
          {
            id: 1,
            inicioPrevisto: new Date("2026-07-10T08:00:00"),
            fimPrevisto: new Date("2026-07-10T12:00:00"),
            status: "ALOCADA" as const,
            deletadoEm: null,
          },
        ],
      }
      const livre = {
        ...criarMotorista({ id: 2, nome: "Livre" }),
        viagens: [],
      }

      const resultado = filtrarMotoristasDisponiveisNoPeriodo([ocupado, livre], inicioNovaViagem, fimNovaViagem, hoje)

      expect(resultado.map((m) => m.nome)).toEqual(["Livre"])
    })
  })

  describe("sugerirMotoristaAutomatico", () => {
    const hoje = new Date("2026-07-08T00:00:00")

    const fimViagem = new Date("2026-07-08T23:59:00")

    it("retorna null quando ninguém é compatível", () => {
      const motorista = { ...criarMotorista({ turno: "NOITE" }), viagens: [] }
      const resultado = sugerirMotoristaAutomatico([motorista], fimViagem, {
        turnoViagem: "MANHA",
        diasViagem: 1,
        dataInicioViagem: hoje,
        integracaoExigida: null,
        hoje,
      })

      expect(resultado).toBeNull()
    })

    it("retorna o motorista mais disponível entre os compatíveis", () => {
      const menosDisponivel = { ...criarMotorista({ id: 1, nome: "Carlos", codigoHoje: 5 }), viagens: [] }
      const maisDisponivel = { ...criarMotorista({ id: 2, nome: "Ana", codigoHoje: 1 }), viagens: [] }

      const resultado = sugerirMotoristaAutomatico([menosDisponivel, maisDisponivel], fimViagem, {
        turnoViagem: "MANHA",
        diasViagem: 1,
        dataInicioViagem: hoje,
        integracaoExigida: null,
        hoje,
      })

      expect(resultado?.id).toBe(2)
    })
  })

  describe("sugerirAlocacoesEmLote", () => {
    function comAgenda(parcial: ParcialMotorista) {
      return { ...criarMotorista(parcial), viagens: [] }
    }

    it("não repete o mesmo motorista em duas viagens do lote com período sobreposto", () => {
      const maisDisponivel = comAgenda({ id: 1, nome: "Ana", codigoHoje: 1, diaDoCodigo: new Date("2026-07-04T00:00:00-03:00") }) // 5 disponíveis
      const menosDisponivel = comAgenda({ id: 2, nome: "Bruno", codigoHoje: 3, diaDoCodigo: new Date("2026-07-04T00:00:00-03:00") }) // 3 disponíveis
      const hoje = new Date("2026-07-04T00:00:00-03:00")

      const viagens = [
        {
          id: 10,
          turno: "MANHA" as Turno,
          diasViagem: 2,
          inicioPrevisto: new Date("2026-07-04T08:00:00-03:00"),
          fimPrevisto: new Date("2026-07-06T08:00:00-03:00"),
          integracaoExigida: null,
        },
        {
          id: 11,
          turno: "MANHA" as Turno,
          diasViagem: 2,
          inicioPrevisto: new Date("2026-07-05T08:00:00-03:00"), // sobrepõe a viagem 10
          fimPrevisto: new Date("2026-07-07T08:00:00-03:00"),
          integracaoExigida: null,
        },
      ]

      const resultado = sugerirAlocacoesEmLote(viagens, [maisDisponivel, menosDisponivel], hoje)

      expect(resultado[0].motoristaSugerido?.id).toBe(1)
      expect(resultado[1].motoristaSugerido?.id).toBe(2)
    })

    it("nunca sugere um motorista sem autorização pro produto exigido, mesmo sendo o melhor encaixe em tudo o mais", () => {
      const melhorEncaixeMasErrado = comAgenda({
        id: 1,
        nome: "Ana",
        codigoHoje: 1,
        diaDoCodigo: new Date("2026-07-04T00:00:00"),
        produtosAutorizados: ["NITROGENIO"],
      })
      const unicoAutorizado = comAgenda({
        id: 2,
        nome: "Bruno",
        codigoHoje: 3,
        diaDoCodigo: new Date("2026-07-04T00:00:00"),
        produtosAutorizados: ["CO2"],
      })
      const hoje = new Date("2026-07-04T00:00:00")

      const viagens = [
        {
          id: 10,
          turno: "MANHA" as Turno,
          diasViagem: 1,
          inicioPrevisto: new Date("2026-07-04T08:00:00"),
          fimPrevisto: new Date("2026-07-04T18:00:00"),
          integracaoExigida: null,
          produtoExigido: "CO2" as TipoProduto,
        },
      ]

      const resultado = sugerirAlocacoesEmLote(viagens, [melhorEncaixeMasErrado, unicoAutorizado], hoje)

      expect(resultado[0].motoristaSugerido?.id).toBe(2)
    })

    it("permite reaproveitar o mesmo motorista quando as viagens do lote não se sobrepõem", () => {
      const motorista = comAgenda({ id: 1, nome: "Ana", codigoHoje: 1, diaDoCodigo: new Date("2026-07-03T00:00:00") })
      const hoje = new Date("2026-07-03T00:00:00")

      const viagens = [
        {
          id: 10,
          turno: "MANHA" as Turno,
          diasViagem: 1,
          inicioPrevisto: new Date("2026-07-04T08:00:00"),
          fimPrevisto: new Date("2026-07-04T20:00:00"),
          integracaoExigida: null,
        },
        {
          id: 11,
          turno: "MANHA" as Turno,
          diasViagem: 1,
          inicioPrevisto: new Date("2026-07-10T08:00:00"),
          fimPrevisto: new Date("2026-07-10T20:00:00"),
          integracaoExigida: null,
        },
      ]

      const resultado = sugerirAlocacoesEmLote(viagens, [motorista], hoje)

      expect(resultado[0].motoristaSugerido?.id).toBe(1)
      expect(resultado[1].motoristaSugerido?.id).toBe(1)
    })

    it("caso real: trocar o motorista da viagem longa devolve o sugerido dela às outras listas", () => {
      const francinei = comAgenda({ id: 1, nome: "Francinei", codigoHoje: 1, diaDoCodigo: new Date("2026-10-16T00:00:00-03:00") })
      const rodrigo = comAgenda({ id: 2, nome: "Rodrigo", codigoHoje: 1, diaDoCodigo: new Date("2026-10-16T00:00:00-03:00") })
      const hoje = new Date("2026-10-16T00:00:00-03:00")
      const longa = {
        id: 927493,
        turno: "MANHA" as Turno,
        diasViagem: 2,
        inicioPrevisto: new Date("2026-10-16T08:00:00-03:00"),
        fimPrevisto: new Date("2026-10-17T07:32:00-03:00"),
        integracaoExigida: null,
      }
      const curta = {
        id: 926828,
        turno: "MANHA" as Turno,
        diasViagem: 1,
        inicioPrevisto: new Date("2026-10-16T08:00:00-03:00"),
        fimPrevisto: new Date("2026-10-16T15:22:00-03:00"),
        integracaoExigida: null,
      }

      const [sugestaoLonga, sugestaoCurta] = sugerirAlocacoesEmLote([longa, curta], [francinei, rodrigo], hoje)
      expect(sugestaoLonga.motoristaSugerido?.nome).toBe("Francinei")
      expect(sugestaoCurta.motoristaSugerido?.nome).toBe("Rodrigo")

      const viagens = [longa, curta].map((viagem) => ({ ...viagem, chave: String(viagem.id) }))
      const listaDaCurta = (escolhas: Record<string, string>) =>
        semOcupadosEmOutraViagem(
          sugestaoCurta.motoristasCompativeis,
          motoristasOcupadosEmOutraViagem(viagens, escolhas)["926828"],
          escolhas["926828"],
        ).map((motorista) => motorista.nome)

      // Como sugerido: Francinei está na longa, então some da curta.
      expect(listaDaCurta({ "927493": "1", "926828": "2" })).toEqual(["Rodrigo"])
      // Escalador põe o Rodrigo na longa: Francinei volta pra curta (e o Rodrigo
      // continua nela por estar escolhido ali — o aviso de conflito avisa).
      expect(listaDaCurta({ "927493": "2", "926828": "2" })).toEqual(["Francinei", "Rodrigo"])
      // Trocou a curta pro Francinei: o Rodrigo sai da lista dela.
      expect(listaDaCurta({ "927493": "2", "926828": "1" })).toEqual(["Francinei"])
    })

    it("sem sugestão quando o único compatível ficou com uma viagem sobreposta — mas ele continua na lista (a tela filtra pelas escolhas atuais)", () => {
      const unico = comAgenda({ id: 1, nome: "Ana", codigoHoje: 1, diaDoCodigo: new Date("2026-07-04T00:00:00") })
      const hoje = new Date("2026-07-04T00:00:00")

      const viagens = [
        {
          id: 10,
          turno: "MANHA" as Turno,
          diasViagem: 2,
          inicioPrevisto: new Date("2026-07-04T08:00:00"),
          fimPrevisto: new Date("2026-07-06T08:00:00"),
          integracaoExigida: null,
        },
        {
          id: 11,
          turno: "MANHA" as Turno,
          diasViagem: 2,
          inicioPrevisto: new Date("2026-07-05T08:00:00"),
          fimPrevisto: new Date("2026-07-07T08:00:00"),
          integracaoExigida: null,
        },
      ]

      const resultado = sugerirAlocacoesEmLote(viagens, [unico], hoje)

      expect(resultado[0].motoristaSugerido?.id).toBe(1)
      expect(resultado[1].motoristaSugerido).toBeNull()
      // Se o escalador tirar a Ana da viagem 10, ela tem que poder ir pra 11.
      expect(resultado[1].motoristasCompativeis.map((motorista) => motorista.id)).toEqual([1])
    })
  })

  describe("calcularHorarioIdealChegada", () => {
    it("subtrai 1h do início da viagem (tempo de checklist)", () => {
      const resultado = calcularHorarioIdealChegada(new Date("2026-07-08T08:00:00"))
      expect(resultado).toEqual(new Date("2026-07-08T07:00:00"))
    })

    it("vira o dia corretamente quando a viagem é logo após a meia-noite", () => {
      const resultado = calcularHorarioIdealChegada(new Date("2026-07-08T00:30:00"))
      expect(resultado).toEqual(new Date("2026-07-07T23:30:00"))
    })
  })

  describe("calcularDescansoAntesDaViagem (regra única de descanso)", () => {
    const hojeDescanso = new Date("2026-07-20T00:00:00-03:00")
    const inicioViagem = new Date("2026-07-21T20:00:00-03:00")

    it("dia normal: fim do trabalho anterior + 11h", () => {
      const motorista = criarMotorista({
        registrosJornada: [{ data: new Date("2026-07-20T00:00:00-03:00"), codigo: 3, fimJornada: new Date("2026-07-20T19:00:00-03:00") }],
      })

      const descanso = calcularDescansoAntesDaViagem(motorista, inicioViagem, hojeDescanso)

      expect(descanso).toEqual({
        fimTrabalhoAnterior: new Date("2026-07-20T19:00:00-03:00"),
        minimoHoras: 11,
        inicioPermitido: new Date("2026-07-21T06:00:00-03:00"),
      })
    })

    it("6º dia: fim + 35h — decidido pelo código do dia em que parou, não pelo de hoje", () => {
      const motorista = criarMotorista({
        // Cache de "hoje" diz 2º dia, mas o dia em que ele parou era o 6º.
        codigoHoje: 2,
        registrosJornada: [{ data: new Date("2026-07-20T00:00:00-03:00"), codigo: 6, fimJornada: new Date("2026-07-20T19:00:00-03:00") }],
      })

      const descanso = calcularDescansoAntesDaViagem(motorista, new Date("2026-07-23T08:00:00-03:00"), hojeDescanso)

      expect(descanso?.minimoHoras).toBe(35)
      expect(descanso?.inicioPermitido).toEqual(new Date("2026-07-22T06:00:00-03:00"))
    })

    it("usa o mais tarde entre o relatório e as viagens do Escale que começaram antes", () => {
      const motorista = {
        ...criarMotorista({ registrosJornada: comFimJornadaAnterior(new Date("2026-07-20T10:00:00-03:00")) }),
        viagens: [
          {
            id: 50,
            status: "ALOCADA" as const,
            inicioPrevisto: new Date("2026-07-20T18:00:00-03:00"),
            fimPrevisto: new Date("2026-07-21T04:00:00-03:00"),
          },
        ],
      }

      const descanso = calcularDescansoAntesDaViagem(motorista, inicioViagem, hojeDescanso)

      expect(descanso?.fimTrabalhoAnterior).toEqual(new Date("2026-07-21T04:00:00-03:00"))
      // Ignorando a própria viagem, sobra só o relatório.
      expect(calcularDescansoAntesDaViagem(motorista, inicioViagem, hojeDescanso, 50)?.fimTrabalhoAnterior).toEqual(
        new Date("2026-07-20T10:00:00-03:00"),
      )
    })

    it("retorna null sem nenhum trabalho anterior conhecido", () => {
      expect(calcularDescansoAntesDaViagem(criarMotorista({}), inicioViagem, hojeDescanso)).toBeNull()
    })
  })

  describe("sugestão e aviso concordam (mesma regra de descanso)", () => {
    const hojeCoerencia = new Date("2026-07-20T00:00:00-03:00")
    const contexto = {
      turnoViagem: "NOITE" as Turno,
      diasViagem: 1,
      dataInicioViagem: new Date("2026-07-21T12:00:00-03:00"),
      fimViagem: new Date("2026-07-21T22:00:00-03:00"),
      integracaoExigida: null,
      hoje: hojeCoerencia,
    }

    it("viagem do Escale que termina tarde também pesa na ordenação (antes só o relatório contava)", () => {
      // Relatório antigo pros dois; o Ana tem uma viagem no Escale que só
      // termina 04:00 do dia da viagem — 8h antes, viola as 11h.
      const relatorioAntigo = comFimJornadaAnterior(new Date("2026-07-19T20:00:00-03:00"))
      const ana = {
        ...criarMotorista({ id: 1, nome: "Ana", turno: "NOITE", registrosJornada: relatorioAntigo }),
        viagens: [
          {
            id: 60,
            status: "ALOCADA" as const,
            inicioPrevisto: new Date("2026-07-20T18:00:00-03:00"),
            fimPrevisto: new Date("2026-07-21T04:00:00-03:00"),
          },
        ],
      }
      const bruno = { ...criarMotorista({ id: 2, nome: "Bruno", turno: "NOITE", registrosJornada: relatorioAntigo }), viagens: [] }

      const ordem = filtrarMotoristasCompativeis([ana, bruno], contexto)

      expect(ordem.map((m) => m.nome)).toEqual(["Bruno", "Ana"])
      expect(calcularAvisoDescanso(ordem[0], { inicioPrevisto: contexto.dataInicioViagem }, hojeCoerencia)).toBeNull()
      expect(calcularAvisoDescanso(ana, { inicioPrevisto: contexto.dataInicioViagem }, hojeCoerencia)).toMatch(/^Interjornada/)
    })
  })

  describe("descanso medido até a apresentação (1h antes da viagem, pro checklist)", () => {
    const hojeApresentacao = new Date("2026-11-04T00:00:00-03:00")
    const viagemAs08 = { inicioPrevisto: new Date("2026-11-05T08:00:00-03:00") }
    const contextoAs08 = {
      turnoViagem: "MANHA" as Turno,
      diasViagem: 1,
      dataInicioViagem: viagemAs08.inicioPrevisto,
      fimViagem: new Date("2026-11-05T18:00:00-03:00"),
      integracaoExigida: null,
      hoje: hojeApresentacao,
    }
    const encerrouAs = (hora: string) =>
      criarMotorista({ registrosJornada: comFimJornadaAnterior(new Date(`2026-11-04T${hora}:00-03:00`)) })

    it("encerrou 20:00, viagem 08:00 (apresentação 07:00): exatamente 11h, sem aviso e chega a tempo", () => {
      const motorista = encerrouAs("20:00")
      expect(calcularAvisoDescanso(motorista, viagemAs08, hojeApresentacao)).toBeNull()
      expect(motoristaChegaATempo(motorista, contextoAs08)).toBe(true)
    })

    it("encerrou 20:30, viagem 08:00 (apresentação 07:00): livre 07:30 — avisa checklist reduzido e não conta como a tempo", () => {
      const motorista = encerrouAs("20:30")
      expect(calcularAvisoDescanso(motorista, viagemAs08, hojeApresentacao)).toBe(
        "Checklist reduzido: motorista termina o descanso às 05/11 07:30, 30min antes da viagem (ideal: 1h).",
      )
      expect(motoristaChegaATempo(motorista, contextoAs08)).toBe(false)
    })

    it("viagem que termina 20:00 conflita com a de 08:00 seguinte só quando passa das 20:00", () => {
      const inicioAnterior = new Date("2026-11-04T10:00:00-03:00")
      const fimViagemSeguinte = new Date("2026-11-05T18:00:00-03:00")

      expect(
        periodosConflitamComDescanso(inicioAnterior, new Date("2026-11-04T20:00:00-03:00"), viagemAs08.inicioPrevisto, fimViagemSeguinte),
      ).toBe(false)
      expect(
        periodosConflitamComDescanso(inicioAnterior, new Date("2026-11-04T20:30:00-03:00"), viagemAs08.inicioPrevisto, fimViagemSeguinte),
      ).toBe(true)
    })

    it("seletor de motorista mostra o descanso conflitando com a viagem que termina 21:30 (livre só 08:30)", () => {
      const motorista = {
        ...criarMotorista({}),
        viagens: [
          {
            id: 80,
            status: "ALOCADA" as const,
            inicioPrevisto: new Date("2026-11-04T10:00:00-03:00"),
            fimPrevisto: new Date("2026-11-04T21:30:00-03:00"),
          },
        ],
      }
      expect(motoristaEstaDisponivelNoPeriodo(motorista, viagemAs08.inicioPrevisto, contextoAs08.fimViagem, hojeApresentacao)).toBe(false)
      expect(
        motoristaEstaDisponivelNoPeriodo(motorista, new Date("2026-11-05T08:30:00-03:00"), contextoAs08.fimViagem, hojeApresentacao),
      ).toBe(true)
    })
  })

  describe("calcularFolgaAteIdeal", () => {
    it("positiva quando o motorista fica disponível antes do horário ideal", () => {
      const disponivel = new Date("2026-07-21T06:00:00")
      const ideal = new Date("2026-07-21T07:00:00")
      expect(calcularFolgaAteIdeal(disponivel, ideal)).toBe(60)
    })

    it("negativa quando o motorista só ficaria disponível depois do horário ideal", () => {
      const disponivel = new Date("2026-07-21T09:00:00")
      const ideal = new Date("2026-07-21T07:00:00")
      expect(calcularFolgaAteIdeal(disponivel, ideal)).toBe(-120)
    })

    it("retorna null sem próximo início disponível", () => {
      expect(calcularFolgaAteIdeal(null, new Date())).toBeNull()
    })
  })

  describe("calcularAvisoInterjornada", () => {
    it("retorna null quando o motorista não tem fim de jornada conhecido", () => {
      expect(calcularAvisoInterjornada(null, new Date("2026-07-08T08:00:00"))).toBeNull()
    })

    it("retorna null quando o descanso é de 11h ou mais (mínimo legal)", () => {
      const fimJornada = new Date("2026-07-07T21:00:00")
      const inicioViagem = new Date("2026-07-08T08:00:00") // exatamente 11h depois
      expect(calcularAvisoInterjornada(fimJornada, inicioViagem)).toBeNull()
    })

    it("gera aviso quando o descanso é menor que 11h, com as horas de descanso na mensagem", () => {
      const fimJornada = new Date("2026-07-08T02:00:00")
      const inicioViagem = new Date("2026-07-08T08:30:00") // 6.5h de descanso
      const aviso = calcularAvisoInterjornada(fimJornada, inicioViagem)

      expect(aviso).toBe("Interjornada: motorista teve apenas 6.5h de descanso (mínimo 11h).")
    })

    it("não gera aviso com valor negativo quando a viagem começa antes do fim da jornada anterior (dado inconsistente)", () => {
      const fimJornada = new Date("2026-07-08T10:00:00")
      const inicioViagem = new Date("2026-07-08T08:00:00")
      const aviso = calcularAvisoInterjornada(fimJornada, inicioViagem)

      expect(aviso).toBe("Interjornada: motorista teve apenas 0.0h de descanso (mínimo 11h).")
    })

    it("gera aviso de 0.0h quando o fim da jornada anterior é exatamente igual ao início da nova viagem (caso limite, 0h de descanso)", () => {
      const mesmoInstante = new Date("2026-07-08T08:00:00")
      const aviso = calcularAvisoInterjornada(mesmoInstante, mesmoInstante)

      expect(aviso).toBe("Interjornada: motorista teve apenas 0.0h de descanso (mínimo 11h).")
    })
  })
})

describe("motoristasOcupadosEmOutraViagem / semOcupadosEmOutraViagem", () => {
  const viagem = (chave: string, inicio: string, fim: string) => ({
    chave,
    inicioPrevisto: new Date(`${inicio}-03:00`),
    fimPrevisto: new Date(`${fim}-03:00`),
  })
  const manha = viagem("A", "2026-10-16T08:00:00", "2026-10-16T15:00:00")
  const tarde = viagem("B", "2026-10-16T13:00:00", "2026-10-16T20:00:00")
  const diaSeguinte = viagem("C", "2026-10-17T08:00:00", "2026-10-17T15:00:00") // 12h depois da B
  const madrugada = viagem("D", "2026-10-17T03:00:00", "2026-10-17T06:00:00") // 7h depois da B

  it("ocupa quem está escolhido em viagem sobreposta ou sem 11h de descanso entre elas", () => {
    const ocupados = motoristasOcupadosEmOutraViagem([manha, tarde, diaSeguinte, madrugada], { A: "1", B: "2", C: "3", D: "4" })

    expect([...ocupados.A]).toEqual(["2"])
    expect([...ocupados.B].sort()).toEqual(["1", "4"])
    expect([...ocupados.C]).toEqual(["4"]) // B terminou 20h, C começa 8h: 12h, livre
    expect([...ocupados.D].sort()).toEqual(["2", "3"]) // B (7h antes) e C (2h depois); A terminou 12h antes, livre
  })

  it('sem motorista ("0") ou sem escolha não ocupa ninguém', () => {
    const ocupados = motoristasOcupadosEmOutraViagem([manha, tarde], { A: "0", B: "" })
    expect(ocupados.A.size + ocupados.B.size).toBe(0)
  })

  it("tira os ocupados da lista, mas nunca quem está escolhido nesta viagem", () => {
    const compativeis = [{ id: 1 }, { id: 2 }, { id: 3 }]
    expect(semOcupadosEmOutraViagem(compativeis, new Set(["2", "3"]), "3").map((m) => m.id)).toEqual([1, 3])
    expect(semOcupadosEmOutraViagem(compativeis, undefined, "")).toBe(compativeis)
  })
})
