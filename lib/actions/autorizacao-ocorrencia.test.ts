import { describe, expect, it, vi, beforeEach } from "vitest"
import { getServerSession } from "next-auth"

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/torre", () => ({ filialDaTorre: vi.fn().mockResolvedValue(3) }))

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: vi.fn(),
    motorista: { findFirst: vi.fn() },
  },
}))

import { prisma } from "@/lib/prisma"
import { salvarAutorizacaoOcorrencia } from "@/lib/actions/autorizacao-ocorrencia"

const bsb = (iso: string) => new Date(`${iso}-03:00`)

function criarTx() {
  return {
    autorizacaoOcorrencia: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn(), delete: vi.fn() },
    registroAuditoria: { create: vi.fn() },
  }
}
type Tx = ReturnType<typeof criarTx>

function usarTransacaoCom(tx: Tx) {
  vi.mocked(prisma.$transaction).mockImplementation(((callback: (tx: Tx) => unknown) => Promise.resolve(callback(tx))) as never)
}

const sessao = (role: string, filialId: number | null = 3) =>
  vi.mocked(getServerSession).mockResolvedValue({ user: { id: "u1", name: "Ana", role, filialId } } as never)

const dados = (parcial: Record<string, unknown> = {}) => ({
  tipo: "ESTOURO_JORNADA",
  motoristaId: 5,
  referencia: bsb("2026-12-02T19:30:00").toISOString(),
  autorizadoPor: "  Carlos (gerente)  ",
  motivo: "Atraso na descarga do cliente",
  ...parcial,
})

describe("salvarAutorizacaoOcorrencia", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.motorista.findFirst).mockResolvedValue({ id: 5 } as never)
  })

  it("grava com a referência normalizada pro dia (estouro de jornada), texto aparado, quem registrou e auditoria", async () => {
    sessao("DESPACHANTE")
    const tx = criarTx()
    tx.autorizacaoOcorrencia.upsert.mockResolvedValue({ id: 9 })
    usarTransacaoCom(tx)

    expect(await salvarAutorizacaoOcorrencia(dados())).toEqual({ sucesso: true })

    const chave = { filialId: 3, tipo: "ESTOURO_JORNADA", motoristaId: 5, referencia: bsb("2026-12-02T00:00:00") }
    expect(tx.autorizacaoOcorrencia.upsert).toHaveBeenCalledWith({
      where: { filialId_tipo_motoristaId_referencia: chave },
      create: {
        ...chave,
        autorizadoPor: "Carlos (gerente)",
        motivo: "Atraso na descarga do cliente",
        registradoPorId: "u1",
        registradoPorNome: "Ana",
      },
      update: {
        autorizadoPor: "Carlos (gerente)",
        motivo: "Atraso na descarga do cliente",
        registradoPorId: "u1",
        registradoPorNome: "Ana",
      },
    })
    expect(tx.registroAuditoria.create).toHaveBeenCalledTimes(1)
    expect(vi.mocked(tx.registroAuditoria.create).mock.calls[0][0]).toMatchObject({
      data: { entidade: "AutorizacaoOcorrencia", acao: "CRIACAO" },
    })
  })

  it("ciclo de 72h e interstício guardam o instante exato", async () => {
    sessao("ADMIN")
    const tx = criarTx()
    tx.autorizacaoOcorrencia.upsert.mockResolvedValue({ id: 9 })
    usarTransacaoCom(tx)

    await salvarAutorizacaoOcorrencia(dados({ tipo: "CICLO_72H" }))
    expect(tx.autorizacaoOcorrencia.upsert.mock.calls[0][0].where.filialId_tipo_motoristaId_referencia.referencia).toEqual(
      bsb("2026-12-02T19:30:00"),
    )
  })

  it("os dois campos vazios apagam a autorização (com auditoria); sem autorização, não faz nada", async () => {
    sessao("DESPACHANTE")
    const tx = criarTx()
    tx.autorizacaoOcorrencia.findUnique.mockResolvedValue({ id: 9, autorizadoPor: "Carlos", motivo: "x" })
    usarTransacaoCom(tx)

    expect(await salvarAutorizacaoOcorrencia(dados({ autorizadoPor: " ", motivo: "" }))).toEqual({ sucesso: true })
    expect(tx.autorizacaoOcorrencia.delete).toHaveBeenCalledWith({ where: { id: 9 } })
    expect(vi.mocked(tx.registroAuditoria.create).mock.calls[0][0]).toMatchObject({ data: { acao: "EXCLUSAO" } })

    const semNada = criarTx()
    usarTransacaoCom(semNada)
    await salvarAutorizacaoOcorrencia(dados({ autorizadoPor: "", motivo: "" }))
    expect(semNada.autorizacaoOcorrencia.delete).not.toHaveBeenCalled()
    expect(semNada.registroAuditoria.create).not.toHaveBeenCalled()
  })

  it("só um dos campos preenchido não vale", async () => {
    sessao("DESPACHANTE")
    const resposta = await salvarAutorizacaoOcorrencia(dados({ motivo: "" }))
    expect(resposta).toMatchObject({ sucesso: false, erro: expect.stringMatching(/Autorizado por.*Motivo/) })
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it("recusa tipo inválido, referência inválida e texto longo demais", async () => {
    sessao("DESPACHANTE")
    expect((await salvarAutorizacaoOcorrencia(dados({ tipo: "QUALQUER" }))).sucesso).toBe(false)
    expect((await salvarAutorizacaoOcorrencia(dados({ referencia: "não é data" }))).sucesso).toBe(false)
    expect((await salvarAutorizacaoOcorrencia(dados({ autorizadoPor: "x".repeat(81) }))).sucesso).toBe(false)
    expect((await salvarAutorizacaoOcorrencia(dados({ motivo: "x".repeat(301) }))).sucesso).toBe(false)
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it("motorista de outra filial: recusa sem gravar", async () => {
    sessao("DESPACHANTE")
    vi.mocked(prisma.motorista.findFirst).mockResolvedValue(null)

    const resposta = await salvarAutorizacaoOcorrencia(dados())
    expect(resposta).toMatchObject({ sucesso: false, erro: "Motorista não encontrado nesta filial." })
    expect(prisma.motorista.findFirst).toHaveBeenCalledWith({ where: { id: 5, filialId: 3 }, select: { id: true } })
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it("a torre (sem filial no cadastro) grava na filial escolhida no menu", async () => {
    sessao("TORRE", null)
    const tx = criarTx()
    tx.autorizacaoOcorrencia.upsert.mockResolvedValue({ id: 9 })
    usarTransacaoCom(tx)

    expect(await salvarAutorizacaoOcorrencia(dados())).toEqual({ sucesso: true })
    expect(vi.mocked(tx.autorizacaoOcorrencia.upsert).mock.calls[0][0]).toMatchObject({
      where: { filialId_tipo_motoristaId_referencia: { filialId: 3, motoristaId: 5 } },
    })
  })

  it("o motorista e quem não tem sessão não gravam", async () => {
    sessao("MOTORISTA")
    expect((await salvarAutorizacaoOcorrencia(dados())).sucesso).toBe(false)
    vi.mocked(getServerSession).mockResolvedValue(null)
    expect((await salvarAutorizacaoOcorrencia(dados())).sucesso).toBe(false)
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })
})
