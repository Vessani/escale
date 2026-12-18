import { z } from "@/lib/validation/zod"
import { LIMITE_MINUTOS_ESTOURO, PASSO_MINUTOS_ESTOURO } from "@/lib/services/estouro-jornada-regras"
import { esquemaMotivoPedido } from "@/lib/validation/link-aprovacao"

/** O que o motorista preenche ao pedir o estouro (ele mesmo é o motorista do pedido). */
export const esquemaSolicitacaoMotorista = z.object({
  viagemId: z.number().int().positive().nullable(),
  minutosExtras: z
    .number({ error: "Escolha as horas extras." })
    .int()
    .positive("Escolha as horas extras.")
    .max(LIMITE_MINUTOS_ESTOURO, "Acima do limite permitido de horas extras.")
    .refine((m) => m % PASSO_MINUTOS_ESTOURO === 0, "Escolha uma das opções de horas extras."),
  motivo: esquemaMotivoPedido,
})

/** O que o escalador preenche: o mesmo, escolhendo o motorista. */
export const esquemaSolicitacaoEstouro = esquemaSolicitacaoMotorista.extend({
  motoristaId: z.number({ error: "Escolha o motorista." }).int().positive("Escolha o motorista."),
})

export type EntradaSolicitacaoMotorista = z.input<typeof esquemaSolicitacaoMotorista>
export type EntradaSolicitacaoEstouro = z.input<typeof esquemaSolicitacaoEstouro>
