-- Definition permissions only. Never creates an account, center, or approved identity.
-- Local fixtures must not be enabled just to make a production role operational.
INSERT INTO xq_role_permissions(role_id,permission)
 SELECT r.id,p.permission FROM xq_roles r
 CROSS JOIN (VALUES('help.create'),('application.create'),('messages.read')) p(permission)
 ON CONFLICT DO NOTHING;
INSERT INTO xq_role_permissions(role_id,permission)
 SELECT r.id,p.permission FROM xq_roles r
 CROSS JOIN (VALUES('plots.read'),('plots.write'),('records.read'),('records.write'),
 ('services.request'),('cards.read'),('cards.configure'),('cards.request'),('cards.loss'),('cards.upload')) p(permission)
 WHERE r.id IN ('farmer','cooperative') ON CONFLICT DO NOTHING;
INSERT INTO xq_role_permissions(role_id,permission)
 SELECT r.id,p.permission FROM xq_roles r CROSS JOIN (VALUES('services.claim'),('services.read')) p(permission)
 WHERE r.id IN ('team','machine','protection') ON CONFLICT DO NOTHING;
INSERT INTO xq_role_permissions(role_id,permission) VALUES
 ('support','help.manage'),('content_admin','news.manage'),
 ('center_admin','center.manage'),('center_admin','plots.read'),('center_admin','plots.write'),
 ('center_admin','plots.verify'),('center_admin','records.read'),('center_admin','records.write'),
 ('center_admin','services.read'),('center_admin','help.manage'),('center_admin','news.manage'),
 ('center_admin','identities.manage'),('center_admin','cards.read'),('center_admin','cards.manage'),
 ('center_admin','audit.read') ON CONFLICT DO NOTHING;
