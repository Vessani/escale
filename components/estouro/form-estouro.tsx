"use client"

import { useState } from "react"
import { Alert } from "@/components/ui/alert"
import { ControleSegmentado } from "@/components/ui/controle-segmentado"
import { pedirMeuEstouro, solicitarEstouro } from "@/lib/actions/estouro-jornada"
import { LIMITE_MINUTOS_ESTOURO, OPCOES_MINUTOS_ESTOURO, formatarMinutos } from "@/lib/services/estouro-jornada-regras"
import {
  CampoMotivo,
  CamposMotoristaViagem,
  motivoPreenchido,
  PedidoRegistrado,
  RodapePedido,
  usePedidoLink,
  type ModoPedido,
  type ViagemDoPedido,
} from "@/components/aprovacao/form-pedido-link"

const OPCOES_HORAS = OPCOES_MINUTOS_ESTOURO.map((m) => ({ valor: String(m), rotulo: formatarMinutos(m) }))

/**
 * Pedido de estouro de jornada: horas extras e motivo. O resto (motorista,
 * viagem, envio, link do WhatsApp) é comum com o pedido de Uber — ver
 * form-pedido-link.tsx.
 */
export function FormEstouro({
  modo,
  viagens,
  motoristas = [],
  viagemInicial,
  voltarHref,
}: {
  modo: ModoPedido
  viagens: ViagemDoPedido[]
  motoristas?: Array<{ id: number; nome: string }>
  viagemInicial?: number
  voltarHref: string
}) {
  const pedido = usePedidoLink({ modo, viagens, motoristas, viagemInicial })
  const [minutos, setMinutos] = useState<string | null>(null)
  const [motivo, setMotivo] = useState("")
  const { rotulo } = pedido.classes

  const completo = Boolean(pedido.temMotorista && minutos && motivoPreenchido(motivo))

  const enviar = () =>
    pedido.enviar(({ motoristaId, viagemId }) => {
      const dados = { viagemId, minutosExtras: Number(minutos), motivo }
      return motoristaId === null ? pedirMeuEstouro(dados) : solicitarEstouro({ ...dados, motoristaId })
    })

  if (pedido.link) {
    return (
      <PedidoRegistrado pedido={pedido} link={pedido.link} voltarHref={voltarHref} resumo={`${formatarMinutos(Number(minutos))} extras.`} />
    )
  }

  return (
    <div className="space-y-4">
      {pedido.erro && <Alert variant="error">{pedido.erro}</Alert>}

      <CamposMotoristaViagem pedido={pedido} motoristas={motoristas} />

      <div className={rotulo}>
        Horas extras (até {formatarMinutos(LIMITE_MINUTOS_ESTOURO)})
        <ControleSegmentado rotulo="Horas extras" opcoes={OPCOES_HORAS} valor={minutos} onChange={setMinutos} largo />
      </div>

      <CampoMotivo
        pedido={pedido}
        valor={motivo}
        onChange={setMotivo}
        placeholder="Ex: Cliente ABC só libera a descarga às 19h; trânsito parado na BR-101 desde Joinville."
      />

      <RodapePedido pedido={pedido} voltarHref={voltarHref} completo={completo} onEnviar={enviar} />
    </div>
  )
}
