-- 围栏是业务参考范围，不覆盖正式登记面积。原始轨迹无需保存到服务端。
CREATE TABLE xq_plot_fences (
    center_id varchar(64) NOT NULL,
    subject_id varchar(64) NOT NULL,
    plot_id varchar(64) NOT NULL,
    version integer NOT NULL CHECK (version > 0),
    coordinate_system varchar(16) NOT NULL CHECK (coordinate_system='GCJ-02'),
    boundary jsonb NOT NULL CHECK (jsonb_typeof(boundary)='array' AND jsonb_array_length(boundary) BETWEEN 3 AND 128),
    area_square_meters numeric(24,4) NOT NULL CHECK (area_square_meters>0),
    altitude_meters numeric(12,6),
    altitude_source varchar(200) NOT NULL,
    enabled boolean NOT NULL,
    actor_identity_id varchar(64) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(plot_id,version),
    FOREIGN KEY(center_id,subject_id,plot_id) REFERENCES xq_plots(center_id,subject_id,id),
    FOREIGN KEY(center_id,actor_identity_id) REFERENCES xq_identities(center_id,id),
    CHECK(altitude_meters IS NULL OR length(trim(altitude_source))>0)
);
CREATE INDEX xq_fences_by_owner ON xq_plot_fences(center_id,subject_id,plot_id,version DESC);
CREATE TABLE xq_plot_fence_reports (
    visit_id varchar(64) PRIMARY KEY REFERENCES xq_field_visits(id),
    plot_id varchar(64) NOT NULL,
    fence_version integer NOT NULL,
    sample_hash varchar(64) NOT NULL,
    inside_count integer NOT NULL CHECK (inside_count>1),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(plot_id,fence_version) REFERENCES xq_plot_fences(plot_id,version)
);
CREATE TRIGGER xq_plot_fences_immutable BEFORE UPDATE OR DELETE ON xq_plot_fences
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
CREATE TRIGGER xq_plot_fence_reports_immutable BEFORE UPDATE OR DELETE ON xq_plot_fence_reports
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
