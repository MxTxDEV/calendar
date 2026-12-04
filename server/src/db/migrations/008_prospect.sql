-- Prospecção: leads encontrados no Google Maps, mensagens e controle de uso da API
CREATE TABLE prospect_leads (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  place_id          text NOT NULL,
  name              text NOT NULL,
  address           text,
  city              text,
  state             text,
  category          text,
  segment           text,
  phone             text,
  phone_intl        text,
  whatsapp_capable  boolean NOT NULL DEFAULT false,
  website           text,
  website_kind      text NOT NULL DEFAULT 'none' CHECK (website_kind IN ('none','social','basic','site')),
  rating            real,
  reviews           integer,
  maps_url          text,
  lat               double precision,
  lng               double precision,
  score             smallint NOT NULL DEFAULT 0,
  status            text NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','replied','meeting','won','lost','optout')),
  notes             text NOT NULL DEFAULT '',
  last_contacted_at timestamptz,
  contact_count     integer NOT NULL DEFAULT 0,
  site_analysis     jsonb,
  client_id         uuid REFERENCES clients(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, place_id)
);
CREATE INDEX prospect_leads_user_idx ON prospect_leads (user_id, status, score DESC);

CREATE TABLE prospect_templates (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       text NOT NULL,
  kind       text NOT NULL DEFAULT 'custom' CHECK (kind IN ('no_site','social','site','followup','custom')),
  body       text NOT NULL,
  position   integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX prospect_templates_user_idx ON prospect_templates (user_id, position);

CREATE TABLE prospect_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lead_id     uuid REFERENCES prospect_leads(id) ON DELETE SET NULL,
  template_id uuid REFERENCES prospect_templates(id) ON DELETE SET NULL,
  channel     text NOT NULL DEFAULT 'whatsapp',
  body        text NOT NULL,
  sent_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX prospect_messages_user_idx ON prospect_messages (user_id, sent_at DESC);

CREATE TABLE prospect_settings (
  user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  my_name     text NOT NULL DEFAULT '',
  my_company  text NOT NULL DEFAULT '',
  offer       text NOT NULL DEFAULT '',
  price       text NOT NULL DEFAULT '',
  portfolio   text NOT NULL DEFAULT '',
  monthly_cap integer NOT NULL DEFAULT 100 CHECK (monthly_cap BETWEEN 1 AND 5000),
  daily_limit integer NOT NULL DEFAULT 40 CHECK (daily_limit BETWEEN 1 AND 500),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Consultas feitas ao Google Places por mês (trava de custo)
CREATE TABLE prospect_usage (
  user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month    text NOT NULL,
  requests integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, month)
);
