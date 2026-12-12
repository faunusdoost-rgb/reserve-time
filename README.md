# Lucas & Mason Reservations

This standalone Cloudflare Pages project books Lucas Daoust, Mason Mercaldi, or both together. It offers one-hour appointments from 9 a.m. to 5 p.m. Eastern Time, seven days a week, up to 30 days ahead. The server requires five hours of notice. A joint booking reserves both calendars together, and the database prevents double-booking.

## Deploy from a Git repository

1. Put `README.md`, `schema.sql`, and the entire `site` folder at the root of a new repository. Keep the files inside `site` together.
2. In Cloudflare Pages, import the repository and select the branch to deploy. Use the following build settings. [Cloudflare Git integration guide](https://developers.cloudflare.com/pages/get-started/git-integration/)

| Build setting | Value |
| --- | --- |
| Framework preset | None |
| Build command | `exit 0` |
| Build output directory | `site` |
| Root directory | Leave blank |

## Connect the database

1. Open the new Pages project in Cloudflare.
2. Create a Cloudflare D1 database. Run the statement in `schema.sql` in its console. Add the database to the Pages project's production bindings as `BOOKINGS_DB`.
3. If you already created the database using the original schema, run `add-booking-details.sql` once before deploying this version.
4. Redeploy after setting the binding. View reservations in the D1 console with `SELECT host, start, booking_details FROM reservations ORDER BY start;`. Start times are stored in UTC. Keep access to the database private because the details include visitor contact information.

## Change booking hours

On GitHub, open `site/_worker.js` and edit the `START_HOURS` lists near the top. Each number is a one-hour appointment start in 24-hour Eastern Time. For example, `[14, 15, 16]` offers 2 p.m., 3 p.m., and 4 p.m. each day. Joint bookings only offer hours on both lists. Commit to `main` and deploy the new commit. Existing reservations stay in the database.

## Optional email notifications

Bookings work with the database alone. To enable email, add these values in the project's production Variables and Secrets, then redeploy. Store the Resend key and recipient addresses as secrets.

| Setting | Value |
| --- | --- |
| `RESEND_API_KEY` | Resend API key with sending permission |
| `BOOKING_FROM_EMAIL` | Sender on your Resend-verified domain |
| `LUCAS_EMAIL` | Lucas's email address from the booking brief |
| `MASON_EMAIL` | Mason's email address from the booking brief |

Verify email with a test appointment and check each inbox. A Resend acceptance confirms submission to Resend. Inbox delivery can be checked in the recipient inbox or Resend delivery logs.

Each selected host receives a separate message with the Eastern date and time, duration, booker's name and reply address, and any appointment notes. If email submission fails after the reservation is recorded, the booking page keeps the slot reserved and lets the booker retry the notification with the same details.
