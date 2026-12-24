-- 委托门店导入的商品档案仅用于条码预填，不直接变更库存或既有销售凭据。
CREATE TABLE xq_input_catalog (
    revision bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    center_id varchar(64) NOT NULL,
    shop_id varchar(64) NOT NULL,
    actor_id varchar(64) NOT NULL,
    import_id varchar(64) NOT NULL,
    barcode varchar(64) NOT NULL,
    name varchar(80) NOT NULL,
    category varchar(12) NOT NULL CHECK(category IN ('肥料','农药','种子','农具','其他')),
    spec varchar(60) NOT NULL,
    unit varchar(12) NOT NULL,
    price_fen bigint NOT NULL CHECK(price_fen BETWEEN 1 AND 100000000),
    maker varchar(100) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(center_id,shop_id) REFERENCES xq_subjects(center_id,id),
    FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id),
    UNIQUE(import_id,barcode)
);
CREATE INDEX xq_input_catalog_barcode ON xq_input_catalog(center_id,shop_id,barcode,revision DESC);
CREATE INDEX xq_input_product_barcode ON xq_input_products(center_id,shop_id,barcode,created_at DESC,id);
CREATE TRIGGER xq_input_catalog_immutable BEFORE UPDATE OR DELETE ON xq_input_catalog
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
