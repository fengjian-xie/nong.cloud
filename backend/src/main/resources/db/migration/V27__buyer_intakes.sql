-- Purchase notes are evidence of an origin handover only. No stock, settlement or reporting side effects.
CREATE TABLE xq_buyer_intakes (
    id varchar(64) PRIMARY KEY,
    center_id varchar(64) NOT NULL,
    buyer_id varchar(64) NOT NULL,
    actor_id varchar(64) NOT NULL,
    buyer_name varchar(120) NOT NULL,
    order_no varchar(80) NOT NULL,
    crop varchar(80) NOT NULL,
    variety varchar(80) NOT NULL,
    grade varchar(40) NOT NULL,
    net_grams integer NOT NULL CHECK(net_grams BETWEEN 1 AND 1000000000),
    unit_price_fen_kg integer CHECK(unit_price_fen_kg BETWEEN 0 AND 10000000),
    amount_fen bigint GENERATED ALWAYS AS ((net_grams::bigint * unit_price_fen_kg + 500) / 1000) STORED,
    received_at timestamptz NOT NULL,
    harvest_date date,
    province_code varchar(2) NOT NULL CHECK(province_code ~ '^(1[1-5]|2[1-3]|3[1-7]|4[1-6]|5[0-4]|6[1-5])$'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(center_id,buyer_id) REFERENCES xq_subjects(center_id,id),
    FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id),
    CHECK(harvest_date IS NULL OR harvest_date <= (received_at AT TIME ZONE 'Asia/Shanghai')::date),
    UNIQUE(center_id,buyer_id,order_no),
    UNIQUE(center_id,buyer_id,id)
);
CREATE INDEX xq_buyer_intakes_recent ON xq_buyer_intakes(center_id,buyer_id,received_at DESC,id);
CREATE TRIGGER xq_buyer_intakes_immutable BEFORE UPDATE OR DELETE ON xq_buyer_intakes
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();

-- Linking snapshots the declared origin for the parties. One order maps to one immutable activity.
CREATE TABLE xq_buyer_intake_links (
    center_id varchar(64) NOT NULL,
    intake_id varchar(64) NOT NULL PRIMARY KEY,
    buyer_id varchar(64) NOT NULL,
    actor_id varchar(64) NOT NULL,
    seller_id varchar(64) NOT NULL,
    seller_name varchar(120) NOT NULL,
    plot_id varchar(64) NOT NULL,
    plot_name varchar(120) NOT NULL,
    origin varchar(300) NOT NULL,
    card_id varchar(64) NOT NULL,
    binding_version integer NOT NULL CHECK(binding_version>0),
    channel varchar(8) NOT NULL CHECK(channel IN ('nfc','qr')),
    consent boolean NOT NULL CHECK(consent),
    activity_id varchar(64) NOT NULL UNIQUE,
    linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK(seller_id<>buyer_id),
    FOREIGN KEY(center_id,buyer_id,intake_id) REFERENCES xq_buyer_intakes(center_id,buyer_id,id),
    FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id),
    FOREIGN KEY(center_id,seller_id,plot_id) REFERENCES xq_plots(center_id,subject_id,id),
    FOREIGN KEY(center_id,card_id) REFERENCES xq_cards(center_id,id),
    FOREIGN KEY(center_id,activity_id) REFERENCES xq_activities(center_id,id)
);
CREATE INDEX xq_buyer_intakes_seller ON xq_buyer_intake_links(center_id,seller_id,intake_id);
CREATE TRIGGER xq_buyer_intake_links_immutable BEFORE UPDATE OR DELETE ON xq_buyer_intake_links
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
