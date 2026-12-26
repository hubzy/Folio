# Project files

Use an existing project layout when the user already has one. For a new project, this is a portable default:

```text
product-workspace/
  index.html                # portfolio hub for all product projects
  projects/
    <project-slug>/
      index.html            # project artifact preview hub
      project.md
      decisions.md
      requirements/
        REQ-001/
          requirement.md
          questions.md
      prototypes/
        REQ-001/
          index.html
      change-log.md
```

Keep source material or cite its file and section. Store prototypes as normal web files when possible. Keep one current prototype path per page and preserve reviewed changes through versioned files when needed. A page index can map `PAGE-001` to a requirement ID, file, state, and key interactions.

The portfolio `index.html` lists all projects and links to each project's artifact preview hub. Each project hub shows current phase/status, source artifact links (requirements, questions, decisions, change requests), a live preview or direct link to the current prototype, missing work, and the next action. Mark absent stages clearly; do not copy full specifications into the hubs. The source files remain authoritative. When working inside an existing repository, put these hubs under a dedicated product-workspace directory so they do not collide with its application `README.md` or `index.html`.

At minimum, a project brief records its name, goal, target users, constraints, and links to current work. A requirement records status, source, problem, goal, scenarios, scope, rules, flows, acceptance criteria, assumptions, questions, and prototype links. Decisions record date, decision, rationale, owner if known, and impacted requirements/pages. The change log records what changed and why.

Do not create every optional file for a small task. Start with the relevant artifact and add structure as the project grows.
