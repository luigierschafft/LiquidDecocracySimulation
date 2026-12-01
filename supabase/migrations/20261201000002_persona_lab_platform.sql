-- ============================================================
-- "Persona Lab": a separate, invite-only platform where people talk
-- with simulated community members (bots, see sim/README.md).
-- Nothing posted here appears on the Auroville platform.
-- Site admins become admins of this platform, so they can invite
-- people via Admin → Platforms.
-- ============================================================
INSERT INTO public.platform (slug, name, description, is_invite_only)
VALUES (
  'lab',
  'Persona Lab',
  'Test space: discuss with simulated community members (🤖 bots). Invite only. Nothing here is a real community decision.',
  true
)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.platform_member (platform_id, user_id, role, status)
SELECT p.id, m.id, 'admin', 'approved'
FROM public.platform p
CROSS JOIN public.member m
WHERE p.slug = 'lab' AND m.is_admin = true
ON CONFLICT (platform_id, user_id) DO NOTHING;
