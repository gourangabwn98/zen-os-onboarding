-- Salesman Portal: per-step visit progress, review, ownership history and language preference.
-- Additive only: no existing column, row or table is dropped.

ALTER TABLE users ADD COLUMN language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en','bn'));

ALTER TABLE visits ADD COLUMN steps JSONB NOT NULL DEFAULT '{}';
ALTER TABLE visits ADD COLUMN version INT NOT NULL DEFAULT 1;          -- bumped on every save; stale saves are refused
ALTER TABLE visits ADD COLUMN reference TEXT UNIQUE;                   -- e.g. VIS-2026-001, set on first submission
ALTER TABLE visits ADD COLUMN review_status TEXT NOT NULL DEFAULT 'not_submitted'
  CHECK (review_status IN ('not_submitted','pending','approved','rejected','correction_requested'));
ALTER TABLE visits ADD COLUMN review_note TEXT;
ALTER TABLE visits ADD COLUMN reviewed_by INT REFERENCES users(id);
ALTER TABLE visits ADD COLUMN reviewed_at TIMESTAMPTZ;
UPDATE visits SET review_status = 'pending' WHERE status = 'submitted';
CREATE INDEX visits_employee ON visits(employee_id, status);

ALTER TABLE attachments ADD COLUMN label TEXT;                         -- which visit step a photo belongs to

-- Who owned a customer, when it changed and who changed it. Never deleted.
CREATE TABLE customer_assignments (
  id SERIAL PRIMARY KEY, customer_id INT NOT NULL REFERENCES customers(id), from_user INT REFERENCES users(id), to_user INT NOT NULL REFERENCES users(id),
  changed_by INT REFERENCES users(id), reason TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX customer_assignments_customer ON customer_assignments(customer_id, id DESC);
INSERT INTO customer_assignments (customer_id, from_user, to_user, changed_by, reason, created_at)
  SELECT id, NULL, assigned_to, created_by, 'Owner when the Sales Portal was installed', created_at FROM customers WHERE assigned_to IS NOT NULL;

CREATE INDEX followups_open_assignee ON followups(assigned_to, due_date) WHERE done_at IS NULL;

-- New permission for reviewing salesman visits. On a fresh database role_permissions is still empty here
-- and the defaults (which include it) are inserted after migrations, so only existing installs need this.
INSERT INTO role_permissions (role, permission)
  SELECT r, 'sales.review' FROM unnest(ARRAY['super_admin','admin','pm']) AS r WHERE EXISTS (SELECT 1 FROM role_permissions)
  ON CONFLICT DO NOTHING;
