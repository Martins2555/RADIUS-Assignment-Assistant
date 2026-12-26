-- RECONSTRUCTED / UNVERIFIED: review against the live Supabase schema before applying.
-- These nullable columns let existing users migrate their device-stored preference
-- on next sign-in without overwriting it with a new default.
alter table public.profiles
  add column if not exists theme_preference text
    check (theme_preference is null or theme_preference in ('dark', 'light', 'system')),
  add column if not exists accent_color text
    check (accent_color is null or accent_color in ('green', 'blue', 'purple', 'pink', 'orange', 'teal', 'cyan', 'indigo', 'red', 'amber', 'lime', 'magenta')),
  add column if not exists enter_to_send boolean;
