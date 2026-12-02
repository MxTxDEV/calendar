-- Importação de eventos do Google Calendar para o MyDay
ALTER TABLE tasks ADD COLUMN source text;                      -- 'google' = veio de importação (não é reenviado ao Google)
ALTER TABLE google_accounts ADD COLUMN can_import boolean NOT NULL DEFAULT false;

-- Evita importar duas vezes o mesmo evento/série (mesmo que a tarefa seja apagada depois)
CREATE TABLE google_imported (
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_key  text NOT NULL,
  task_id     uuid,
  imported_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, source_key)
);
