# Example walkthrough

This is a fictional end-to-end dry run of the workflow, not an approved product decision.

## Input

“用户提交服务预约后，不知道处理到哪一步，经常打电话问。”

## What the workflow did

1. Classified the sentence as a problem report and captured it as the source.
2. Drafted the user, goal, scope, functional breakdown, and checkable acceptance criteria.
3. Marked unknown status rules, notifications, and help channel as open questions instead of inventing policy.
4. Created a clickable prototype path from appointment list to progress detail. The help and information actions show that their real behavior still needs confirmation.
5. Kept the prototype in draft because the flow and business rules are not confirmed.

## Review checklist

- Confirm or replace the sample status sequence.
- Decide whether cancellation, rescheduling, and notifications are in scope.
- Confirm what happens when progress data is missing or stale.
- Confirm the help channel and the “补充信息” interaction.

Open `prototype/index.html` in a browser to inspect the draft. No network or model call is needed for this example.
