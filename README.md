# Sidequest

Sidequest is a trip-planning website with a React interface, a Python JSON API, and a persistent SQLite database. Visitors can start a guest session and try trip planning without registering. Guests can create and join trips, and upgrade to a registered account later without losing their trip data. Registered users can update their name, email, and password in account settings; changes require the current password. Email or password changes revoke other active sessions.

Trip organizers can edit trip details and itinerary stops, choose a cover photo, or permanently delete a trip and its associated data. New trips receive a random cover from the built-in photo gallery; photos are loaded from Unsplash. Organizers can also upload JPG, PNG, or WebP photos (up to 4 MB) for trips and stops. Travel-time suggestions use Photon geocoding and OSRM driving routes with OpenStreetMap data; organizers can override the suggested time, and saved routes link to map directions.

## Run locally in VS Code

Requirements: Node.js 20.19+ and Python 3.9+.

1. Open this project folder in VS Code.
2. Run `npm install` once if dependencies are not installed.
3. Run `npm start`, or choose **Sidequest: Start website** under Terminal → Run Task.
4. Open the Vite address printed in the terminal.

The start command runs the website and API together. Data is stored in `data/sidequest.sqlite3` and survives restarts. Create your own account to get started. Local signup signs you in immediately and does not require email delivery. Production signup requires confirmation through the configured SMTP provider.

Trip plans can include additional days from the Plan view. In Expenses, the day filter updates planned place estimates, equal per-person estimates, recorded payments, and settlement balances. Enter each place cost as a group total; recorded expenses are tracked separately as actual payments.

## Deploy your own instance

The included `Dockerfile` builds the React site and runs the Python API from one origin. This SQLite setup is for one application instance, not a serverless or multi-instance deployment.

### Render setup

1. Push this folder to a GitHub repository and create a **Web Service** on Render from that repository. Choose the **Docker** runtime.
2. In **Advanced**, attach a persistent disk mounted at `/var/data`. The Docker image stores SQLite at `/var/data/sidequest.sqlite3`.
3. Choose a paid web service plan because Render's free web services do not support persistent disks. For production email over SMTP, use a paid plan; Render blocks SMTP ports 25, 465, and 587 on free web services.
4. After Render assigns the service URL, add these environment variables in the service's **Environment** settings. Set both URL values to the exact HTTPS URL Render assigned:

```text
PUBLIC_URL=https://your-service.onrender.com
SIDEQUEST_ALLOWED_ORIGINS=https://your-service.onrender.com
SMTP_HOST=mail.smtp2go.com
SMTP_PORT=2525
SMTP_USER=your-smtp2go-user
SMTP_PASSWORD=your-smtp2go-password
SMTP_FROM=Sidequest <verified-sender@your-domain.example>
SMTP_STARTTLS=1
```

Create an SMTP user and verify the sender address/domain with your transactional email provider before entering its credentials. SMTP2GO supports STARTTLS on port 2525. Keep the password in Render's Environment settings; never commit it to this repository. The app already sets production mode, host, port, and database path in the Docker image. Render supplies the HTTP `PORT` value when starting the service.

5. Deploy. When the service is live, open the assigned URL and try the app as a guest, or create an account. Guests can register later to keep access to their trips. Production signup sends an email confirmation link, so verify the email configuration before inviting other people.

For local Docker use, build with `docker build -t sidequest .` and run with a persistent local folder mounted at `/var/data` plus the production environment variables above. The app must be behind HTTPS in production so its secure session cookie works.

Production mode never creates sample accounts or trips. Do not deploy a local development database if it contains personal test data.

Email verification and password recovery use SMTP. Confirmation links expire after one hour; password-reset links expire after 30 minutes. Invite codes grant access to their trip. Passwords are PBKDF2-hashed, session tokens are hashed in the database, and every private trip request checks membership on the server.

## Back up the database

Run `python3 scripts/backup.py` to make a consistent backup while the app is running. You can pass a destination path as its first argument. Configure your host to copy backups off the application disk on a schedule.

## Integration points

- The monthly pass and ad-unlock cards are still presentation-only; no payments or ad network are connected.
- Use a transactional email provider and persistent storage before inviting real users.
- SQLite fits a small, single-instance launch. Move to PostgreSQL before running multiple instances or expecting substantial concurrent traffic.

## Build

```sh
npm run build
```
