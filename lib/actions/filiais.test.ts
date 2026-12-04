import { describe, expect, it, vi, beforeEach } from "vitest"
import { getServerSession } from "next-auth"

vi.mock("next-auth", () => ({
  getServerSession: vi.fn(),
}))

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}))

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}))

vi.mock("@/lib/prisma", () => {
  const contador = () => ({ count: vi.fn().mockResolvedValue(0) })
  const tx = {
    filial: { create: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn(), delete: vi.fn(), count: vi.fn() },
    registroAuditoria: { create: vi.fn() },
    quadroObservacao: { delete: vi.fn() },
    usuario: contador(),
    motorista: contador(),
    viagem: contador(),
    frota: contador(),
    manutencao: contador(),
    estouroJornada: contador(),
    solicitacaoUber: contador(),
    solicitacaoHotel: contador(),
    autorizacaoOcorrencia: contador(),
  }
  // A transação recebe o mesmo cliente mockado (escrita + auditoria juntas).
  const $transaction = vi.fn((callback: (cliente: unknown) => unknown) => Promise.resolve(callback(tx)))
  return { prisma: { ...tx, $transaction } }
})

import { prisma } from "@/lib/prisma"
import { criarFilial, excluirFilial, renomearFilial } from "@/lib/actions/filiais"

const filialValida = { nome: "Filial Joinville" }

describe("lib/actions/filiais — controle de acesso", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.filial.findFirst).mockResolvedValue(null)
  })

  it("recusa sem sessão e não chama o prisma", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null)

    const resposta = await criarFilial(filialValida)

    expect(resposta).toEqual({ sucesso: false, erro: "Não autorizado." })
    expect(prisma.filial.create).not.toHaveBeenCalled()
  })

  it("recusa para ADMIN — criar filial é exclusivo de SUPERADMIN", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "1", role: "ADMIN", filialId: 1 } } as never)

    const resposta = await criarFilial(filialValida)

    expect(resposta).toEqual({ sucesso: false, erro: "Não autorizado." })
    expect(prisma.filial.create).not.toHaveBeenCalled()
  })

  it("recusa para DESPACHANTE", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "1", role: "DESPACHANTE", filialId: 1 } } as never)

    const resposta = await criarFilial(filialValida)

    expect(resposta.sucesso).toBe(false)
    expect(prisma.filial.create).not.toHaveBeenCalled()
  })

  describe("com sessão de SUPERADMIN", () => {
    beforeEach(() => {
      vi.mocked(getServerSession).mockResolvedValue({ user: { id: "1", role: "SUPERADMIN", filialId: null } } as never)
    })

    it("cria a filial com o nome validado", async () => {
      vi.mocked(prisma.filial.create).mockResolvedValue({ id: 4, nome: "Filial Joinville" } as never)

      const resposta = await criarFilial(filialValida)

      expect(resposta).toEqual({ sucesso: true })
      expect(prisma.filial.create).toHaveBeenCalledWith({ data: filialValida })
      expect(prisma.registroAuditoria.create).toHaveBeenCalledTimes(1)
    })

    it("recusa nome já usado por outra filial, sem diferenciar maiúsculas", async () => {
      vi.mocked(prisma.filial.findFirst).mockResolvedValue({ id: 2 } as never)

      const resposta = await criarFilial({ nome: "filial joinville" })

      expect(resposta).toEqual({
        sucesso: false,
        erro: 'Já existe uma filial chamada "filial joinville". Exclua ou renomeie a outra primeiro.',
      })
      expect(vi.mocked(prisma.filial.findFirst).mock.calls[0][0]).toMatchObject({
        where: { nome: { equals: "filial joinville", mode: "insensitive" } },
      })
      expect(prisma.filial.create).not.toHaveBeenCalled()
    })

    it("recusa nome vazio e não chama o prisma", async () => {
      const resposta = await criarFilial({ nome: "" })

      expect(resposta.sucesso).toBe(false)
      expect(prisma.filial.create).not.toHaveBeenCalled()
    })
  })
})

describe("lib/actions/filiais — renomear e excluir", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.filial.findFirst).mockResolvedValue(null)
    vi.mocked(prisma.filial.count).mockResolvedValue(3)
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "1", name: "Super", role: "SUPERADMIN", filialId: null } } as never)
  })

  it("só o SUPERADMIN renomeia ou exclui (nem Admin, nem torre)", async () => {
    for (const role of ["ADMIN", "DESPACHANTE", "TORRE"]) {
      vi.mocked(getServerSession).mockResolvedValue({ user: { id: "1", role, filialId: role === "TORRE" ? null : 1 } } as never)
      expect(await renomearFilial(1, { nome: "Joinville" })).toEqual({ sucesso: false, erro: "Não autorizado." })
      expect(await excluirFilial(1)).toEqual({ sucesso: false, erro: "Não autorizado." })
    }
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it("renomeia com o nome aparado, conferindo nome repetido só nas OUTRAS filiais, e audita antes/depois", async () => {
    vi.mocked(prisma.filial.findUnique).mockResolvedValue({ id: 1, nome: "Filial Principal" } as never)
    vi.mocked(prisma.filial.update).mockResolvedValue({ id: 1, nome: "Joinville" } as never)

    expect(await renomearFilial(1, { nome: "  Joinville " })).toEqual({ sucesso: true })

    expect(vi.mocked(prisma.filial.findFirst).mock.calls[0][0]).toMatchObject({
      where: { nome: { equals: "Joinville", mode: "insensitive" }, id: { not: 1 } },
    })
    expect(prisma.filial.update).toHaveBeenCalledWith({ where: { id: 1 }, data: { nome: "Joinville" } })
    expect(vi.mocked(prisma.registroAuditoria.create).mock.calls[0][0]).toMatchObject({
      data: { entidade: "Filial", entidadeId: "1", acao: "ATUALIZACAO" },
    })
  })

  it("renomear pra um nome de outra filial é recusado (ex: Joinville ainda existe)", async () => {
    vi.mocked(prisma.filial.findUnique).mockResolvedValue({ id: 1, nome: "Filial Principal" } as never)
    vi.mocked(prisma.filial.findFirst).mockResolvedValue({ id: 7 } as never)

    const resposta = await renomearFilial(1, { nome: "Joinville" })

    expect(resposta.sucesso).toBe(false)
    expect(prisma.filial.update).not.toHaveBeenCalled()
  })

  it("filial inexistente: não renomeia nem exclui", async () => {
    vi.mocked(prisma.filial.findUnique).mockResolvedValue(null)

    expect(await renomearFilial(99, { nome: "Joinville" })).toEqual({ sucesso: false, erro: "Filial não encontrada." })
    expect(await excluirFilial(99)).toEqual({ sucesso: false, erro: "Filial não encontrada." })
    expect(prisma.filial.update).not.toHaveBeenCalled()
    expect(prisma.filial.delete).not.toHaveBeenCalled()
  })

  it("exclui filial vazia, levando o recado do quadro junto, e audita a exclusão", async () => {
    vi.mocked(prisma.filial.findUnique).mockResolvedValue({ id: 5, nome: "Teste", quadroObservacao: { filialId: 5, texto: "oi" } } as never)

    expect(await excluirFilial(5)).toEqual({ sucesso: true })

    expect(prisma.quadroObservacao.delete).toHaveBeenCalledWith({ where: { filialId: 5 } })
    expect(prisma.filial.delete).toHaveBeenCalledWith({ where: { id: 5 } })
    expect(vi.mocked(prisma.registroAuditoria.create).mock.calls[0][0]).toMatchObject({
      data: { entidade: "Filial", entidadeId: "5", acao: "EXCLUSAO" },
    })
  })

  it("filial com dados não é excluída: lista o que ainda tem, inclusive usuários", async () => {
    vi.mocked(prisma.filial.findUnique).mockResolvedValue({ id: 5, nome: "White Martins", quadroObservacao: null } as never)
    vi.mocked(prisma.usuario.count).mockResolvedValue(1)
    vi.mocked(prisma.viagem.count).mockResolvedValue(12)
    vi.mocked(prisma.motorista.count).mockResolvedValue(3)

    expect(await excluirFilial(5)).toEqual({
      sucesso: false,
      erro: 'A filial "White Martins" ainda tem 1 usuário, 3 motoristas, 12 viagens (contando os já excluídos no sistema). Só dá pra excluir filial vazia.',
    })
    expect(prisma.filial.delete).not.toHaveBeenCalled()
    expect(prisma.quadroObservacao.delete).not.toHaveBeenCalled()
    expect(prisma.registroAuditoria.create).not.toHaveBeenCalled()
  })

  it("a única filial cadastrada não é excluída", async () => {
    vi.mocked(prisma.filial.findUnique).mockResolvedValue({ id: 1, nome: "Joinville", quadroObservacao: null } as never)
    vi.mocked(prisma.filial.count).mockResolvedValue(1)

    expect(await excluirFilial(1)).toEqual({ sucesso: false, erro: "Não dá pra excluir a única filial cadastrada." })
    expect(prisma.filial.delete).not.toHaveBeenCalled()
  })
})
