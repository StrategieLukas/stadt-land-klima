# Mail monitoring independent of SMTP

The [application probe](../src/directus/cli/scripts/mailProbe.ts) checks Directus's actual SMTP settings.
The [host timer entrypoint](../bin/cli/mail-monitor.ts) sends fixed numeric samples to the loopback
[vmagent Prometheus import endpoint](https://docs.victoriametrics.com/victoriametrics/vmagent/).
Central vmalert sends alerts to the existing Alertmanager Discord receiver. Its recovery notifications
and the separate staging watchdog remain in place. The daily email digest can fail without blocking Discord.

The files here are release inputs. Committing them does not install timers, change an existing server,
send email or register a third-party account.

## Signals and limitations

| Check             | What it establishes                                                                                                                                                                                                                                  | When to investigate                                                                                                                                                                                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SMTP              | Once a minute, [Nodemailer verification](https://nodemailer.com/smtp) checks connection, TLS and authentication inside the running Directus container without sending a message. The port comes from that instance, including 2465 where configured. | Repeated auth failures, sustained connection failure, a configuration error or missing samples. A short outage between checks can still be missed.                                                                                                                  |
| Delivery          | The optional quarter-hourly test sends one fixed message per enabled environment. The local success metric confirms SMTP acceptance. An independent external service checks receipt.                                                                 | A submission failure, or a late or missing receipt reported by the external service.                                                                                                                                                                                |
| Daily log reports | Every ten minutes the data2 timer checks the analyser service journal for both `mail.sent` events for the 05:00 UTC window after a 30-minute grace period. Duplicate records count once. Partial log coverage alone does not fail this check.        | Missing receipt, rotated journal or stopped analyser. Check the outbox before resending.                                                                                                                                                                            |
| Stalwart          | The existing probes cover readiness, web, LDAP, SMTP 25/587 and IMAPS 993. The mail rules check prolonged readiness failures and missing samples.                                                                                                    | Verify the relay and application path separately. Keep SMTP outside CMS liveness.                                                                                                                                                                                   |
| Queue             | Growth requires the [Stalwart queue depth gauge](https://stalw.art/docs/ref/metrics/) to exceed 20 messages and grow by more than ten over 15 minutes for ten minutes.                                                                               | The inspected exporter lacked `stalwart_queue_messages`. Until it is exposed, only the stall rule can run. It flags more than five authenticated messages queued over 30 minutes with no recorded deliveries. Enqueue counters alone cannot establish queue length. |
| Notifications     | Scrape Alertmanager's aggregate notification failures and detect a missing scrape target.                                                                                                                                                            | A broken Discord integration cannot reliably report its own outage. Use an independent notification channel for the external check.                                                                                                                                 |

## Application hosts

Use the deployment account with access to the intended rootless Directus container. Install only
after the normal release includes `/directus/cli/scripts/mailProbe.ts`. Use a supported Node 24+
runtime on each timer host. The service searches `~/.local/lib/slk`, `/usr/local/lib/slk` and the
standard binary directories. The current staging and data2 noninteractive shells require a Node runtime
to be provisioned. The runner has no npm dependencies.

From the released repository on each application host, install the following files using the normal
host configuration process. The timer units are under [the mail monitoring directory](../podman/logging/monitoring/mail/).

```bash
units=podman/logging/monitoring/mail
install -d -m 0700 ~/.local/lib/slk ~/.config/slk ~/.config/systemd/user
install -m 0600 bin/cli/mail-monitor.ts ~/.local/lib/slk/
install -m 0644 "$units/slk-mail-monitor@.service" "$units/slk-mail-monitor@smtp.timer" ~/.config/systemd/user/
```

Set `~/.config/slk/mail-monitor.env` mode 0600 with the correct project and environment.
For example, the staging host uses these values.

```dotenv
SLK_PODMAN_PROJECT=slk-podman-staging
SLK_MAIL_ENVIRONMENT=staging
```

Use the actual production Compose prefix and `SLK_MAIL_ENVIRONMENT=production` on production.
The runner derives the container name by appending `_directus_1`. Never duplicate SMTP credentials
in this file. The probe loads them with `slk-env` inside the container. It requires SMTP authentication
and validated TLS. Development's sendmail sink is deliberately ineligible.

```bash
systemctl --user daemon-reload
systemctl --user start slk-mail-monitor@smtp.service
systemctl --user enable --now slk-mail-monitor@smtp.timer
```

Check for fixed outcomes only. An unsuccessful invocation exits nonzero after reporting its measurement.
Ensure the deployment account's user manager persists across logouts.

## Monitoring host

On data2 install the same host entrypoint and service template with
[the digest timer](../podman/logging/monitoring/mail/slk-mail-monitor@digest.timer) under the account
running `ai-log-digest.service`. Enable `slk-mail-monitor@digest.timer` after a successful manual check.
No application environment file is required here. Only set `SLK_EXPECT_MISTRAL=false` when the Mistral
report is intentionally disabled. The checker reads the existing journal without opening an outbox,
starting a second digest or triggering a retry.

Merge the [scrape job](../podman/logging/monitoring/mail/scrape.yaml) into the existing
`monitoring/central/scrape-data2.yaml` scrape list. Validate the complete vmagent configuration
and reload it. Confirm `up{job="slk-alert-delivery"} == 1`. Confirm that
`slk_mail_check_timestamp_seconds` advances for SMTP on `slk-staging` and `slk-prod` and for the digest
on `slk-data2`. Merge the [rule group](../podman/logging/monitoring/mail/rules.yaml) into the central
`rules.yaml` groups, validate the full file with vmalert's dry-run mode, reload and inspect rule health.
Preserve existing groups, secrets, receiver settings and routing. Installing the rules ahead of the
timers intentionally reports missing monitors.

## Optional independent delivery check

Create a separate [email check](https://healthchecks.io/docs/email/) for each enabled environment.
Choose a 15-minute period and, initially, a ten-minute grace period. Configure an independent
non-email notification integration there. Use a single private check address per environment so
one healthy sender cannot mask another. Treat the address like a secret. The provider will receive
the configured sender, routing metadata and a constant synthetic subject and body. No application
data, log excerpts or real recipients are needed.

On the sending application host provision that address alone in
`~/.config/slk/mail-monitor-recipient` with mode 0600 through the private configuration process.
The [credential drop-in](../podman/logging/monitoring/mail/slk-mail-monitor@delivery.service.d/recipient.conf)
passes it through systemd credentials and stdin. Only enable the timer when this external delivery
has been approved. A manual start sends a real test message.

```bash
units=podman/logging/monitoring/mail
install -d -m 0700 ~/.config/systemd/user/slk-mail-monitor@delivery.service.d
install -m 0644 "$units/slk-mail-monitor@delivery.service.d/recipient.conf" ~/.config/systemd/user/slk-mail-monitor@delivery.service.d/
install -m 0644 "$units/slk-mail-monitor@delivery.timer" ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user start slk-mail-monitor@delivery.service
```

Confirm receipt in the external system before enabling `slk-mail-monitor@delivery.timer`. Check
that an intentionally missed synthetic interval raises an alert there, and that restoration
clears it. An independent missing-receipt alert covers a stopped scheduler and a simultaneous
data2 outage. Avoid stopping the relay for testing.

## Rollback

Remove only the added rule group and scrape job, validate and reload. Pause the external check
and disable the relevant user timers with `systemctl --user disable --now`. Remove the delivery
credential if retiring the check. Keep existing mail readiness probes, Discord and the watchdog.
