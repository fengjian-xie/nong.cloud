-- The tag stores a random opaque reference, never a user identity or a login credential.
CREATE TABLE xq_card_tags (
 card_id varchar(64) PRIMARY KEY REFERENCES xq_cards(id),
 binding_version integer NOT NULL CHECK(binding_version > 0),
 tag_digest varchar(64) NOT NULL UNIQUE,
 registered_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
