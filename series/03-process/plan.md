# W2 plan: the process on Starter (Fri 13 Nov 2026)

Draft: [article.md](article.md). Tuesday follow-up: [followup-2026-11-17.md](followup-2026-11-17.md).

## Hook

The expensive mistakes in a property deal happen at the end (a CPCV on a house with a lien, a deposit before AML), and they're process failures, not feature gaps. Sets up the article's one idea: **enforce the step you can't skip, guide the rest.**

## Angle

Not "here is my Path", but **how to make a process stick on a plan with 25 fields and no code**: guidance on the stage, 20 checks in 2 fields, one validation rule as the gate, flows for the "remember to" steps. Useful to any Starter admin; real estate is the example.

## Outline

1. Hook + link back to last Friday's data model (3 short paragraphs)
2. The deal in seven stages: table, agent vs system
3. Guidance on the Path
4. The checklist you can't skip: the PT checks table, multi-select + screen flow + formula + validation rule
5. Formulas: commission, VAT, effort rate
6. Flows instead of Apex: the three flows
7. Documents: what's not done yet; altaFlow e-signature test (honest)
8. Where this process stops
9. What I'd tell a small business (4 bullets)
10. Next Friday (integrations) + CTA question + hashtags

## Visuals

| # | File | Status |
|---|---|---|
| 1 | `deal-flow.png` (hero, 1600×900), source `deal-flow.svg` | To make. Same style as `../02-data-model/data-model.svg` |
| 2 | `path-guidance.png`: deal at Verification, guidance open | To capture (1440 px+) |
| 3 | `checklist.png`: purchase checklist half-ticked | To capture |
| 4 | `gate-error.png`: validation error moving to Contract Signed | To capture |
| 5 | Carousel (optional, 6 slides) | Not made |

## altaFlow (documents paragraph)

Design: `docs/e-signature.md` (mediation contract, Task → Lambda → altaFlow → File on the property). Blocked on a test workspace. Before publishing, make the paragraph match reality on the day: "testing" only if a workspace exists.

## CTA

- Question: "a rule in the system, or a person who signs off?" (comments, not likes).
- No repo link. If asked for the code: "It goes public on 4 Dec with an install guide."

## Amplifiers

Friday: ping 3–5 from the Amplifiers list. Good fits: admins and Flow builders (the "one gate, not ten" angle), plus PT real estate / proptech people for the checklist.

## Friday routine

1. Log W1 metrics in the Articles DB before posting.
2. Publish (hero = deal-flow.png), then a short post linking to it.
3. Reply to every comment within an hour.
4. Ping amplifiers; share in Trailblazer Community (admins / SMB), r/salesforce (link in comment).
