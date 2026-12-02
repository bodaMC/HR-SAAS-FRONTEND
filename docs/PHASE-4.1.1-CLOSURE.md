# Phase 4.1.1 final owner policy — 2 December 2026

Prepared publication document; not copied into the owner repository.

HR Administrator and tenant System Super Admin accounts may correct approved leave and permissions retrospectively and cancel approved future leave. Employees may withdraw only their own pending requests. Backend capability flags determine visible actions; frontend code does not infer authority from role names.

The owner amendment in `scripts/e2e-phase411.mjs` expects HR cancellation actions for both past and future approved leave. Its previous hidden-action expectation is superseded. The UI already uses backend capabilities; only the acceptance assertion changed. JavaScript syntax passed. Owner functional UAT is accepted as reported; a complete browser rerun was not repeated for this assertion-only amendment.

Approved corrections require a reason and retain the original timeline. Modern posting-backed requests do not require manual settlement. Trusted request/type/step notification links, server read counts, bilingual content, project selection and source-specific administrative candidates retain the earlier verified behavior.

The backend closure document is the current shared policy reference. Older tenant-Super-User-only delivery wording is historical. The separate local report records current tenant prerequisites and publication verdict. Functional acceptance does not authorize commit, push or deployment.

Future publication should include the complete integrated Phase 4.1/4.1.1 application, acceptance scripts and reviewed documentation. Keep live environments, screenshots/private browser evidence, `.next`, dependencies and generated caches outside publication. Preserve AGENTS.md and unrelated owner edits for explicit review.
