# Gmail authentication

Raashan supports Google sign-in and password signup with a verified Gmail address. The password username is the exact part before @gmail.com. Existing Google users can continue using Google. Society memberships and roles remain attached to the Supabase user ID.

## Production setup

1. Configure a Google web OAuth client with the callback URL shown by Supabase. Enable Google and Email in Supabase Authentication. Keep Confirm email enabled and allow new signups. Keep unrelated providers disabled.
2. Set the Site URL to https://raashan-pi.vercel.app/. Add https://raashan-pi.vercel.app/?auth=google to Redirect URLs. Both sign-in flows use this callback. Add the preview URL with the same query parameter for preview testing.
3. Apply scripts/gmail-signup-hook.sql and configure public.raashan_verified_gmail_signup as the Before User Created hook. It restricts Supabase registrations to Gmail through the Google and email providers. Supabase must confirm the email before a password session is accepted.
4. Connect custom SMTP under Authentication → Emails for public verification email delivery. Keep the default signup email confirmation link, or use a template that preserves it.
5. Test signup with an unused Gmail, reject password sign-in before email confirmation, click the link, and verify password sign-in. Verify Google sign-in and rejection of non-Gmail signup. Provision society membership separately through the existing roster process.

Store Google and SMTP credentials in Supabase. Vercel still needs the server-side Supabase storage secret for the society marketplace and checkout.
