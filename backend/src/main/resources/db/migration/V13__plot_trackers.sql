-- 某一地块上的定位器台账。仅追加版本，农事卡关联不授予回访权限。
CREATE TABLE xq_plot_trackers (
    center_id varchar(64) NOT NULL,
    subject_id varchar(64) NOT NULL,
    plot_id varchar(64) NOT NULL,
    device_id varchar(128) NOT NULL CHECK (device_id ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'),
    version integer NOT NULL CHECK (version>0),
    tool_name varchar(120) NOT NULL CHECK (length(trim(tool_name))>0),
    card_id varchar(64),
    flow_sensor boolean NOT NULL,
    enabled boolean NOT NULL,
    actor_identity_id varchar(64) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (plot_id,device_id,version),
    FOREIGN KEY (center_id,subject_id,plot_id) REFERENCES xq_plots(center_id,subject_id,id),
    FOREIGN KEY (center_id,card_id) REFERENCES xq_cards(center_id,id),
    FOREIGN KEY (center_id,actor_identity_id) REFERENCES xq_identities(center_id,id)
);
CREATE INDEX xq_plot_trackers_current ON xq_plot_trackers(center_id,subject_id,plot_id,device_id,version DESC);
CREATE INDEX xq_plot_trackers_device ON xq_plot_trackers(device_id,plot_id,version DESC);
CREATE TABLE xq_tracker_visit_matches (
    visit_id varchar(64) PRIMARY KEY REFERENCES xq_field_visits(id),
    plot_id varchar(64) NOT NULL,
    device_id varchar(128) NOT NULL,
    tracker_version integer NOT NULL,
    FOREIGN KEY(plot_id,device_id,tracker_version) REFERENCES xq_plot_trackers(plot_id,device_id,version)
);
CREATE TRIGGER xq_plot_trackers_immutable BEFORE UPDATE OR DELETE ON xq_plot_trackers
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
CREATE TRIGGER xq_tracker_visit_matches_immutable BEFORE UPDATE OR DELETE ON xq_tracker_visit_matches
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
