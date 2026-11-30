# Supabase account email templates

The sign-up confirmation and password-reset emails are sent by Supabase Auth
(through Resend, via Supabase's SMTP settings), not by this repo's code. Their
look lives in the Supabase dashboard; these files are the copies to paste
there, kept here so the design has a history.

Where: Supabase dashboard → Authentication → Emails (Templates).

| Template in Supabase | Subject | Body (paste the whole file) |
| --- | --- | --- |
| Confirm signup | Confirm your Elpys account | confirm-signup.html |
| Reset Password | Reset your Elpys password | reset-password.html |

`{{ .ConfirmationURL }}` and `{{ .Email }}` are Supabase's own template
variables and must stay exactly as written. The site uses only these two
templates (no magic links, invites, or email changes).

Style matches the weekly digest and the inbox alerts: grey page, white card,
the Elpys logo (https://www.elpysvolunteering.com/logos/elpys-email-logo.png,
a PNG because email apps don't show SVG), dark button. Tables and inline styles only, so Gmail and Outlook render it.
