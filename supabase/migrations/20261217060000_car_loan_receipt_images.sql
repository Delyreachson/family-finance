-- CAR LOAN: store one private receipt image path per installment.
alter table public.debt_type_one_installments
  add column if not exists receipt_image_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'car-loan-receipts',
  'car-loan-receipts',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Family owner manages CAR LOAN receipt images" on storage.objects;
create policy "Family owner manages CAR LOAN receipt images"
  on storage.objects for all to authenticated
  using (
    bucket_id = 'car-loan-receipts'
    and (select auth.uid()) = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid
  )
  with check (
    bucket_id = 'car-loan-receipts'
    and (select auth.uid()) = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid
  );
