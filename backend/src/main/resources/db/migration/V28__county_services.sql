-- County services. These records have no settlement or official submission side effects.
CREATE TABLE xq_county_courses (
    id varchar(64) PRIMARY KEY,
    center_id varchar(64) NOT NULL,
    actor_id varchar(64) NOT NULL,
    title varchar(60) NOT NULL CHECK(length(btrim(title))>=2),
    location varchar(60) NOT NULL CHECK(length(btrim(location))>=2),
    starts_at timestamptz NOT NULL,
    capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 1000),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id),
    UNIQUE(center_id,id)
);
CREATE INDEX xq_county_courses_time ON xq_county_courses(center_id,starts_at DESC,id);
CREATE TRIGGER xq_county_courses_fixed BEFORE UPDATE OR DELETE ON xq_county_courses
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();

-- Registrations are scoped to one subject. The most recent event per subject is its current state.
CREATE TABLE xq_county_course_events (
    center_id varchar(64) NOT NULL,
    course_id varchar(64) NOT NULL,
    version integer NOT NULL CHECK(version>0),
    actor_id varchar(64) NOT NULL,
    action varchar(16) NOT NULL,
    subject_id varchar(64),
    registration_id varchar(64),
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(center_id,course_id,version),
    FOREIGN KEY(center_id,course_id) REFERENCES xq_county_courses(center_id,id),
    FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id),
    FOREIGN KEY(center_id,subject_id) REFERENCES xq_subjects(center_id,id),
    CHECK((action IN ('open','closed') AND subject_id IS NULL AND registration_id IS NULL)
       OR (action IN ('enrolled','left','attended') AND subject_id IS NOT NULL AND registration_id IS NOT NULL)),
    CHECK((action='open')=(version=1))
);
CREATE INDEX xq_county_roster ON xq_county_course_events(center_id,course_id,subject_id,version DESC);
CREATE UNIQUE INDEX xq_county_join ON xq_county_course_events(registration_id) WHERE action='enrolled';
CREATE UNIQUE INDEX xq_county_attendance ON xq_county_course_events(center_id,course_id,subject_id) WHERE action='attended';
CREATE INDEX xq_county_attendance_time ON xq_county_course_events(center_id,occurred_at) WHERE action='attended';
CREATE TRIGGER xq_county_course_events_fixed BEFORE UPDATE OR DELETE ON xq_county_course_events
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();

-- Existing work orders have no acceptance timestamp. Record successful acceptance in the same transaction.
CREATE TABLE xq_county_work_acceptances (
    center_id varchar(64) NOT NULL,
    order_id varchar(64) PRIMARY KEY,
    accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(center_id,order_id) REFERENCES xq_work_orders(center_id,id)
);
CREATE INDEX xq_county_accepted_time ON xq_county_work_acceptances(center_id,accepted_at);
CREATE TRIGGER xq_county_work_acceptances_fixed BEFORE UPDATE OR DELETE ON xq_county_work_acceptances
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
CREATE FUNCTION xq_county_record_acceptance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO xq_county_work_acceptances(center_id,order_id) VALUES(NEW.center_id,NEW.id);
    RETURN NEW;
END;
$$;
CREATE TRIGGER xq_county_acceptance AFTER UPDATE OF status ON xq_work_orders
    FOR EACH ROW WHEN (NEW.status='accepted' AND OLD.status='submitted' AND NEW.accepted_by IS NOT NULL)
    EXECUTE FUNCTION xq_county_record_acceptance();

CREATE TABLE xq_county_repairs (
    id varchar(64) PRIMARY KEY,
    center_id varchar(64) NOT NULL,
    actor_id varchar(64) NOT NULL,
    subject_id varchar(64) NOT NULL,
    title varchar(60) NOT NULL CHECK(title IN ('喷雾器','定位器','灌溉设备','农机','植保无人机','冷链设备','其他设备')),
    detail varchar(300) NOT NULL CHECK(length(btrim(detail))>=2),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(center_id,id),
    FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id),
    FOREIGN KEY(center_id,subject_id) REFERENCES xq_subjects(center_id,id)
);
CREATE INDEX xq_county_repairs_latest ON xq_county_repairs(center_id,created_at DESC,id);
CREATE INDEX xq_county_repairs_own ON xq_county_repairs(center_id,subject_id,created_at DESC,id);
CREATE TRIGGER xq_county_repairs_fixed BEFORE UPDATE OR DELETE ON xq_county_repairs
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();

CREATE TABLE xq_county_repair_events (
    center_id varchar(64) NOT NULL,
    repair_id varchar(64) NOT NULL,
    actor_id varchar(64) NOT NULL,
    version integer NOT NULL CHECK(version BETWEEN 1 AND 3),
    status varchar(16) NOT NULL,
    note varchar(200) NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(center_id,repair_id,version),
    FOREIGN KEY(center_id,repair_id) REFERENCES xq_county_repairs(center_id,id),
    FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id),
    CHECK((version=1 AND status='submitted') OR (version=2 AND status='accepted')
       OR (version=3 AND status='completed') OR (version>1 AND status IN ('rejected','cancelled'))),
    CHECK(status NOT IN ('completed','rejected') OR btrim(note)<>'')
);
CREATE INDEX xq_county_repaired_time ON xq_county_repair_events(center_id,occurred_at) WHERE status='completed';
CREATE TRIGGER xq_county_repair_events_fixed BEFORE UPDATE OR DELETE ON xq_county_repair_events
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
