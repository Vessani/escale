import type { TipoMotorista, Turno } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import type { NovaViagemInput } from "@/lib/types/types"

/**
 * Dados de teste gravados direto no banco. Datas de calendário ("2026-10-06")
 * e horários de Brasília ("2026-10-06T08:00"), como a operação fala.
 */

/** Instante de Brasília (UTC−3) a partir de "YYYY-MM-DDTHH:MM". */
export function bsb(dataHora: string): Date {
  return new Date(`${dataHora}:00-03:00`)
}

/** Valor de coluna @db.Date (meia-noite UTC do dia), como o Prisma grava. */
function colunaDate(dia: string): Date {
  return new Date(`${dia}T00:00:00.000Z`)
}

export async function criarFilial(nome = "Filial Teste") {
  return prisma.filial.create({ data: { nome } })
}

type DiaDeJornada = { dia: string; codigo: number; inicio?: string; fim?: string }

export async function criarMotorista(
  filialId: number,
  {
    nome = "ANA",
    seva = 815,
    turno = "MANHA" as Turno,
    tipo = "MOTORISTA" as TipoMotorista,
    jornada = [] as DiaDeJornada[],
  }: { nome?: string; seva?: number; turno?: Turno; tipo?: TipoMotorista; jornada?: DiaDeJornada[] } = {},
) {
  return prisma.motorista.create({
    data: {
      nome,
      seva,
      turno,
      tipo,
      produtosAutorizados: ["CO2"],
      filialId,
      registrosJornada: {
        create: jornada.map(({ dia, codigo, inicio, fim }) => ({
          data: colunaDate(dia),
          codigo,
          inicioJornada: inicio ? bsb(inicio) : null,
          fimJornada: fim ? bsb(fim) : null,
        })),
      },
    },
  })
}

/** Entrada da action de criar viagem (como o formulário manda). */
export function dadosViagem(numViagem: string, inicio: string, fim: string, extra: Partial<NovaViagemInput> = {}): NovaViagemInput {
  return {
    numViagem,
    carreta: "CAR0001",
    cavalo: "CAV0001",
    tanque: "TQ1",
    diasViagem: 1,
    inicioPrevisto: inicio,
    fimPrevisto: fim,
    turno: "MANHA",
    produto: "CO2",
    viagemExtra: false,
    entregas: [
      {
        dataEntrega: inicio,
        cliente: "Cliente Teste",
        cidade: "Campinas",
        uf: "SP",
        kg: 1000,
        m3: 2,
        obs: "Sem observação",
        sapcode: "",
        codewhite: "",
      },
    ],
    ...extra,
  } as NovaViagemInput
}

export async function viagemPorNumero(numViagem: string) {
  return prisma.viagem.findFirstOrThrow({ where: { numViagem }, include: { motorista: true } })
}

/** Código de jornada gravado num dia ("2026-10-06"), ou null. */
export async function codigoNoDia(motoristaId: number, dia: string) {
  const registro = await prisma.registroJornada.findUnique({
    where: { motoristaId_data: { motoristaId, data: colunaDate(dia) } },
  })
  return registro?.codigo ?? null
}
