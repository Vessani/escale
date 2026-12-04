"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import type { TipoOcorrenciaJornada } from "@prisma/client"
import { Pencil, ShieldCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { BotaoIcone } from "@/components/ui/botao-icone"
import { TableCell } from "@/components/ui/table"
import { salvarAutorizacaoOcorrencia } from "@/lib/actions/autorizacao-ocorrencia"
import { chamarAcao } from "@/lib/chamar-acao"
import { formatarDataHoraPtBr } from "@/lib/utils/date-format"
import { TAMANHO_MAXIMO_AUTORIZADO_POR, TAMANHO_MAXIMO_MOTIVO_AUTORIZACAO } from "@/lib/validation/autorizacao-ocorrencia"

type Props = {
  ocorrencia: { tipo: TipoOcorrenciaJornada; motoristaId: number; referencia: Date }
  autorizacao: { autorizadoPor: string; motivo: string; registradoPorNome: string | null; atualizadoEm: Date } | null
}

/**
 * Colunas "Autorizado por" e "Motivo" dos relatórios de jornada: devolve as
 * DUAS células da linha (no lugar de dois <TableCell>), com o lápis no fim
 * do Motivo. Editando, cada campo fica na sua coluna e os botões ficam no
 * Motivo. Os dois campos vazios removem a autorização.
 */
export function AutorizacaoOcorrenciaColunas({ ocorrencia, autorizacao }: Props) {
  const router = useRouter()
  const [pendente, iniciarTransicao] = useTransition()
  const [editando, setEditando] = useState(false)
  const [autorizadoPor, setAutorizadoPor] = useState(autorizacao?.autorizadoPor ?? "")
  const [motivo, setMotivo] = useState(autorizacao?.motivo ?? "")
  const [erro, setErro] = useState("")

  const abrir = () => {
    setAutorizadoPor(autorizacao?.autorizadoPor ?? "")
    setMotivo(autorizacao?.motivo ?? "")
    setErro("")
    setEditando(true)
  }

  const gravar = (dados: { autorizadoPor: string; motivo: string }) => {
    setErro("")
    iniciarTransicao(async () => {
      const resposta = await chamarAcao(() =>
        salvarAutorizacaoOcorrencia({ ...ocorrencia, referencia: new Date(ocorrencia.referencia).toISOString(), ...dados }),
      )
      if (!resposta.sucesso) return setErro(resposta.erro ?? "Não foi possível salvar a autorização.")
      setEditando(false)
      router.refresh()
    })
  }

  const registro = autorizacao
    ? `Registrado${autorizacao.registradoPorNome ? ` por ${autorizacao.registradoPorNome}` : ""} em ${formatarDataHoraPtBr(autorizacao.atualizadoEm)}`
    : undefined

  if (editando) {
    return (
      <>
        <TableCell className="align-top">
          <Input
            autoFocus
            aria-label="Autorizado por"
            placeholder="Autorizado por"
            maxLength={TAMANHO_MAXIMO_AUTORIZADO_POR}
            value={autorizadoPor}
            disabled={pendente}
            onChange={(evento) => setAutorizadoPor(evento.target.value)}
            className="h-8 w-40 text-xs"
          />
        </TableCell>
        <TableCell className="align-top">
          <div className="w-64 space-y-1.5">
            <Textarea
              aria-label="Motivo"
              placeholder="Motivo"
              maxLength={TAMANHO_MAXIMO_MOTIVO_AUTORIZACAO}
              value={motivo}
              disabled={pendente}
              onChange={(evento) => setMotivo(evento.target.value)}
              className="min-h-14 text-xs"
            />
            {erro && <p className="text-xs text-destructive">{erro}</p>}
            <div className="flex justify-end gap-1">
              {autorizacao && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="mr-auto text-destructive"
                  disabled={pendente}
                  onClick={() => gravar({ autorizadoPor: "", motivo: "" })}
                >
                  Remover
                </Button>
              )}
              <Button type="button" variant="ghost" size="sm" disabled={pendente} onClick={() => setEditando(false)}>
                Cancelar
              </Button>
              <Button type="button" size="sm" disabled={pendente} onClick={() => gravar({ autorizadoPor, motivo })}>
                {pendente ? "Salvando..." : "Salvar"}
              </Button>
            </div>
          </div>
        </TableCell>
      </>
    )
  }

  return (
    <>
      <TableCell className="text-xs" title={registro}>
        {autorizacao ? (
          <span className="flex items-center gap-1 font-medium text-foreground">
            <ShieldCheck aria-hidden className="size-3.5 shrink-0 text-success" />
            {autorizacao.autorizadoPor}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
      <TableCell className="text-xs" title={registro}>
        <div className="flex items-start gap-1">
          {autorizacao ? (
            <span className="block max-w-56 whitespace-pre-line text-muted-foreground">{autorizacao.motivo}</span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
          <BotaoIcone rotulo={autorizacao ? "Editar autorização" : "Incluir autorização"} icone={Pencil} onClick={abrir} />
        </div>
      </TableCell>
    </>
  )
}
