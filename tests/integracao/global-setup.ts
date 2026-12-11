import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Pool } from "pg"
import type { TestProject } from "vitest/node"

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string
  }
}

/**
 * Trava: os testes apagam todas as tabelas a cada teste. Só aceita banco
 * local com "test" no nome — um TEST_DATABASE_URL errado (ex. o do Supabase)
 * para aqui, antes de tocar em qualquer coisa.
 */
function garantirBancoDeTeste(url: string) {
  const { hostname, pathname } = new URL(url)
  const local = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname)
  if (!local || !pathname.toLowerCase().includes("test")) {
    throw new Error(`Recusado: testes de integração só rodam em banco local com "test" no nome (recebido ${hostname}${pathname}).`)
  }
}

/** Uma porta TCP livre no localhost. */
function portaLivre(): Promise<number> {
  return new Promise((resolve, reject) => {
    const servidor = createServer()
    servidor.unref()
    servidor.on("error", reject)
    servidor.listen(0, "127.0.0.1", () => {
      const endereco = servidor.address()
      servidor.close(() => (typeof endereco === "object" && endereco ? resolve(endereco.port) : reject(new Error("sem porta"))))
    })
  })
}

/**
 * Banco dos testes de integração. Com TEST_DATABASE_URL (CI: serviço Postgres
 * do GitHub Actions), usa ele. Sem, sobe um Postgres temporário com os
 * binários da máquina (initdb/pg_ctl) numa pasta descartável e numa porta
 * livre — sem Docker, sem senha — e apaga tudo no fim. Em UTC, como o
 * Supabase. Nunca usa DATABASE_URL do .env: os testes apagam as tabelas.
 */
export default async function setup(project: TestProject) {
  let url = process.env.TEST_DATABASE_URL
  let encerrar = () => {}

  if (!url) {
    const pasta = mkdtempSync(join(tmpdir(), "escale-pg-"))
    const dados = join(pasta, "dados")
    const porta = await portaLivre()
    execFileSync("initdb", ["-D", dados, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--no-locale"], { stdio: "ignore" })
    execFileSync(
      "pg_ctl",
      [
        "-D",
        dados,
        "-l",
        join(pasta, "postgres.log"),
        "-w",
        "-o",
        `-p ${porta} -k ${pasta} -c listen_addresses=127.0.0.1 -c timezone=UTC -c fsync=off`,
        "start",
      ],
      { stdio: "ignore" },
    )
    encerrar = () => {
      execFileSync("pg_ctl", ["-D", dados, "-m", "immediate", "stop"], { stdio: "ignore" })
      rmSync(pasta, { recursive: true, force: true })
    }
    execFileSync("psql", ["-h", "127.0.0.1", "-p", String(porta), "-U", "postgres", "-c", "CREATE DATABASE escale_teste"], {
      stdio: "ignore",
    })
    url = `postgresql://postgres@127.0.0.1:${porta}/escale_teste`
  }

  garantirBancoDeTeste(url)

  // Schema montado a partir do schema.prisma, não pelas migrations: a primeira
  // migration altera tipos que nenhuma migration cria (o banco original veio
  // antes do histórico), então elas não montam um banco do zero. O SQL sai do
  // `prisma migrate diff` (só gera texto, não conecta em banco nenhum); o que
  // só existe nas migrations vem de ./fora-do-schema.sql.
  try {
    const sqlDoSchema = execFileSync(
      "npx",
      ["prisma", "migrate", "diff", "--from-empty", "--to-schema", "prisma/schema.prisma", "--script"],
      { stdio: ["ignore", "pipe", "pipe"] },
    ).toString()
    const banco = new Pool({ connectionString: url })
    // Do zero a cada execução (o banco do CI é reaproveitado entre a rodada em UTC e a de Brasília).
    await banco.query("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public")
    await banco.query(sqlDoSchema)
    await banco.query(readFileSync(join(import.meta.dirname, "fora-do-schema.sql"), "utf8"))
    await banco.end()
  } catch (erro) {
    encerrar()
    const { stderr } = erro as { stderr?: Buffer }
    throw new Error(`Não deu pra montar o banco de teste: ${String(erro)}\n${stderr ?? ""}`)
  }

  project.provide("databaseUrl", url)
  return encerrar
}
