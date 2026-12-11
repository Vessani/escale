import { configDefaults, defineConfig } from "vitest/config"
import { fileURLToPath } from "node:url"

/**
 * Três grupos de teste (rode um só com `--project <nome>`):
 * - unidade: regras puras, sem banco nem navegador (`*.test.ts`);
 * - componentes: React renderizado num navegador simulado (`*.test.tsx`, happy-dom);
 * - integracao: actions e serviços contra um Postgres de verdade (`*.int.test.ts`).
 *   Sobe um banco temporário com as migrations (ver tests/integracao/global-setup.ts)
 *   — nunca o do .env. Fica fora do `npm test`: rode `npm run test:integracao`.
 */
export default defineConfig({
  test: {
    // Worktrees do Claude Code são cópias do repo: rodar os testes delas com o
    // alias "@" apontando pra cá gera falhas falsas.
    exclude: [...configDefaults.exclude, ".claude/**"],
    projects: [
      {
        extends: true,
        test: {
          name: "unidade",
          environment: "node",
          include: ["**/*.test.ts"],
          exclude: [...configDefaults.exclude, ".claude/**", "**/*.int.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "componentes",
          environment: "happy-dom",
          include: ["**/*.test.tsx"],
          setupFiles: ["tests/componentes/setup.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "integracao",
          environment: "node",
          include: ["**/*.int.test.ts"],
          globalSetup: ["tests/integracao/global-setup.ts"],
          setupFiles: ["tests/integracao/setup.ts"],
          // Um banco só pra todos os arquivos: um de cada vez, limpo entre testes.
          fileParallelism: false,
          testTimeout: 20_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
    },
  },
})
