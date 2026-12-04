"use server"
import { revalidatePath } from "next/cache"
import { requireSessionComFilial } from "@/lib/auth-guard"
import { errorToMessage } from "@/lib/action-error"
import { PAPEIS_ESCALADOR } from "@/lib/papeis"
import type { RespostaAcao } from "@/lib/types/types"
import { atorDaSessao } from "@/lib/services/auditoria.service"
import { salvarAutorizacaoOcorrenciaService } from "@/lib/services/autorizacao-ocorrencia"
import { autorizacaoOcorrenciaSchema } from "@/lib/validation/autorizacao-ocorrencia"

/** "Autorizado por" e "Motivo" de uma ocorrência dos relatórios de jornada — só quem escala (Admin, Despachante e a torre). */
export async function salvarAutorizacaoOcorrencia(dados: unknown): Promise<RespostaAcao> {
  try {
    const { session, filialId } = await requireSessionComFilial(PAPEIS_ESCALADOR)
    await salvarAutorizacaoOcorrenciaService(filialId, autorizacaoOcorrenciaSchema.parse(dados), atorDaSessao(session))
    revalidatePath("/relatorios", "layout")
    return { sucesso: true }
  } catch (erro) {
    return { sucesso: false, erro: errorToMessage(erro, "Não foi possível salvar a autorização.") }
  }
}
