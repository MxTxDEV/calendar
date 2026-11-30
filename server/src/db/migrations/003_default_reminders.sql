-- Tudo que for marcado avisa na hora (e 15 min antes, por padrão)
ALTER TABLE user_settings ALTER COLUMN default_reminders SET DEFAULT '{0,15}';
UPDATE user_settings SET default_reminders = '{0,15}' WHERE default_reminders = '{15}';
