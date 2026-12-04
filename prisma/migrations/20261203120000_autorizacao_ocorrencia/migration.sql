-- Autorização registrada pelo escalador nas ocorrências dos relatórios de
-- jornada (ver model AutorizacaoOcorrencia).

-- CreateEnum
CREATE TYPE "TipoOcorrenciaJornada" AS ENUM ('ESTOURO_JORNADA', 'SETIMO_DIA', 'FOLGA_CURTA', 'CICLO_72H', 'QUEBRA_INTERSTICIO', 'CIRCADIANO');

-- CreateTable
CREATE TABLE "AutorizacaoOcorrencia" (
    "id" SERIAL NOT NULL,
    "filialId" INTEGER NOT NULL,
    "motoristaId" INTEGER NOT NULL,
    "tipo" "TipoOcorrenciaJornada" NOT NULL,
    "referencia" TIMESTAMP(6) NOT NULL,
    "autorizadoPor" VARCHAR(80) NOT NULL,
    "motivo" VARCHAR(300) NOT NULL,
    "registradoPorId" TEXT,
    "registradoPorNome" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AutorizacaoOcorrencia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AutorizacaoOcorrencia_filialId_tipo_motoristaId_referencia_key" ON "AutorizacaoOcorrencia"("filialId", "tipo", "motoristaId", "referencia");
CREATE INDEX "AutorizacaoOcorrencia_filialId_tipo_referencia_idx" ON "AutorizacaoOcorrencia"("filialId", "tipo", "referencia");

-- AddForeignKey
ALTER TABLE "AutorizacaoOcorrencia" ADD CONSTRAINT "AutorizacaoOcorrencia_filialId_fkey" FOREIGN KEY ("filialId") REFERENCES "Filial"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AutorizacaoOcorrencia" ADD CONSTRAINT "AutorizacaoOcorrencia_motoristaId_fkey" FOREIGN KEY ("motoristaId") REFERENCES "Motorista"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- No Supabase, tabela sem RLS fica aberta pela API REST pública (ver
-- prisma/migrations-rls.test.ts). O app acessa pelo Prisma, dono da tabela.
ALTER TABLE "AutorizacaoOcorrencia" ENABLE ROW LEVEL SECURITY;
