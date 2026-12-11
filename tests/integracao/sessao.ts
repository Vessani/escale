import { getServerSession } from "next-auth"
import { vi } from "vitest"

type Papel = "ADMIN" | "DESPACHANTE" | "SUPERADMIN" | "MOTORISTA"

/** Faz as actions verem este usuário logado (getServerSession é mock, ver ./setup). */
export function entrarComo(papel: Papel, filialId: number | null, usuarioId = "usuario-teste") {
  vi.mocked(getServerSession).mockResolvedValue({
    user: { id: usuarioId, name: `Teste ${papel}`, role: papel, filialId, motoristaId: null },
    expires: "2999-01-01T00:00:00.000Z",
  } as never)
}

/** Ninguém logado. */
export function sair() {
  vi.mocked(getServerSession).mockResolvedValue(null as never)
}
