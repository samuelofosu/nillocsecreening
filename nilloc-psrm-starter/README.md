# NILLOC Patient Screening & Records Management System

A browser-based starter application built with HTML, CSS, JavaScript and Supabase.

## Included
- Email/password staff login
- Dashboard metrics and recent screenings
- Patient registration and directory search
- Patient profile with screening history
- BP (three readings), FBS and RBS entry
- Pending/approved report workflow (admin approval in starter)
- PDF download for approved screening reports
- Role-aware navigation (admin, nurse, viewer)
- Responsive desktop/tablet/mobile layout
- Supabase SQL schema and basic RLS policies

## 1. Create Supabase project
Create a project at https://supabase.com/dashboard.

## 2. Create database
Run `sql/setup.sql` in the Supabase SQL Editor.

## 3. Create first staff user
In Supabase Dashboard, open Authentication > Users and add a user.
The trigger creates a `profiles` row with role `viewer`.

Promote the first administrator in SQL Editor:

```sql
update public.profiles
set role = 'admin'
where id = (
  select id from auth.users
  where email = 'YOUR_ADMIN_EMAIL'
);
```

Do not use an email supplied by a patient as an administrator email.

## 4. Configure frontend
In Project Settings > API, copy the Project URL and anon/publishable key.
Put them in `js/config.js`:

```js
window.NILLOC_CONFIG = {
  SUPABASE_URL: "https://YOUR_PROJECT.supabase.co",
  SUPABASE_ANON_KEY: "YOUR_ANON_OR_PUBLISHABLE_KEY"
};
```

Never put a `service_role` or secret key in browser code.

## 5. Run locally
Use VS Code with the Live Server extension, or any local static HTTP server.
Open `index.html` through that server. Do not rely on opening the file directly with `file://`.

## 6. Deploy
Deploy the folder to Netlify or Vercel as a static site. Add the deployed domain to Supabase Authentication > URL Configuration (Site URL and allowed Redirect URLs).

## Important production checklist
This is a development starter, not a certified clinical system. Do not enter real patient data until the clinic has completed a security and privacy review.

Before production:
- Restrict and test every role and RLS policy using separate staff accounts.
- Add a trusted server-side function for inviting staff and changing roles. Never expose Supabase service-role credentials in the browser.
- Enforce admin-only approval in the database, not only in the UI.
- Prevent edits to approved reports except through a controlled correction process.
- Add immutable/append-only audit controls and log report downloads/approvals.
- Add field validation, error monitoring, backup/restore testing and data-retention procedures.
- Confirm clinic consent language, patient identity checks and Ghana Data Protection Act obligations.
- Configure MFA for administrators and staff where possible.
- Ensure PDF delivery is manual and staff verify the recipient before sharing.
- Use HTTPS only.

## Clinical content notes
The original NILLOC booklet asks staff to conduct BP measurement three times and record the third result. The application stores all three readings and a separate final recorded result. The clinical team must approve the measurement protocol, classification and reference ranges.
The source booklet includes two RBS fields; this starter keeps a second optional RBS field until the clinic confirms whether it is intentional.
No diagnostic thresholds are hard-coded. Clinical classifications and reference ranges must be approved by NILLOC's clinical leadership.
