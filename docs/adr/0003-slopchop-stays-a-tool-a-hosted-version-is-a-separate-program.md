---
status: proposed
---

# SlopChop stays a tool with no service; a hosted version is a separate program that uses it

SlopChop is MIT-licensed, has no dependencies, and is connected to no service: no account, no server, nothing sent anywhere unless a command says so (`triage` and `suggest` on your own key, the PR comment to the GitHub that holds the code). A hosted version is wanted too, one that runs on pull requests through a GitHub App without anyone running it locally, and that may one day be paid for. The two are kept apart so the second can never change what the first is.

## Decision

- **The dependency runs one way.** A hosted version lives in its own repository, installs SlopChop from npm at a pinned version, and adds what hosting needs: the GitHub App, webhooks, sign-in, storage, billing, secrets. SlopChop never imports, links to, detects, or mentions it in its own output.
- **Copy logic lives only here.** Extraction, the ledger, the gate, writeback and its refusals, the report, the disclosure, the comment plan. A host that needs SlopChop to behave differently changes it here, in public, and takes the new version.
- **Nothing is held back from the CLI.** Whatever a hosted version can decide or write, the CLI can too. What a host offers is running it: on every pull request, with nothing to install, saving as commits.
- **No phone-home, ever.** The CLI's only network calls stay the documented ones.
- **The license stays MIT.** Anyone may host SlopChop, including in competition. AGPL was considered and left alone: it would protect a hosted business by changing what the project is.

## How a host runs it

Every read and write of a project's files goes through a file store on the Project (`src/files.js`). The CLI uses the disk. A host builds a memory store from the repository's tree, loads the files in scope, runs the same functions, and commits what `changes()` returns as one commit. The store is synchronous: fetching happens before a run, never during one.

`slopchop/core` (`src/core.js`) is the supported surface. The modules that need a working tree or a runner (`cli.js`, `ci.js`, the review server's own assets) stay out of it. A test fails if a core module reaches for `node:fs` or `node:child_process` itself.

## Consequences

- The README's "there is no server and no account" stays true of SlopChop. A hosted version describes itself.
- Drafts (`draft`, `pull`) and `init` remain local. They work against any store, but a host has no reason to offer them first.
- `core` is now an API. Changing an export is a breaking change for anyone hosting SlopChop, including its own author.
