/**
 * Papéis de usuário e a área do motorista — sem dependências (usado no
 * proxy, no servidor e no navegador).
 *
 * - SUPERADMIN: gerencia filiais/usuários, sem tela operacional.
 * - ADMIN / DESPACHANTE: operação da filial.
 * - TORRE: central que opera todas as filiais com as mesmas permissões do
 *   escalador. Sem filial no cadastro: escolhe no menu em qual filial está
 *   trabalhando (ver lib/torre.ts), e tudo que grava vai pra essa filial.
 * - MOTORISTA: só a área "Minhas viagens", com as viagens dele (login
 *   SEVA + PIN). Bloqueado em todas as outras telas, rotas e ações.
 */
export const PAPEL_TORRE = "TORRE"

/**
 * Quem opera a escala (cria, aloca, troca motorista, gera acesso do
 * motorista) e vê as telas operacionais e os relatórios: Admin e Despachante
 * na filial deles, a torre na filial escolhida no menu.
 */
export const PAPEIS_ESCALADOR = ["ADMIN", "DESPACHANTE", PAPEL_TORRE]

export function ehTorre(role: string | null | undefined): boolean {
  return role === PAPEL_TORRE
}

/**
 * Quem vê o que foi alterado — aba Histórico, histórico nas telas de edição
 * e a linha do tempo do relatório da viagem: o Admin e a torre. Despachante
 * e motorista não veem. Só leitura: não usar como lista de quem pode alterar.
 */
export const PAPEIS_HISTORICO = ["ADMIN", PAPEL_TORRE]

export function veHistorico(role: string | null | undefined): boolean {
  return !!role && PAPEIS_HISTORICO.includes(role)
}

export const PAPEL_MOTORISTA = "MOTORISTA"

/** Única área que o motorista acessa. */
export const AREA_MOTORISTA = "/minhas-viagens"

export function ehMotorista(role: string | null | undefined): boolean {
  return role === PAPEL_MOTORISTA
}

export function ehAreaMotorista(caminho: string): boolean {
  return caminho === AREA_MOTORISTA || caminho.startsWith(`${AREA_MOTORISTA}/`)
}
