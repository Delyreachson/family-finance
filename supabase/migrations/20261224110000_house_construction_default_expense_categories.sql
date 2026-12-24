-- Add the requested default expense categories for House Construction.
-- Existing categories and transaction records are preserved.
-- Requires the base House Construction migration to have been applied first.

insert into public.house_construction_categories (transaction_type, name)
values
  ('expense', 'ស៊ីម៉ង់'),
  ('expense', 'ឥដ្ឋ'),
  ('expense', 'ការ៉ូ'),
  ('expense', 'ដែក'),
  ('expense', 'ដីខ្សាច់'),
  ('expense', 'ដីធម្មតា'),
  ('expense', 'ថ្ម'),
  ('expense', 'សម្ភារៈអគ្គីសនី'),
  ('expense', 'ម៉ាស៊ីនត្រជាក់'),
  ('expense', 'ទូទឹកកក'),
  ('expense', 'ម៉ាស៊ីនបោកខោអាវ'),
  ('expense', 'ថ្លៃជាង'),
  ('expense', 'ថ្លៃដឹកជញ្ជូន'),
  ('expense', 'ថ្លៃអគ្គិសនី'),
  ('expense', 'ថ្លៃទឹក'),
  ('expense', 'ចំណាយផ្សេងៗ')
on conflict (transaction_type, name) do nothing;
