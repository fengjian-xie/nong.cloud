-- 原始设备线索与现场确认分开保存。唯一事件对应一条原始信息，后续只追加版本。
CREATE TABLE xq_field_visits (
    id varchar(64) PRIMARY KEY,
    center_id varchar(64) NOT NULL,
    subject_id varchar(64) NOT NULL,
    plot_id varchar(64) NOT NULL,
    device_id varchar(128) NOT NULL,
    event_id varchar(128) NOT NULL,
    started_at timestamptz NOT NULL,
    ended_at timestamptz NOT NULL CHECK (ended_at >= started_at),
    segments integer NOT NULL CHECK (segments > 0),
    flow_liters numeric(18,6) CHECK (flow_liters >= 0),
    clue text NOT NULL DEFAULT '',
    created_by varchar(64) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (center_id,id),
    UNIQUE (center_id,plot_id,device_id,event_id),
    FOREIGN KEY (center_id,subject_id,plot_id) REFERENCES xq_plots(center_id,subject_id,id),
    FOREIGN KEY (center_id,created_by) REFERENCES xq_identities(center_id,id)
);
CREATE INDEX xq_visits_by_owner ON xq_field_visits(center_id,subject_id,started_at DESC,id);
CREATE INDEX xq_visits_by_center ON xq_field_visits(center_id,started_at DESC,id);
CREATE TABLE xq_field_visit_revisions (
    center_id varchar(64) NOT NULL,
    visit_id varchar(64) NOT NULL,
    version integer NOT NULL CHECK (version > 0),
    actor_identity_id varchar(64) NOT NULL,
    action varchar(24) NOT NULL CHECK (action IN ('ingest','consent','assign','resolve','voice','reopen')),
    action_label varchar(120) NOT NULL,
    status varchar(20) NOT NULL CHECK (status IN ('pending','assigned','recorded','unknown','passage','blocked')),
    consent boolean NOT NULL,
    assignee_id varchar(64),
    source varchar(10) NOT NULL CHECK (source IN ('manual','voice','device')),
    reason varchar(160) NOT NULL,
    note text NOT NULL DEFAULT '',
    products jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(products)='array'),
    correction_note text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (visit_id,version),
    FOREIGN KEY (center_id,visit_id) REFERENCES xq_field_visits(center_id,id),
    FOREIGN KEY (center_id,assignee_id) REFERENCES xq_identities(center_id,id),
    FOREIGN KEY (center_id,actor_identity_id) REFERENCES xq_identities(center_id,id),
    CHECK (consent OR (assignee_id IS NULL AND status IN ('blocked','passage'))),
    CHECK (status <> 'blocked' OR NOT consent),
    CHECK (status <> 'assigned' OR assignee_id IS NOT NULL),
    CHECK (status <> 'pending' OR assignee_id IS NULL),
    CHECK (status <> 'recorded' OR (jsonb_array_length(products)>0 AND length(trim(note))>0)),
    CHECK (status NOT IN ('unknown','passage') OR jsonb_array_length(products)=0),
    CHECK ((version=1)=(action='ingest')),
    CHECK (action<>'reopen' OR length(trim(correction_note))>0)
);
CREATE INDEX xq_visit_handlers ON xq_field_visit_revisions(center_id,assignee_id,visit_id) WHERE assignee_id IS NOT NULL;
CREATE TRIGGER xq_visits_immutable BEFORE UPDATE OR DELETE ON xq_field_visits
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
CREATE TRIGGER xq_visit_revisions_immutable BEFORE UPDATE OR DELETE ON xq_field_visit_revisions
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
