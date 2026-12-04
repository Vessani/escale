"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Pencil, Trash2 } from "lucide-react"
import { BotaoIcone } from "@/components/ui/botao-icone"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { excluirFilial, renomearFilial } from "@/lib/actions/filiais"
import { chamarAcao } from "@/lib/chamar-acao"

type Props = { id: number; nome: string }

/**
 * Renomear (no próprio lugar) e excluir uma filial. Excluir só funciona com
 * a filial vazia: o servidor recusa e lista o que ela ainda tem.
 */
export default function AcoesFilial({ id, nome }: Props) {
  const router = useRouter()
  const [pendente, iniciar] = useTransition()
  const [editando, setEditando] = useState(false)
  const [novoNome, setNovoNome] = useState(nome)
  const [excluindo, setExcluindo] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const salvar = () => {
    setErro(null)
    iniciar(async () => {
      const resposta = await chamarAcao(() => renomearFilial(id, { nome: novoNome }))
      if (!resposta.sucesso) return setErro(resposta.erro ?? "Não foi possível renomear a filial.")
      setEditando(false)
      router.refresh()
    })
  }

  const excluir = () => {
    setErro(null)
    iniciar(async () => {
      const resposta = await chamarAcao(() => excluirFilial(id))
      if (!resposta.sucesso) return setErro(resposta.erro ?? "Não foi possível excluir a filial.")
      setExcluindo(false)
      router.refresh()
    })
  }

  if (editando) {
    return (
      <div className="flex flex-col items-end gap-1">
        <div className="flex items-center gap-2">
          <Input
            autoFocus
            aria-label="Novo nome da filial"
            className="h-8 w-56"
            maxLength={100}
            value={novoNome}
            disabled={pendente}
            onChange={(evento) => setNovoNome(evento.target.value)}
            onKeyDown={(evento) => {
              if (evento.key === "Enter") salvar()
              if (evento.key === "Escape") setEditando(false)
            }}
          />
          <Button size="sm" variant="ghost" disabled={pendente} onClick={() => setEditando(false)}>
            Cancelar
          </Button>
          <Button size="sm" disabled={pendente} onClick={salvar}>
            {pendente ? "Salvando..." : "Salvar"}
          </Button>
        </div>
        {erro && <p className="text-xs text-destructive">{erro}</p>}
      </div>
    )
  }

  return (
    <div className="flex justify-end gap-1">
      <BotaoIcone
        rotulo="Renomear filial"
        icone={Pencil}
        onClick={() => {
          setErro(null)
          setNovoNome(nome)
          setEditando(true)
        }}
      />
      <BotaoIcone
        rotulo="Excluir filial"
        icone={Trash2}
        perigo
        onClick={() => {
          setErro(null)
          setExcluindo(true)
        }}
      />
      <ConfirmDialog
        open={excluindo}
        onOpenChange={setExcluindo}
        title="Excluir filial"
        description={`A filial "${nome}" será apagada de vez. Só dá pra excluir filial sem usuários, motoristas, viagens, frotas nem pedidos — se ainda tiver algum, nada é apagado e aparece o que falta tirar.`}
        confirmLabel="Excluir"
        destructive
        confirming={pendente}
        erro={erro}
        onConfirm={excluir}
      />
    </div>
  )
}
