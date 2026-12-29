ALTER TABLE towns ADD COLUMN wins_revision BIGINT;
INSERT INTO schema_versions(version) VALUES (27);
