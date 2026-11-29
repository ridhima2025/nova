-- Run manually as project admin after deployment and Vault setup. This file is not a migration.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('nova-emergency-minute', '* * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='nova_escalation_url'),
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='nova_cron_gateway_key'),
      'apikey',(select decrypted_secret from vault.decrypted_secrets where name='nova_cron_gateway_key'),
      'x-nova-cron',(select decrypted_secret from vault.decrypted_secrets where name='nova_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 50000
  )
  where exists(select 1 from vault.decrypted_secrets where name='nova_escalation_url')
    and exists(select 1 from vault.decrypted_secrets where name='nova_cron_secret')
    and exists(select 1 from vault.decrypted_secrets where name='nova_cron_gateway_key');
$job$);
