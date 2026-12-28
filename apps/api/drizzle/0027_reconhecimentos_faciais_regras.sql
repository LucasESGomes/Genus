-- Log de reconhecimento facial (docs/SPEC-log-reconhecimento.md): regras que o Drizzle não declara.
-- Só INSERT: o coletor grava, a api do RH só lê. Reverter: DROP TABLE rh.reconhecimentos_faciais.

COMMENT ON TABLE rh.reconhecimentos_faciais IS
  'Um registro por reconhecimento facial feito numa batida, com resultado, notas e duração de cada etapa. Não é marcação (a marcação é arp.entradas). Sem imagem, embedding, CPF nem nome.';
--> statement-breakpoint
COMMENT ON COLUMN rh.reconhecimentos_faciais.id_publico IS 'Mesmo id de rastreio dos logs da api do coletor e da engine; numa batida registrada é o recibo.';
--> statement-breakpoint
COMMENT ON COLUMN rh.reconhecimentos_faciais.milissegundos_deteccao IS 'Detecção da engine (SCRFD) e extração do vetor (ArcFace), que o InsightFace faz na mesma chamada.';
--> statement-breakpoint
COMMENT ON COLUMN rh.reconhecimentos_faciais.milissegundos_descriptografia IS 'Tempo para decifrar os candidatos que não estavam no cache da engine (quantidade_cache_faltas).';
--> statement-breakpoint
COMMENT ON COLUMN rh.reconhecimentos_faciais.limiar_vivacidade IS 'Limiar enviado à engine. NULL = o padrão da engine.';
--> statement-breakpoint

-- Protegido: sem os papéis (criados em db/postgres/bootstrap.sh), nada acontece. O bootstrap repete o GRANT.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rh_api') THEN
        REVOKE UPDATE, DELETE, TRUNCATE ON rh.reconhecimentos_faciais FROM rh_api;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'genus_coletor_leitura') THEN
        GRANT USAGE ON SCHEMA rh TO genus_coletor_leitura;
        GRANT INSERT ON rh.reconhecimentos_faciais TO genus_coletor_leitura;
    END IF;
END $$;
