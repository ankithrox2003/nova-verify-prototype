# Nova Renewal Rush — prototypes

Two static pages for the Nova Benefits founder's-office assignment, Renewal Rush 45K. GitHub Pages serves them from the `main` branch, root folder. There is no build step.

Live: https://ankithrox2003.github.io/nova-verify-prototype/ and /tracker/

## Employee verification

https://ankithrox2003.github.io/nova-verify-prototype/

A phone page an employee actually opens. They check the name, date of birth and family on a dummy record, see what share of their team has already finished, and HR downloads a clean CSV plus an exceptions file. Dummy data only.

## Ops pipeline tracker

https://ankithrox2003.github.io/nova-verify-prototype/tracker/

Pipeline ageing tracker for the ops team. It runs the same day-by-day capacity model as the sheet. Move the as-of day from 15 Feb to 1 Apr 2027 and it shows how many records sit at each stage, how long they have been sitting, and which green / amber / red rule fires. Plan defaults: 94 lives miss, the no-lever baseline misses 13,223, and contract cost is Rs 3,96,000 (10 associates, decided Mon 1 Mar). Deciding five days later (6 Mar) still gives 94 but leaves no buffer. 8 Mar gives 119. 11 Mar gives 146.

Change any input — headcount, error rate, insurer timing, contract hires, the five HR templates, automation, or the client schedule — and the outcome updates in the page. Reset to plan puts the defaults back. Baseline (no levers) turns the three levers off.

## Tests

```bash
node tests/model.test.mjs
```

The test runs the JavaScript model and checks it against the reference simulation: the plan and baseline headlines, the five-day-later hire, and every recorded input-change case, including the full daily series.

