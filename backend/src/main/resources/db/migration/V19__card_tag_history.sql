-- 历史标签摘要永久占位。旧版仅有当前映射，迁移只导入可核实的记录。
CREATE TABLE xq_card_tag_history (
    tag_digest varchar(64) PRIMARY KEY CHECK(length(tag_digest)=64),
    card_id varchar(64) NOT NULL REFERENCES xq_cards(id),
    binding_version integer NOT NULL CHECK(binding_version>0),
    actor_identity_id varchar(64) REFERENCES xq_identities(id),
    registered_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO xq_card_tag_history(tag_digest,card_id,binding_version,registered_at)
    SELECT tag_digest,card_id,binding_version,registered_at FROM xq_card_tags;
CREATE INDEX xq_card_tag_history_card ON xq_card_tag_history(card_id,registered_at);
CREATE TRIGGER xq_card_tag_history_immutable BEFORE UPDATE OR DELETE ON xq_card_tag_history
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
