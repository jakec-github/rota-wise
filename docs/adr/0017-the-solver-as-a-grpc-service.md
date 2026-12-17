# The solver as a gRPC service

Status: proposed, 2026-12-17. Amends [ADR 0002](0002-deployment-architecture.md):
each environment now runs a solver container beside its app.

## In plain words

The Go server drafts a rota by spawning `python -m pyallocator` for every solve,
writing the problem to its stdin as hand-written JSON and reading the rota back
from its stdout. From now on the solver is a **long-running gRPC service in its
own container**, one per environment, and the contract between Go and Python is
a **protobuf schema**. The Go image no longer carries Python.

Behaviour does not change. The same Rule Kinds bind the allocator, the same
fixed preferences weigh it, and the same problem gives the same rota.

## Why

- **No process start per solve.** Every solve today pays for starting Python and
  importing OR-Tools before it can search, on a problem that solves in about a
  second.
- **Lower peak memory when solves overlap.** Two spawned solves load two
  interpreters and two copies of OR-Tools; one service loads them once and pays
  only for each solve's working data.
- **A typed contract.** The proto replaces hand-written serialisation on both
  sides and the golden test that pins the JSON field names between them.
- **Ready to scale.** Solves run concurrently on threads, and replicas can sit
  behind the same contract. On today's one-vCPU droplet concurrency buys little.
  The hardware is a setting that can change later; code that cannot scale is
  not.

## Decisions and their reasons

### Shape

- **gRPC, not HTTP and JSON.** One unary `Solve` RPC. The schema is the contract,
  the code on both sides is generated from it, and the standard health service
  comes with it. No web framework: `grpcio` is the server.

- **Threads, not asyncio, not processes.** The server is a `grpc.server` on a
  thread pool. CP-SAT releases the GIL while it searches, so solves on different
  threads use different cores; only building the model takes turns. Under
  `grpc.aio` every solve would have to go to a thread pool anyway, because a
  solve computes rather than waits. Processes would load OR-Tools once per
  worker, which is the cost this change removes. `max_workers` is the number of
  concurrent solves and is set on purpose for each deployment, never left to a
  default; requests beyond it queue.

- **One search worker per solve, a fixed seed.** As today
  (`num_search_workers = 1`, `random_seed = 0`). Solves are deterministic, and
  concurrent requests, not CP-SAT's portfolio, are how more than one core gets
  used.

- **Unary, not streaming.** CP-SAT can report each better rota as it finds one,
  but solves take about a second; nothing would watch the stream.

- **The CLI stays.** `python -m pyallocator` still reads a request on stdin, now
  as protobuf JSON, for debugging a saved request and for tests. The CLI and the
  server are thin wrappers around one core solve function.

### Schema

- **A `oneof` per custom constraint.** Each Rule Kind is a message with exactly
  the parameters it takes, so a kind can gain a field, such as a Role, without
  touching the others. There is no generic kind-plus-parameters fallback: it
  would exist only to carry rules Python cannot apply.

- **A stored rule of a kind the proto lacks is skipped by Go, with a warning.**
  ADR 0006's rule stands: a stored rule this build does not know is ignored, not
  an error, and is preserved in storage. Go now does the ignoring, because a
  `oneof` cannot carry the rule to Python. Python's own skip goes: with every
  kind in the proto, a kind without a builder is a failing test, not a runtime
  case.

- **Both sides keep their own types.** Python's core keeps the frozen
  dataclasses in `domain.py`, mapped from proto once at the server's edge; Go
  keeps `CpsatInput` and `CpsatOutput`, mapped in one place in its client. The
  dataclasses carry the domain's documentation, are immutable and hashable, and
  are easy to build by hand in unit tests. No core code imports generated code.

- **"Custom" is always qualified.** A free-text pin is a **custom entry**, in
  proto fields and in code; bare `custom` goes. See the layout below.

### Layout

- **Static and custom, for constraints and preferences alike.** A **static
  constraint** always applies (no duplicates, availability, seat capacity, closed
  shifts, pins, grouping). A **custom constraint** is the solver's
  implementation of a Rule Kind: an Organiser adds an Allocation Rule of that
  kind, and the solver applies its custom constraint. Organisers keep seeing
  "Rule Kind"; "custom constraint" is the word on the code's side.

- **Preferences get the layout now and stay fixed.** `even_fill`, `fairness` and
  `maximize_allocations` are static preferences; `spread_genders` is a custom
  preference that is applied to every solve until a later change lets an
  Organiser switch it. The proto does not describe preferences yet.

### Solving and failure

- **One time budget per request.** The search gets what is left of the gRPC
  deadline, less a margin for building the model and writing the response. With
  pinned group mates the solve has two phases; the second gets whatever the
  first leaves. This replaces 30 seconds per phase, under which two phases could
  use the whole of Go's 60-second ceiling. The CLI has no deadline, so it takes
  `--time-limit`, by default 30 seconds.

- **A rota found in time is a success, optimal or not.** The response carries
  `OPTIMAL` or `FEASIBLE`. A heavily configured group can make the search outrun
  its budget, and a rota that may not be the best is worth more to an Organiser
  than an error. Go logs a `FEASIBLE` at error level, with the organisation and
  rota, because in production it means the box or the problem is not behaving
  as expected; the solver logs the solve's size beside it.

- **Status codes say what went wrong.** An infeasible problem is
  `FAILED_PRECONDITION`, a malformed one `INVALID_ARGUMENT`, no rota at all by
  the deadline `DEADLINE_EXCEEDED`.

- **Go retries what might go differently, inside the ceiling.** `UNAVAILABLE`
  and `DEADLINE_EXCEEDED` are retried with exponential backoff and jitter. Each
  attempt's deadline is what is left of the request's `solveCeiling`, so an
  Organiser never waits longer than the ceiling however many attempts there are.
  Infeasible and malformed problems are never retried: they would give the same
  answer. Nor is `FEASIBLE`, which is a success. There is no fallback to
  spawning Python: the Go image has none.

### Deployment

- **One solver per environment.** `app` talks to `solver`, `app-preprod` to
  `solver-preprod`. Preprod works exactly as prod does, and
  `scripts/preprod.sh down` stops its solver with its app.

- **An app and its solver are one release.** Both images are built from the same
  commit and carry the same tag; `rollout.sh` recreates them together, and a
  promote moves both.

- **Version skew is not handled.** Go never talks to a solver built from another
  commit: each environment has its own solver, and the two are deployed and
  recreated together, with downtime. So nothing checks schema compatibility
  between them at runtime, and no message is designed for an older or newer peer.
  Running two versions side by side, such as a rolling deploy or a solver shared
  between environments, would need that work first.

- **`/health` includes the solver.** Go's `/health` makes a standard gRPC health
  check with a deadline of about a second, so a deploy whose solver is broken
  fails rollout and shows its logs. Nothing but rollout acts on `/health`, so a
  solver outage in production is reported, not acted on. Compose starts each app
  only once its solver reports healthy.

- **Each solver has a `mem_limit`.** Set from the peak the acceptance tests
  measure. A runaway solve then kills its own solver, which restarts, rather than
  pushing the host into killing Caddy or `dockerd`.

### Tests

- **Unit tests per constraint and per preference** call the core, not the
  service, so a failure names one rule.
- **Service acceptance tests, in Python, drive the solver image** through its
  gRPC API, run concurrently so that solves overlap. Every one asserts `OPTIMAL`
  and the expected score. Where the optimum is unique it asserts the rota; where
  it is not, it asserts properties: every rule holds, nobody is on a shift twice,
  pins are respected. Because each demands `OPTIMAL`, the concurrent run also
  checks the time budget has headroom when solves compete. One test releases
  identical solves together behind a barrier and expects identical answers; one
  forces `FEASIBLE` with a short deadline.
- **Generated code is committed and checked:** CI regenerates it and fails on a
  difference. A test fails if any `oneof` case lacks a builder in Go or Python.
- **The CLI gets one smoke test.**
- **Go's retry policy is tested against an in-memory fake server.**

## Considered and rejected

- **FastAPI, or another HTTP and JSON framework.** It would keep a hand-written
  contract on both sides, which is what this change removes.
- **`grpc.aio`.** It adds an event loop and still needs a thread pool for the
  solves.
- **A pool of processes.** One copy of OR-Tools per worker.
- **Falling back to spawning Python when the service is down.** It would keep
  Python in the Go image, and a second path to keep working.
- **One solver shared by prod and preprod.** Less memory, but a push to main
  would put prod's Go on a newer schema than its solver.
- **Proto messages in the core instead of `domain.py`.** Not hashable, not frozen,
  harder to build in tests, and the domain's documentation would have nowhere to
  live.
- **Exposing `num_search_workers` or the time limit on the request.** A caller
  could ask a one-vCPU box for eight workers; the deadline already carries the
  time.

## Consequences

- **The solver is resident.** Its interpreter and OR-Tools sit in memory between
  solves, twice over with preprod. The droplet has 458 MiB; if the two solvers do
  not fit, it moves to 1 GB. A resize powers the droplet off for a few minutes,
  and a CPU and RAM resize without the disk can be undone.
- **Two images to build, smoke-test, push and promote** instead of one.
- **Running the server locally needs a solver running too.** The dev scripts and
  worktree setup start one, each worktree on its own port.
- **Go tests that check real rotas** need the solver running beside them, as
  they need the Python venv today.
- **Custom preferences, preference weights an Organiser can tune, and
  Role-scoped rules** are separate changes. Each will touch the proto, which the
  layout here leaves room for.
