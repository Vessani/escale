"use server"
import { revalidatePath } from "next/cache"
import { requireSession } from "@/lib/auth-guard"
import { errorToMessage } from "@/lib/action-error"
import { filialSchema, idFilialSchema, type FilialFormValues } from "@/lib/validation/filiais"
import type { RespostaAcao } from "@/lib/types/types"
import { atorDaSessao } from "@/lib/services/auditoria.service"
import { criarFilialService, excluirFilialService, renomearFilialService } from "@/lib/services/filial.service"

export async function criarFilial(dados: FilialFormValues): Promise<RespostaAcao> {
  try {
    const session = await requireSession(["SUPERADMIN"])
    await criarFilialService(filialSchema.parse(dados), atorDaSessao(session))
    revalidatePath("/admin/filiais")
    return { sucesso: true }
  } catch (erro) {
    return { sucesso: false, erro: errorToMessage(erro, "Erro ao criar filial.") }
  }
}

export async function renomearFilial(id: number, dados: FilialFormValues): Promise<RespostaAcao> {
  try {
    const session = await requireSession(["SUPERADMIN"])
    await renomearFilialService(idFilialSchema.parse(id), filialSchema.parse(dados), atorDaSessao(session))
    // O nome aparece em todo lugar (seletor da torre, cabeçalho das planilhas...).
    revalidatePath("/", "layout")
    return { sucesso: true }
  } catch (erro) {
    return { sucesso: false, erro: errorToMessage(erro, "Erro ao renomear filial.") }
  }
}

export async function excluirFilial(id: number): Promise<RespostaAcao> {
  try {
    const session = await requireSession(["SUPERADMIN"])
    await excluirFilialService(idFilialSchema.parse(id), atorDaSessao(session))
    revalidatePath("/", "layout")
    return { sucesso: true }
  } catch (erro) {
    return { sucesso: false, erro: errorToMessage(erro, "Erro ao excluir filial.") }
  }
}
