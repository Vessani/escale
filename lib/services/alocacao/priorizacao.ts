import { calcularDiasDisponiveis, codigoJornadaNaViagem, motoristaEhCompativel } from "./compatibilidade"
import { calcularDescansoAntesDaViagem, type MotoristaParaDescanso } from "./descanso"
import { entraNaSugestaoAutomatica } from "../tipo-motorista"
import type { ContextoCompatibilidade, MotoristaParaAlocacao } from "./tipos"
import { calcularHorarioIdealChegada } from "../descanso-minimo"

// Reexportada: definida em descanso-minimo.ts, fonte única da 1h de checklist.
export { calcularHorarioIdealChegada }

/**
 * Chega a tempo = pode iniciar a jornada (fim do trabalho anterior + 11h, ou
 * +35h depois do 6º dia — ver calcularDescansoAntesDaViagem) até o horário
 * ideal, 1h antes da viagem pro checklist. Sem trabalho anterior conhecido,
 * chega.
 */
export function motoristaChegaATempo<T extends MotoristaParaDescanso>(motorista: T, contexto: ContextoCompatibilidade): boolean {
  const descanso = calcularDescansoAntesDaViagem(motorista, contexto.dataInicioViagem, contexto.hoje)
  const horarioIdeal = calcularHorarioIdealChegada(contexto.dataInicioViagem)

  return !descanso || descanso.inicioPermitido <= horarioIdeal
}

/**
 * Minutos entre o próximo início disponível do motorista e o horário ideal de
 * chegada da viagem (início − 1h de checklist).
 * >= 0: chega a tempo respeitando o descanso; menor = melhor encaixe (libera
 *       mais cedo, ideal pra viagem mais cedo).
 * <  0: só começaria depois do ideal — viola o descanso, fica por último.
 * null: sem jornada importada — sem base pra ordenar, vai pro fim.
 */
export function calcularFolgaAteIdeal(proximoInicioDisponivel: Date | string | null, horarioIdeal: Date): number | null {
  if (!proximoInicioDisponivel) {
    return null
  }

  const disponivel = new Date(proximoInicioDisponivel)
  return (horarioIdeal.getTime() - disponivel.getTime()) / (60 * 1000)
}

/** Minutos entre a apresentação e o horário da viagem (a 1h de checklist). */
const MINUTOS_CHECKLIST = 60

/**
 * Classifica a folga em grupo (ordem de prioridade) + custo (desempate dentro
 * do grupo). Grupo 0 = descansa até a apresentação, 1 = sem jornada
 * importada, 2 = descansa só depois da apresentação mas até a viagem
 * (checklist reduzido, última opção), 3 = só depois do horário da viagem
 * (a disponibilidade já tira esse da sugestão; fica por segurança).
 */
function classificarFolga(folgaMinutos: number | null): { grupo: number; custo: number } {
  if (folgaMinutos === null) {
    return { grupo: 1, custo: 0 }
  }
  if (folgaMinutos >= 0) {
    // respeita: menor folga = melhor encaixe
    return { grupo: 0, custo: folgaMinutos }
  }
  // checklist reduzido ou viola: menor atraso (folga menos negativa) primeiro
  return { grupo: -folgaMinutos <= MINUTOS_CHECKLIST ? 2 : 3, custo: -folgaMinutos }
}

/**
 * Ordena por quem respeita o descanso legal até a apresentação e libera mais
 * perto dela primeiro (fim de jornada + 11h, ou +35h no 6º dia); depois quem
 * não tem jornada importada; por último quem só termina o descanso entre a
 * apresentação e o horário da viagem (checklist reduzido, menor atraso
 * primeiro — a viagem ganha o aviso, ver calcularAvisoDescanso). Dias
 * disponíveis e nome desempatam dentro do mesmo grupo.
 */
export function filtrarMotoristasCompativeis<T extends MotoristaParaAlocacao & MotoristaParaDescanso>(
  motoristas: T[],
  contexto: ContextoCompatibilidade,
): T[] {
  const horarioIdeal = calcularHorarioIdealChegada(contexto.dataInicioViagem)

  // Chave de ordenação calculada uma vez por motorista (antes era recalculada
  // a cada comparação do sort), a partir da regra única de descanso — a
  // mesma do aviso gravado na viagem (ver calcularDescansoAntesDaViagem).
  // Só o motorista comum é sugerido — instrutor e interno cabem na regra,
  // mas são sempre escolha manual (ver entraNaSugestaoAutomatica).
  const chaves = new Map(
    motoristas
      .filter((motorista) => entraNaSugestaoAutomatica(motorista.tipo))
      .filter((motorista) => motoristaEhCompativel(motorista, contexto))
      .map((motorista) => {
        const descanso = calcularDescansoAntesDaViagem(motorista, contexto.dataInicioViagem, contexto.hoje)
        const folga = calcularFolgaAteIdeal(descanso?.inicioPermitido ?? null, horarioIdeal)
        return [
          motorista,
          {
            ...classificarFolga(folga),
            diasDisponiveis: calcularDiasDisponiveis(codigoJornadaNaViagem(motorista, contexto)),
          },
        ] as const
      }),
  )

  return [...chaves.keys()].sort((a, b) => {
    const chaveA = chaves.get(a)!
    const chaveB = chaves.get(b)!

    // 1) a tempo da apresentação, sem dado, checklist reduzido, depois da viagem
    if (chaveA.grupo !== chaveB.grupo) {
      return chaveA.grupo - chaveB.grupo
    }
    // 2) dentro do mesmo grupo, menor "custo" primeiro
    //    - respeita: menor folga (libera mais cedo p/ viagem mais cedo)
    //    - checklist reduzido / viola: menor atraso (fim mais próximo do ideal)
    if (chaveA.custo !== chaveB.custo) {
      return chaveA.custo - chaveB.custo
    }

    return chaveB.diasDisponiveis - chaveA.diasDisponiveis || a.nome.localeCompare(b.nome)
  })
}
