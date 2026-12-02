# Hackathon Problem Statement Selection Website

This project is a Node.js + Express + EJS application backed by PostgreSQL.

## Features

- Public participant portal with search, domain filters, and live per-problem capacity tracking
- Team registration flow with server-side validation
- Optional per-problem team limits, enforced on the server; leaving a limit blank allows unlimited selections
- Admin login page with password hashing and session-based authentication
- Admin dashboard to upload, edit, hide, and delete problem statements
- PostgreSQL-backed storage for admins, participants, problems, selections, and sessions
- Admin-managed participant passes at `/admin/passes`, with separate pass overrides and published snapshots
- Participant-owned pass viewing and PDF downloads at `/participant/pass`
- Automatic participant passes after problem selection, opaque QR identity, revocation, and authenticated check-in

## Participant passes

Every participant who saves a problem statement receives a published pass automatically. They can view and download it at `/participant/pass`; no shortlist or payment approval is part of this platform. The registration fee may be displayed as event information, but this app does not collect or process payments. Administrators can customize the pass design and manage published passes at `/admin/passes`.

The pass editor keeps draft content private. Publishing updates the participant view and downloadable PDF; ordinary edits preserve the pass ID and QR token. Uploaded pass logos are kept outside the public static directory until included in a published pass.

Set `EVENT_TIME_ZONE` for event-time display. In your hosting provider's environment settings, set `PUBLIC_BASE_URL` to the deployed HTTPS origin (for example, `https://your-domain.com`) so generated QR codes point to the live check-in page. Leave it blank for local development, where the request host is used. QR images and PDFs are generated with the configured origin when viewed or downloaded; download fresh PDFs after deploying if earlier copies encoded a localhost URL. Pass dates default to the configured event date; the event time may remain unannounced.

To enable email delivery, configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, optional `SMTP_USER` and `SMTP_PASSWORD`, and `MAIL_FROM`. Email delivery is unavailable until those settings are supplied.

## Admin credentials

The `ADMIN_USERNAME` and `ADMIN_PASSWORD` environment variables create the first admin account only, when the `admins` table is empty. After that, sign in and use **Admin Account** in the admin navigation to change the username and password. The form requires the current password and stores the new password as a bcrypt hash.

## Starting a new hackathon

From the admin dashboard, use **Start next hackathon** to save a private archive and clear the live participant accounts, problem selections, passes, and problem statements. Type `START NEW HACKATHON` exactly to confirm. The archive remains downloadable from the dashboard; admin accounts, website settings, uploaded images, and pass design are retained for the next event. The reset is destructive to the live cycle, so download and retain the archive before proceeding.

Run the focused checks with `npm test`.

