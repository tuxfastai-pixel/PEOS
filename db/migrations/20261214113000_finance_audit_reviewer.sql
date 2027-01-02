-- Declare the role; do not grant it to any user.
INSERT INTO access.roles (code, name) VALUES ('FINANCE_AUDIT_REVIEWER', 'School Finance Audit Reviewer')
ON CONFLICT (code) DO NOTHING;

ALTER TABLE organisation.staff_invitations DROP CONSTRAINT staff_invitations_role_code_check;
ALTER TABLE organisation.staff_invitations ADD CONSTRAINT staff_invitations_role_code_check
CHECK (role_code IN ('TEACHER','SCHOOL_ADMINISTRATOR','FINANCE_MANAGER','FINANCE_OFFICER','FINANCE_AUDIT_REVIEWER'));
