# Manchester United XI Guessing Game

A small web game for guessing Manchester United starting XIs from 1998-99 to 2009-10.

## Run locally

```bash
npm start
```

Then open `http://127.0.0.1:3000`.

## What it does

- Lets a player enter their name and choose a Manchester United season.
- Shows a football pitch with a 1-4-4-2 layout and one input for each position.
- Gives immediate right or wrong feedback with a `Check` button for each position.
- Awards `10` points for each correct answer.
- Lets players spend `5` points to reveal one letter hint.
- Shows underscore hints matching the exact player-name length.
- Limits the shared scoreboard to 6 unique player names.

## Deploy online with Render

This project now includes [`render.yaml`](/Users/edizyildirimer/Documents/CODEX/render.yaml), so Render can deploy it on the free plan.

### What you need

- A GitHub account
- A Render account
- This project pushed to a GitHub repository

### Step by step

1. Create a new GitHub repository.
2. Upload the project files from [/Users/edizyildirimer/Documents/CODEX](/Users/edizyildirimer/Documents/CODEX) to that repository.
3. Log in to [Render](https://render.com).
4. Click `New +`.
5. Choose `Blueprint`.
6. Connect your GitHub account if Render asks.
7. Select your repository.
8. Render will detect [`render.yaml`](/Users/edizyildirimer/Documents/CODEX/render.yaml).
9. Confirm the deployment.
10. Wait for Render to build and start the app.
11. Open the generated public URL and share that link with your friends.

### Why Render works well here

- Everyone uses the same live server.
- No database is needed yet.

### Free plan limitation

On Render free tier, the app can be deployed and shared, but file-based scores are not guaranteed to survive service restarts or redeploys.

## Make scores permanent for free

The server supports a Postgres database through the `DATABASE_URL` environment variable. For a free permanent-ish online setup, connect the Render app to a free Postgres provider such as Supabase.

### Supabase setup

1. Create a project in Supabase.
2. In the Supabase dashboard, click `Connect`.
3. Copy a Postgres connection string.
4. In Render, open your web service.
5. Go to `Environment`.
6. Add an environment variable named `DATABASE_URL`.
7. Paste the connection string as the value.
8. Save changes and redeploy.

The app will automatically create its scoreboard table on first boot.

## Other deployment options

- [`Dockerfile`](/Users/edizyildirimer/Documents/CODEX/Dockerfile) is included if you want to deploy on a Docker-friendly host later.
- The app reads `PORT`, `HOST`, `DATA_DIR`, `SCORES_FILE`, and `DATABASE_URL` from environment variables.

## Current limitation

The shared scoreboard works for everyone using the same deployed server. If each friend opens a separate local copy, scores will not sync between devices. On Render free tier without `DATABASE_URL`, the shared scoreboard may reset after restarts.
