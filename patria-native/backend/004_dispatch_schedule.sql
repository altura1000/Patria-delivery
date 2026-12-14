-- Optional deployment step after enabling pg_cron, pg_net and Vault in Supabase.
-- Set Vault secrets patria_project_url and patria_dispatch_secret first.
-- This installs a PAUSED job. Activate only for the explicitly authorized test.
select cron.schedule('patria-whatsapp-dispatch','10 seconds',$job$
 select net.http_post(
  url := (select decrypted_secret from vault.decrypted_secrets where name='patria_project_url' limit 1)||'/functions/v1/whatsapp-dispatch',
  headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='patria_dispatch_secret' limit 1)),
  body := '{}'::jsonb,
  timeout_milliseconds := 60000
 ) where exists(select 1 from public.patria_messaging_settings where enabled)
   and exists(select 1 from public.patria_whatsapp_outbox where status in ('queued','sending'));
$job$);
select cron.alter_job(jobid,active:=false) from cron.job where jobname='patria-whatsapp-dispatch';
