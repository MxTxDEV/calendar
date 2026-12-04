-- Tarefas geradas a partir de um fluxo (passo a passo vira agenda)
ALTER TABLE tasks ADD COLUMN workflow_id uuid REFERENCES workflows(id) ON DELETE SET NULL;
ALTER TABLE tasks ADD COLUMN workflow_node text;
CREATE INDEX tasks_workflow_idx ON tasks (workflow_id) WHERE workflow_id IS NOT NULL;
