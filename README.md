# Office Service Portal

Internal company web application for:
- Viewing PSF documents
- Toner requests for printers
- Meeting link requests
- Conference hall booking with overlap protection
- Admin dashboard for toner and meeting-link request management

## Tech Stack
- Node.js + Express
- SQLite database
- EJS templates
- Session-based authentication

## Quick Start (Windows)

1. Install Node.js 18+.
2. Open terminal in this project folder.
3. Install dependencies:

```bash
npm install
```

4. Create environment file:

```bash
copy .env.example .env
```

5. Seed default admin account and sample PSF data:

```bash
npm run seed
```

6. Start the application:

```bash
npm start
```

7. Open:

```text
http://localhost:3000
```

## Default Admin
- Email: `admin@company.local`
- Password: `Admin@123`

Change these values in `.env` before production use.

## Role Access
- Employee:
  - Register/login
  - View PSF
  - Submit and track toner requests
  - Submit and track meeting-link requests
  - Book and view conference hall bookings
- Admin:
  - View toner requests
  - View meeting-link requests
  - Update status and comment on requests

## Important Notes
- Conference hall booking blocks overlapping time on the same date.
- SQLite database file is stored in `data/office_portal.db`.
- Sessions are stored in `data/sessions.db`.

## Next Improvements
- Add admin management for PSF upload/edit.
- Add email notifications for status updates.
- Add CSV import for employee accounts.