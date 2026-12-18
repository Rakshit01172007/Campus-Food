insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('campus-food-menu', 'campus-food-menu', true, 3145728, array['image/webp'])
on conflict (id) do update
set public = excluded.public, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Public reads are limited to object URLs. Uploads and replacements go through
-- the server after it checks the active owner's assignment in the workspace.
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
    and policyname = 'Campus menu objects require the server') then
    execute $policy$create policy "Campus menu objects require the server" on storage.objects
      as restrictive for all to anon, authenticated
      using (bucket_id <> 'campus-food-menu') with check (bucket_id <> 'campus-food-menu')$policy$;
  end if;
end $$;
