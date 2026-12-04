-- Fluxos (quadro de ícones conectados por setas)
CREATE TABLE workflows (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       text NOT NULL,
  data       jsonb NOT NULL DEFAULT '{"nodes":[],"edges":[],"view":{"x":0,"y":0,"zoom":1}}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workflows_user_idx ON workflows (user_id, updated_at DESC);
