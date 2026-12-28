# Instructions for agents

This repository is a Ponder Source fork of an open source app. All our app
forks use the same `AGENTS.md`, `CLAUDE.md` and `CONTRIBUTING.md`. The upstream
project may have different ones, and those do not apply here. When you merge
from upstream, keep our versions of these three files.

What is specific to this app is in [APP_NOTES.md](APP_NOTES.md): its upstream,
its commands and how its code is organized. Read it before you start.

## Working in this fork

- You may commit, push branches and open pull requests in this fork without
  asking first.
- Never open a pull request on the upstream repository. GitHub often suggests
  upstream as the base of a fork's pull request, so always name the
  `pondersource` repository as the base yourself.
- Start each branch from the latest default branch of this fork.
- Run the checks listed in [APP_NOTES.md](APP_NOTES.md) before you open a pull
  request, and say in the pull request which ones you ran.

## Published files

- Merging to the default branch can publish the live site.
- The Atomic app catalog points to a versioned file, such as
  `atomic/<app>-0.1.0.js`, by its address and its checksum. Never change or
  remove a version that has been published. Give a change a new version number
  and a new file.

## Licenses and credits

Keep the license files, `REDISTRIBUTION.md` where there is one, and the credits
to the upstream authors.
