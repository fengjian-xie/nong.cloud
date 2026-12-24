-- 同中心供销公告独立于库存、地块、设备和交易。仅存发布人主动提供的信息。
CREATE TABLE xq_supply_listings (
    id varchar(64) PRIMARY KEY,
    center_id varchar(64) NOT NULL,
    publisher_identity_id varchar(64) NOT NULL,
    kind varchar(12) NOT NULL CHECK(kind IN ('supply','demand')),
    product varchar(40) NOT NULL CHECK(length(trim(product))>0),
    grade varchar(40) NOT NULL CHECK(length(trim(grade))>0),
    quantity_kg numeric(10,3) NOT NULL CHECK(quantity_kg>0 AND quantity_kg<=1000000),
    unit_price_fen_kg bigint CHECK(unit_price_fen_kg BETWEEN 1 AND 10000000),
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(center_id,id),
    FOREIGN KEY(center_id,publisher_identity_id) REFERENCES xq_identities(center_id,id),
    CHECK(expires_at>created_at AND expires_at<=created_at+interval '2160 hours')
);
CREATE INDEX xq_supply_by_center ON xq_supply_listings(center_id,created_at DESC,id);
CREATE INDEX xq_supply_by_publisher ON xq_supply_listings(center_id,publisher_identity_id,created_at DESC,id);
CREATE INDEX xq_supply_by_expiry ON xq_supply_listings(expires_at);
-- 联系方式与公告历史分离，便于撤下时删除和到期清理。
CREATE TABLE xq_supply_contacts (
    listing_id varchar(64) PRIMARY KEY REFERENCES xq_supply_listings(id),
    contact varchar(80) NOT NULL CHECK(length(trim(contact))>0)
);
CREATE TABLE xq_supply_withdrawals (
    listing_id varchar(64) PRIMARY KEY,
    center_id varchar(64) NOT NULL,
    actor_identity_id varchar(64) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(center_id,listing_id) REFERENCES xq_supply_listings(center_id,id),
    FOREIGN KEY(center_id,actor_identity_id) REFERENCES xq_identities(center_id,id)
);
CREATE TRIGGER xq_supply_listings_immutable BEFORE UPDATE OR DELETE ON xq_supply_listings
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
CREATE TRIGGER xq_supply_withdrawals_immutable BEFORE UPDATE OR DELETE ON xq_supply_withdrawals
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
