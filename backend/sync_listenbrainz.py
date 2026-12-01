name: Sync ListenBrainz Scrobbles to Neon

on:
  schedule:
    - cron: "0 */6 * * *"
  workflow_dispatch:

jobs:
  sync:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Python
        uses: actions/setup-python@v5
        with:
          python-version: "3.11"
          cache: "pip"
          cache-dependency-path: backend/requirements.txt

      - name: Install dependencies
        run: pip install -r backend/requirements.txt

      - name: Run ListenBrainz incremental sync
        env:
          DATABASE_URL: ${{ secrets.DATABASE_URL }}
          LISTENBRAINZ_USER: ${{ secrets.LISTENBRAINZ_USER }}
          LISTENBRAINZ_TOKEN: ${{ secrets.LISTENBRAINZ_TOKEN }}
        run: python backend/sync_listenbrainz.py
