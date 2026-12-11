## Worktree / build rules
- Never run `npm ci` / `npm install` inside a worktree (the network is slow). If node_modules is missing, skip the local build.
- Always run `npx tsc --noEmit` only when node_modules is available; otherwise rely on the Vercel preview build as the build check.
- After code changes: commit + push, and tell the user to test on the Vercel preview.
- Never wait more than 3 minutes on any command; stop and report instead.
