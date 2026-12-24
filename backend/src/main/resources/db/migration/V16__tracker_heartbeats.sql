-- 每次设备直报或独立心跳只保存一次。仅记录蓝牙标签电量，农事卡没有电量字段。
CREATE TABLE xq_tracker_heartbeats (
    plot_id varchar(64) NOT NULL,
    device_id varchar(128) NOT NULL,
    source varchar(16) NOT NULL CHECK(source IN ('report','heartbeat')),
    event_id varchar(128) NOT NULL,
    credential_version integer NOT NULL,
    tracker_version integer NOT NULL,
    tag_battery_pct smallint CHECK(tag_battery_pct BETWEEN 0 AND 100),
    received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(plot_id,device_id,source,event_id),
    FOREIGN KEY(plot_id,device_id,credential_version) REFERENCES xq_tracker_credentials(plot_id,device_id,version),
    FOREIGN KEY(plot_id,device_id,tracker_version) REFERENCES xq_plot_trackers(plot_id,device_id,version)
);
CREATE INDEX xq_tracker_heartbeats_latest ON xq_tracker_heartbeats(plot_id,device_id,received_at DESC);
CREATE TRIGGER xq_tracker_heartbeats_immutable BEFORE UPDATE OR DELETE ON xq_tracker_heartbeats
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
