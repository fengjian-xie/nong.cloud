CREATE TABLE xq_delivery_receipts (
 id varchar(64) PRIMARY KEY, center_id varchar(64) NOT NULL, order_id varchar(64) NOT NULL,
 seq integer NOT NULL CHECK(seq>=1), paid_fen bigint NOT NULL CHECK(paid_fen>0 AND paid_fen<=1000000000000),
 reference varchar(100) NOT NULL, actor_id varchar(64) NOT NULL REFERENCES xq_accounts(id),
 created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(center_id,order_id) REFERENCES xq_trade_orders(center_id,id),
 UNIQUE(order_id,seq), UNIQUE(order_id,reference)
);
CREATE FUNCTION xq_receipt_locked() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'delivery receipt is append-only'; END $$;
CREATE TRIGGER prevent_receipt_edit BEFORE UPDATE OR DELETE ON xq_delivery_receipts
 FOR EACH ROW EXECUTE FUNCTION xq_receipt_locked();
