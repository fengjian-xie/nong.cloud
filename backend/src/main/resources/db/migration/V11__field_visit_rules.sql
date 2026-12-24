-- 针对指定地块和设备的持续授权，只对以后接收的独立事件生效。
CREATE TABLE xq_field_visit_rules (
    id varchar(64) NOT NULL,
    center_id varchar(64) NOT NULL,
    subject_id varchar(64) NOT NULL,
    plot_id varchar(64) NOT NULL,
    device_id varchar(128) NOT NULL,
    version integer NOT NULL CHECK(version>0),
    owner_identity_id varchar(64) NOT NULL,
    assignee_id varchar(64) NOT NULL,
    enabled boolean NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(id,version),
    UNIQUE(center_id,plot_id,device_id,version),
    FOREIGN KEY(center_id,subject_id,plot_id) REFERENCES xq_plots(center_id,subject_id,id),
    FOREIGN KEY(center_id,owner_identity_id) REFERENCES xq_identities(center_id,id),
    FOREIGN KEY(center_id,assignee_id) REFERENCES xq_identities(center_id,id)
);
CREATE INDEX xq_visit_rules_scope ON xq_field_visit_rules(center_id,subject_id,plot_id,device_id,version DESC);
CREATE TABLE xq_field_visit_rule_matches (
    visit_id varchar(64) PRIMARY KEY REFERENCES xq_field_visits(id),
    rule_id varchar(64) NOT NULL,
    rule_version integer NOT NULL,
    FOREIGN KEY(rule_id,rule_version) REFERENCES xq_field_visit_rules(id,version)
);
CREATE TRIGGER xq_visit_rules_immutable BEFORE UPDATE OR DELETE ON xq_field_visit_rules
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
CREATE TRIGGER xq_visit_matches_immutable BEFORE UPDATE OR DELETE ON xq_field_visit_rule_matches
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
