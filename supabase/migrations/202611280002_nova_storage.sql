insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('nova-recordings', 'nova-recordings', false, 52428800,
    array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm','audio/mp4','audio/webm','audio/ogg']),
  ('nova-documents', 'nova-documents', false, 10485760, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Restrictive guard also limits any existing permissive storage policy on
-- these buckets. Other buckets retain their existing policy behavior.
create policy nova_private_storage_guard on storage.objects as restrictive for all to public
using (
  bucket_id not in ('nova-recordings','nova-documents')
  or ((storage.foldername(name))[1] = (select auth.uid())::text)
)
with check (
  bucket_id not in ('nova-recordings','nova-documents')
  or ((storage.foldername(name))[1] = (select auth.uid())::text)
);

create policy nova_private_storage_read on storage.objects for select to authenticated
using (bucket_id in ('nova-recordings','nova-documents') and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy nova_private_storage_insert on storage.objects for insert to authenticated
with check (bucket_id in ('nova-recordings','nova-documents') and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy nova_private_storage_delete on storage.objects for delete to authenticated
using (bucket_id in ('nova-recordings','nova-documents') and (storage.foldername(name))[1] = (select auth.uid())::text);
