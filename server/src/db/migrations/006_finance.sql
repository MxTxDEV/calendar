-- Financeiro: clientes, sistemas vendidos e pós-venda
CREATE TABLE clients (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       text NOT NULL,
  phone      text,
  email      text,
  company    text,
  notes      text NOT NULL DEFAULT '',
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX clients_user_idx ON clients (user_id, lower(name));

-- Sistemas vendidos (cliente opcional)
CREATE TABLE client_systems (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id     uuid REFERENCES clients(id) ON DELETE CASCADE,
  name          text NOT NULL,
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('lead','building','active','paused','cancelled')),
  monthly_value numeric(12,2) NOT NULL DEFAULT 0 CHECK (monthly_value >= 0),
  setup_value   numeric(12,2) NOT NULL DEFAULT 0 CHECK (setup_value >= 0),
  setup_date    date,
  monthly_cost  numeric(12,2) NOT NULL DEFAULT 0 CHECK (monthly_cost >= 0),
  billing_start date,
  billing_day   smallint CHECK (billing_day BETWEEN 1 AND 31),
  url           text,
  notes         text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_systems_user_idx ON client_systems (user_id);
CREATE INDEX client_systems_client_idx ON client_systems (client_id);

-- Pós-venda: lembretes ligados a um cliente (aparecem na agenda e notificam)
ALTER TABLE tasks ADD COLUMN client_id uuid REFERENCES clients(id) ON DELETE SET NULL;
CREATE INDEX tasks_client_idx ON tasks (client_id) WHERE client_id IS NOT NULL;
