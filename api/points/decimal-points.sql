-- Run explicitly on an existing database, after its schema backup has been taken.
-- Never run schema.sql or seed.sql over existing data. This changes only point precision.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TEMP TABLE point_audit_grants ON COMMIT DROP AS
 SELECT grantee, privilege_type, is_grantable FROM information_schema.role_table_grants
 WHERE table_schema='skilltrade' AND table_name='point_balance_audit';
CREATE TEMP TABLE point_audit_owner ON COMMIT DROP AS
 SELECT pg_get_userbyid(relowner) AS owner FROM pg_class WHERE oid='skilltrade.point_balance_audit'::regclass;
-- This read-only view depends on both column types and must be recreated around the change.
DROP VIEW skilltrade.point_balance_audit;
ALTER TABLE skilltrade.users ALTER COLUMN point_balance TYPE numeric(12,1);
ALTER TABLE skilltrade.point_transactions ALTER COLUMN amount TYPE numeric(12,1);
CREATE VIEW skilltrade.point_balance_audit AS
 SELECT u.user_id,u.point_balance,
 coalesce((SELECT sum(CASE WHEN p.to_user_id=u.user_id THEN p.amount ELSE -p.amount END)
 FROM skilltrade.point_transactions p WHERE u.user_id IN (p.from_user_id,p.to_user_id)),0)::numeric(12,1) AS ledger_balance
 FROM skilltrade.users u;
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT * FROM point_audit_grants LOOP
   EXECUTE format('GRANT %s ON skilltrade.point_balance_audit TO %s%s',
     r.privilege_type, CASE WHEN r.grantee='PUBLIC' THEN 'PUBLIC' ELSE quote_ident(r.grantee) END,
     CASE WHEN r.is_grantable='YES' THEN ' WITH GRANT OPTION' ELSE '' END);
 END LOOP;
 EXECUTE format('ALTER VIEW skilltrade.point_balance_audit OWNER TO %I', (SELECT owner FROM point_audit_owner));
END $$;
COMMIT;
