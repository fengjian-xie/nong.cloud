-- Receipts imported from the till are independent of stock, settlement and field activities.
-- Only the database owner managing verified authorizations can grant or revoke. No fixture data.
CREATE TABLE xq_input_member_grants (
    id varchar(64) PRIMARY KEY,
    center_id varchar(64) NOT NULL,
    shop_id varchar(64) NOT NULL,
    member_digest varchar(64) NOT NULL CHECK (member_digest ~ '^[a-f0-9]{64}$'),
    buyer_id varchar(64) NOT NULL,
    source_reference varchar(200) NOT NULL CHECK (btrim(source_reference) <> ''),
    verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    valid_from timestamptz NOT NULL,
    valid_until timestamptz NOT NULL,
    revoked_at timestamptz,
    CHECK (valid_from < valid_until AND verified_at < valid_until AND buyer_id <> shop_id),
    FOREIGN KEY(center_id,shop_id) REFERENCES xq_subjects(center_id,id),
    FOREIGN KEY(center_id,buyer_id) REFERENCES xq_subjects(center_id,id),
    UNIQUE(center_id,shop_id,id,buyer_id)
);
CREATE UNIQUE INDEX xq_input_member_current ON xq_input_member_grants(center_id,shop_id,member_digest)
    WHERE revoked_at IS NULL;
ALTER TABLE xq_input_member_grants ENABLE ROW LEVEL SECURITY;
CREATE POLICY xq_input_member_read ON xq_input_member_grants FOR SELECT USING (true);

CREATE TABLE xq_input_sync_receipts (
    center_id varchar(64) NOT NULL,
    shop_id varchar(64) NOT NULL,
    order_no varchar(80) NOT NULL,
    revision integer NOT NULL CHECK(revision > 0),
    completed_at timestamptz NOT NULL,
    actor_id varchar(64) NOT NULL,
    source_digest varchar(64) NOT NULL CHECK(source_digest ~ '^[a-f0-9]{64}$'),
    receipt jsonb NOT NULL CHECK(jsonb_typeof(receipt)='object' AND NOT receipt ?| ARRAY['memberRef','cardToken','buyerId']),
    received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(center_id,shop_id,order_no,revision),
    FOREIGN KEY(center_id,shop_id) REFERENCES xq_subjects(center_id,id),
    FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id)
);
CREATE INDEX xq_input_sync_shop ON xq_input_sync_receipts(center_id,shop_id,completed_at DESC,order_no);
CREATE TRIGGER xq_input_sync_immutable BEFORE UPDATE OR DELETE ON xq_input_sync_receipts
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();

-- One authorization per original receipt. A refund never moves it to a new buyer.
CREATE TABLE xq_input_sync_links (
    center_id varchar(64) NOT NULL,
    shop_id varchar(64) NOT NULL,
    order_no varchar(80) NOT NULL,
    revision integer NOT NULL,
    actor_id varchar(64) NOT NULL,
    buyer_id varchar(64) NOT NULL,
    grant_id varchar(64),
    card_id varchar(64),
    card_binding_version integer,
    linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    revoked_at timestamptz,
    PRIMARY KEY(center_id,shop_id,order_no),
    FOREIGN KEY(center_id,shop_id,order_no,revision) REFERENCES xq_input_sync_receipts(center_id,shop_id,order_no,revision),
    FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id),
    FOREIGN KEY(center_id,buyer_id) REFERENCES xq_subjects(center_id,id),
    FOREIGN KEY(center_id,shop_id,grant_id,buyer_id) REFERENCES xq_input_member_grants(center_id,shop_id,id,buyer_id),
    FOREIGN KEY(center_id,card_id) REFERENCES xq_cards(center_id,id),
    CHECK((grant_id IS NOT NULL AND card_id IS NULL AND card_binding_version IS NULL)
       OR (grant_id IS NULL AND card_id IS NOT NULL AND card_binding_version IS NOT NULL AND card_binding_version>0))
);
CREATE INDEX xq_input_sync_owner ON xq_input_sync_links(center_id,buyer_id,shop_id,order_no) WHERE revoked_at IS NULL;
ALTER TABLE xq_input_sync_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY xq_input_sync_read ON xq_input_sync_links FOR SELECT USING (true);
CREATE POLICY xq_input_sync_add ON xq_input_sync_links FOR INSERT WITH CHECK (revoked_at IS NULL);

-- Preserve evidence. Even privileged operators may only record one revocation per grant/link.
CREATE FUNCTION xq_input_revoke_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP='UPDATE' AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
       AND (to_jsonb(NEW)-'revoked_at')=(to_jsonb(OLD)-'revoked_at') THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Only revocation is permitted';
END;
$$;
CREATE TRIGGER xq_input_grant_revoke BEFORE UPDATE OR DELETE ON xq_input_member_grants
    FOR EACH ROW EXECUTE FUNCTION xq_input_revoke_only();
CREATE TRIGGER xq_input_link_revoke BEFORE UPDATE OR DELETE ON xq_input_sync_links
    FOR EACH ROW EXECUTE FUNCTION xq_input_revoke_only();

-- NULL = price not maintained. Existing positive checks and old price values remain unchanged.
ALTER TABLE xq_input_products ALTER COLUMN price_fen DROP NOT NULL;
ALTER TABLE xq_input_catalog ALTER COLUMN price_fen DROP NOT NULL;
