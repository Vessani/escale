import { afterAll, beforeEach, inject, vi } from "vitest"

// Antes de qualquer import do app: lib/prisma lê DATABASE_URL ao carregar.
process.env.DATABASE_URL = inject("databaseUrl")

// Sessão: cada teste escolhe quem está logado (ver entrarComo em ./sessao).
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
// Fora de um request do Next, revalidatePath quebra; aqui não há cache a limpar.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))

const { prisma } = await import("@/lib/prisma")

/** Tabelas do app (sem a de controle das migrations), lidas uma vez. */
const tabelas = (
  await prisma.$queryRawUnsafe<Array<{ tablename: string }>>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'",
  )
).map(({ tablename }) => `"public"."${tablename}"`)

beforeEach(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE ${tabelas.join(", ")} RESTART IDENTITY CASCADE`)
})

afterAll(async () => {
  await prisma.$disconnect()
})
