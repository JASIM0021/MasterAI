# Master AI website

Static, dependency-free website intended to deploy from this `web` directory on Netlify.

## Deploy

1. Deploy the contents of this directory to a new Netlify site (or connect the repository and set the publish directory to `web`).
2. In Netlify, enable form detection and redeploy so the `account-deletion` form is collected in the Netlify dashboard.
3. Open the deployed URLs and verify the deletion form submits successfully.
4. In Google Play Console, set the deployed `privacy.html` URL as the app’s privacy policy, `account-deletion.html` as the account deletion URL, and the site root as the developer website. Set `maasterrai@gmail.com` as the support contact.
5. Set the developer website to the same domain used by this site. Confirm `https://YOUR_DOMAIN/app-ads.txt` is publicly reachable and add the authorized seller entries supplied by every ad network you serve. The Google AdMob seller entry is included; add Unity’s seller entry from its dashboard before enabling Unity demand.

## Important before publishing

- Requests from the website form arrive in Netlify Forms. The app backend currently has no account-deletion endpoint or in-app account-deletion control, so requests must be verified and processed manually until those are implemented.
- Google Play requires an in-app account deletion path when users can create accounts, as well as the external deletion resource. Add and verify the in-app path before submitting an app that supports account creation.
- Review the privacy and terms text against your actual provider settings, data retention, target age, and legal entity/contact details. Update the effective date when you publish changes.
- The Google Play link uses the app package `com.education.mcqmaster`; it will open once the listing is public.
