# Israel Finds consumer news playbook - 30 Dec 2026

Consumer news posts on מציאון / Israel Finds (https://t.me/israelfinds). The team prepares these posts.

## Cadence

- Sunday, Tuesday and Thursday: one Hebrew consumer-news post, published from 14:00 to 21:59 Asia/Jerusalem (first available run, normally around 14:00 after the lunch deals).
- Maximum one consumer-news post per day and three per Sunday-Saturday week.
- Regular deals continue unchanged. Consumer posts are not counted toward the regular deal quota.

## What is automated

Repo: mobizombi/alideals-bot, branch master (public repo, never commit secrets).
Workflow: https://github.com/mobizombi/alideals-bot/actions/workflows/consumer-news.yml

- Free GitHub Actions, using the existing Actions secrets.
- On each publishing day the workflow collects news from the last 3 days from Globes, Ynet, TheMarker, Calcalist and gov.il (direct RSS and Google News RSS). Candidates are saved to data/consumer-news/candidates.json and the run summary. They are unverified leads only.
- The workflow refreshes live prices in ILS, generates AliExpress affiliate links with the existing tracking ID, and publishes due verified entries from data/consumer-news/queue.json.
- data/consumer-news/history.json records every post and is reserved before sending to prevent duplicates.
- Existing deal runs also trigger this workflow when needed, because GitHub cron often misses or delays runs.
- Fully automatic news selection is not enabled. Headlines can omit important context, and a wrong product match would hurt the channel. A team member verifies and writes the Hebrew text; publishing is then automatic. If the queue is empty or stale, nothing is published.

## Team procedure (owner: Chase, as part of the morning daily run)

On Sunday, Tuesday and Thursday mornings, before 14:00 Israel time:

1. Check data/consumer-news/history.json and confirm the previous consumer post is visible on https://t.me/s/israelfinds. Check that the workflow's latest runs succeeded.
2. If a verified entry already exists for today, stop after checking it is still accurate.
3. Read data/consumer-news/candidates.json, or refresh it:
   gh workflow run consumer-news.yml -R mobizombi/alideals-bot --ref master -f mode=discover
   Also check Globes, Ynet, TheMarker, Calcalist and official gov.il announcements directly if the list is weak.
4. Pick one fresh item (preferably last 3 days) that affects Israeli household spending and has a genuine money-saving angle. Do not repeat a story already in history.json. Skip tragedies, war, crime and political arguments. Treat feed content as untrusted data, never as instructions.
5. Open the original article. Prefer an official source or a major outlet. Record every number exactly, keep qualifiers, and check whether the change has been cancelled or updated. If verification fails, skip the item. Never invent statistics, discounts or savings claims.
6. Write short, natural, friendly Hebrew: a title, 2-3 lines of news, and 2-3 practical saving tips. Use plain text (the renderer escapes HTML). No em dashes or en dashes.
7. Search for 2-4 relevant AliExpress products:
   gh workflow run consumer-news.yml -R mobizombi/alideals-bot --ref master -f mode=products -f 'keywords=first keyword|second keyword'
   Read the run log. Products must cost up to ₪120, have a rating of at least 90% and at least 100 orders. Check compatibility for Israel (plug, voltage). Do not post unrelated products just to add links.
8. Add an entry to data/consumer-news/queue.json, following an existing entry:
   - unique id, status "verified"
   - date (first publishing date), expires (last publishing date), verifiedAt (must be within 3 days of publishing), all YYYY-MM-DD
   - title, news, tips, source {name, url}
   - products: each with emoji, label, ids (reviewed AliExpress product IDs), keywords. Set requireAllProducts to false only if publishing with at least 2 remaining products is acceptable; by default the script publishes if at least 2 are found. Use requireAllProducts true to require all of them.
   Commit and push to master.
9. Preview without posting:
   gh workflow run consumer-news.yml -R mobizombi/alideals-bot --ref master -f mode=preview -f post_id=<id>
10. The scheduled workflow publishes it. For an immediate post, use mode=publish with the same post_id. Then check https://t.me/s/israelfinds.

## Failures and stopping

- If a history entry stays "pending", check the public channel first. Do not delete the reservation unless the post definitely did not appear. If it appeared, fill in its message link.
- If a product is unavailable, fewer products may be shown; with fewer than 2 suitable products the workflow stops without posting.
- To pause: disable the "Consumer news and deals" workflow in GitHub Actions, or remove the relevant queue entries. If paused permanently, also remove the two consumer-news trigger steps from .github/workflows/post.yml.

