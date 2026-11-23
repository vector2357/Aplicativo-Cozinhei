-- ---------------------------------------------------------------------------
-- Cozinhei — etapa 07
-- A foto do prato na execução, espelhando a coluna que o SQLite ganhou em
-- `features/execucoes/bancoLocal.ts`.
--
-- Rode este arquivo uma vez no SQL Editor do painel do Supabase, depois do
-- `0001_execucoes.sql`. O roteiro está em docs/etapa-07.md.
-- ---------------------------------------------------------------------------

-- `text` e não `bytea`: o que se guarda é o **endereço** do arquivo no
-- aparelho, não a imagem. Subir o arquivo em si pede o Supabase Storage, que
-- reabre a política de sincronização — e essa ninguém decidiu ainda (ver
-- `local/vaults/pendencia-sincronizacao.md`).
--
-- A consequência está declarada como limitação: o endereço vale no aparelho que
-- tirou a foto, e noutro aparelho não aponta para nada. A execução continua
-- completa sem ela, que é o que mantém a coluna anulável.
alter table public.execucoes
  add column if not exists foto text;

-- Nenhuma política de RLS muda: `foto` entra nas linhas que o dono já lê e
-- escreve, e as quatro políticas do `0001` são por linha, não por coluna.
