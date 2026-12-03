# Gmail sign-in

New and returning users choose **Continue with Google**. Google verifies ownership of the mailbox. Raashan accepts an exact @gmail.com address with a verified, matching Google identity and an OAuth session. Society memberships and roles remain attached to the Supabase user ID.

## Production setup

1. Configure the Google web OAuth client. Use the Supabase Google provider's callback as its authorized redirect URI.
2. Under Supabase Authentication, enable Google and enter the OAuth client credentials there. Enable new signups, disable email/password and other providers, and add the exact Raashan redirect URL to the allowlist. The production callback is https://raashan-pi.vercel.app/?auth=google. Set the site URL to https://raashan-pi.vercel.app/ as well.
3. Run scripts/gmail-signup-hook.sql in the Raashan project's SQL Editor. Enable the Before User Created hook and select public.raashan_verified_gmail_signup. This blocks creation of non-Gmail users in Supabase itself.
4. Verify a new Gmail signup, a returning Gmail sign-in, and rejection of a non-Gmail Google account on a Vercel preview with its callback allowed. Verify existing society accounts can link their Google identity to their original user ID before switching production. Provision or update memberships using the existing roster process.
5. Deploy to production after validation. The Vercel project also needs its existing server-side Supabase storage secret to open society deals and run checkout.

Keep provider secrets in Supabase and the storage secret in Vercel. No credentials are needed in source control.
