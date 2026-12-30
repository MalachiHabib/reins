# reins

A local diff viewer where a person and a coding agent review changes together, with one hub over
every review. Goal: work on several changes at once, understand the code, and stay in control.

## Rules

- **A toolbox, not a workflow.** No project, person, agent CLI or OS baked in. How someone works
  (base branch, branch names, tickets, diagrams, verdicts, pushing) lives in their repo's agent
  instructions, written with the `reins` skill. Never in reins' code or skills.
- **One server, many reviews.** `REINS_HUB_PORT` (default 4960). Each review sits at `/r/<id>`, and
  everything stays local.
- **Agents talk to reins only through the CLI** (`comment`, `commit propose`, `noise hide`, `hub
--ensure`). Shared protocol strings live in `src/utils/reviewProtocol.ts`.
- **Files own the state.** Each worktree keeps its reviews in its own git folder, under `reins/`:
  `open/<id>.json` for a review that is open, `reviews/` for its comments and rounds. The CLI and the
  server both work on them through `Review`, and neither keeps a copy. Every change goes through
  `Review.update`, which takes the worktree's lock, reads, changes and saves.
- **Reviews are throwaway.** reins is an ad hoc tool, and git is the history. When a saved format
  changes, assume there are no existing reviews: no migrations, no fallbacks for old fields, and no
  keeping a poor name because it is on disk.
- **Simple and fast.** An action is one call. The page polls `/api/state` and loads again only what it
  says changed; `reins comment wait` checks the files. No other polling, no live connection.

## Code

- `src/review` is the core: a review has rounds and comments (`model.ts`), and everything that can
  happen to one is a method on `Review` (`review.ts`). Plain TypeScript: no Express, Commander or
  React. New behaviour goes here first.
- The rest are thin adapters. `src/cli` turns commands into calls on the core, and uses HTTP only to
  start, check and stop the server. `src/server` serves the page, which can't read files itself: it
  turns the page's HTTP calls into calls on the core (`hub.ts` lists the reviews, `routes/` the API),
  and watches the code. A route that the page doesn't use doesn't belong there. `src/client` is the React page, with a folder per
  thing it shows (`comments/`, `rounds/`, `diff/`). Its server calls are in `api/`: `api.ts`
  makes them with axios, a service per endpoint names them, and hooks run them with `useQuery` and
  `useMutation`. Retries and errors are set once, in `queryClient.ts`. `src/git` reads the repository.
- `src/utils` and `src/types` are shared. Tests sit next to the code as `*.test.ts(x)`; test a rule
  on the core, not through HTTP.
- `bun install`, then `bun dev`, `bun run test`, `bun run build`. reins runs on Bun, and `bun test` is
  not the test runner: Vitest is. Versions are pinned in `mise.toml`.
- `bun run check`, `format`, `knip`, `test` and `build` must pass. GitHub
  runs them on every pull request (`.github/workflows/pr.yml`); nothing runs them on commit.
- **No code comments** unless one is absolutely essential: a directive or type a tool reads, or a
  trap the code can't show and a reader would get wrong. Say it with names and small functions.
- Strict TypeScript, no `any`, `import type` for types. Components in PascalCase.
- Object types are a `type` by default. Use an `interface` where it earns it, such as one that others
  extend or a class implements.
- No relative imports: `@/` is `src`, `@dev/` is `dev`, and `@package.json` is the package file. The
  aliases are `paths` in `tsconfig.json` and `tsconfig.cli.json`; keep the two the same.
- Conventional commit prefixes (`feat:`, `fix:`, `docs:`, `refactor:`).
