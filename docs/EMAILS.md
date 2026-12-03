# Auth emails

Myoquant's sign-up, sign-in link, password reset, email change, invite and re-auth emails are
branded HTML in [`supabase/templates/`](../supabase/templates). Supabase Auth sends them; the
subjects live in [`supabase/config.toml`](../supabase/config.toml).

## Preview locally

`npx supabase start` loads the templates. Every email the local stack sends lands in the local
inbox at <http://localhost:54324>, so you can trigger a sign-up or a password reset in the app and
read the result there.

## Delivery on the hosted project

Supabase's built-in sender is for testing: it only delivers to the project's team members and
allows a couple of emails an hour. For real users (password resets, sign-in links) the project
needs its own SMTP sender:

1. Add your domain in [Resend](https://resend.com/domains) and create the DNS records it lists
   (on Cloudflare: the domain's **DNS > Records**).
2. In Supabase: **Authentication > Emails > SMTP Settings**, turn on custom SMTP:
   host `smtp.resend.com`, port `465`, username `resend`, password a Resend API key,
   sender e.g. `Myoquant <hello@yourdomain.com>`.
3. Install the templates (dry run first):

   ```bash
   SUPABASE_ACCESS_TOKEN=sbp_... bash scripts/apply-email-templates.sh PROJECT_REF
   SUPABASE_ACCESS_TOKEN=sbp_... bash scripts/apply-email-templates.sh PROJECT_REF --apply
   ```

Never run `supabase config push` to do this: the `[auth]` section in `config.toml` is for local
development and points at localhost.
