# Fitfinity versions

Repository inputs unchanged; status reviewed **3 November 2026 Singapore**. PR120 merged as `1ba1573`, incorporating reviewed npm/Actions updates from PR119/118 and dependency-maintenance guards. Final-head [run41570031231](https://github.com/LimYouSheng/FitfinityReact/actions/runs/41570031231) and fresh-main [run41571995126](https://github.com/LimYouSheng/FitfinityReact/actions/runs/41571995126) passed; PR118/119 closed unmerged as superseded. No deployed patch acceptance is implied. This is a searchable inventory for manual vulnerability triage, not a clean scan certificate or a list of what is currently deployed. Manifests, lockfiles and workflow pins remain authoritative. Run `npm run versions:refresh` after reviewing input changes, inspect the resulting diff, then run `npm run verify:dependencies`. CI rejects stale generated tables/fingerprints; explanatory prose and deployment claims still require human review.

[Runtime and images](#runtime-and-images) · [Direct npm](#direct-npm-dependencies) · [All npm](#all-locked-npm-dependencies) · [Python](#all-locked-python-dependencies) · [GitHub Actions](#github-actions) · [Browser engines](#browser-engines) · [Manual patching](#manual-patch-guide) · [Unknown versions](#versions-that-require-artifact-or-environment-inspection)

## Runtime and images

| Component | Repository version / selection | Version owner and scope |
| --- | --- | --- |
| Frontend application | 0.1.0 | [package.json](../package.json); project metadata, not a release fingerprint |
| Backend application | 0.1.0 | [backend/pyproject.toml](../backend/pyproject.toml); project metadata |
| FastAPI application/OpenAPI metadata | 0.2.0 | [backend/app/main.py](../backend/app/main.py); API metadata differs from backend package metadata |
| Node.js | 24 selected by .nvmrc; supported >=24.15.0 <25 | [.github/workflows/verify.yml](../.github/workflows/verify.yml) and other workflows; build/test runtime |
| npm | Bundled with selected Node; not independently pinned | Capture `node --version` and `npm --version` for each verification/release |
| Python | 3.12.16; supported range >=3.12,<3.13 | [backend/Dockerfile](../backend/Dockerfile), [pyproject.toml](../backend/pyproject.toml) |
| Backend base image | `python:3.12.16-slim-trixie` | Dockerfile; Debian 13 (Trixie); tag is not a digest lock |
| Lambda Web Adapter | `1.0.1`; upstream commit `dae48cbe1c2c90607df64e61e223f71710e8b894`; builder `rust:1.91.1-slim-trixie` | Checksum-pinned upstream source and locked Cargo dependencies; Rust compiler stays in the build stage |
| Local/test PostgreSQL | `postgres:17.11-bookworm` | [backend/compose.yaml](../backend/compose.yaml); Debian 12 (Bookworm); local/test only |
| RDS engine configuration | PostgreSQL 17.11 | [backend/infrastructure/test-foundation.json](../backend/infrastructure/test-foundation.json); desired configuration, not a current live query |
| Isolated S3-compatible test storage | `ghcr.io/rustfs/rustfs:1.0.3@sha256:9ca9559533b537d10482fe923288b676ad08f92a7069d9a17327fbae3cab688b` | Compose; synthetic test media only, not production S3 |
| Frontend CI host | `macos-15` | verify.yml; runner image/tool patches change outside this repository |
| API browser CI host | `ubuntu-24.04` | verify.yml; explicit OS baseline, hosted image/package patches still change |
| Other backend/release CI hosts | `ubuntu-latest` | Other workflow jobs retain the rolling alias; observed API failure before pinning used Ubuntu26.04.1 image20261101.64.1 on AWS |
| Browser system packages | Installed by Playwright through APT; exact versions not locked | [scripts/prepare-browser-apt.py](../scripts/prepare-browser-apt.py) selects official main archive; signing keys and suites retained |
| Perl/OpenSSL build floors | `perl-base >=5.40.1-6+deb13u1`; `libssl3t64 >=3.5.7-1~deb13u2` | Dockerfile runs APT upgrade then checks these minimums; actual installed versions may be newer |

The optional `FITFINITY_BROWSER_BACKEND_IMAGE` and `FITFINITY_BROWSER_RUNNER_IMAGE` overrides select environment-prepared images, not additional production pins. Their actual digest and contents must be captured when used. The rejected official Playwright container trial is not part of the selected runtime.

## Direct npm dependencies

Resolved versions come from [package-lock.json](../package-lock.json), including when [package.json](../package.json) allows a range. Development tools execute in CI and may contribute code to generated assets; “development” does not mean irrelevant to security.

| Package | Manifest constraint | Locked version | Scope |
| --- | --- | --- | --- |
| `react` | `19.3.1` | `19.3.1` | application |
| `react-dom` | `19.3.1` | `19.3.1` | application |
| `@eslint/js` | `10.0.1` | `10.0.1` | development/build/test |
| `@playwright/test` | `1.64.1` | `1.64.1` | development/build/test |
| `@testing-library/jest-dom` | `7.0.1` | `7.0.1` | development/build/test |
| `@testing-library/react` | `16.3.3` | `16.3.3` | development/build/test |
| `@testing-library/user-event` | `14.6.10` | `14.6.10` | development/build/test |
| `@vitejs/plugin-react` | `6.3.0` | `6.3.0` | development/build/test |
| `css-tree` | `3.2.1` | `3.2.1` | development/build/test |
| `eslint` | `10.11.0` | `10.11.0` | development/build/test |
| `eslint-plugin-react-hooks` | `7.1.1` | `7.1.1` | development/build/test |
| `globals` | `17.14.0` | `17.14.0` | development/build/test |
| `jsdom` | `30.1.3` | `30.1.3` | development/build/test |
| `rolldown` | `1.3.2` | `1.3.2` | development/build/test |
| `semver` | `7.8.6` | `7.8.6` | development/build/test |
| `smol-toml` | `1.9.1` | `1.9.1` | development/build/test |
| `vite` | `^8.3.8` | `8.3.8` | development/build/test |
| `vitest` | `^4.1.12` | `4.1.12` | development/build/test |
| `yaml` | `2.9.1` | `2.9.1` | development/build/test |

The `minimatch` override pins11.0.1 for ESLint and its config-array dependency to remediate [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249). Upstream ESLint10.14.0 still requests vulnerable10.x, so upgrading ESLint alone does not repair this advisory. PR117 introduced this override; PR120 also carries the independently reviewed direct dependency updates. The guard accepts later patched overrides only when every locked minimatch copy agrees; the existing quality regression checks actual ESLint consumer resolution and glob behavior. Remove the override only when upstream resolves a patched version and clean-install, audit, lint/quality and full-CI evidence agree. No advisory is suppressed.

## All locked Python dependencies

[Runtime lock](../backend/requirements.lock): **34 packages**. [Test lock](../backend/requirements-test.lock): **43 packages**, including runtime dependencies. Both locks contain install hashes. Direct declarations are in [pyproject.toml](../backend/pyproject.toml); a transitive package may still be security-critical. Runtime dependencies appear in both locks unless noted.

| Distribution | Runtime lock | Test lock | Declaration |
| --- | --- | --- | --- |
| `alembic` | 1.20.0 | 1.20.0 | direct |
| `annotated-doc` | 0.0.5 | 0.0.5 | transitive |
| `annotated-types` | 0.8.0 | 0.8.0 | transitive |
| `anyio` | 4.15.1 | 4.15.1 | transitive |
| `boto3` | 1.43.94 | 1.43.94 | direct |
| `botocore` | 1.43.94 | 1.43.94 | transitive |
| `cffi` | 2.1.1 | 2.1.1 | transitive |
| `click` | 8.5.0 | 8.5.0 | transitive |
| `cryptography` | 50.0.1 | 50.0.1 | transitive |
| `fastapi` | 0.141.1 | 0.141.1 | direct |
| `greenlet` | 3.5.6 | 3.5.6 | transitive |
| `h11` | 0.16.0 | 0.16.0 | transitive |
| `httpcore2` | — | 2.13.0 | transitive |
| `httpx2` | — | 2.13.0 | direct |
| `idna` | 3.19 | 3.19 | transitive |
| `iniconfig` | — | 2.3.0 | transitive |
| `jmespath` | 1.1.0 | 1.1.0 | transitive |
| `mako` | 1.4.1 | 1.4.1 | transitive |
| `markupsafe` | 3.0.3 | 3.0.3 | transitive |
| `packaging` | — | 26.3 | transitive |
| `pluggy` | — | 1.6.0 | transitive |
| `psycopg` | 3.3.5 | 3.3.5 | direct |
| `psycopg-binary` | 3.3.5 | 3.3.5 | transitive |
| `pycparser` | 3.0 | 3.0 | transitive |
| `pydantic` | 2.13.5 | 2.13.5 | transitive |
| `pydantic-core` | 2.46.5 | 2.46.5 | transitive |
| `pydantic-settings` | 2.15.0 | 2.15.0 | direct |
| `pygments` | — | 2.21.0 | transitive |
| `pyjwt` | 2.15.0 | 2.15.0 | direct |
| `pypdf` | 7.2.0 | 7.2.0 | direct |
| `pytest` | — | 9.1.1 | direct |
| `python-dateutil` | 2.9.0.post0 | 2.9.0.post0 | transitive |
| `python-dotenv` | 1.2.3 | 1.2.3 | transitive |
| `ruff` | — | 0.16.7 | direct |
| `s3transfer` | 0.19.2 | 0.19.2 | transitive |
| `six` | 1.17.0 | 1.17.0 | transitive |
| `sqlalchemy` | 2.0.53 | 2.0.53 | direct |
| `starlette` | 1.6.0 | 1.6.0 | transitive |
| `truststore` | — | 0.10.4 | transitive |
| `typing-extensions` | 4.16.0 | 4.16.0 | transitive |
| `typing-inspection` | 0.4.4 | 0.4.4 | transitive |
| `urllib3` | 2.8.0 | 2.8.0 | transitive |
| `uvicorn` | 0.53.0 | 0.53.0 | direct |

## GitHub Actions

Full commit SHA is the effective pin. Version labels below are comments from the workflows, not independently verified release tags. Inspect the action's own dependencies/runtime at that SHA when an advisory affects it; those dependencies are not in this repository's npm lock. Local reusable workflows are source in this repository, not third-party versioned dependencies.

| Action | Pinned commit | Workflow label | Used in |
| --- | --- | --- | --- |
| `actions/checkout` | `3d3c42e5aac5ba805825da76410c181273ba90b1` | v7 | [aws-image-accept.yml](../.github/workflows/aws-image-accept.yml), [aws-image.yml](../.github/workflows/aws-image.yml), [aws-maintenance.yml](../.github/workflows/aws-maintenance.yml), [aws-private-runtime.yml](../.github/workflows/aws-private-runtime.yml), [aws-release-observe.yml](../.github/workflows/aws-release-observe.yml), [aws-release-prepare.yml](../.github/workflows/aws-release-prepare.yml), [aws-release.yml](../.github/workflows/aws-release.yml), [aws-rollout.yml](../.github/workflows/aws-rollout.yml), [aws-schema-probe.yml](../.github/workflows/aws-schema-probe.yml), [aws-schema-upgrade.yml](../.github/workflows/aws-schema-upgrade.yml), [aws-test-hosting.yml](../.github/workflows/aws-test-hosting.yml), [aws-verify.yml](../.github/workflows/aws-verify.yml), [codeql.yml](../.github/workflows/codeql.yml), [infrastructure.yml](../.github/workflows/infrastructure.yml), [pages.yml](../.github/workflows/pages.yml), [ui-visual.yml](../.github/workflows/ui-visual.yml), [verify.yml](../.github/workflows/verify.yml) |
| `actions/configure-pages` | `45bfe0192ca1faeb007ade9deae92b16b8254a0d` | v6 | [pages.yml](../.github/workflows/pages.yml) |
| `actions/deploy-pages` | `368f82528645a54fb793d4d04e342629a3f51346` | v5 | [pages.yml](../.github/workflows/pages.yml) |
| `actions/download-artifact` | `d3f86a106a0bac45b974a628896c90dbdf5c8093` | v4 | [verify.yml](../.github/workflows/verify.yml) |
| `actions/setup-node` | `949feb2413d6458794dcd2491c4babbbce0c15c1` | v7 | [aws-release-prepare.yml](../.github/workflows/aws-release-prepare.yml), [aws-release.yml](../.github/workflows/aws-release.yml), [aws-test-hosting.yml](../.github/workflows/aws-test-hosting.yml), [infrastructure.yml](../.github/workflows/infrastructure.yml), [pages.yml](../.github/workflows/pages.yml), [ui-visual.yml](../.github/workflows/ui-visual.yml), [verify.yml](../.github/workflows/verify.yml) |
| `actions/upload-artifact` | `ea165f8d65b6e75b540449e92b4886f43607fa02` | v4.6.2 | [aws-image-accept.yml](../.github/workflows/aws-image-accept.yml), [aws-image.yml](../.github/workflows/aws-image.yml), [aws-maintenance.yml](../.github/workflows/aws-maintenance.yml), [aws-private-runtime.yml](../.github/workflows/aws-private-runtime.yml), [aws-release-observe.yml](../.github/workflows/aws-release-observe.yml), [aws-release-prepare.yml](../.github/workflows/aws-release-prepare.yml), [aws-release.yml](../.github/workflows/aws-release.yml), [aws-rollout.yml](../.github/workflows/aws-rollout.yml), [aws-schema-probe.yml](../.github/workflows/aws-schema-probe.yml), [aws-schema-upgrade.yml](../.github/workflows/aws-schema-upgrade.yml), [aws-test-hosting.yml](../.github/workflows/aws-test-hosting.yml), [aws-verify.yml](../.github/workflows/aws-verify.yml), [codeql.yml](../.github/workflows/codeql.yml), [infrastructure.yml](../.github/workflows/infrastructure.yml), [pages.yml](../.github/workflows/pages.yml), [ui-visual.yml](../.github/workflows/ui-visual.yml), [verify.yml](../.github/workflows/verify.yml) |
| `actions/upload-pages-artifact` | `fc324d3547104276b827a68afc52ff2a11cc49c9` | v5 | [pages.yml](../.github/workflows/pages.yml) |
| `aws-actions/configure-aws-credentials` | `e3dd6a429d7300a6a4c196c26e071d42e0343502` | No tag label; use SHA | [aws-image-accept.yml](../.github/workflows/aws-image-accept.yml), [aws-image.yml](../.github/workflows/aws-image.yml), [aws-maintenance.yml](../.github/workflows/aws-maintenance.yml), [aws-private-runtime.yml](../.github/workflows/aws-private-runtime.yml), [aws-release-observe.yml](../.github/workflows/aws-release-observe.yml), [aws-rollout.yml](../.github/workflows/aws-rollout.yml), [aws-schema-probe.yml](../.github/workflows/aws-schema-probe.yml), [aws-schema-upgrade.yml](../.github/workflows/aws-schema-upgrade.yml), [aws-test-hosting.yml](../.github/workflows/aws-test-hosting.yml), [aws-verify.yml](../.github/workflows/aws-verify.yml) |
| `github/codeql-action/analyze` | `33d7b85da1a04171e211befe2c739303b9a4c066` | v4 | [codeql.yml](../.github/workflows/codeql.yml) |
| `github/codeql-action/init` | `33d7b85da1a04171e211befe2c739303b9a4c066` | v4 | [codeql.yml](../.github/workflows/codeql.yml) |

## Browser engines

Source: `playwright-core@1.64.1` package's `browsers.json`, checked against the npm lock. CI installs Chromium and WebKit; not every engine available in the package is used. Browser revisions, host libraries and platform overrides matter in addition to the Playwright npm version. Recheck this table after every Playwright update.

| Engine/tool | Browser version | Playwright revision | Scope / platform override |
| --- | --- | --- | --- |
| chromium | 156.0.8078.4 | 1248 | CI browser engine |
| chromium-headless-shell | 156.0.8078.4 | 1248 | CI browser engine |
| firefox | 157.0 | 1555 | Available in package; not selected by current CI |
| webkit | 27.2 | 2370 | CI browser engine; mac14: revision 2251; mac14-arm64: revision 2251 |
| ffmpeg | Not provided by package | 1013 | Playwright recording helper |
| winldd | Not provided by package | 1007 | Available in package; not selected by current CI |
| android | Not provided by package | 1001 | Available in package; not selected by current CI |

## Manual patch guide

1. Find the affected name here, then confirm the exact advisory's affected/fixed versions against the owning lock or image digest. An alert count of zero does not prove absence of undisclosed or unscanned vulnerabilities. Use vendor advisories and recorded exposure; do not assume the newest version is compatible.
2. **npm:** update the relevant declaration and regenerate `package-lock.json` with npm. For transitive findings, inspect `npm explain PACKAGE` and update the owning dependency or deliberately reviewed override. Keep multiple nested versions in view. Review the diff, run `npm ci` and `npm audit --include=dev --audit-level=high`, and update this inventory. Do not hand-edit integrity hashes.
3. **Python:** update `backend/pyproject.toml` for direct requirements and regenerate **both hashed locks** with uv. Runtime compilation uses `uv pip compile backend/pyproject.toml --generate-hashes --python-version 3.12 -o backend/requirements.lock`; test compilation adds `--extra test -c backend/requirements.lock -o backend/requirements-test.lock`. Use a targeted `--upgrade-package PACKAGE` where appropriate, retain unrelated pins and review the resolution. Install with `--require-hashes`, run `pip check`, and verify isolated backend/PostgreSQL and API workflows. Never accept a manifest-only bot change as complete.
4. **Images/OS:** update Dockerfile or Compose references deliberately, including digest pins where present. Rebuild and inspect the exact resulting image's OS and Python packages; APT upgrades mean a Dockerfile tag alone cannot identify installed OS versions. Scan the resulting digest. A tag update, minimum-version check or alternate mirror is not a clean scan receipt. Review PostgreSQL compatibility/migrations and RustFS storage behavior when those images change.
5. **Actions/browser tooling:** update the reviewed Action commit SHA or Playwright package/lock and installed matching engines. Review upstream changes and platform support; do not weaken tests or raise timeouts to accept an upgrade.
6. Complete the required frontend, backend and real-API CI on the exact final head, review and merge, then check fresh main verification. AWS publication/deployment and provider actions require separate authorization. Record the deployed digest and verify the affected runtime before claiming a deployed fix. [Runbook](runbook.md#dependency-maintenance) and [AGENTS](../AGENTS.md) own the standing process.

## Versions that require artifact or environment inspection

| Surface | Why no exact current version is claimed | Evidence needed |
| --- | --- | --- |
| Deployed Lambda and frontend assets | Source merge does not update either artifact | Authorized release receipt: source SHA, image digest / asset manifest and actual deployed identity |
| Debian/Ubuntu/macOS system libraries, OpenSSL, GStreamer and codecs | Image tags, APT upgrades and hosted runner images can change independently | Exact-image SBOM or `dpkg-query -W`, OS release, image digest and scan timestamp; runner setup logs for CI |
| Docker Engine, Buildx, Compose, Git, uv, pip and AWS CLI | Host/build tools are not all version-locked by this repo | `docker version`, `docker buildx version`, `docker compose version`, `git --version`, `uv --version`, `python -m pip --version`, `aws --version` in the actual environment |
| Current RDS patch version | Template specifies desired version; provider/maintenance state may differ | Separately authorized read of actual engine version and maintenance state |
| Cognito, S3, API Gateway, CloudFront and other managed services | Provider-managed internals have no application package version to patch | Provider advisories, enabled configuration/features and service-specific response plan |
| Action-internal/transitively downloaded tools and browser native libraries | Not included in the app's package locks | Action source/SBOM at pinned SHA, engine manifest and exact runner/image package evidence |
| User physical browsers and OS | Controlled by each device | Device OS/browser versions during physical acceptance and subsequent update review |

This inventory is not a complete artifact SBOM. In particular, no unverified OS/library version is invented to fill a gap. The separately scanned Playwright container trial exposed GStreamer and bundled-npm findings; rejecting that image does not establish that the retained runner is clean. [Progress](../PROGRESS.md) owns that follow-up and future SBOM/provenance automation.

## All locked npm dependencies

Every non-root `packages` entry in [package-lock.json](../package-lock.json) is represented below, including optional OS/architecture packages and nested duplicates. These are **278 locked entries**, not 278 packages guaranteed to be installed on every host or shipped to browsers. “Development” and “optional” are lockfile classifications. Paths disambiguate duplicate versions and can be searched directly in the lockfile.

| Package | Locked version | Lock scope | Lock path |
| --- | --- | --- | --- |
| `@adobe/css-tools` | `4.5.0` | development | `node_modules/@adobe/css-tools` |
| `@asamuzakjp/css-color` | `7.1.9` | development | `node_modules/@asamuzakjp/css-color` |
| `@asamuzakjp/dom-selector` | `10.0.5` | development | `node_modules/@asamuzakjp/dom-selector` |
| `@babel/code-frame` | `7.29.7` | development | `node_modules/@babel/code-frame` |
| `@babel/compat-data` | `7.29.7` | development | `node_modules/@babel/compat-data` |
| `@babel/core` | `7.29.7` | development | `node_modules/@babel/core` |
| `semver` | `6.3.1` | development | `node_modules/@babel/core/node_modules/semver` |
| `@babel/generator` | `7.29.8` | development | `node_modules/@babel/generator` |
| `@babel/helper-compilation-targets` | `7.29.7` | development | `node_modules/@babel/helper-compilation-targets` |
| `lru-cache` | `5.1.1` | development | `node_modules/@babel/helper-compilation-targets/node_modules/lru-cache` |
| `semver` | `6.3.1` | development | `node_modules/@babel/helper-compilation-targets/node_modules/semver` |
| `@babel/helper-globals` | `7.29.7` | development | `node_modules/@babel/helper-globals` |
| `@babel/helper-module-imports` | `7.29.7` | development | `node_modules/@babel/helper-module-imports` |
| `@babel/helper-module-transforms` | `7.29.7` | development | `node_modules/@babel/helper-module-transforms` |
| `@babel/helper-string-parser` | `7.29.7` | development | `node_modules/@babel/helper-string-parser` |
| `@babel/helper-validator-identifier` | `7.29.7` | development | `node_modules/@babel/helper-validator-identifier` |
| `@babel/helper-validator-option` | `7.29.7` | development | `node_modules/@babel/helper-validator-option` |
| `@babel/helpers` | `7.29.7` | development | `node_modules/@babel/helpers` |
| `@babel/parser` | `7.29.9` | development | `node_modules/@babel/parser` |
| `@babel/runtime` | `7.29.7` | development | `node_modules/@babel/runtime` |
| `@babel/template` | `7.29.7` | development | `node_modules/@babel/template` |
| `@babel/traverse` | `7.29.8` | development | `node_modules/@babel/traverse` |
| `@babel/types` | `7.29.8` | development | `node_modules/@babel/types` |
| `@bramus/specificity` | `2.4.2` | development | `node_modules/@bramus/specificity` |
| `@cacheable/memory` | `2.2.0` | development | `node_modules/@cacheable/memory` |
| `@cacheable/utils` | `2.5.0` | development | `node_modules/@cacheable/utils` |
| `@csstools/color-helpers` | `6.1.2` | development | `node_modules/@csstools/color-helpers` |
| `@csstools/css-calc` | `3.4.3` | development | `node_modules/@csstools/css-calc` |
| `@csstools/css-color-parser` | `4.2.7` | development | `node_modules/@csstools/css-color-parser` |
| `@csstools/css-parser-algorithms` | `4.0.2` | development | `node_modules/@csstools/css-parser-algorithms` |
| `@csstools/css-syntax-patches-for-csstree` | `1.1.16` | development | `node_modules/@csstools/css-syntax-patches-for-csstree` |
| `@csstools/css-tokenizer` | `4.0.2` | development | `node_modules/@csstools/css-tokenizer` |
| `@emnapi/core` | `2.0.0-beta.2` | development, optional | `node_modules/@emnapi/core` |
| `@emnapi/runtime` | `2.0.0-beta.2` | development, optional | `node_modules/@emnapi/runtime` |
| `@emnapi/wasi-threads` | `2.2.0` | development, optional | `node_modules/@emnapi/wasi-threads` |
| `@eslint-community/eslint-utils` | `4.10.1` | development | `node_modules/@eslint-community/eslint-utils` |
| `eslint-visitor-keys` | `3.4.3` | development | `node_modules/@eslint-community/eslint-utils/node_modules/eslint-visitor-keys` |
| `@eslint-community/regexpp` | `4.12.2` | development | `node_modules/@eslint-community/regexpp` |
| `@eslint/config-array` | `0.23.5` | development | `node_modules/@eslint/config-array` |
| `@eslint/config-helpers` | `0.7.0` | development | `node_modules/@eslint/config-helpers` |
| `@eslint/core` | `1.2.1` | development | `node_modules/@eslint/core` |
| `@eslint/js` | `10.0.1` | development | `node_modules/@eslint/js` |
| `@eslint/object-schema` | `3.0.5` | development | `node_modules/@eslint/object-schema` |
| `@eslint/plugin-kit` | `0.7.3` | development | `node_modules/@eslint/plugin-kit` |
| `@exodus/bytes` | `1.16.0` | development | `node_modules/@exodus/bytes` |
| `@humanfs/core` | `0.19.2` | development | `node_modules/@humanfs/core` |
| `@humanfs/node` | `0.16.8` | development | `node_modules/@humanfs/node` |
| `@humanfs/types` | `0.15.0` | development | `node_modules/@humanfs/types` |
| `@humanwhocodes/module-importer` | `1.0.1` | development | `node_modules/@humanwhocodes/module-importer` |
| `@humanwhocodes/retry` | `0.4.3` | development | `node_modules/@humanwhocodes/retry` |
| `@isaacs/nonrecursive-glob-match` | `1.1.0` | development | `node_modules/@isaacs/nonrecursive-glob-match` |
| `@jridgewell/gen-mapping` | `0.3.13` | development | `node_modules/@jridgewell/gen-mapping` |
| `@jridgewell/remapping` | `2.3.5` | development | `node_modules/@jridgewell/remapping` |
| `@jridgewell/resolve-uri` | `3.1.2` | development | `node_modules/@jridgewell/resolve-uri` |
| `@jridgewell/sourcemap-codec` | `1.6.0` | development | `node_modules/@jridgewell/sourcemap-codec` |
| `@jridgewell/trace-mapping` | `0.3.31` | development | `node_modules/@jridgewell/trace-mapping` |
| `@keyv/bigmap` | `1.3.1` | development | `node_modules/@keyv/bigmap` |
| `@keyv/serialize` | `1.1.1` | development | `node_modules/@keyv/serialize` |
| `@napi-rs/wasm-runtime` | `1.2.6` | development, optional | `node_modules/@napi-rs/wasm-runtime` |
| `@oxc-project/types` | `0.158.0` | development | `node_modules/@oxc-project/types` |
| `@playwright/test` | `1.64.1` | development | `node_modules/@playwright/test` |
| `@rolldown/binding-android-arm-eabi` | `1.3.2` | development, optional | `node_modules/@rolldown/binding-android-arm-eabi` |
| `@rolldown/binding-android-arm64` | `1.3.2` | development, optional | `node_modules/@rolldown/binding-android-arm64` |
| `@rolldown/binding-darwin-arm64` | `1.3.2` | development, optional | `node_modules/@rolldown/binding-darwin-arm64` |
| `@rolldown/binding-darwin-x64` | `1.3.2` | development, optional | `node_modules/@rolldown/binding-darwin-x64` |
| `@rolldown/binding-freebsd-x64` | `1.3.2` | development, optional | `node_modules/@rolldown/binding-freebsd-x64` |
| `@rolldown/binding-linux-arm-gnueabihf` | `1.3.2` | development, optional | `node_modules/@rolldown/binding-linux-arm-gnueabihf` |
| `@rolldown/binding-linux-arm64-gnu` | `1.3.2` | development, optional | `node_modules/@rolldown/binding-linux-arm64-gnu` |
| `@rolldown/binding-linux-arm64-musl` | `1.3.2` | development, optional | `node_modules/@rolldown/binding-linux-arm64-musl` |
| `@rolldown/binding-linux-ppc64-gnu` | `1.3.2` | development, optional | `node_modules/@rolldown/binding-linux-ppc64-gnu` |
| `@rolldown/binding-linux-s390x-gnu` | `1.3.2` | development, optional | `node_modules/@rolldown/binding-linux-s390x-gnu` |
| `@rolldown/binding-linux-x64-gnu` | `1.3.2` | development, optional | `node_modules/@rolldown/binding-linux-x64-gnu` |
| `@rolldown/binding-linux-x64-musl` | `1.3.2` | development, optional | `node_modules/@rolldown/binding-linux-x64-musl` |
| `@rolldown/binding-openharmony-arm64` | `1.3.2` | development, optional | `node_modules/@rolldown/binding-openharmony-arm64` |
| `@rolldown/binding-wasm32-wasi` | `1.3.2` | development, optional | `node_modules/@rolldown/binding-wasm32-wasi` |
| `@rolldown/binding-win32-arm64-msvc` | `1.3.2` | development, optional | `node_modules/@rolldown/binding-win32-arm64-msvc` |
| `@rolldown/binding-win32-x64-msvc` | `1.3.2` | development, optional | `node_modules/@rolldown/binding-win32-x64-msvc` |
| `@rolldown/pluginutils` | `1.0.1` | development | `node_modules/@rolldown/pluginutils` |
| `@standard-schema/spec` | `1.1.0` | development | `node_modules/@standard-schema/spec` |
| `@testing-library/dom` | `10.4.1` | development | `node_modules/@testing-library/dom` |
| `@testing-library/jest-dom` | `7.0.1` | development | `node_modules/@testing-library/jest-dom` |
| `dom-accessibility-api` | `0.6.3` | development | `node_modules/@testing-library/jest-dom/node_modules/dom-accessibility-api` |
| `@testing-library/react` | `16.3.3` | development | `node_modules/@testing-library/react` |
| `@testing-library/user-event` | `14.6.10` | development | `node_modules/@testing-library/user-event` |
| `@tybys/wasm-util` | `0.10.4` | development, optional | `node_modules/@tybys/wasm-util` |
| `@types/aria-query` | `5.0.4` | development | `node_modules/@types/aria-query` |
| `@types/chai` | `5.2.3` | development | `node_modules/@types/chai` |
| `@types/deep-eql` | `4.0.2` | development | `node_modules/@types/deep-eql` |
| `@types/esrecurse` | `4.3.1` | development | `node_modules/@types/esrecurse` |
| `@types/estree` | `1.0.9` | development | `node_modules/@types/estree` |
| `@types/json-schema` | `7.0.15` | development | `node_modules/@types/json-schema` |
| `@vitejs/plugin-react` | `6.3.0` | development | `node_modules/@vitejs/plugin-react` |
| `@vitest/expect` | `4.1.12` | development | `node_modules/@vitest/expect` |
| `@vitest/mocker` | `4.1.12` | development | `node_modules/@vitest/mocker` |
| `@vitest/pretty-format` | `4.1.12` | development | `node_modules/@vitest/pretty-format` |
| `@vitest/runner` | `4.1.12` | development | `node_modules/@vitest/runner` |
| `@vitest/snapshot` | `4.1.12` | development | `node_modules/@vitest/snapshot` |
| `@vitest/spy` | `4.1.12` | development | `node_modules/@vitest/spy` |
| `@vitest/utils` | `4.1.12` | development | `node_modules/@vitest/utils` |
| `acorn` | `8.18.0` | development | `node_modules/acorn` |
| `acorn-jsx` | `5.3.2` | development | `node_modules/acorn-jsx` |
| `ajv` | `6.15.0` | development | `node_modules/ajv` |
| `ansi-regex` | `5.0.1` | development | `node_modules/ansi-regex` |
| `ansi-styles` | `5.2.0` | development | `node_modules/ansi-styles` |
| `aria-query` | `5.3.0` | development | `node_modules/aria-query` |
| `assertion-error` | `2.0.1` | development | `node_modules/assertion-error` |
| `balanced-match` | `4.0.4` | development | `node_modules/balanced-match` |
| `baseline-browser-mapping` | `2.11.26` | development | `node_modules/baseline-browser-mapping` |
| `bidi-js` | `1.1.0` | development | `node_modules/bidi-js` |
| `brace-expansion` | `5.0.12` | development | `node_modules/brace-expansion` |
| `browserslist` | `4.29.1` | development | `node_modules/browserslist` |
| `cacheable` | `2.5.0` | development | `node_modules/cacheable` |
| `caniuse-lite` | `1.0.30001812` | development | `node_modules/caniuse-lite` |
| `chai` | `6.3.0` | development | `node_modules/chai` |
| `convert-source-map` | `2.0.0` | development | `node_modules/convert-source-map` |
| `cross-spawn` | `7.1.2` | development | `node_modules/cross-spawn` |
| `css-tree` | `3.2.1` | development | `node_modules/css-tree` |
| `css.escape` | `1.5.1` | development | `node_modules/css.escape` |
| `data-urls` | `8.0.0` | development | `node_modules/data-urls` |
| `debug` | `4.4.3` | development | `node_modules/debug` |
| `decimal.js` | `10.6.0` | development | `node_modules/decimal.js` |
| `deep-is` | `0.1.4` | development | `node_modules/deep-is` |
| `dequal` | `2.0.3` | development | `node_modules/dequal` |
| `detect-libc` | `2.1.2` | development | `node_modules/detect-libc` |
| `dom-accessibility-api` | `0.5.16` | development | `node_modules/dom-accessibility-api` |
| `electron-to-chromium` | `1.5.439` | development | `node_modules/electron-to-chromium` |
| `entities` | `8.0.0` | development | `node_modules/entities` |
| `es-module-lexer` | `2.3.2` | development | `node_modules/es-module-lexer` |
| `escalade` | `3.2.0` | development | `node_modules/escalade` |
| `escape-string-regexp` | `4.0.0` | development | `node_modules/escape-string-regexp` |
| `eslint` | `10.11.0` | development | `node_modules/eslint` |
| `eslint-plugin-react-hooks` | `7.1.1` | development | `node_modules/eslint-plugin-react-hooks` |
| `eslint-scope` | `9.1.2` | development | `node_modules/eslint-scope` |
| `eslint-visitor-keys` | `5.0.1` | development | `node_modules/eslint-visitor-keys` |
| `espree` | `11.2.0` | development | `node_modules/espree` |
| `esquery` | `1.7.0` | development | `node_modules/esquery` |
| `esrecurse` | `4.3.0` | development | `node_modules/esrecurse` |
| `estraverse` | `5.3.0` | development | `node_modules/estraverse` |
| `estree-walker` | `3.0.3` | development | `node_modules/estree-walker` |
| `esutils` | `2.0.3` | development | `node_modules/esutils` |
| `expect-type` | `1.4.0` | development | `node_modules/expect-type` |
| `fast-deep-equal` | `3.1.3` | development | `node_modules/fast-deep-equal` |
| `fast-json-stable-stringify` | `2.1.0` | development | `node_modules/fast-json-stable-stringify` |
| `fast-levenshtein` | `2.0.6` | development | `node_modules/fast-levenshtein` |
| `fdir` | `6.5.0` | development | `node_modules/fdir` |
| `file-entry-cache` | `11.1.5` | development | `node_modules/file-entry-cache` |
| `find-up` | `5.0.0` | development | `node_modules/find-up` |
| `flat-cache` | `6.1.23` | development | `node_modules/flat-cache` |
| `flatted` | `3.4.4` | development | `node_modules/flatted` |
| `gensync` | `1.0.0-beta.2` | development | `node_modules/gensync` |
| `glob-parent` | `6.0.2` | development | `node_modules/glob-parent` |
| `globals` | `17.14.0` | development | `node_modules/globals` |
| `hashery` | `1.5.1` | development | `node_modules/hashery` |
| `hermes-estree` | `0.25.1` | development | `node_modules/hermes-estree` |
| `hermes-parser` | `0.25.1` | development | `node_modules/hermes-parser` |
| `hookified` | `1.15.1` | development | `node_modules/hookified` |
| `html-encoding-sniffer` | `7.0.0` | development | `node_modules/html-encoding-sniffer` |
| `ignore` | `5.3.2` | development | `node_modules/ignore` |
| `imurmurhash` | `0.1.4` | development | `node_modules/imurmurhash` |
| `indent-string` | `4.0.0` | development | `node_modules/indent-string` |
| `is-extglob` | `2.1.1` | development | `node_modules/is-extglob` |
| `is-glob` | `4.0.3` | development | `node_modules/is-glob` |
| `is-potential-custom-element-name` | `1.0.1` | development | `node_modules/is-potential-custom-element-name` |
| `isexe` | `2.0.0` | development | `node_modules/isexe` |
| `js-tokens` | `4.0.0` | development | `node_modules/js-tokens` |
| `jsdom` | `30.1.3` | development | `node_modules/jsdom` |
| `jsesc` | `3.1.0` | development | `node_modules/jsesc` |
| `json-schema-traverse` | `0.4.1` | development | `node_modules/json-schema-traverse` |
| `json-stable-stringify-without-jsonify` | `1.0.1` | development | `node_modules/json-stable-stringify-without-jsonify` |
| `json5` | `2.2.3` | development | `node_modules/json5` |
| `keyv` | `5.6.0` | development | `node_modules/keyv` |
| `levn` | `0.4.1` | development | `node_modules/levn` |
| `lightningcss` | `1.33.0` | development | `node_modules/lightningcss` |
| `lightningcss-android-arm64` | `1.33.0` | development, optional | `node_modules/lightningcss-android-arm64` |
| `lightningcss-darwin-arm64` | `1.33.0` | development, optional | `node_modules/lightningcss-darwin-arm64` |
| `lightningcss-darwin-x64` | `1.33.0` | development, optional | `node_modules/lightningcss-darwin-x64` |
| `lightningcss-freebsd-x64` | `1.33.0` | development, optional | `node_modules/lightningcss-freebsd-x64` |
| `lightningcss-linux-arm-gnueabihf` | `1.33.0` | development, optional | `node_modules/lightningcss-linux-arm-gnueabihf` |
| `lightningcss-linux-arm64-gnu` | `1.33.0` | development, optional | `node_modules/lightningcss-linux-arm64-gnu` |
| `lightningcss-linux-arm64-musl` | `1.33.0` | development, optional | `node_modules/lightningcss-linux-arm64-musl` |
| `lightningcss-linux-x64-gnu` | `1.33.0` | development, optional | `node_modules/lightningcss-linux-x64-gnu` |
| `lightningcss-linux-x64-musl` | `1.33.0` | development, optional | `node_modules/lightningcss-linux-x64-musl` |
| `lightningcss-win32-arm64-msvc` | `1.33.0` | development, optional | `node_modules/lightningcss-win32-arm64-msvc` |
| `lightningcss-win32-x64-msvc` | `1.33.0` | development, optional | `node_modules/lightningcss-win32-x64-msvc` |
| `locate-path` | `6.0.0` | development | `node_modules/locate-path` |
| `lru-cache` | `11.5.3` | development | `node_modules/lru-cache` |
| `lz-string` | `1.5.0` | development | `node_modules/lz-string` |
| `magic-string` | `0.30.21` | development | `node_modules/magic-string` |
| `mdn-data` | `2.27.1` | development | `node_modules/mdn-data` |
| `min-indent` | `1.0.1` | development | `node_modules/min-indent` |
| `minimatch` | `11.0.10` | development | `node_modules/minimatch` |
| `ms` | `2.1.3` | development | `node_modules/ms` |
| `nanoid` | `3.3.20` | development | `node_modules/nanoid` |
| `natural-compare` | `1.4.0` | development | `node_modules/natural-compare` |
| `node-releases` | `2.0.57` | development | `node_modules/node-releases` |
| `obug` | `2.1.4` | development | `node_modules/obug` |
| `optionator` | `0.9.4` | development | `node_modules/optionator` |
| `p-limit` | `3.1.0` | development | `node_modules/p-limit` |
| `p-locate` | `5.0.0` | development | `node_modules/p-locate` |
| `parse5` | `8.0.1` | development | `node_modules/parse5` |
| `path-exists` | `4.0.0` | development | `node_modules/path-exists` |
| `path-key` | `3.1.1` | development | `node_modules/path-key` |
| `pathe` | `2.0.3` | development | `node_modules/pathe` |
| `picocolors` | `1.1.1` | development | `node_modules/picocolors` |
| `picomatch` | `4.0.7` | development | `node_modules/picomatch` |
| `playwright` | `1.64.1` | development | `node_modules/playwright` |
| `playwright-core` | `1.64.1` | development | `node_modules/playwright-core` |
| `postcss` | `8.5.32` | development | `node_modules/postcss` |
| `prelude-ls` | `1.2.1` | development | `node_modules/prelude-ls` |
| `pretty-format` | `27.5.1` | development | `node_modules/pretty-format` |
| `punycode` | `2.3.1` | development | `node_modules/punycode` |
| `qified` | `0.10.1` | development | `node_modules/qified` |
| `hookified` | `2.2.0` | development | `node_modules/qified/node_modules/hookified` |
| `react` | `19.3.1` | application | `node_modules/react` |
| `react-dom` | `19.3.1` | application | `node_modules/react-dom` |
| `react-is` | `17.0.2` | development | `node_modules/react-is` |
| `redent` | `3.0.0` | development | `node_modules/redent` |
| `require-from-string` | `2.0.2` | development | `node_modules/require-from-string` |
| `rolldown` | `1.3.2` | development | `node_modules/rolldown` |
| `saxes` | `6.0.0` | development | `node_modules/saxes` |
| `scheduler` | `0.28.0` | application | `node_modules/scheduler` |
| `semver` | `7.8.6` | development | `node_modules/semver` |
| `shebang-command` | `2.0.0` | development | `node_modules/shebang-command` |
| `shebang-regex` | `3.0.0` | development | `node_modules/shebang-regex` |
| `siginfo` | `2.0.0` | development | `node_modules/siginfo` |
| `smol-toml` | `1.9.1` | development | `node_modules/smol-toml` |
| `source-map-js` | `1.2.2` | development | `node_modules/source-map-js` |
| `stackback` | `0.0.2` | development | `node_modules/stackback` |
| `std-env` | `4.2.0` | development | `node_modules/std-env` |
| `strip-indent` | `3.0.0` | development | `node_modules/strip-indent` |
| `tinybench` | `2.9.0` | development | `node_modules/tinybench` |
| `tinyexec` | `1.3.0` | development | `node_modules/tinyexec` |
| `tinyglobby` | `0.2.17` | development | `node_modules/tinyglobby` |
| `tinyrainbow` | `3.2.0` | development | `node_modules/tinyrainbow` |
| `tldts` | `7.4.11` | development | `node_modules/tldts` |
| `tldts-core` | `7.4.11` | development | `node_modules/tldts-core` |
| `tough-cookie` | `6.0.2` | development | `node_modules/tough-cookie` |
| `tr46` | `7.0.0` | development | `node_modules/tr46` |
| `tslib` | `2.9.1` | development, optional | `node_modules/tslib` |
| `type-check` | `0.4.0` | development | `node_modules/type-check` |
| `undici` | `8.12.3` | development | `node_modules/undici` |
| `update-browserslist-db` | `1.3.3` | development | `node_modules/update-browserslist-db` |
| `uri-js` | `4.4.1` | development | `node_modules/uri-js` |
| `vite` | `8.3.8` | development | `node_modules/vite` |
| `@oxc-project/types` | `0.156.0` | development | `node_modules/vite/node_modules/@oxc-project/types` |
| `@rolldown/binding-android-arm-eabi` | `1.2.19` | development, optional | `node_modules/vite/node_modules/@rolldown/binding-android-arm-eabi` |
| `@rolldown/binding-android-arm64` | `1.2.19` | development, optional | `node_modules/vite/node_modules/@rolldown/binding-android-arm64` |
| `@rolldown/binding-darwin-arm64` | `1.2.19` | development, optional | `node_modules/vite/node_modules/@rolldown/binding-darwin-arm64` |
| `@rolldown/binding-darwin-x64` | `1.2.19` | development, optional | `node_modules/vite/node_modules/@rolldown/binding-darwin-x64` |
| `@rolldown/binding-freebsd-x64` | `1.2.19` | development, optional | `node_modules/vite/node_modules/@rolldown/binding-freebsd-x64` |
| `@rolldown/binding-linux-arm-gnueabihf` | `1.2.19` | development, optional | `node_modules/vite/node_modules/@rolldown/binding-linux-arm-gnueabihf` |
| `@rolldown/binding-linux-arm64-gnu` | `1.2.19` | development, optional | `node_modules/vite/node_modules/@rolldown/binding-linux-arm64-gnu` |
| `@rolldown/binding-linux-arm64-musl` | `1.2.19` | development, optional | `node_modules/vite/node_modules/@rolldown/binding-linux-arm64-musl` |
| `@rolldown/binding-linux-ppc64-gnu` | `1.2.19` | development, optional | `node_modules/vite/node_modules/@rolldown/binding-linux-ppc64-gnu` |
| `@rolldown/binding-linux-s390x-gnu` | `1.2.19` | development, optional | `node_modules/vite/node_modules/@rolldown/binding-linux-s390x-gnu` |
| `@rolldown/binding-linux-x64-gnu` | `1.2.19` | development, optional | `node_modules/vite/node_modules/@rolldown/binding-linux-x64-gnu` |
| `@rolldown/binding-linux-x64-musl` | `1.2.19` | development, optional | `node_modules/vite/node_modules/@rolldown/binding-linux-x64-musl` |
| `@rolldown/binding-openharmony-arm64` | `1.2.19` | development, optional | `node_modules/vite/node_modules/@rolldown/binding-openharmony-arm64` |
| `@rolldown/binding-wasm32-wasi` | `1.2.19` | development, optional | `node_modules/vite/node_modules/@rolldown/binding-wasm32-wasi` |
| `@rolldown/binding-win32-arm64-msvc` | `1.2.19` | development, optional | `node_modules/vite/node_modules/@rolldown/binding-win32-arm64-msvc` |
| `@rolldown/binding-win32-x64-msvc` | `1.2.19` | development, optional | `node_modules/vite/node_modules/@rolldown/binding-win32-x64-msvc` |
| `fsevents` | `2.3.3` | development, optional | `node_modules/vite/node_modules/fsevents` |
| `rolldown` | `1.2.19` | development | `node_modules/vite/node_modules/rolldown` |
| `vitest` | `4.1.12` | development | `node_modules/vitest` |
| `w3c-xmlserializer` | `6.0.0` | development | `node_modules/w3c-xmlserializer` |
| `webidl-conversions` | `8.0.1` | development | `node_modules/webidl-conversions` |
| `whatwg-mimetype` | `5.0.0` | development | `node_modules/whatwg-mimetype` |
| `whatwg-url` | `17.3.0` | development | `node_modules/whatwg-url` |
| `which` | `2.0.2` | development | `node_modules/which` |
| `why-is-node-running` | `2.3.0` | development | `node_modules/why-is-node-running` |
| `word-wrap` | `1.2.5` | development | `node_modules/word-wrap` |
| `xml-name-validator` | `5.0.0` | development | `node_modules/xml-name-validator` |
| `xmlchars` | `2.2.0` | development | `node_modules/xmlchars` |
| `yallist` | `3.1.1` | development | `node_modules/yallist` |
| `yaml` | `2.9.1` | development | `node_modules/yaml` |
| `yocto-queue` | `0.1.0` | development | `node_modules/yocto-queue` |
| `zod` | `4.6.7` | development | `node_modules/zod` |
| `zod-validation-error` | `4.0.2` | development | `node_modules/zod-validation-error` |

## Inventory input fingerprints

These SHA256 values identify the source inputs used above. The dependency guard checks this complete input set and regenerated npm/Python/Action/browser tables against source; refresh updates the inventory only after consistency checks pass. It does not certify hand-written explanations, image contents or deployment state.

| Input | SHA256 |
| --- | --- |
| [package.json](../package.json) | `a16dc3161ef41e62425d3b11ffe4521563b03c190be62cca6f55fa0735219301` |
| [package-lock.json](../package-lock.json) | `6002b13f224de7598ee66f2ec75fc4538ce7146a4fbd6da72de70feb6e53c21f` |
| [.nvmrc](../.nvmrc) | `68ca3fba3b7e864770cb61aeb306d4bd4354b68ab4dd38450860c5d823e42a53` |
| [.github/dependabot.yml](../.github/dependabot.yml) | `9d19275b4b5adc5b7c27af967b5c90299d983cd82799a04a638f1bf0e4024377` |
| [backend/app/main.py](../backend/app/main.py) | `7b9ea374c8cb72bc05628d492549caf3a23bfd2d662b3e01b06b3ccd2bb26ce5` |
| [backend/pyproject.toml](../backend/pyproject.toml) | `7e7f8ecb61923a310c66e6305af529fa765d3b0eb821e765b356f587fa0205ea` |
| [backend/requirements.lock](../backend/requirements.lock) | `72ee7b3b9db8309434df764342986ed08839f10065e59c042fc1aedf173cc153` |
| [backend/requirements-test.lock](../backend/requirements-test.lock) | `5131c4c4a34ded25c13eaccde573e772ca45834722a34f56ea855966782bf3f5` |
| [backend/Dockerfile](../backend/Dockerfile) | `9b2deb1e83fe88958bb8c1dd60dda678bc49d1e1760572d01b34362ed8c68541` |
| [backend/compose.yaml](../backend/compose.yaml) | `e51b5ad90deca4a8aa500128e864c63d1f6b8f1e14bc11bcdf008ffa10b180c7` |
| [backend/compose.browser.yaml](../backend/compose.browser.yaml) | `b0a7da6ed501b990f3536e3043b8a175fd53206d1e3d3fefcd744b9201f77a8a` |
| [backend/infrastructure/test-foundation.json](../backend/infrastructure/test-foundation.json) | `fc3671d622fce133ea5a2cec81d400e48de906269b2d61747aa61200b65bb5c1` |
| [scripts/prepare-browser-apt.py](../scripts/prepare-browser-apt.py) | `bc26db2b38b0d02f25ba40cbaf6c4d8f891745852eb3f466b2b9a61b047d117f` |
| [.github/workflows/aws-image-accept.yml](../.github/workflows/aws-image-accept.yml) | `ab1459cb32e4c045399da467a994541db386401095dfde72b1fc0e52ed8687f2` |
| [.github/workflows/aws-image.yml](../.github/workflows/aws-image.yml) | `33fc9cb60f10922f2da4816611be2fcfb5dcc8aa547c03eb23e0b3620d6d327b` |
| [.github/workflows/aws-maintenance.yml](../.github/workflows/aws-maintenance.yml) | `53cc80110cb358add91cb944586538e5b8fa692c913b54d33ef00337c356a562` |
| [.github/workflows/aws-private-runtime.yml](../.github/workflows/aws-private-runtime.yml) | `9e62d05b3a9378301311fd0b7559281bb148209487d53a281e795a9ac1b657ae` |
| [.github/workflows/aws-release-observe.yml](../.github/workflows/aws-release-observe.yml) | `9ad48f592989a8648dafa73c514055fe1b8a836d5e35b3db70247b70905d3702` |
| [.github/workflows/aws-release-prepare.yml](../.github/workflows/aws-release-prepare.yml) | `6c5bd3982584f1ba2b7ac8da52e675ce88017a7b8892dd55070a85ee92986dfe` |
| [.github/workflows/aws-release.yml](../.github/workflows/aws-release.yml) | `5dafe6879193fe561480abe8663008073ff02508dcaac2cb07464c0b89084540` |
| [.github/workflows/aws-rollout.yml](../.github/workflows/aws-rollout.yml) | `a180679d823012377e1dc1053d020018110d736ab80877c4726fa6fc3e5fa6f8` |
| [.github/workflows/aws-schema-probe.yml](../.github/workflows/aws-schema-probe.yml) | `b11febdb17b6a1f3fe7ce7db3c10ba536841f03f8ac55e1593bf01588bd27bda` |
| [.github/workflows/aws-schema-upgrade.yml](../.github/workflows/aws-schema-upgrade.yml) | `edec0c593fc9902dc275b8a2ad2b8dda9720ff8a95a56e81490a173794d6703d` |
| [.github/workflows/aws-test-hosting.yml](../.github/workflows/aws-test-hosting.yml) | `32ed25a8dfc2009b37736113104ada54255727f988c0ea54f16f98ea55402dff` |
| [.github/workflows/aws-verify.yml](../.github/workflows/aws-verify.yml) | `11fc66136ac01aa1c2ed93c56111e53be83509cdc867e4a1e978c4086f198697` |
| [.github/workflows/codeql.yml](../.github/workflows/codeql.yml) | `f273e0ef326ecef0a50a86e1c3542244dbd94bd13611df6eac50253f6c70f0bc` |
| [.github/workflows/infrastructure.yml](../.github/workflows/infrastructure.yml) | `dd2e7c7ed6840b7ba4369aa5ca1ddce347a152243a059e3efefc603babeaa644` |
| [.github/workflows/pages.yml](../.github/workflows/pages.yml) | `e587ecdaad3a5079ab263a7cacadb7e37dc4b5470804a865fd0e126c2c7ddcb8` |
| [.github/workflows/ui-visual.yml](../.github/workflows/ui-visual.yml) | `b771d2418f8c5b2a0718e8d9fdd00a8d59290ce43b08e2322b17ae12a9ac05d8` |
| [.github/workflows/verify.yml](../.github/workflows/verify.yml) | `4e565ce5b4f9f56af08861703af3fa7f3a2276b533f4702c2cdce3129ef3e399` |

Browser-source helper fingerprint: `scripts/prepare-browser-apt.py` SHA-256 `baed4e39f99a47bb2d247a2d7f3a855fd3873abeb45d7b86ca9c24551417b76f`. PR117 replaces the unreachable US regional archive with the official main archive; package suites, signing keys, runner label and Playwright version are unchanged.


The runtime RDS TLS trust file is [global-bundle.pem](../backend/app/certificates/global-bundle.pem), downloaded from the [AWS RDS global trust store](https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem) on15 November2026. SHA256: `90a6f1a7978a1b1b096dca6c57511ca48d3b8cf052f8e704baf358f34ea2f21b`;114 CA certificates, earliest expiry18 May2061. `app/managed_secrets.py` pins the bytes and retains hostname verification (`verify-full`). The global bundle replaces the Singapore-only runtime trust selection to permit configured commercial regions; this does not change Python/OS/browser requirements. Focused tests verify the bundle and altered-byte refusal; actual AWS endpoint TLS acceptance still requires the target rehearsal. The earlier regional file remains historical evidence, not the runtime trust selector.
