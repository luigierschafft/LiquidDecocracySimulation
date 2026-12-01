-- ============================================================
-- Security & correctness fixes from the bug check (docs/bugcheck.md).
-- All found by running real requests against a fresh local Supabase.
-- Idempotent: safe to run more than once.
-- ============================================================


-- ------------------------------------------------------------
-- 1) Any member could make themselves admin / approve themselves.
--    "members_self_update" lets a member update their own row with no
--    column limits, so `update member set is_admin = true` worked.
--    This trigger only allows admins (and server-side code) to change
--    roles, approval, verification, reputation and e-mail.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_member_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Only end-user API requests are restricted. Service role, migrations,
  -- the SQL editor and SECURITY DEFINER functions (e.g. reputation) pass.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF EXISTS (SELECT 1 FROM public.member WHERE id = auth.uid() AND is_admin = true) THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.is_admin IS DISTINCT FROM OLD.is_admin
     OR NEW.is_approved IS DISTINCT FROM OLD.is_approved
     OR NEW.is_moderator IS DISTINCT FROM OLD.is_moderator
     OR NEW.is_verified IS DISTINCT FROM OLD.is_verified
     OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
     OR NEW.reputation_score IS DISTINCT FROM OLD.reputation_score THEN
    RAISE EXCEPTION 'Only admins can change roles, approval, verification, reputation or e-mail of a member'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_member_privileged_columns ON public.member;
CREATE TRIGGER protect_member_privileged_columns
  BEFORE UPDATE ON public.member
  FOR EACH ROW EXECUTE FUNCTION public.protect_member_privileged_columns();


-- ------------------------------------------------------------
-- 2) Votes could be cast in someone else's name.
--    Insert policies only checked "logged in", not "is this your row".
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "votes_auth_write" ON public.vote;
CREATE POLICY "votes_auth_write" ON public.vote
  FOR INSERT WITH CHECK (member_id = auth.uid());

DROP POLICY IF EXISTS "ranked_vote_auth_write" ON public.ranked_vote;
CREATE POLICY "ranked_vote_auth_write" ON public.ranked_vote
  FOR INSERT WITH CHECK (member_id = auth.uid());

DROP POLICY IF EXISTS "supporters_auth_write" ON public.supporter;
CREATE POLICY "supporters_auth_write" ON public.supporter
  FOR INSERT WITH CHECK (member_id = auth.uid());


-- ------------------------------------------------------------
-- 3) Content could be posted under someone else's name.
--    The app always sends author_id = current user, so requiring it
--    changes nothing for honest clients. Existing approval rules stay
--    exactly as they were.
-- ------------------------------------------------------------

-- ev_statements had two OR-ed insert policies; effectively "any logged-in user".
DROP POLICY IF EXISTS "ev_pub_write" ON public.ev_statements;
DROP POLICY IF EXISTS "ev_statements_insert" ON public.ev_statements;
CREATE POLICY "ev_statements_insert" ON public.ev_statements
  FOR INSERT WITH CHECK (author_id = auth.uid());

DROP POLICY IF EXISTS "ev_pub_write" ON public.ev_discussion_nodes;
CREATE POLICY "ev_pub_write" ON public.ev_discussion_nodes
  FOR INSERT WITH CHECK (
    author_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.member WHERE id = auth.uid() AND is_approved = true));

DROP POLICY IF EXISTS "ev_pub_write" ON public.ev_topic_proposals;
CREATE POLICY "ev_pub_write" ON public.ev_topic_proposals
  FOR INSERT WITH CHECK (
    author_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.member WHERE id = auth.uid() AND is_approved = true));

DROP POLICY IF EXISTS "ev_pub_write" ON public.ev_proposal_arguments;
CREATE POLICY "ev_pub_write" ON public.ev_proposal_arguments
  FOR INSERT WITH CHECK (
    author_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.member WHERE id = auth.uid() AND is_approved = true));

DROP POLICY IF EXISTS "ev_pub_write" ON public.ev_proposed_improvements;
CREATE POLICY "ev_pub_write" ON public.ev_proposed_improvements
  FOR INSERT WITH CHECK (
    author_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.member WHERE id = auth.uid() AND is_approved = true));

DROP POLICY IF EXISTS "opinions_auth_write" ON public.opinion;
CREATE POLICY "opinions_auth_write" ON public.opinion
  FOR INSERT WITH CHECK (author_id = auth.uid());

DROP POLICY IF EXISTS "args_auth_write" ON public.argument;
CREATE POLICY "args_auth_write" ON public.argument
  FOR INSERT WITH CHECK (author_id = auth.uid());

DROP POLICY IF EXISTS "initiatives_auth_write" ON public.initiative;
CREATE POLICY "initiatives_auth_write" ON public.initiative
  FOR INSERT WITH CHECK (author_id = auth.uid());

DROP POLICY IF EXISTS "issues_auth_write" ON public.issue;
CREATE POLICY "issues_auth_write" ON public.issue
  FOR INSERT WITH CHECK (author_id = auth.uid());

DROP POLICY IF EXISTS "elab_comment_auth_write" ON public.elaboration_comment;
CREATE POLICY "elab_comment_auth_write" ON public.elaboration_comment
  FOR INSERT WITH CHECK (author_id = auth.uid());


-- ------------------------------------------------------------
-- 4) Flagged statements (hate speech filter) were visible to everyone.
--    The old "ev_pub_read" policy (USING true) was never dropped, and
--    permissive policies are OR-ed, so the moderation-aware policy had
--    no effect. Admins/moderators must still see pending statements.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "ev_pub_read" ON public.ev_statements;
DROP POLICY IF EXISTS "ev_statements_select" ON public.ev_statements;
CREATE POLICY "ev_statements_select" ON public.ev_statements
  FOR SELECT USING (
    moderation_status = 'approved'
    OR author_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.member
      WHERE id = auth.uid() AND (is_admin = true OR is_moderator = true)
    )
  );


-- ------------------------------------------------------------
-- 5) Agree / pass / disagree on a statement failed with a 500 error
--    for every user who had not rated it before: /api/vote/statement
--    upserts { vote } without { rating }, but rating was NOT NULL.
--    The app already treats a missing rating as "no rating".
-- ------------------------------------------------------------
ALTER TABLE public.ev_statement_ratings ALTER COLUMN rating DROP NOT NULL;


-- ------------------------------------------------------------
-- 6) Team insert policy compared a column with itself
--    (t.plan_id = t.plan_id is always true), so a lead of ANY plan
--    could add people to EVERY plan.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "ev_team_insert" ON public.ev_execution_team;
CREATE POLICY "ev_team_insert" ON public.ev_execution_team
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.ev_execution_team lead
      WHERE lead.plan_id = ev_execution_team.plan_id
        AND lead.user_id = auth.uid()
        AND lead.is_lead = true
    )
  );


-- ------------------------------------------------------------
-- 7) "Max incoming delegations" (profile setting) was saved but never
--    enforced. NULL = unlimited (default), so nothing changes for
--    members who did not set a limit.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_delegation_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  lim integer;
  cnt integer;
BEGIN
  SELECT max_incoming_delegations INTO lim FROM public.member WHERE id = NEW.to_member_id;
  IF lim IS NULL THEN
    RETURN NEW;
  END IF;

  -- Someone who already delegates to this member (other scope) does not count twice
  IF EXISTS (
    SELECT 1 FROM public.delegation
    WHERE from_member_id = NEW.from_member_id AND to_member_id = NEW.to_member_id
  ) THEN
    RETURN NEW;
  END IF;

  SELECT count(DISTINCT from_member_id) INTO cnt
  FROM public.delegation WHERE to_member_id = NEW.to_member_id;

  IF cnt >= lim THEN
    RAISE EXCEPTION 'This member accepts at most % delegations', lim
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_delegation_limit ON public.delegation;
CREATE TRIGGER enforce_delegation_limit
  BEFORE INSERT ON public.delegation
  FOR EACH ROW EXECUTE FUNCTION public.enforce_delegation_limit();


-- ------------------------------------------------------------
-- 8) The demo members from 20260402000008_seed_demo_data.sql were inserted
--    into auth.users with NULL token columns. Supabase Auth cannot read
--    such rows: the admin user list fails with "Database error finding
--    users" (also in the Supabase dashboard). Auth itself stores ''.
-- ------------------------------------------------------------
UPDATE auth.users SET
  confirmation_token         = COALESCE(confirmation_token, ''),
  recovery_token             = COALESCE(recovery_token, ''),
  email_change_token_new     = COALESCE(email_change_token_new, ''),
  email_change_token_current = COALESCE(email_change_token_current, ''),
  email_change               = COALESCE(email_change, ''),
  phone_change               = COALESCE(phone_change, ''),
  phone_change_token         = COALESCE(phone_change_token, ''),
  reauthentication_token     = COALESCE(reauthentication_token, '')
WHERE confirmation_token IS NULL
   OR recovery_token IS NULL
   OR email_change_token_new IS NULL
   OR email_change_token_current IS NULL
   OR email_change IS NULL
   OR phone_change IS NULL
   OR phone_change_token IS NULL
   OR reauthentication_token IS NULL;
