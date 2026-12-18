-- Motivo do pedido de Uber e de estouro de jornada vira texto livre: as
-- opções fixas não davam ao gestor o contexto pra decidir (cliente,
-- situação...). Os pedidos antigos ficam com o rótulo do que foi marcado.

-- Uber: um motivo por pedido.
ALTER TABLE "SolicitacaoUber" ALTER COLUMN "motivo" TYPE VARCHAR(300) USING (
  CASE "motivo"::text
    WHEN 'PERNOITE' THEN 'Pernoite'
    WHEN 'MANUTENCAO' THEN 'Manutenção'
    WHEN 'BUSCAR_FROTA' THEN 'Buscar frota'
    WHEN 'RENDER_MOTORISTA' THEN 'Render motorista'
    ELSE "motivo"::text
  END
);
DROP TYPE "MotivoUber";

-- Estouro: até 3 motivos marcados → um texto ("Trânsito lento, Abastecer"), na ordem da lista antiga.
ALTER TABLE "EstouroJornada" ADD COLUMN "motivo" VARCHAR(300);
UPDATE "EstouroJornada" e SET "motivo" = COALESCE((
  SELECT string_agg(r.rotulo, ', ' ORDER BY r.ordem)
  FROM (VALUES
    (1, 'CLIENTE_PRIORITARIO', 'Cliente prioritário'),
    (2, 'TRANSITO_LENTO', 'Trânsito lento'),
    (3, 'CHEGAR_HOTEL', 'Chegar no hotel'),
    (4, 'CHEGAR_CLIENTE', 'Chegar no cliente'),
    (5, 'CHEGAR_CDL', 'Chegar ao CDL'),
    (6, 'ABASTECER', 'Abastecer')
  ) AS r(ordem, valor, rotulo)
  WHERE r.valor = ANY (e."motivos"::text[])
), '');
ALTER TABLE "EstouroJornada" ALTER COLUMN "motivo" SET NOT NULL;
ALTER TABLE "EstouroJornada" DROP COLUMN "motivos";
DROP TYPE "MotivoEstouro";
