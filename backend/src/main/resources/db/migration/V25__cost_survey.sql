-- Local, voluntary agricultural cost survey. No government credentials or sample data.
CREATE TABLE xq_cost_participants (
    id varchar(64) PRIMARY KEY,
    center_id varchar(64) NOT NULL,
    subject_id varchar(64) NOT NULL,
    actor_id varchar(64) NOT NULL,
    crop varchar(40) NOT NULL,
    town varchar(60) NOT NULL,
    area_mu numeric(13,3) NOT NULL CHECK(area_mu > 0),
    survey_year integer NOT NULL CHECK(survey_year BETWEEN 2000 AND 9999),
    status varchar(20) NOT NULL DEFAULT 'candidate' CHECK(status IN ('candidate','recommended','confirmed','withdrawn')),
    reference varchar(120) NOT NULL DEFAULT '',
    sample_code varchar(48) NOT NULL DEFAULT '',
    version integer NOT NULL DEFAULT 1 CHECK(version>0),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(center_id,subject_id) REFERENCES xq_subjects(center_id,id),
    FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id),
    CHECK(status<>'confirmed' OR (btrim(reference)<>'' AND btrim(sample_code)<>'')),
    UNIQUE(center_id,id)
);
CREATE UNIQUE INDEX xq_cost_one_crop ON xq_cost_participants(center_id,subject_id,survey_year,lower(crop));
CREATE UNIQUE INDEX xq_cost_one_sample ON xq_cost_participants(center_id,survey_year,lower(crop),upper(sample_code))
    WHERE sample_code<>'';
CREATE INDEX xq_cost_recent ON xq_cost_participants(center_id,created_at DESC,id);
CREATE INDEX xq_cost_own ON xq_cost_participants(center_id,subject_id,created_at DESC,id);
CREATE TRIGGER xq_cost_participant_fixed
    BEFORE DELETE OR UPDATE OF id,center_id,subject_id,actor_id,crop,town,area_mu,survey_year,created_at
    ON xq_cost_participants FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();

-- Amounts in fen represent actual costs and output declared for this crop and year.
CREATE TABLE xq_cost_reports (
    id varchar(64) PRIMARY KEY,
    center_id varchar(64) NOT NULL,
    participant_id varchar(64) NOT NULL,
    actor_id varchar(64) NOT NULL,
    revision integer NOT NULL CHECK(revision>0),
    actual_area_mu numeric(13,3) NOT NULL CHECK(actual_area_mu>0),
    seed_fen bigint NOT NULL CHECK(seed_fen BETWEEN 0 AND 1000000000000),
    fertilizer_fen bigint NOT NULL CHECK(fertilizer_fen BETWEEN 0 AND 1000000000000),
    pesticide_fen bigint NOT NULL CHECK(pesticide_fen BETWEEN 0 AND 1000000000000),
    other_inputs_fen bigint NOT NULL CHECK(other_inputs_fen BETWEEN 0 AND 1000000000000),
    labor_fen bigint NOT NULL CHECK(labor_fen BETWEEN 0 AND 1000000000000),
    rent_fen bigint NOT NULL CHECK(rent_fen BETWEEN 0 AND 1000000000000),
    other_fen bigint NOT NULL CHECK(other_fen BETWEEN 0 AND 1000000000000),
    total_fen bigint GENERATED ALWAYS AS
        (seed_fen+fertilizer_fen+pesticide_fen+other_inputs_fen+labor_fen+rent_fen+other_fen) STORED,
    yield_kg numeric(16,3) NOT NULL CHECK(yield_kg>=0),
    output_fen bigint NOT NULL CHECK(output_fen BETWEEN 0 AND 1000000000000),
    submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(center_id,participant_id) REFERENCES xq_cost_participants(center_id,id),
    FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id),
    UNIQUE(center_id,participant_id,id),
    UNIQUE(center_id,participant_id,revision)
);
CREATE TRIGGER xq_cost_reports_immutable BEFORE UPDATE OR DELETE ON xq_cost_reports
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();

-- Each version is an immutable consent, status, submission or review event.
CREATE TABLE xq_cost_events (
    center_id varchar(64) NOT NULL,
    participant_id varchar(64) NOT NULL,
    version integer NOT NULL CHECK(version>0),
    actor_id varchar(64) NOT NULL,
    action varchar(20) NOT NULL,
    report_id varchar(64),
    reference varchar(120) NOT NULL DEFAULT '',
    sample_code varchar(48) NOT NULL DEFAULT '',
    review_note varchar(200) NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(center_id,participant_id,version),
    FOREIGN KEY(center_id,participant_id) REFERENCES xq_cost_participants(center_id,id),
    FOREIGN KEY(center_id,participant_id,report_id) REFERENCES xq_cost_reports(center_id,participant_id,id),
    FOREIGN KEY(center_id,actor_id) REFERENCES xq_identities(center_id,id),
    CHECK((report_id IS NULL AND action IN ('candidate','recommended','confirmed','withdrawn')) OR
          (report_id IS NOT NULL AND action IN ('submitted','approved','returned'))),
    CHECK(action<>'returned' OR btrim(review_note)<>'')
);
CREATE INDEX xq_cost_latest_action ON xq_cost_events(center_id,participant_id,report_id,version DESC);
CREATE TRIGGER xq_cost_events_immutable BEFORE UPDATE OR DELETE ON xq_cost_events
    FOR EACH ROW EXECUTE FUNCTION xq_reject_evidence_mutation();
