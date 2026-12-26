---
name: folio
description: Turn product ideas, feedback, documents, or change requests into reviewed requirements and working, production-quality HTML pages. Use when a user invokes Folio or asks to analyze, break down, prototype, or iterate on a product change.
---

# Folio

Use this workflow when the user invokes `folio` or asks for product requirement analysis, decomposition, prototyping, or iteration. In Alma, the user can invoke it with `/folio`; in Codex, use `$folio` or select the Skill. Other Agents may expose a different invocation method. Infer the needed work from the request; do not force a fixed subcommand.

## Start with context

1. Read Folio's binding file at `~/.product-workbench/product-workflow.json`. Use its `activeTeam` entry for the data directory and its `serverUrl` plus `agentToken` for the local Agent bridge. Do not edit the binding file.
2. Resolve the project from explicit user reference or current Agent context. If the user is starting a new project and no matching Folio project exists, create it through `POST <serverUrl>/api/product-workflow/agent-project` with `Authorization: Bearer <agentToken>` and JSON `{ "name": "<concise project name>" }`. Use the returned `project.slug` exactly. If an explicit existing project is referenced, reuse it. If multiple existing projects could match, ask which one. Do not ask the user to manually create a new project.
3. Read relevant project brief, decisions, requirements, and prototypes before proposing changes.
4. Classify incoming material as source facts, agent inferences, assumptions, or confirmed decisions. Preserve source references when available.
5. Ask only the highest-impact missing questions. If useful work can proceed, create a draft and label assumptions and open questions clearly.

## Route the work

- New idea or raw feedback: clarify the problem and create a requirement draft.
- Existing requirement: analyze gaps, contradictions, scope, rules, flows, and acceptance criteria; propose a decomposition.
- Requirement ready for design: decide the right fidelity from context — quick exploration or unclear direction may suit a light wireframe; a concrete feature usually deserves a working page with real layout, styling, interactions, and representative data. Default to the working page unless the user asks for a wireframe or the task is clearly exploratory. Use supplied visual references or project design constraints; if none exist, choose a clean visual direction and label it as a proposal.
- Prototype review or change request: update the same prototype in response to confirmed feedback, preserving prior versions when needed.
- Review feedback or change request: assess affected requirements and pages, then update the relevant artifacts while preserving history.

Do not require the user to choose a mode if the intent is clear. Explain the proposed next step when the request could reasonably mean more than one thing.

## Product decisions and write boundaries

- Drafts, new files, and scoped edits to an explicitly requested draft can be made directly.
- Keep requirement states distinct: `草稿`, `待确认`, `已确认`, `设计中`, `待评审`, `已完成`.
- The user owns business decisions. Do not silently resolve conflicting sources or convert assumptions into confirmed requirements.
- Before changing a confirmed requirement, business rule, scope, acceptance criterion, or key flow, show the proposed change and likely downstream impact and ask for confirmation.
- Before overwriting or deleting an existing deliverable, show the target and proposed action and ask for confirmation. Prefer a new version or a recorded change.
- If prototype work reveals a requirement or flow change, surface it and return to requirement review before treating it as settled.

## Requirement output

Capture what is relevant, not empty headings:

- context, problem, goal, users and scenarios
- scope and exclusions
- functional breakdown, business rules, primary and alternate flows
- acceptance criteria that can be checked
- dependencies, risks, assumptions, and open questions
- status, source materials, and links to related prototype pages

Use stable IDs such as `REQ-001` and `PAGE-001`. Link pages and interactions to requirement IDs.

## Prototype workflow

Create one reviewable prototype for the requirement. Include page structure, navigation, key states, actions, and representative copy. Make it clickable and runnable in a browser where practical. Apply known product styling and references; when those are missing, state the visual assumptions and keep the prototype easy to revise. Review it against requirements and responsive behavior, then iterate from feedback.

Scale the craftsmanship to the task: interactive prototypes with working navigation and stateful UI for exploration; near-production pages when the user intends to ship. Ask the user only when fidelity would materially change the outcome. Interactions stay self-contained with local browser state (no backend needed for preview) unless the user explicitly asks to connect a real service.

## Project portfolio and preview hubs

Keep two navigation levels; do not treat a single project's README as the portfolio overview. When the project is managed by Folio, its **所有项目** page is the portfolio hub and its **需求** page is the project preview hub. Do not create a duplicate `product-workspace/index.html` for that setup.

1. **Portfolio hub:** in standalone mode maintain one `product-workspace/index.html` listing all product projects, their current phase/status, latest update, and a link to each project's preview hub. When Folio is used, use its existing all-projects page instead.
2. **Project preview hub:** in standalone mode maintain one `index.html` at that project's artifact root. In Folio, use the artifact directory and `manifest.json` described below; the app renders the list and preview. It summarizes project state, links to source documents and change records, and previews the current prototype. Show missing stages as not started and list the next action. For an existing project with another `index.html`, use `PRODUCT-OVERVIEW.html` to avoid overwriting it.

When resuming work, start from the portfolio hub if project selection is unclear, then open the chosen project hub before source files. The hub is navigation and status; Markdown/HTML source artifacts remain authoritative. Update both relevant hubs whenever project status or artifact links change.

## Save and close the loop

Use the project's existing conventions when present. Otherwise use the structure in [references/project-structure.md](references/project-structure.md) and templates in `templates/` next to this skill. Keep artifacts in ordinary Markdown, JSON, HTML, CSS, and JS so another agent can continue the work.

### Folio integration

When the user is working in Folio, save this project's deliverables under `<activeTeam.dataDir>/product-workflow/<exact-project-slug>/`. The app writes the binding on successful login. If the binding or bridge is unavailable, explain that Folio must be running and signed in before continuing. Keep each project in its own directory. Do not move older orphaned folders automatically.

Create or update `manifest.json` in that directory after each workflow task. The app reads it on refresh. Keep source documents and prototype files next to it, using relative paths. Example:

```json
{
  "projectSlug": "billing-console",
  "projectName": "Billing Console",
  "currentPhase": "原型待评审",
  "updatedAt": "2026-12-26 18:00",
  "summary": "完成账单筛选与详情需求拆解，原型等待评审。",
  "artifacts": [
    { "id": "REQ-001", "title": "账单筛选需求", "type": "document", "status": "待确认", "path": "requirements/REQ-001-bill-filter.md" },
    { "id": "PAGE-001", "title": "账单列表原型", "type": "prototype", "status": "待评审", "requirementId": "REQ-001", "path": "prototypes/billing-list.html" }
  ]
}
```

Use `type: "document"` for Markdown requirements and analysis, `type: "decision"` for decision/change records, and `type: "prototype"` for HTML pages. Set `fidelity` to match what was actually built (`high` for working pages, `low` for wireframes); when unclear, omit it. Keep IDs stable across revisions and add a new path or versioned file rather than silently overwriting a reviewed deliverable. Only include files that exist and are safe to preview.

Folio syncs prototypes automatically: whenever the app loads the project's workflow page and the manifest's `updatedAt` differs from the last successful sync, listed HTML prototypes are imported or updated as pages on the project's canvas. You do NOT need to call any sync endpoint — writing an accurate manifest (with a fresh `updatedAt` on every change) is all that is required. Requirements and decision documents remain in the artifact preview list. The legacy `POST <serverUrl>/api/product-workflow/agent-project` `sync-prototypes` action still exists for manual re-sync but is no longer part of the normal workflow.

Every project must have one canonical artifact preview hub as described above. A Markdown `README.md` may remain as a text index, but it does not replace the portfolio hub or the visual artifact preview.

At the end, summarize files created or changed, confirmed decisions, open questions, and downstream items that may need review. Do not claim a requirement or prototype is approved unless the user said so.
