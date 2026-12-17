CREATE TABLE users (
  id SERIAL PRIMARY KEY, email TEXT NOT NULL, name TEXT NOT NULL, password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('super_admin','admin','sales','presales','pm','tech_lead','developer','qa','finance','support')),
  designation TEXT, department TEXT, phone TEXT, employee_code TEXT, active BOOLEAN NOT NULL DEFAULT TRUE, must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by INT REFERENCES users(id)
);
CREATE UNIQUE INDEX users_email_uq ON users (lower(email));
CREATE TABLE role_permissions (role TEXT NOT NULL, permission TEXT NOT NULL, PRIMARY KEY (role, permission));
CREATE TABLE approval_rules (type TEXT PRIMARY KEY, approver_roles TEXT[] NOT NULL, allow_self BOOLEAN NOT NULL DEFAULT FALSE);
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL, ip TEXT, user_agent TEXT);
CREATE TABLE password_resets (token_hash TEXT PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_by INT REFERENCES users(id), expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ);

CREATE TABLE customers (
  id SERIAL PRIMARY KEY,
  business_name TEXT NOT NULL, restaurant_name TEXT NOT NULL, owner_name TEXT, contact_person TEXT, phone TEXT NOT NULL, phone_norm TEXT NOT NULL, phone2 TEXT, email TEXT,
  address TEXT, city TEXT NOT NULL, district TEXT, state TEXT, pin TEXT, maps_url TEXT, business_type TEXT, outlets INT, daily_orders INT, current_system TEXT, problems TEXT,
  discovered_how TEXT, lead_source TEXT NOT NULL, followup_date DATE, notes TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','interested','meeting_scheduled','site_visit_completed','requirement_collection','proposal_pending','quotation_sent','negotiation','won','lost','on_hold')),
  status_reason TEXT, is_customer BOOLEAN NOT NULL DEFAULT FALSE, converted_at TIMESTAMPTZ, cycle INT NOT NULL DEFAULT 1,
  assigned_to INT REFERENCES users(id),
  android_requested BOOLEAN NOT NULL DEFAULT FALSE, android_status TEXT NOT NULL DEFAULT 'not_assessed'
    CHECK (android_status IN ('not_assessed','pending_device_info','pending_test','compatible','not_compatible','alternative_required')),
  android_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by INT REFERENCES users(id)
);
CREATE INDEX customers_phone ON customers(phone_norm);
CREATE INDEX customers_assigned ON customers(assigned_to);
CREATE TABLE customer_team (customer_id INT NOT NULL REFERENCES customers(id), user_id INT NOT NULL REFERENCES users(id), PRIMARY KEY (customer_id, user_id));
CREATE TABLE activities (id SERIAL PRIMARY KEY, customer_id INT NOT NULL REFERENCES customers(id), type TEXT NOT NULL, summary TEXT NOT NULL, user_id INT REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX activities_customer ON activities(customer_id, id DESC);
CREATE TABLE followups (id SERIAL PRIMARY KEY, customer_id INT NOT NULL REFERENCES customers(id), due_date DATE NOT NULL, assigned_to INT NOT NULL REFERENCES users(id), note TEXT, done_at TIMESTAMPTZ, done_by INT REFERENCES users(id), outcome TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id));

CREATE TABLE visits (
  id SERIAL PRIMARY KEY, customer_id INT NOT NULL REFERENCES customers(id), cycle INT NOT NULL, employee_id INT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted')), data JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by INT REFERENCES users(id), submitted_at TIMESTAMPTZ
);
CREATE TABLE requirements (
  id SERIAL PRIMARY KEY, customer_id INT NOT NULL REFERENCES customers(id), cycle INT NOT NULL, visit_id INT REFERENCES visits(id), code TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('module','custom','change')), module_key TEXT, title TEXT NOT NULL, description TEXT, business_reason TEXT,
  need TEXT NOT NULL DEFAULT 'required' CHECK (need IN ('required','not_required','future')), priority TEXT CHECK (priority IN ('critical','high','medium','low')),
  feature_type TEXT, behavior TEXT, acceptance TEXT, required_by DATE,
  feasibility TEXT NOT NULL DEFAULT 'not_assessed' CHECK (feasibility IN ('not_assessed','implemented','configurable','custom','not_feasible')),
  complexity TEXT, extra_cost TEXT NOT NULL DEFAULT 'unknown', approval_status TEXT NOT NULL DEFAULT 'pending', responsible_team TEXT, assess_note TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by INT REFERENCES users(id),
  UNIQUE (customer_id, code)
);
CREATE TABLE printers (
  id SERIAL PRIMARY KEY, customer_id INT NOT NULL REFERENCES customers(id), cycle INT NOT NULL, visit_id INT REFERENCES visits(id),
  purpose TEXT NOT NULL, brand TEXT, model TEXT NOT NULL, connection TEXT NOT NULL, paper TEXT NOT NULL, location TEXT, computer_link TEXT,
  compatibility TEXT NOT NULL DEFAULT 'pending_validation' CHECK (compatibility IN ('pending_validation','compatible','not_compatible')), test_note TEXT,
  tested_by INT REFERENCES users(id), tested_at TIMESTAMPTZ, active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE crds (
  id SERIAL PRIMARY KEY, customer_id INT NOT NULL REFERENCES customers(id), cycle INT NOT NULL, version INT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','internal_review','feasibility_review','customer_review','approved','rejected','superseded')),
  content JSONB NOT NULL, note TEXT, confirmation JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by INT REFERENCES users(id), approved_at TIMESTAMPTZ,
  UNIQUE (customer_id, version)
);

CREATE TABLE quotations (
  id SERIAL PRIMARY KEY, number TEXT NOT NULL, version INT NOT NULL DEFAULT 1, customer_id INT NOT NULL REFERENCES customers(id), cycle INT NOT NULL, crd_id INT REFERENCES crds(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_approval','approved','sent','viewed','negotiation','accepted','rejected','expired')),
  title TEXT NOT NULL, items JSONB NOT NULL, discount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount >= 0), tax_rate NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  total NUMERIC(14,2) NOT NULL, milestones JSONB NOT NULL, support_terms TEXT, valid_until DATE NOT NULL, timeline TEXT, delivery_date DATE, exclusions TEXT, exceptions TEXT,
  superseded BOOLEAN NOT NULL DEFAULT FALSE, sent_at TIMESTAMPTZ, accepted_at TIMESTAMPTZ, acceptance_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by INT REFERENCES users(id),
  UNIQUE (number, version)
);

CREATE TABLE attachments (
  id SERIAL PRIMARY KEY, customer_id INT NOT NULL REFERENCES customers(id), entity_type TEXT NOT NULL, entity_id INT NOT NULL,
  filename TEXT NOT NULL, mime TEXT NOT NULL, size INT NOT NULL, storage_key TEXT NOT NULL, uploaded_by INT REFERENCES users(id), uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE agreements (
  id SERIAL PRIMARY KEY, customer_id INT NOT NULL REFERENCES customers(id), cycle INT NOT NULL, quotation_id INT NOT NULL REFERENCES quotations(id),
  status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('pending_approval','accepted','rejected')),
  signatory TEXT NOT NULL, signed_on DATE NOT NULL, method TEXT NOT NULL, attachment_id INT NOT NULL REFERENCES attachments(id), note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id)
);

CREATE TABLE approvals (
  id SERIAL PRIMARY KEY, type TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id INT NOT NULL, customer_id INT NOT NULL REFERENCES customers(id),
  title TEXT NOT NULL, requested_by INT NOT NULL REFERENCES users(id), assigned_to INT REFERENCES users(id), requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decision TEXT NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending','approved','rejected')), decided_by INT REFERENCES users(id), decided_at TIMESTAMPTZ,
  comments TEXT, attachment_id INT REFERENCES attachments(id), previous_status TEXT, new_status TEXT
);
CREATE UNIQUE INDEX approvals_one_pending ON approvals(type, entity_type, entity_id) WHERE decision = 'pending';

CREATE TABLE projects (
  id SERIAL PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, customer_id INT NOT NULL REFERENCES customers(id), cycle INT NOT NULL,
  quotation_id INT NOT NULL REFERENCES quotations(id), agreement_id INT NOT NULL UNIQUE REFERENCES agreements(id), crd_id INT NOT NULL REFERENCES crds(id),
  stage TEXT NOT NULL DEFAULT 'not_started' CHECK (stage IN ('not_started','planning','development','internal_testing','customer_demo','customer_review','revision','approved','ready_for_deployment','delivered','on_hold','cancelled')),
  held_from TEXT, pm_id INT REFERENCES users(id), tl_id INT REFERENCES users(id), developer_id INT REFERENCES users(id), target_date DATE,
  handover JSONB NOT NULL DEFAULT '{}', handover_at TIMESTAMPTZ, notes TEXT, delivery JSONB NOT NULL DEFAULT '{}', delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by INT REFERENCES users(id)
);
CREATE TABLE milestones (id SERIAL PRIMARY KEY, project_id INT NOT NULL REFERENCES projects(id), title TEXT NOT NULL, due DATE, done BOOLEAN NOT NULL DEFAULT FALSE);
CREATE TABLE tasks (
  id SERIAL PRIMARY KEY, project_id INT NOT NULL REFERENCES projects(id), parent_id INT REFERENCES tasks(id), requirement_id INT REFERENCES requirements(id), depends_on INT REFERENCES tasks(id),
  title TEXT NOT NULL, assignee_id INT REFERENCES users(id), due DATE, priority TEXT NOT NULL DEFAULT 'medium', status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','in_progress','blocked','done')),
  blocked_reason TEXT, completed_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by INT REFERENCES users(id)
);
CREATE TABLE comments (id SERIAL PRIMARY KEY, project_id INT NOT NULL REFERENCES projects(id), task_id INT REFERENCES tasks(id), user_id INT NOT NULL REFERENCES users(id), body TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());

CREATE TABLE change_requests (
  id SERIAL PRIMARY KEY, number TEXT NOT NULL UNIQUE, project_id INT NOT NULL REFERENCES projects(id), customer_id INT NOT NULL REFERENCES customers(id),
  title TEXT NOT NULL, description TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'raised', scope_note TEXT, feasibility_note TEXT, cost_impact NUMERIC(14,2), days_impact INT,
  developer_id INT REFERENCES users(id), requirement_id INT REFERENCES requirements(id), history JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by INT REFERENCES users(id)
);
CREATE TABLE test_cases (
  id SERIAL PRIMARY KEY, project_id INT NOT NULL REFERENCES projects(id), requirement_id INT NOT NULL REFERENCES requirements(id), scenario TEXT NOT NULL, expected TEXT NOT NULL, actual TEXT,
  result TEXT NOT NULL DEFAULT 'not_run' CHECK (result IN ('not_run','pass','fail','blocked')), severity TEXT NOT NULL DEFAULT 'medium' CHECK (severity IN ('critical','high','medium','low')),
  tested_by INT REFERENCES users(id), tested_at TIMESTAMPTZ, created_by INT REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE defects (
  id SERIAL PRIMARY KEY, project_id INT NOT NULL REFERENCES projects(id), requirement_id INT NOT NULL REFERENCES requirements(id), test_case_id INT REFERENCES test_cases(id),
  title TEXT NOT NULL, description TEXT, severity TEXT NOT NULL CHECK (severity IN ('critical','high','medium','low')), source TEXT NOT NULL CHECK (source IN ('qa','customer')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','fixed','verified')), created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by INT REFERENCES users(id)
);
CREATE TABLE demos (id SERIAL PRIMARY KEY, project_id INT NOT NULL REFERENCES projects(id), held_on DATE NOT NULL, attendees TEXT NOT NULL, feedback TEXT NOT NULL, recorded_by INT REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE acceptances (
  id SERIAL PRIMARY KEY, project_id INT NOT NULL REFERENCES projects(id), stage TEXT NOT NULL CHECK (stage IN ('result','delivery')), accepted BOOLEAN NOT NULL,
  confirmed_by TEXT NOT NULL, method TEXT NOT NULL, attachment_id INT REFERENCES attachments(id), note TEXT, recorded_by INT REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE invoices (
  id SERIAL PRIMARY KEY, number TEXT NOT NULL UNIQUE, customer_id INT NOT NULL REFERENCES customers(id), project_id INT REFERENCES projects(id),
  invoice_date DATE NOT NULL, due_date DATE NOT NULL, items JSONB NOT NULL, discount NUMERIC(14,2) NOT NULL DEFAULT 0, tax_rate NUMERIC(5,2) NOT NULL DEFAULT 0, tax NUMERIC(14,2) NOT NULL, total NUMERIC(14,2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_approval','issued','cancelled')), notes TEXT, cancel_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by INT REFERENCES users(id), CHECK (due_date >= invoice_date)
);
CREATE TABLE payments (id SERIAL PRIMARY KEY, invoice_id INT NOT NULL REFERENCES invoices(id), amount NUMERIC(14,2) NOT NULL CHECK (amount > 0), method TEXT NOT NULL, reference TEXT, paid_on DATE NOT NULL, recorded_by INT REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT now());

CREATE TABLE tickets (
  id SERIAL PRIMARY KEY, customer_id INT NOT NULL REFERENCES customers(id), project_id INT REFERENCES projects(id), title TEXT NOT NULL, description TEXT NOT NULL,
  category TEXT NOT NULL, priority TEXT NOT NULL CHECK (priority IN ('critical','high','medium','low')), assigned_to INT REFERENCES users(id), due_date DATE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','assigned','in_progress','waiting_customer','escalated','resolved','closed')),
  resolution TEXT, customer_feedback TEXT, rating INT CHECK (rating BETWEEN 1 AND 5), resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by INT REFERENCES users(id)
);
CREATE TABLE feedback (id SERIAL PRIMARY KEY, customer_id INT NOT NULL REFERENCES customers(id), rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5), comment TEXT, new_requirement BOOLEAN NOT NULL, recorded_by INT REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT now());

CREATE TABLE notifications (id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id), kind TEXT NOT NULL, message_en TEXT NOT NULL, message_bn TEXT NOT NULL, link TEXT NOT NULL, dedupe TEXT, read_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE UNIQUE INDEX notifications_dedupe ON notifications(user_id, dedupe) WHERE dedupe IS NOT NULL;
CREATE TABLE counters (name TEXT PRIMARY KEY, value INT NOT NULL);
CREATE TABLE audit_logs (id BIGSERIAL PRIMARY KEY, user_id INT REFERENCES users(id), action TEXT NOT NULL, entity_type TEXT, entity_id INT, detail JSONB, ip TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE FUNCTION audit_is_append_only() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'audit_logs is append-only'; END $$;
CREATE TRIGGER audit_no_change BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION audit_is_append_only();
