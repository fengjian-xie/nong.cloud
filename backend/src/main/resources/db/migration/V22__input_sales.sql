-- 门店账与农事作业分离。商品按条码和批号保管，只有余量可变化。
CREATE TABLE xq_input_products (
    id varchar(64) PRIMARY KEY,
    center_id varchar(64) NOT NULL,
    shop_id varchar(64) NOT NULL,
    name varchar(80) NOT NULL,
    category varchar(12) NOT NULL CHECK(category IN ('肥料','农药','种子','农具','其他')),
    spec varchar(60) NOT NULL,
    unit varchar(12) NOT NULL,
    price_fen bigint NOT NULL CHECK(price_fen BETWEEN 1 AND 100000000),
    stock integer NOT NULL CHECK(stock BETWEEN 0 AND 1000000),
    barcode varchar(64) NOT NULL,
    batch varchar(60) NOT NULL,
    maker varchar(100) NOT NULL,
    expires_on date,
    art varchar(16) NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(center_id,shop_id) REFERENCES xq_subjects(center_id,id),
    UNIQUE(center_id,shop_id,id),
    UNIQUE(center_id,shop_id,barcode,batch)
);
CREATE INDEX xq_input_products_shop ON xq_input_products(center_id,shop_id,created_at DESC,id);
CREATE TRIGGER xq_input_product_fixed
    BEFORE DELETE OR UPDATE OF id,center_id,shop_id,name,category,spec,unit,price_fen,barcode,batch,maker,expires_on,art,created_at
    ON xq_input_products FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();

CREATE TABLE xq_input_entries (
    id varchar(64) PRIMARY KEY,
    center_id varchar(64) NOT NULL,
    shop_id varchar(64) NOT NULL,
    product_id varchar(64) NOT NULL,
    actor_id varchar(64) NOT NULL,
    quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(center_id,shop_id,product_id) REFERENCES xq_input_products(center_id,shop_id,id),
    FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id)
);
CREATE INDEX xq_input_entries_batch ON xq_input_entries(center_id,shop_id,product_id,created_at);
CREATE TRIGGER xq_input_entries_immutable BEFORE UPDATE OR DELETE ON xq_input_entries
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();

-- 买方主体以交易当时有效绑定为准，不存卡号、标签和农户档案。
CREATE TABLE xq_input_orders (
    id varchar(64) PRIMARY KEY,
    center_id varchar(64) NOT NULL,
    shop_id varchar(64) NOT NULL,
    shop_name varchar(120) NOT NULL,
    actor_id varchar(64) NOT NULL,
    buyer_id varchar(64),
    customer varchar(40) NOT NULL,
    payment varchar(8) NOT NULL CHECK(payment IN ('现金','微信','支付宝','银行卡','赊账')),
    note varchar(200) NOT NULL,
    total_fen bigint NOT NULL CHECK(total_fen BETWEEN 1 AND 1000000000000),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(center_id,shop_id) REFERENCES xq_subjects(center_id,id),
    FOREIGN KEY(center_id,buyer_id) REFERENCES xq_subjects(center_id,id),
    FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id),
    UNIQUE(center_id,shop_id,id)
);
CREATE INDEX xq_input_orders_shop ON xq_input_orders(center_id,shop_id,created_at DESC,id);
CREATE INDEX xq_input_orders_buyer ON xq_input_orders(center_id,buyer_id,created_at DESC,id)
    WHERE buyer_id IS NOT NULL;
CREATE TRIGGER xq_input_orders_immutable BEFORE UPDATE OR DELETE ON xq_input_orders
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();

CREATE TABLE xq_input_lines (
    center_id varchar(64) NOT NULL,
    shop_id varchar(64) NOT NULL,
    order_id varchar(64) NOT NULL,
    product_id varchar(64) NOT NULL,
    line_no smallint NOT NULL CHECK(line_no BETWEEN 1 AND 100),
    quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),
    PRIMARY KEY(order_id,product_id),
    UNIQUE(order_id,line_no),
    FOREIGN KEY(center_id,shop_id,order_id) REFERENCES xq_input_orders(center_id,shop_id,id),
    FOREIGN KEY(center_id,shop_id,product_id) REFERENCES xq_input_products(center_id,shop_id,id)
);
CREATE TRIGGER xq_input_lines_immutable BEFORE UPDATE OR DELETE ON xq_input_lines
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
