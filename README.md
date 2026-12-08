# Comet Network Quiz

A multiplayer quiz project built with React, Mantine, and Bun/Elysia.

## Run locally

Install [Bun](https://bun.com/docs/installation) **1.4.4 or later**, then run:

```sh
bun install
bun run dev
```

Open <http://localhost:5173>. The dev command starts Vite and the API server;
Vite proxies `/api` HTTP and WebSocket traffic to port 3000.

## Quiz authoring and hosting

`/quizzes` lets you create quizzes and choose whether to save them locally in
the browser (or import a quiz JSON file) or save them as server-side YAML files
in `quizzes/`. `/host` can host both server-side quizzes and browser-saved
quizzes, set a 10, 15, 20, or 30 second question limit, and optionally shuffle
questions. Hosts can remove players while the lobby is waiting. `/play` connects
players over WebSockets. Correct answers build a streak; each consecutive
correct answer after the first adds a 100 point bonus.

Browser-saved quizzes can be edited in place or exported as JSON from the
`/quizzes` page.

Set `QUIZ_ADMIN_KEY` on the server and enter that key when saving a quiz to the
server. Server quiz creation and update requests are denied until a key is
configured. Never put the key in client code or commit it to the repository.

The quiz API provides public `GET /api/quizzes` and `GET /api/quizzes/:id/info`
(metadata only: ID, title, and question count) as well as authenticated
`GET /api/quizzes/:id`, `POST /api/quizzes`, `PUT /api/quizzes/:id`, and
`DELETE /api/quizzes/:id` (requiring the `x-quiz-admin-key` header). Quiz files
need persistent storage if they must survive a deployment or server restart on
an ephemeral host.

## Deploy on Render

`render.yaml` defines a Blueprint web service (`comet-network-quiz`) using
Render's native Node/Bun environment (`.bun-version` pins Bun 1.4.4):

1. In the Render dashboard, choose **New -> Blueprint** and connect this
   repository.
2. When prompted for environment variables, set `QUIZ_ADMIN_KEY` to a secret
   passphrase if you want to create, edit, or delete server quizzes from
   `/quizzes`.
3. Wait for the build (`bun install --frozen-lockfile && bun run build`) and
   health check (`/api/health`) to go green.
4. Open `/host` on the deployed `https://` URL (WebSockets upgrade to `wss://`
   automatically) and share the join link or code with players on `/play`.

On Render's free plan, the container filesystem is ephemeral, so quizzes saved
via `/quizzes` reset on redeploy or restart; commit starter quizzes under
`quizzes/` to keep them across deploys.
