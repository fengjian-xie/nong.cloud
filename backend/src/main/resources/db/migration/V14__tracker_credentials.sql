-- 签发、轮换和撤销分版本记录。凭证只存摘要，签发人与设备上报经办人分开。
CREATE TABLE xq_tracker_credentials (
    center_id varchar(64) NOT NULL,
    subject_id varchar(64) NOT NULL,
    plot_id varchar(64) NOT NULL,
    device_id varchar(128) NOT NULL,
    tracker_version integer NOT NULL,
    version integer NOT NULL CHECK(version>0),
    token_hash varchar(64) UNIQUE,
    expires_at timestamptz,
    actor_identity_id varchar(64) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(plot_id,device_id,version),
    FOREIGN KEY(center_id,subject_id,plot_id) REFERENCES xq_plots(center_id,subject_id,id),
    FOREIGN KEY(center_id,actor_identity_id) REFERENCES xq_identities(center_id,id),
    FOREIGN KEY(plot_id,device_id,tracker_version) REFERENCES xq_plot_trackers(plot_id,device_id,version),
    CHECK((token_hash IS NULL AND expires_at IS NULL) OR
          (token_hash IS NOT NULL AND length(token_hash)=64 AND expires_at IS NOT NULL AND expires_at>created_at))
);
-- 平台只保留判定汇总与规范化采样的摘要，不留原始点位或设备凭证明文。
CREATE TABLE xq_tracker_reports (
    plot_id varchar(64) NOT NULL,
    device_id varchar(128) NOT NULL,
    event_id varchar(128) NOT NULL,
    credential_version integer NOT NULL,
    tracker_version integer NOT NULL,
    fence_version integer NOT NULL,
    sample_hash varchar(64) NOT NULL,
    result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),
    visit_id varchar(64) UNIQUE REFERENCES xq_field_visits(id),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(plot_id,device_id,event_id),
    FOREIGN KEY(plot_id,device_id,credential_version) REFERENCES xq_tracker_credentials(plot_id,device_id,version),
    FOREIGN KEY(plot_id,device_id,tracker_version) REFERENCES xq_plot_trackers(plot_id,device_id,version),
    FOREIGN KEY(plot_id,fence_version) REFERENCES xq_plot_fences(plot_id,version)
);
CREATE TRIGGER xq_tracker_credentials_immutable BEFORE UPDATE OR DELETE ON xq_tracker_credentials
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
CREATE TRIGGER xq_tracker_reports_immutable BEFORE UPDATE OR DELETE ON xq_tracker_reports
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
