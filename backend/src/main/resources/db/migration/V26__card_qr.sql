-- Printed codes have a separate, append-only lifecycle. The latest issuance for an
-- active card and its current binding is the only usable code. NFC is unchanged.
CREATE TABLE xq_card_qr_history (
    issuance bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tag_digest varchar(64) NOT NULL UNIQUE CHECK(tag_digest ~ '^[a-f0-9]{64}$'),
    center_id varchar(64) NOT NULL,
    card_id varchar(64) NOT NULL,
    binding_version integer NOT NULL CHECK(binding_version>0),
    actor_identity_id varchar(64) NOT NULL,
    registered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(center_id,card_id) REFERENCES xq_cards(center_id,id),
    FOREIGN KEY(center_id,actor_identity_id) REFERENCES xq_identities(center_id,id)
);
CREATE INDEX xq_card_qr_current ON xq_card_qr_history(card_id,binding_version,issuance DESC);
CREATE TRIGGER xq_card_qr_immutable BEFORE UPDATE OR DELETE ON xq_card_qr_history
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
