-- 同一采购单沿用原有库存和交接历史，分级包装、物流与验收明细仅追加，不为历史订单补造数据。
ALTER TABLE xq_handover_events ADD CONSTRAINT xq_handover_scope_unique UNIQUE(center_id,order_id,action,id);
CREATE TABLE xq_delivery_details (
    center_id varchar(64) NOT NULL,
    order_id varchar(64) NOT NULL,
    handover_id varchar(64) NOT NULL UNIQUE,
    action varchar(30) NOT NULL CHECK(action IN ('seller-confirm','dispatch','accept','dispute','cancel')),
    packing_spec varchar(160),
    package_count integer,
    carrier varchar(120),
    tracking_no varchar(128),
    received_kg numeric(14,3),
    PRIMARY KEY(order_id,action),
    FOREIGN KEY(center_id,order_id,action,handover_id) REFERENCES xq_handover_events(center_id,order_id,action,id),
    CHECK ((action='seller-confirm')=(packing_spec IS NOT NULL) AND (action='seller-confirm')=(package_count IS NOT NULL)),
    CHECK ((action='dispatch')=(carrier IS NOT NULL) AND (action='dispatch')=(tracking_no IS NOT NULL)),
    CHECK (package_count BETWEEN 1 AND 1000000),
    CHECK (received_kg IS NULL OR (action IN ('accept','dispute') AND received_kg>=0)),
    CHECK (action<>'accept' OR (received_kg IS NOT NULL AND received_kg>0))
);
CREATE TRIGGER xq_delivery_details_immutable BEFORE UPDATE OR DELETE ON xq_delivery_details
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
