-- O que o banco real tem e o schema.prisma não descreve (só existe nas
-- migrations), aplicado depois do `prisma db push` no banco de teste.
-- Índices únicos parciais: ignoram o que foi apagado (deletadoEm).
-- Ao criar outro objeto assim numa migration, replique aqui.
CREATE UNIQUE INDEX IF NOT EXISTS "Viagem_filialId_numViagem_ativa_key" ON "Viagem"("filialId", "numViagem") WHERE "deletadoEm" IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "Frota_filialId_cavalo_carreta_ativa_key" ON "Frota"("filialId", "cavalo", "carreta") WHERE "deletadoEm" IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "Cliente_numeroSap_ativa_key" ON "Cliente"("numeroSap") WHERE "deletadoEm" IS NULL;
