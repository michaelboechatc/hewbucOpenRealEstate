# W1 plan: the data model on Starter (Fri 6 Nov 2026)

Draft: [article.md](article.md). Tuesday follow-up: [followup-2026-11-10.md](followup-2026-11-10.md).

## Hook

"My first data model was wrong, and it took a full build to see why." An honest mistake (properties on Product, competing with the services catalogue for 25 fields) is more shareable than a clean diagram, and it sets up the real lesson.

## Angle

Not "here are my objects", but **how to choose objects when you can't create your own**: pick the standard object that *behaves* like the business thing, then spend the 25-field budget deliberately. Useful to any Starter admin, not only real estate.

## Outline

1. Hook + link back to last Friday's architecture post (2 short paragraphs)
2. The constraint: one custom object (taken), 25 fields, no code
3. The model in one picture: diagram + mapping table (business thing → object → why)
4. Why a property is an Asset: six standard fields that come free; screenshot of the property
5. Why Product became types and services: the mistake, the move, "choose by behaviour"
6. Portal ads as child Assets: hierarchy instead of a custom object; screenshot of related lists
7. Spending 25 fields: the budget table and five habits (standard first, checklists in one field, formulas, derive, files outside); what didn't make it
8. Where this model stops (honest limits)
9. What I'd tell a small business (4 bullets)
10. Next Friday (process) + CTA + hashtags

## Visuals

| # | File | Status |
|---|---|---|
| 1 | `data-model.png` (hero, 1600×900), source `data-model.svg` | Done. Same palette and type as `00-intro/architecture.svg`; includes field-budget bars |
| 2 | `property-details.png` | Done (frame from the intro GIF, 1316 px). Re-capture at 1440 px+ if time |
| 3 | `property-related.png` | Done (frame from the intro GIF) |
| 4 | Carousel (optional): 1 diagram, 2 mapping table, 3 "the mistake", 4 field budget, 5 five habits, 6 limits | Not made |
| 5 | Cover image like `00-intro/cover.png` | Not made; reuse `00-intro/cover.html` with a new title if wanted |

Render the diagram again after edits:

```sh
cd series/02-data-model
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars \
  --window-size=1600,900 --screenshot="$PWD/data-model.png" "file://$PWD/data-model.svg"
```

## CTA

- Ask for experiences: "how did you split your model on Starter / squeeze into 25 fields?" (comments, not likes).
- Ask to forward to someone running a small business on spreadsheets.

## Amplifiers

- Friday morning: send the ask template from the series plan to 3–5 people from the Amplifiers list, with the article link once live. Good fits this week: Salesforce admins and architects (the data-model angle speaks to them more than to business owners).
- Share in: Trailblazer Community (admins / SMB groups), r/salesforce (value first, link in a comment), Ohana Slack #admins if the rules allow.

## Friday routine

1. Log last week's metrics (intro) in the Articles DB before posting.
2. Publish the article (hero = data-model.png), then a short post linking to it.
3. Reply to every comment within an hour.
4. Ping amplifiers.
