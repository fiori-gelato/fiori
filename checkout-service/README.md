Fiori checkout service (Cloudflare Worker "fiori-checkout").
Cloudflare redeploys it automatically whenever this folder changes on main.
The Yoco secret key lives only in Cloudflare (Settings > Variables and secrets > YOCO_SECRET_KEY), never in this repo.
To change the price per cup without touching code: add a PRICE_CENTS variable in Cloudflare (e.g. 5500 for R55).
