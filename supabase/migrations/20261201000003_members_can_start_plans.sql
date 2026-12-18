-- "Start workspace" (components/execution/CreateWorkspaceButton.tsx) inserts
-- into ev_execution_plans with the member's session, but the only policy
-- ("ev_pub_admin") allowed admins. For everyone else the button silently did
-- nothing. Approved members may now start a plan for a proposal; changing
-- and deleting plans stays admin-only.
DROP POLICY IF EXISTS "ev_plans_member_insert" ON public.ev_execution_plans;
CREATE POLICY "ev_plans_member_insert" ON public.ev_execution_plans
  FOR INSERT WITH CHECK (
    EXISTS (SELECT 1 FROM public.member WHERE id = auth.uid() AND is_approved = true)
  );
