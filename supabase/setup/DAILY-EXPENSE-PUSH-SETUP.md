# Daily Expense Push Notification

This feature sends a daily Khmer/KHR expense summary to registered browsers at **7:00 PM Cambodia time (Asia/Phnom_Penh)**, including total expenses, transaction count, and the highest-spend category.

## Setup after merging

1. Run `supabase/setup/daily-expense-push-notification.sql` in the Supabase SQL Editor. This enables `pg_cron` and `pg_net` and creates the RLS-protected device subscription table. It does **not** schedule the job yet.
2. Generate a VAPID key pair with `npx --yes web-push generate-vapid-keys`.
3. In Supabase Dashboard → Edge Functions → Secrets, add:
   - `VAPID_PUBLIC_KEY`: the generated public key
   - `VAPID_PRIVATE_KEY`: the generated private key
   - `VAPID_SUBJECT`: `https://delyreachson.github.io/family-finance/`
   - `CRON_SECRET`: a long random value (32 random bytes, hex encoded)
4. Add the same `CRON_SECRET` value to Supabase Vault by running:
   `select vault.create_secret('YOUR_CRON_SECRET', 'family_finance_cron_secret');`
5. Deploy `supabase/functions/send-daily-expense-notification/index.ts` as the Edge Function named `send-daily-expense-notification`, with JWT verification disabled because the function authenticates the cron request using `x-cron-secret`.
6. Put the VAPID public key generated in step 2 into `DAILY_EXPENSE_VAPID_PUBLIC_KEY` in `app.js`, replacing `ADD_VAPID_PUBLIC_KEY_HERE`, then deploy the updated app.
7. Run `supabase/setup/schedule-daily-expense-push.sql` in the SQL Editor to schedule the 7:00 PM Cambodia delivery. This is deliberately separate so the job is not activated before secrets exist.
8. Put the generated **public** VAPID key in `DAILY_EXPENSE_VAPID_PUBLIC_KEY` in `app.js`, replacing `ADD_VAPID_PUBLIC_KEY_HERE`, then deploy the updated app.
9. Open Family Finance on each device, sign in, and turn on **បើកការជូនដំណឹងប្រចាំថ្ងៃ**. Allow browser notifications when prompted.

**Security:** Never commit the VAPID private key, service-role key, or cron secret to GitHub or browser JavaScript. Only the VAPID public key belongs in `app.js`.

## Time conversion

Cambodia is UTC+7 year-round. The scheduler uses `0 12 * * *` (12:00 UTC), which is 7:00 PM in Phnom Penh.

## Testing

After setup, invoke the Edge Function once with the correct `x-cron-secret` header to test delivery. Then inspect the function logs and `cron.job_run_details`. The notification is also sent when there are no expenses, with a zero-expense message.
