import { z } from "./zod"

const TIPOS_OCORRENCIA_JORNADA = ["ESTOURO_JORNADA", "SETIMO_DIA", "FOLGA_CURTA", "CICLO_72H", "QUEBRA_INTERSTICIO", "CIRCADIANO"] as const

export const TAMANHO_MAXIMO_AUTORIZADO_POR = 80
export const TAMANHO_MAXIMO_MOTIVO_AUTORIZACAO = 300

/**
 * Autorização que o escalador registra numa ocorrência dos relatórios de
 * jornada. Os dois campos vazios = apagar a autorização (ver
 * salvarAutorizacaoOcorrenciaService); só um preenchido não vale — quem
 * autorizou sem o porquê (ou o contrário) não justifica nada.
 */
export const autorizacaoOcorrenciaSchema = z
  .object({
    tipo: z.enum(TIPOS_OCORRENCIA_JORNADA),
    motoristaId: z.number().int().positive(),
    referencia: z.coerce.date(),
    autorizadoPor: z
      .string()
      .trim()
      .max(TAMANHO_MAXIMO_AUTORIZADO_POR, `"Autorizado por" aceita até ${TAMANHO_MAXIMO_AUTORIZADO_POR} caracteres.`),
    motivo: z
      .string()
      .trim()
      .max(TAMANHO_MAXIMO_MOTIVO_AUTORIZACAO, `O motivo aceita até ${TAMANHO_MAXIMO_MOTIVO_AUTORIZACAO} caracteres.`),
  })
  .refine((dados) => !Number.isNaN(dados.referencia.getTime()), { message: "Ocorrência inválida.", path: ["referencia"] })
  .refine((dados) => Boolean(dados.autorizadoPor) === Boolean(dados.motivo), {
    message: 'Preencha "Autorizado por" e "Motivo" (ou deixe os dois vazios pra remover a autorização).',
    path: ["motivo"],
  })

export type AutorizacaoOcorrenciaInput = z.infer<typeof autorizacaoOcorrenciaSchema>
