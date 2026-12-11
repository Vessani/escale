import { calcularDescansoAntesDaViagem, type MotoristaParaDescanso } from "./descanso"
import { MINIMO_HORAS_ENTRE_FOLGAS, MINIMO_HORAS_ENTRE_JORNADAS } from "./disponibilidade"
import { calcularHorarioIdealChegada } from "../descanso-minimo"
import { formatarDiaMesHora } from "@/lib/utils/date-format"

const SEIS_MINUTOS_MS = 6 * 60 * 1000

/**
 * Aviso de descanso insuficiente entre o fim do trabalho anterior e o início
 * da nova jornada (`inicioNovaViagem` — quem chama passa o horário de
 * APRESENTAÇÃO, ver calcularAvisoDescanso): menos que `minimoHoras` — 11h de interjornada, ou 35h de
 * descanso semanal depois do 6º dia (ver descansoMinimoNecessarioApos).
 * Quem não descansou já fica fora da sugestão automática (ver
 * motivoIndisponivel). O aviso é pra quando o escalador escolhe ele à mão: fica
 * gravado, pra o time negociar nível de serviço com o cliente se precisar.
 */
export function calcularAvisoInterjornada(
  fimJornadaAnterior: Date | string | null,
  inicioNovaViagem: Date,
  minimoHoras: number = MINIMO_HORAS_ENTRE_JORNADAS,
): string | null {
  if (!fimJornadaAnterior) {
    return null
  }

  const fim = new Date(fimJornadaAnterior)
  const horasDescanso = (inicioNovaViagem.getTime() - fim.getTime()) / (60 * 60 * 1000)

  if (horasDescanso >= minimoHoras) {
    return null
  }

  // Pra baixo: 10,98h não pode aparecer como "11.0h (mínimo 11h)".
  const horasDescansoTexto = (Math.floor(Math.max(0, inicioNovaViagem.getTime() - fim.getTime()) / SEIS_MINUTOS_MS) / 10).toFixed(1)
  const tipoDescanso = minimoHoras >= MINIMO_HORAS_ENTRE_FOLGAS ? "Descanso semanal" : "Interjornada"
  return `${tipoDescanso}: motorista teve apenas ${horasDescansoTexto}h de descanso (mínimo ${minimoHoras}h).`
}

/**
 * Aviso de descanso gravado na viagem — mesma regra única que ordena a
 * sugestão e mostra o "libera às" na tela (ver calcularDescansoAntesDaViagem).
 * O ideal é o descanso terminar até a APRESENTAÇÃO (1h antes da viagem, ver
 * calcularHorarioIdealChegada). Dois avisos distintos:
 * - termina entre a apresentação e o horário da viagem: checklist reduzido
 *   (fim 20:30 com viagem às 08:00 = livre 07:30, 30min de checklist);
 * - termina só depois do horário da viagem: interjornada / descanso semanal,
 *   com a hora em que o motorista fica disponível e o atraso sobre a viagem.
 */
export function calcularAvisoDescanso(
  motorista: MotoristaParaDescanso,
  viagem: { id?: number; inicioPrevisto: Date | string },
  hoje: Date,
): string | null {
  const inicioViagem = new Date(viagem.inicioPrevisto)
  const descanso = calcularDescansoAntesDaViagem(motorista, inicioViagem, hoje, viagem.id)

  if (!descanso || descanso.inicioPermitido <= calcularHorarioIdealChegada(inicioViagem)) {
    return null
  }

  const livre = formatarDiaMesHora(descanso.inicioPermitido)

  if (descanso.inicioPermitido <= inicioViagem) {
    const minutosChecklist = Math.floor((inicioViagem.getTime() - descanso.inicioPermitido.getTime()) / MINUTO_MS)
    const quando =
      minutosChecklist === 0 ? "no horário da viagem, sem tempo de checklist" : `${formatarDuracao(minutosChecklist)} antes da viagem`
    return `Checklist reduzido: motorista termina o descanso às ${livre}, ${quando} (ideal: 1h).`
  }

  const minutosAtraso = Math.ceil((descanso.inicioPermitido.getTime() - inicioViagem.getTime()) / MINUTO_MS)
  // Pra baixo, como em calcularAvisoInterjornada: 10,98h não vira "11.0h".
  const horasAteViagem = (
    Math.floor(Math.max(0, inicioViagem.getTime() - descanso.fimTrabalhoAnterior.getTime()) / SEIS_MINUTOS_MS) / 10
  ).toFixed(1)
  const tipoDescanso = descanso.minimoHoras >= MINIMO_HORAS_ENTRE_FOLGAS ? "Descanso semanal" : "Interjornada"
  return (
    `${tipoDescanso}: motorista disponível só a partir de ${livre}, ${formatarDuracao(minutosAtraso)} depois do horário da viagem ` +
    `(${horasAteViagem}h de descanso até a viagem, mínimo ${descanso.minimoHoras}h).`
  )
}

const MINUTO_MS = 60 * 1000

/**
 * Texto curto pro seletor de motorista: quem está livre pela agenda (descanso
 * cumprido até o horário da viagem) mas só depois da apresentação. null fora
 * desse intervalo.
 */
export function motivoChecklistReduzido(
  motorista: MotoristaParaDescanso,
  inicioViagem: Date,
  hoje: Date,
  viagemId?: number,
): string | null {
  const descanso = calcularDescansoAntesDaViagem(motorista, inicioViagem, hoje, viagemId)
  if (!descanso || descanso.inicioPermitido <= calcularHorarioIdealChegada(inicioViagem) || descanso.inicioPermitido > inicioViagem) {
    return null
  }
  return `Checklist reduzido: descanso até ${formatarDiaMesHora(descanso.inicioPermitido)}`
}

/** 30 → "30min", 60 → "1h", 150 → "2h30". */
function formatarDuracao(minutos: number): string {
  const horas = Math.floor(minutos / 60)
  const resto = minutos % 60
  if (horas === 0) return `${resto}min`
  return resto === 0 ? `${horas}h` : `${horas}h${String(resto).padStart(2, "0")}`
}
