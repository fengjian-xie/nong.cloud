-- Confirmed contracts are provisioned by the operator. No public partner signup.
CREATE TABLE xq_finance_partners (
 id varchar(64) PRIMARY KEY, center_id varchar(64) NOT NULL,
 identity_id varchar(64) NOT NULL, name varchar(80) NOT NULL CHECK(btrim(name)<>''),
 agreement varchar(64) NOT NULL CHECK(btrim(agreement)<>''),
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, enabled boolean NOT NULL DEFAULT false,
 UNIQUE(center_id,id), UNIQUE(center_id,identity_id), UNIQUE(center_id,agreement),
 FOREIGN KEY(center_id,identity_id) REFERENCES xq_identities(center_id,id),
 CHECK(ends_at>starts_at)
);
-- Even default table grants cannot let the runtime self-appoint a finance partner.
CREATE FUNCTION xq_guard_partner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF current_user='xq_core_app' OR TG_OP='DELETE' THEN
    RAISE EXCEPTION 'restricted finance partner registry';
 END IF;
 IF TG_OP='UPDATE' AND (NEW.id,NEW.center_id,NEW.identity_id,NEW.name,NEW.agreement,NEW.starts_at) IS DISTINCT FROM
     (OLD.id,OLD.center_id,OLD.identity_id,OLD.name,OLD.agreement,OLD.starts_at) THEN
    RAISE EXCEPTION 'partner registration is bound to one agreement and identity';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER xq_partner_grants BEFORE INSERT OR UPDATE OR DELETE ON xq_finance_partners
 FOR EACH ROW EXECUTE FUNCTION xq_guard_partner();
CREATE TABLE xq_finance_requests (
 id varchar(64) PRIMARY KEY,center_id varchar(64) NOT NULL,actor_id varchar(64) NOT NULL,
 subject_id varchar(64) NOT NULL,subject_name varchar(120) NOT NULL,partner_id varchar(64) NOT NULL,
 title varchar(60) NOT NULL,detail varchar(300) NOT NULL,amount_fen bigint NOT NULL CHECK(amount_fen BETWEEN 1 AND 100000000000),
 consent boolean NOT NULL CHECK(consent), consent_scope varchar(48) NOT NULL CHECK(consent_scope='named-partner-introduction-v1'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(center_id,id),
 FOREIGN KEY(center_id,subject_id) REFERENCES xq_subjects(center_id,id),
 FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id),
 FOREIGN KEY(center_id,partner_id) REFERENCES xq_finance_partners(center_id,id)
);
CREATE INDEX xq_finance_owner ON xq_finance_requests(center_id,subject_id,created_at DESC);
CREATE INDEX xq_finance_inbox ON xq_finance_requests(center_id,partner_id,created_at DESC);
CREATE TABLE xq_finance_events (
 center_id varchar(64) NOT NULL,request_id varchar(64) NOT NULL,actor_id varchar(64) NOT NULL,
 version int NOT NULL CHECK(version>0),note varchar(200) NOT NULL,
 status varchar(16) NOT NULL CHECK(status IN ('submitted','accepted','completed','rejected','cancelled')),
 posted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(center_id,request_id,version),
 FOREIGN KEY(center_id,request_id) REFERENCES xq_finance_requests(center_id,id),
 FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id)
);
-- The platform's own B2B revenue/expenses are independent of the applicant's funding intent.
CREATE TABLE xq_money_entries (
 id varchar(64) PRIMARY KEY, center_id varchar(64) NOT NULL, actor_id varchar(64) NOT NULL,
 direction varchar(8) NOT NULL CHECK(direction IN ('income','expense')),
 category varchar(20) NOT NULL CHECK(category IN ('partner','training','repair','delivery','farm','operations','other')),
 counterparty varchar(80) NOT NULL, reference varchar(64) NOT NULL, memo varchar(180) NOT NULL,
 amount_fen bigint NOT NULL CHECK(amount_fen BETWEEN 1 AND 100000000000),
 request_id varchar(64), business_date date NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(center_id,id), UNIQUE(center_id,reference),
 CHECK((category='partner' AND direction='income' AND request_id IS NOT NULL) OR (category<>'partner' AND request_id IS NULL)),
 FOREIGN KEY(center_id,request_id) REFERENCES xq_finance_requests(center_id,id),
 FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id)
);
CREATE INDEX xq_money_period ON xq_money_entries(center_id,business_date DESC,id);
CREATE TABLE xq_money_events (
 center_id varchar(64) NOT NULL,entry_id varchar(64) NOT NULL,actor_id varchar(64) NOT NULL,
 version int NOT NULL CHECK(version>0), action varchar(16) NOT NULL CHECK(action IN ('forecast','confirm','record','void','reverse')),
 amount_fen bigint NOT NULL, reference varchar(64) NOT NULL, event_date date NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), reversed_version int,
 PRIMARY KEY(center_id,entry_id,version), UNIQUE(center_id,entry_id,reversed_version),
 CHECK((action='record' AND amount_fen>0) OR (action='reverse' AND amount_fen<0) OR (action IN ('forecast','confirm','void') AND amount_fen=0)),
 CHECK((action='reverse')=(reversed_version IS NOT NULL)),
 FOREIGN KEY(center_id,entry_id,reversed_version) REFERENCES xq_money_events(center_id,entry_id,version),
 FOREIGN KEY(center_id,entry_id) REFERENCES xq_money_entries(center_id,id),
 FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id)
);
CREATE UNIQUE INDEX xq_money_voucher ON xq_money_events(center_id,reference) WHERE action IN ('record','reverse');
CREATE TRIGGER xq_finance_req_fixed BEFORE UPDATE OR DELETE ON xq_finance_requests FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
CREATE TRIGGER xq_finance_events_fixed BEFORE UPDATE OR DELETE ON xq_finance_events FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
CREATE TRIGGER xq_money_fixed BEFORE UPDATE OR DELETE ON xq_money_entries FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
CREATE TRIGGER xq_money_events_fixed BEFORE UPDATE OR DELETE ON xq_money_events FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='xq_core_app') THEN
    REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON xq_finance_partners FROM xq_core_app;
 END IF;
END; $$;
