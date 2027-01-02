-- ============================================================================
-- RECONSTRUCTED / UNVERIFIED — DO NOT RUN AGAINST PRODUCTION WITHOUT REVIEW
-- ----------------------------------------------------------------------------
-- Storage buckets and policies inferred from `.storage.from(...)` calls in
-- `src/App.jsx`, `src/uploads.jsx`, `api/project-extract.js`, and
-- `api/delete-account.js`. Only two buckets are referenced in code:
--
--   * assignment-images (private):
--       - attachments & PDFs: `${user_id}/${Date.now()}-xxxx.<ext>`
--       - My Uploads files:   `${user_id}/saved-<ts>-xxxx.<ext>`
--       - Project uploads:    `${user_id}/proj-${projectId}-<ts>-xxxx.<ext>`
--       messages.content stores only the storage path (radius-file:<path>);
--       signed URLs are minted at display time for at most 1h (1h for My
--       Uploads lists, 5 min in /api/project-extract), so SELECT on the object
--       via RLS is required in order to create signed URLs. Messages saved
--       before that change still carry a long-lived signed URL, which the app
--       parses back to a path and re-signs short-lived.
--
--   * avatars (public, read via getPublicUrl()):
--       - path: `${user_id}/avatar.<ext>` uploaded with `{ upsert: true }`
--       Because upsert = true is used on re-upload, the user needs both UPDATE
--       and INSERT on their own folder!
--
-- All paths in both buckets start with `<auth.uid()>/...` (top folder = user UUID).
-- ============================================================================

insert into storage.buckets (id, name, public)
values
  ('assignment-images', 'assignment-images', false),
  ('avatars', 'avatars', true)
on conflict (id) do nothing;

-- assignment-images -------------------------------------------------------------
drop policy if exists "Users read own assignment files" on storage.objects;
create policy "Users read own assignment files" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'assignment-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users upload to own assignment folder" on storage.objects;
create policy "Users upload to own assignment folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'assignment-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users update own assignment files" on storage.objects;
create policy "Users update own assignment files" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'assignment-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'assignment-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users delete own assignment files" on storage.objects;
create policy "Users delete own assignment files" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'assignment-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- avatars (public bucket; owner-only writes incl. UPDATE for upsert=true) -------
drop policy if exists "Public can read avatars" on storage.objects;
create policy "Public can read avatars" on storage.objects
  for select to public
  using (bucket_id = 'avatars');

drop policy if exists "Users upload own avatar" on storage.objects;
create policy "Users upload own avatar" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users update own avatar" on storage.objects;
create policy "Users update own avatar" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users delete own avatar" on storage.objects;
create policy "Users delete own avatar" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
