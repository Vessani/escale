"use client"

import { useMemo, useState, useTransition, type ReactNode } from "react"
import type { StatusViagem } from "@prisma/client"
import Link from "next/link"
import { CheckCircle2 } from "lucide-react"
import { Alert } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { chamarAcao } from "@/lib/chamar-acao"
import type { LinkGerado, RespostaLink } from "@/lib/services/link-aprovacao"
import {
  TAMANHO_MAXIMO_MOTIVO_PEDIDO,
  TAMANHO_MINIMO_MOTIVO_PEDIDO,
  frotaDaViagem,
  viagemSugerida,
} from "@/lib/services/link-aprovacao-regras"
import { formatarDiaMesHora } from "@/lib/utils/date-format"
import { formatarNomeProprio } from "@/lib/utils/texto"
import { cn } from "@/lib/utils"
import { PainelEnvioWhatsApp } from "@/components/aprovacao/painel-envio-whatsapp"

/**
 * Peças comuns dos formulários de pedido por link (FormEstouro, FormUber):
 * escolha de motorista e viagem, envio, tela de "Pedido registrado" com o
 * botão do WhatsApp e o rodapé Cancelar / Registrar. Cada formulário só
 * monta os campos dele (horas do estouro; origem e destino do Uber) e
 * usa o CampoMotivo comum.
 *
 * `modo="motorista"`: o pedido é do próprio motorista (viagens já vêm só as
 * dele, campos grandes pro celular); `modo="escalador"`: escolhe o motorista.
 *
 * A viagem já vem marcada quando dá pra saber qual é (ver viagemSugerida): a
 * que o motorista está fazendo agora, ou a única aberta dele. Quem pede
 * pode trocar ou tirar.
 */

export type ModoPedido = "escalador" | "motorista"

export type ViagemDoPedido = {
  id: number
  numViagem: string
  cavalo: string
  carreta: string
  inicioPrevisto: Date | string
  status: StatusViagem
  motoristaId: number | null
  motoristaAcompanhanteId: number | null
}

type MotoristaDoPedido = { id: number; nome: string }

/** Quem e qual viagem vão no pedido, pra action. `motoristaId` é null no modo motorista (vem da sessão). */
type Destinatario = { motoristaId: number | null; viagemId: number | null }

export function usePedidoLink({
  modo,
  viagens,
  motoristas,
  viagemInicial,
}: {
  modo: ModoPedido
  viagens: ViagemDoPedido[]
  motoristas: MotoristaDoPedido[]
  viagemInicial?: number
}) {
  const [pendente, iniciarTransicao] = useTransition()
  const [erro, setErro] = useState("")
  const [link, setLink] = useState<LinkGerado | null>(null)

  const [motoristaId, setMotoristaId] = useState("")
  const [viagemId, setViagemId] = useState(() => {
    if (viagemInicial && viagens.some((v) => v.id === viagemInicial)) return String(viagemInicial)
    // No modo motorista as viagens já são só as dele; no escalador, espera escolher o motorista.
    return modo === "motorista" ? idDaSugerida(viagens) : ""
  })

  const grande = modo === "motorista"

  const viagensDisponiveis = useMemo(
    () => (modo === "motorista" ? viagens : viagensDoMotorista(viagens, Number(motoristaId))),
    [modo, motoristaId, viagens],
  )

  const escolherMotorista = (id: string) => {
    setMotoristaId(id)
    setViagemId(idDaSugerida(viagensDoMotorista(viagens, Number(id))))
  }

  const enviar = (acao: (destinatario: Destinatario) => Promise<RespostaLink>) => {
    setErro("")
    const destinatario: Destinatario = {
      motoristaId: modo === "escalador" ? Number(motoristaId) : null,
      viagemId: viagemId ? Number(viagemId) : null,
    }
    iniciarTransicao(async () => {
      const resposta = await chamarAcao(() => acao(destinatario))
      if (!resposta.sucesso) {
        setErro(resposta.erro)
        return
      }
      setLink(resposta.link)
    })
  }

  return {
    modo,
    grande,
    pendente,
    erro,
    link,
    motoristaId,
    escolherMotorista,
    viagemId,
    setViagemId,
    viagensDisponiveis,
    enviar,
    /** Já dá pra enviar quanto a quem pede: no modo escalador, precisa ter escolhido o motorista. */
    temMotorista: modo === "motorista" || motoristaId !== "",
    nomeMotorista: motoristas.find((m) => String(m.id) === motoristaId)?.nome,
    classes: {
      campo: cn("rounded-md border border-input bg-background px-2 text-foreground", grande ? "h-11 text-base" : "h-9 text-sm"),
      rotulo: "grid gap-1 text-xs font-medium text-muted-foreground",
      linha: cn("grid gap-3", !grande && "sm:grid-cols-2"),
    },
  }
}

function viagensDoMotorista(viagens: ViagemDoPedido[], motoristaId: number) {
  return motoristaId ? viagens.filter((v) => v.motoristaId === motoristaId || v.motoristaAcompanhanteId === motoristaId) : []
}

function idDaSugerida(viagens: ViagemDoPedido[]) {
  const sugerida = viagemSugerida(viagens)
  return sugerida ? String(sugerida.id) : ""
}

type Pedido = ReturnType<typeof usePedidoLink>

/** "123456 — 29/10 08:00 · ABC1D23 / DEF4G56": número, saída e frota, pra escolher a viagem certa. */
function rotuloDaViagem(v: ViagemDoPedido) {
  const frota = frotaDaViagem(v)
  return `${v.numViagem} — ${formatarDiaMesHora(v.inicioPrevisto)}${frota ? ` · ${frota}` : ""}`
}

/** Seletor de motorista (só no modo escalador) e de viagem (opcional). */
export function CamposMotoristaViagem({ pedido, motoristas }: { pedido: Pedido; motoristas: MotoristaDoPedido[] }) {
  const { modo, motoristaId, viagemId, viagensDisponiveis, classes } = pedido
  return (
    <div className={classes.linha}>
      {modo === "escalador" && (
        <label className={classes.rotulo}>
          Motorista
          <select value={motoristaId} onChange={(e) => pedido.escolherMotorista(e.target.value)} className={classes.campo}>
            <option value="">Escolha o motorista</option>
            {motoristas.map((m) => (
              <option key={m.id} value={m.id}>
                {formatarNomeProprio(m.nome)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className={classes.rotulo}>
        Viagem (opcional)
        <select
          value={viagemId}
          onChange={(e) => pedido.setViagemId(e.target.value)}
          disabled={!pedido.temMotorista || viagensDisponiveis.length === 0}
          className={cn(classes.campo, "disabled:opacity-60")}
        >
          <option value="">
            {pedido.temMotorista && viagensDisponiveis.length === 0 ? "Nenhuma viagem aberta" : "Sem viagem vinculada"}
          </option>
          {viagensDisponiveis.map((v) => (
            <option key={v.id} value={v.id}>
              {rotuloDaViagem(v)}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

/** Depois de registrar: confirmação, botão de enviar no grupo e volta pra lista. `resumo`: o que foi pedido. */
export function PedidoRegistrado({
  pedido,
  link,
  voltarHref,
  resumo,
}: {
  pedido: Pedido
  link: LinkGerado
  voltarHref: string
  resumo: ReactNode
}) {
  return (
    <div className="space-y-3">
      <Alert variant="success">
        <span className="flex items-center gap-1.5 font-medium">
          <CheckCircle2 className="size-4" aria-hidden /> Pedido registrado
        </span>
        {pedido.nomeMotorista && `${formatarNomeProprio(pedido.nomeMotorista)} · `}
        {resumo} Agora envie no grupo — a resposta do gestor aparece na lista.
      </Alert>
      <PainelEnvioWhatsApp link={link} grande={pedido.grande} />
      <Button asChild variant="outline" className={cn("w-full", pedido.grande && "h-11")}>
        <Link href={voltarHref}>Voltar para a lista</Link>
      </Button>
    </div>
  )
}

/**
 * Motivo do pedido, em texto livre: quem aprova quer saber o cliente, a
 * situação — opções fixas não davam esse contexto. Mínimo e máximo iguais
 * aos da validação (esquemaMotivoPedido).
 */
export function CampoMotivo({
  pedido,
  valor,
  onChange,
  placeholder,
}: {
  pedido: Pedido
  valor: string
  onChange: (valor: string) => void
  placeholder: string
}) {
  const tamanho = valor.trim().length
  const curto = tamanho > 0 && tamanho < TAMANHO_MINIMO_MOTIVO_PEDIDO
  return (
    <label className={pedido.classes.rotulo}>
      <span className="flex justify-between">
        <span>Motivo</span>
        <span className={cn("tabular-nums", curto && "text-amber-600")}>
          {valor.length}/{TAMANHO_MAXIMO_MOTIVO_PEDIDO}
        </span>
      </span>
      <Textarea
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        maxLength={TAMANHO_MAXIMO_MOTIVO_PEDIDO}
        rows={3}
        placeholder={placeholder}
        className={cn(
          "resize-y rounded-md bg-background px-2 py-1.5 text-foreground",
          pedido.grande ? "min-h-24 text-base md:text-base" : "min-h-20 text-sm md:text-sm",
        )}
      />
      <span className="font-normal">
        Explique pra quem vai aprovar: cliente, viagem, o que aconteceu. Mínimo {TAMANHO_MINIMO_MOTIVO_PEDIDO} caracteres.
      </span>
    </label>
  )
}

/** Motivo já dá pra enviar (mesma regra do mínimo da validação). */
export function motivoPreenchido(valor: string) {
  return valor.trim().replace(/\s+/g, " ").length >= TAMANHO_MINIMO_MOTIVO_PEDIDO
}

/** Cancelar / Registrar e gerar link. */
export function RodapePedido({
  pedido,
  voltarHref,
  completo,
  onEnviar,
}: {
  pedido: Pedido
  voltarHref: string
  completo: boolean
  onEnviar: () => void
}) {
  const { grande, pendente } = pedido
  return (
    <div className="flex gap-2">
      <Button asChild variant="ghost" className={grande ? "h-12" : undefined}>
        <Link href={voltarHref}>Cancelar</Link>
      </Button>
      <Button type="button" className={cn("flex-1", grande && "h-12 text-base")} disabled={pendente || !completo} onClick={onEnviar}>
        {pendente ? "Registrando..." : "Registrar e gerar link"}
      </Button>
    </div>
  )
}
