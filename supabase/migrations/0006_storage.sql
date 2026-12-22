-- SplitMate 0006 — private receipts bucket
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'receipts', 'receipts', false, 5242880,
  array['image/png','image/jpeg','image/webp','application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/png','image/jpeg','image/webp','application/pdf'];

-- Members of the plan the receipt belongs to may read their own files.
-- Paths are `{planId}/{expenseId}.{ext}`.
drop policy if exists receipts_read_plan_member on storage.objects;
create policy receipts_read_plan_member on storage.objects
  for select to authenticated
  using (
    bucket_id = 'receipts'
    and public.is_plan_member(((storage.foldername(name))[1])::uuid)
  );

-- Writes go through the server (service role) only; no client insert policy.
