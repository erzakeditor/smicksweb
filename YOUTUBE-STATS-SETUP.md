# YouTube stats setup

GitHub Actions samples the two configured public video view counts about once an hour and appends a point when a count changes, with a six-hour heartbeat. The Videos tab reads the saved JSON directly from this public repository, so the curve updates without rebuilding the static Pages site. The Studio figures on the first video remain clearly labeled as a screenshot snapshot.

## Add the API key

1. In Google Cloud Console, create a key for **YouTube Data API v3**. Restrict the key to that API. GitHub-hosted runners do not send the website's HTTP referrer, so this key cannot use an `smicks.me` website-referrer restriction.
2. In this GitHub repository, open **Settings → Secrets and variables → Actions → New repository secret**.
3. Name the secret `YOUTUBE_API_KEY` and paste the key value. The key stays in Actions and is never placed in the website files.
4. Open **Actions → Update YouTube view history → Run workflow** once. The hourly schedule then keeps it updated. If the run cannot push the JSON file, check **Settings → Actions → General → Workflow permissions** and allow read/write access for `GITHUB_TOKEN`.

The workflow only reads public video statistics and writes `data/youtube-history.json`. If a video is private, unavailable, or its ID is wrong, the run stops without replacing the saved history.
