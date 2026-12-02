-- Integração com o Google Calendar (MyDay -> Google)
CREATE TABLE google_accounts (
  user_id          uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email            text,
  refresh_token_enc text NOT NULL,
  calendar_id      text NOT NULL,
  status           text NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','needs_reauth','error')),
  sync_allday      boolean NOT NULL DEFAULT true,
  last_sync_at     timestamptz,
  last_error       text,
  sync_lock_until  timestamptz,
  sync_dirty       boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- Quais eventos do Google correspondem a cada tarefa (e o hash do que foi enviado)
CREATE TABLE google_event_map (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key        text NOT NULL,
  event_id   text NOT NULL,
  hash       text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
