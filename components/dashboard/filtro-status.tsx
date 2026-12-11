import Link from "next/link"
import type { StatusViagem } from "@prisma/client"
import { STATUS_ATIVOS_DASHBOARD, alternarStatusNoFiltro, hrefDoFiltro, type StatusAtivoDashboard } from "@/lib/services/dashboard.service"
import { classePontoStatusViagem } from "@/app/viagens/badge-styles"
import { cn } from "@/lib/utils"

const ROTULO_FILTRO: Record<StatusAtivoDashboard, string> = {
  CRIADA: "Criadas",
  ALOCADA: "Alocadas",
  INICIADA: "Iniciadas",
  RETORNANDO: "Retornando",
  POSTERGADA: "Postergadas",
}

const CLASSE_BOTAO = "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors"
const CLASSE_LIGADO = "border-primary bg-primary/10 font-medium text-foreground"
const CLASSE_DESLIGADO = "bg-card text-muted-foreground hover:bg-muted hover:text-foreground"

/**
 * Filtro da lista "Em aberto" por status: clicar liga/desliga o status (dá pra
 * marcar vários, ex. Iniciadas + Retornando); "Todas" limpa. Só links — o
 * filtro fica na URL, então sobrevive à atualização automática e pode virar
 * favorito (ex. a TV mostrando só o que está na estrada).
 */
export function FiltroStatusDashboard({
  filtro,
  contagem,
  data,
}: {
  filtro: StatusAtivoDashboard[]
  contagem: Partial<Record<StatusViagem, number>>
  data: string | undefined
}) {
  const marcados = new Set(filtro)
  return (
    <nav aria-label="Filtrar por status" className="fora-do-modo-tv flex flex-wrap items-center gap-2">
      <Link
        href={hrefDoFiltro([], data)}
        aria-current={filtro.length === 0 ? "true" : undefined}
        className={cn(CLASSE_BOTAO, filtro.length === 0 ? CLASSE_LIGADO : CLASSE_DESLIGADO)}
      >
        Todas
      </Link>
      {STATUS_ATIVOS_DASHBOARD.map((status) => {
        const ligado = marcados.has(status)
        return (
          <Link
            key={status}
            href={hrefDoFiltro(alternarStatusNoFiltro(filtro, status), data)}
            aria-pressed={ligado}
            className={cn(CLASSE_BOTAO, ligado ? CLASSE_LIGADO : CLASSE_DESLIGADO)}
          >
            <span aria-hidden className={cn("size-2 rounded-full", classePontoStatusViagem(status))} />
            {ROTULO_FILTRO[status]}
            <span className="tabular-nums text-muted-foreground">{contagem[status] ?? 0}</span>
          </Link>
        )
      })}
    </nav>
  )
}
