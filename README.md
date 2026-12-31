# Imaginary Market

A marketplace for digital goods with chats and a crypto wallet, as a web app and an Android app. One account opens all three parts:

1. **Buy & Sell**: gift cards, game top-ups, accounts, keys, subscriptions, skins, software licences. Independent sellers list them; buyers order, pay, and get the code or handover from the seller on their order page.
2. **Chats**: direct chats, groups with channels and roles, public channels, and a chat for every order.
3. **Wallet**: a crypto wallet whose keys never leave the person's own device.

It starts empty. Every listing, store, order, review and message comes from real accounts using the site.

```
web-app/                 the web app (React): all three parts, and the admin panel
android-app/             the Android app (Kotlin). Chats are native; Buy & Sell and the wallet's screens are the web app's
backend/
├─ market-backend/       accounts, shop, orders, payments, support, admin (Node, TypeScript)
└─ cpp-backend/          chats, groups, channels, wallets, app versions (C++, Drogon)

main-database/           the site's data, made by itself on the first start and never on GitHub: everything but the logins
credentials-database/    ... only the logins
media-storage/           ... only uploaded files
```

Both servers use the same databases and the same accounts. `backend/run.mjs` starts and stops them together.

## Run it

Needs Node 22 or newer, PostgreSQL 17 or newer (only installed: the site makes and starts its own databases), and for the C++ server a compiler with a few libraries. On Windows all of those come with [MSYS2](https://www.msys2.org); the exact list is at the top of `backend/build-chat.mjs`.

```powershell
npm --prefix backend run setup
```

```powershell
npm --prefix web-app install
```

```powershell
Copy-Item backend\.env.example backend\.env
```

Then start the backend and the web app, each in its own terminal:

```powershell
npm --prefix backend run dev
```

```powershell
npm --prefix web-app run dev
```

Then open http://localhost:5173.

- `setup` installs the market's packages and builds the C++ server. The first build takes a few minutes, later ones only what changed: `npm --prefix backend run build`.
- The first start makes `main-database` and `credentials-database`. Nothing has to be set up for them.
- `run dev` starts a server again when its files, or `.env`, change. A freshly built C++ server is picked up by itself.

### Make yourself an admin

Sign up on the site, then:

```powershell
npm --prefix backend run make-admin -- you@example.com
```

Then open http://localhost:5173/admin/login. The admin panel has its own sign-in and its own 12-hour session: signing in to the shop doesn't open it, and the shop doesn't link to it.

### Email verification codes

New accounts confirm their email with a 6-digit code before they can place orders or open a store. Set the `SMTP_*` lines in `backend\.env` to send the codes from a real mailbox (for a Hostinger business email: `smtp.hostinger.com`, port 465, the mailbox address and its password). Without `SMTP_HOST`, development prints each code in the backend's terminal instead. The backend logs whether it could sign in to the mail server.

## The Android app

Java, the Android SDK and Gradle's downloads live in one folder, `android-tools`, next to the project (or where `IM_ANDROID_TOOLS` says). With the site running:

```powershell
npm --prefix android-app run phone
```

This makes the app and opens it on a phone connected by cable with USB debugging on, or else on a pretend phone on this computer. `run apk` only makes the file, into `android-app/out`.

Without a cable, on a phone in the same home network: `npm --prefix android-app run wifi` makes the app for this computer's address and prints the page to download it from. Every run makes a newer version, and the app on the phone asks to update itself. It works while that command runs; the admin panel and the wallet stay on the computer. Windows' firewall has to let port 5174 in.

An app made for `http://localhost:5173` is for trying things out. The app for the real site needs its address (https) and your own signing key: `android-app/signing.example.properties` says how to make it. **Keep that key and its password safe**: phones only take updates that are signed with the same one.

### A new version for everybody

The site itself hands out the app and its updates. With the real site's settings and the site running:

```powershell
npm --prefix backend run app-release -- 1.1 "New: what is new" "Fixed: what works again"
```

It makes the app for `APP_ORIGIN`, puts it into `backend/cpp-backend/releases`, and checks that phones really get it. Apps that are open show the update within seconds. Add `--required` and older versions stop until they are updated. The `releases` folder has to be on the server that runs the site.

Notifications while the app is closed need a Firebase project of your own: `google-services.json` in `android-app/app`, and its key file as `IM_FCM_KEY` in `backend/.env`. Without them everything else works.

## How it works

| Part | What happens |
| --- | --- |
| Accounts | Email and password. Passwords are hashed with scrypt; sessions are an httpOnly cookie that stays until the person signs out (or is away for 400 days). Sign-up emails a 6-digit code (10 minutes, 5 tries) that must be entered before ordering or selling. The same session counts in the shop, in chats, in the wallet and in the Android app. |
| Selling | Any account can open a store at `/sell`, add listings with options, prices, stock and an image, and publish them. Listings start as drafts. |
| Buying | There is no cart: Buy now goes straight to checkout with the chosen quantity. Placing an order holds the stock for 30 minutes; unpaid orders are cancelled after that and the stock goes back. |
| Payment | USDT on BNB Smart Chain (BEP20), straight into the wallet set in **Admin → Payments**. No wallet is filled in by default, and until one is set nobody can pay. Simulated payments are available only with `NODE_ENV=test` and `PAYMENT_MODE=test`. The market refuses to start with test payments when `NODE_ENV=production`. |
| Delivery | Paid items appear under **Orders** in the seller dashboard. The seller enters the code or handover details, and only that buyer sees them. |
| Reviews | Only buyers whose item was delivered can review, once per product. |
| Admin | Approves stores, gives badges, takes down listings, suspends stores and accounts, answers support and order chats, closes groups, and sees every order. |

## Chats

- People are shown by their **username**, never by the name in their account.
- A first message goes to the receiver's **Message Requests**. Only the owner of an approved store that allows contact gets it straight away. Anybody can be restricted.
- **Groups** have text channels in categories, roles, permissions per channel, invitations and an invite link. **Channels** are for posts with reactions and comments. Public ones share one set of names with people and stores.
- A paid item gets a chat of its own with buyer and seller, opened from the order; a reported problem opens it by itself. The team isn't listed in it, but can read it and answer as "Imaginary Market" under **Admin → Order chats**. These chats can't be left or deleted.
- Admins see the names and numbers of groups and channels and can close one (**Admin → Chats**), but not what is said inside. In a closed one nothing new can be written.
- Someone muted can still write in order chats and to Support.
- Messages are stored on the server. There is no end-to-end encryption, and the app says so.
- The **Support** button is a separate chat with the team: no account needed, on every page, always in the same place.
- Not made yet: calls, voice messages, and files or photos in chats.

## Wallet

Wallets are made or brought in on the person's own device. The 12 words and private keys are locked there with the wallet's password and are never sent anywhere; the server keeps that locked copy, public addresses and history. Nobody, the team included, can open a wallet or bring back a lost password.

**The wallet uses real coins.** For now it only opens on the computer the servers run on (`wallet_local_only` in `backend/cpp-backend/config/config.json`); everybody else is told that it isn't open yet. Turn that off only when the site has https and you are ready for customers' money. `IM_WALLET_NETWORK=testnet` makes it work with worthless coins.

`backend/cpp-backend/relayer` is an optional extra server that pays network fees on BNB Smart Chain and takes them in USDT. It needs a wallet with BNB of its own and isn't started with the others; without it, fees are paid in the network's own coin.

This wallet has nothing to do with the marketplace's own payout wallet in **Admin → Payments**.

## Settings (`backend/.env`)

| Setting | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8787` | The market's port |
| `IM_HOST` | `127.0.0.1` | Where the market listens: only on this computer. `0.0.0.0` only if the web server runs on another one |
| `IM_CHAT_PORT` | `8788` | The chat server's port. It only answers on this computer; the web server passes `/v1` on to it |
| `APP_ORIGIN` | `http://localhost:5173` | The site's address. Requests that change data from any other origin are refused. |
| `MAIN_DATABASE_DIR`, `CREDENTIALS_DATABASE_DIR`, `MEDIA_DIR` | next to `backend` | Where the site's three data folders are |
| `MAIN_DATABASE_PORT`, `CREDENTIALS_DATABASE_PORT` | `5501`, `5502` | Only this computer can reach them |
| `IM_DATABASE_CONNECTIONS` | `6` | How many connections the chat server may open. The market opens up to 8 |
| `POSTGRES_BIN` | found by itself | The folder with PostgreSQL's programs |
| `PAYMENT_MODE` | `test` | `test` or `off`; used only while USDT is off |
| `WALLET_SECRET` | empty | 32+ random characters protecting the payout wallet and encrypted instant delivery stock. Keep this secret backed up for the lifetime of all orders. |
| `PROXY_HOPS` | `1` | Public proxies in front of the site that add to `X-Forwarded-For`: 1 for your own web server, 2 with a service such as Cloudflare before it. Wrong, and every visitor shows the proxy’s address |
| `BSC_RPC` | public nodes | BNB Smart Chain nodes, separated by commas. The first must allow `eth_getLogs` |
| `IM_WALLET_NETWORK` | `mainnet` | `testnet` for a wallet with worthless coins |
| `IM_FCM_KEY` | empty | Key file of your Firebase project, for notifications on phones |
| `NODE_ENV` | `development` | `production` for a live deployment |

`backend/.env.example` explains the rest (mail, inbox, backups).

## Scripts

| Script | What it does |
| --- | --- |
| `npm --prefix backend run dev` | Both servers, with restart on change |
| `npm --prefix backend start` | Both servers without watching |
| `npm --prefix backend run build` | Builds the C++ server |
| `npm --prefix backend run make-admin -- <email>` | Gives an account admin rights |
| `npm --prefix backend run backup` / `restore` | A locked copy of both databases, and back |
| `npm --prefix backend run app-release -- <version> "<notes>"` | Gives everybody a new version of the Android app |
| `npm --prefix backend/market-backend run typecheck` | TypeScript check of the market |
| `npm --prefix backend/market-backend test` | The market's tests |
| `npm --prefix web-app run dev` | Web app with hot reload |
| `npm --prefix web-app run build` | Type check, then the production build into `web-app/dist` and `dist-server` |
| `npm --prefix android-app run phone` / `apk` | The Android app, on a phone or as a file |

## Where things live

```
backend/market-backend/
├─ drizzle/              SQL migrations of the main database, applied at the start
├─ drizzle-credentials/  SQL migrations of the credentials database
└─ src/
   ├─ db/                schema and the database connection
   ├─ lib/               auth, catalog queries, orders, payments, photos, what the chat server is told
   ├─ routes/            auth, catalog, wishlist, orders, seller, support, admin; internal: what the chat server asks
   └─ scripts/           make-admin, backup, app-release
backend/cpp-backend/
├─ config/               networks and coins of the wallet, fixed settings
├─ relayer/              optional: pays network fees in USDT
├─ releases/             the Android app's versions
└─ src/
   ├─ core/              sessions, database, live connections, limits
   └─ features/          chats, buysell (wallet), users, app versions
web-app/src/
├─ pages/, components/   the shop, its header and the switch between the three parts
├─ chats/                Chats: direct, groups, channels, settings
├─ wallet/               Wallet, and the cryptography in the browser
├─ admin/                the admin panel, rendered on the server
├─ lib/host.ts           what the web app and the Android app tell each other
└─ styles/               design tokens and base styles
android-app/app/src/main/java/com/imaginarymarket/app/
├─ data/                 session, calls to the servers, live connection
├─ ui/                   chats, groups, settings; main/ShopLayer.kt shows the web app inside
└─ update/, alerts/      updates and notifications
```

The chat server asks the market who a cookie belongs to (`/internal/session`), so every rule about sessions, devices, mutes and suspensions exists once, in Node. Both share a key that `run.mjs` makes new on every start. Chat and wallet tables are in the schemas `chat` and `wallet`, everything else in `public`; a person's number there is `users.uid`. Chat ids are 64-bit numbers: always strings in JavaScript.

Brand and product names describe the listings only. No real logos are used.

## Photos, database and GitHub

**Photos.** An uploaded PNG, JPG or WebP (at most 1 MB when it reaches the server; pages and apps make bigger ones small before sending) is made small on our own server with [sharp](https://sharp.pixelplumbing.com) (open source) and saved as WebP, without the place and camera data phones add: products 1200 pixels a side plus a 600 pixel copy for cards, profile, store and group pictures 320 × 320, backgrounds 1600 × 500, banners 2000. Photos sent to Support keep up to 2400 pixels a side, so a phone screenshot stays readable. Quality is never lowered: a picture that is heavier than its kind may be is made a little smaller instead (`KINDS` in `backend/market-backend/src/lib/photos.ts`). A picture that can't be loaded shows “No image” (`web-app/src/components/Photo.tsx`). The web app, the Android app and the chat server all send pictures through this one place (`compress`). The browser or phone makes the picture small before it sends it (`web-app/src/lib/shrink.ts`, `SmallPhoto.kt`), and the server then only checks it; anything else it makes small itself, one picture for each processor at a time, while the others wait unread (`lib/queue.ts`), so a rush never fills the memory. They are kept in `media-storage/photos`; the original is never stored, and the database only holds the address. A photo that is replaced, or whose product, store or account is deleted, is removed from the storage at once.

Every upload is also written down in the table `photos`, with who sent it. **Manage → Photos** shows each stored picture, whose it is, where it is used, its size, and which ones nobody uses; there they can be deleted one by one or all unused ones together. The site cleans by itself too: uploads that were never saved go after a day, and a removal that failed is tried again every ten minutes. **Check storage** compares the list with what is really stored; pictures it only finds there are listed as unused but never removed by themselves.

Photos sent to **Support** (20 an hour and 60 a day per person) are deleted from the storage 24 hours after they were sent, and the message then says that the photo has expired.

**GitHub.** The root `.gitignore` keeps out the keys (`.env`, the app's signing key, Firebase files), the database, backups, uploads, built files and every picture except the logos and the small ones the wallet and the Android app are made with. A new site starts empty: no banner, category or product is built in, the admin adds them (banners in **Home layout**).

**The three data folders.** They are next to the code, not in it, and each stands alone:

| Folder | What is in it |
| --- | --- |
| `credentials-database/` | How people sign in: email, password hash, sessions, email codes, devices and places |
| `main-database/` | Everything else: people's public profiles, stores, products, orders, payments, support, chats, wallets (locked with their owners' passwords) |
| `media-storage/` | Uploaded files, made small, one folder for each kind (`photos/`) |

The two databases are Postgres servers of their own. `backend/databases.mjs` makes, starts and stops them; `password.txt` in each folder is its key. Someone has the same id in both (`accounts.id` and `users.id`), and `lib/accounts.ts` is the only place that writes both. If only one of the two folders came along in a move, the site refuses to start rather than locking everybody out.

**Moving to another server.**

1. Set `BACKUP_PASSWORD` in `backend/.env` and run `npm --prefix backend run backup`. It works while the site runs, but what is written afterwards is not in it: stop the site first for the real move.
2. Take along the file from `backups/`, the folder `media-storage`, and `backend/.env` (**`WALLET_SECRET` is only there**).
3. On the new server run `npm --prefix backend run restore -- <file>`. It makes the databases, and refuses ones that already have accounts in them.

With the same PostgreSQL version on the same kind of system, the stopped folders can simply be copied instead; not from Windows to Linux.

Run `backup` regularly and keep the files on another computer or drive. They are locked with `BACKUP_PASSWORD` (AES-256). Uploaded files are not in them.

## Going online

**On a server of its own** (Debian 13, 1 GB of memory is enough to start): clone the code into `/srv/imaginary-market/site` and run `deploy/setup.sh <domain>` as root. It installs what is needed, puts nginx in front and PM2 in charge. Then:

1. Put `backend/.env` there: `NODE_ENV=production`, `PAYMENT_MODE=off`, `APP_ORIGIN=https://<domain>`, SMTP, `WALLET_SECRET`, `BACKUP_PASSWORD`. Only the site's user may read it (`chmod 600`).
2. `sudo -iu imaginary bash /srv/imaginary-market/site/deploy/update.sh` builds and starts everything. The same command brings every later version from GitHub.
3. When the domain leads to the server: `certbot --nginx -d <domain> -d www.<domain> --redirect`. It renews itself.

| File in `deploy/` | What it does |
| --- | --- |
| `ecosystem.config.cjs` | What PM2 runs: `backend` (databases, market, chats) and `web` (pages rendered on the server) |
| `nginx.conf` | https, photos and files from the disk, limits per visitor |
| `backup.sh` | A locked backup every night, the last 14 stay. They are on the same disk: copy them elsewhere too |
| `health.sh` | Looks every minute whether everything answers, and restarts what hangs |

Look at it with `sudo -iu imaginary pm2 status`, or `pm2 logs`. What it has to keep to:

- One address for everything. The web server in front has to pass on `/api` and `/uploads` to the market, `/v1` (with WebSocket) to the chat server, and must **never** pass on `/internal`. Both servers listen on this computer only.
- `/` and `/admin` are rendered by a Node server (`web-app/admin-server.ts`); static hosting alone can't do that. Every other address gets `dist/index.html`. Keep signed-in answers private and uncached, and don't buffer the event streams.
- The web app and the Android app only accept `https` outside this computer. Set `NODE_ENV=production`, `APP_ORIGIN`, `PROXY_HOPS`, SMTP and the payout wallet first: **Admin → Overview → Take action** lists what is missing.
- Build the C++ server on the machine it runs on, and take the `releases` folder along.

## Account security

**Profile → Security → Devices** lists every device an account is signed in on, with its place, internet provider and address, the Android app included. A device that turns up in another region gets a new entry under the old one, which stays as it was. Entries are kept for 90 days. From there one device, all the others or every device can be signed out, and the password changed (which signs the others out). A signed-out page notices at once. **Sign out** also asks: this device or all of them.

- Places come from a file on the server (`@ip-location-db`, IP Geolocation by DB-IP), so no visitor's address is sent anywhere. The country is nearly always right, the city only close. On `localhost` there is no public address, so only the country shows, from the browser's time zone.
- "Looks like a VPN or proxy" is a hint, not proof: the network belongs to a company that rents out servers, or the device's clock belongs to another part of the world.
- The owner gets an email when a new device signs in, when a signed-in one turns up in a new country, and when the password changes: at most 8 a day.
- An admin session only works in the browser and system it was started in. Copied elsewhere, it ends.
- Passwords that are easy to guess are refused.
- Built pages carry a strict content policy (`vite.config.ts`): nothing from another site is loaded or sent anywhere, because the wallet's keys are in the page.

The city file is no longer updated on npm. When it gets too old, swap it for another one in `backend/market-backend/src/lib/geo.ts`.

## Admin workspace

Open `/admin/login`. Set `API_ORIGIN` and `CHAT_ORIGIN` for the web app's server if the two backends run somewhere other than `http://127.0.0.1:8787` and `http://127.0.0.1:8788`.

Configure SMTP in `backend/.env` for outbound mail. Set `IMAP_HOST` and optionally separate credentials as shown in `backend/.env.example`. Choose **Sync inbox** manually or enable **Sync every minute**. Both import text from the latest 50 inbox messages up to 2 MB each. Automatic sync is off by default. Attachments are omitted. Read status, stars and folders apply to the local copy only. Deleting is different: a message deleted for good (with **Delete forever**, **Empty Trash**, or auto-delete) is removed from the panel and, for synced mail, from the INBOX on the mail server too (flagged and expunged, so it doesn't land in the server's own Trash). **Auto-delete** covers every folder (Inbox, Sent, Starred, Archive and Trash): any message older than the chosen period, counted from when it was sent or received, is deleted for good. It is off by default and is set in hours (presets from 1 hour to 30 days, or any custom number of hours up to a year). Saving a period immediately deletes mail already older than it. If the mail server can't be reached, the cleanup keeps the affected messages and retries every minute.

### Buying: escrow or direct

- **Escrow** marks the payment as held until the buyer confirms. If the buyer does nothing for the check time (72 hours by default) after delivery, it is released to the seller. A reported problem stops that timer, and an admin decides in **Escrow**: pay the seller or refund the buyer.
- **Direct buy** counts as paid to the seller at once. Buyers see it marked as risky.
- Fees are a percentage of the sale, split equally between buyer and seller: 4% for the marketplace and 2% more for escrow by default. Change them in **Settings**. Placed orders keep the fees they were placed with.
- With USDT on, all money arrives in the marketplace's wallet. Escrow sales are owed to the seller once released, direct sales once delivered, refunds go back in full. An admin sends each one from **Payments**.
- The site has its own payout wallet, made once under **Payments → Set it up**. Its key is made on the server and stored encrypted with `WALLET_SECRET`; save the backup key offline. Pressing **Send now** signs and sends the transfer: the network fee is paid in BNB from that wallet and the same value in USDT comes off the receiver's money first. A transfer is written down before it leaves and only that same signed transfer is ever sent again, so a crash can't pay twice. **Take money out** moves only what isn't owed to anyone. Without this wallet, payouts are sent from a phone with a QR code.
- Orders paid with the test button move no money and create no payouts.
- **When payments go wrong.** Stock is reserved when the order is placed, before any money is sent, for 30 minutes (5 more for the chain). One person can have 5 unpaid orders. Every USDT transfer that arrives is written down once in `usdt_received`:
  - late: the order still goes through if it ran out of time less than a day ago, everything is in stock and nothing got dearer; otherwise all of it goes back. An order the buyer cancelled stays cancelled.
  - twice: the second transfer goes back.
  - wrong amount: it is listed under **Payments → Received** and kept out of the money you can take out, until the buyer names the transaction or you decide.
  - while BNB Smart Chain can't be read, unpaid orders with a payment address keep their stock.
  - a seller who can't deliver all of it refunds that part under **Orders**; an admin can refund anything undelivered under **Orders**, direct buys too.
  - refunds are listed by themselves, but like every payout they leave only when an admin presses **Send**.

### Badges, suspensions and moderation

- A store application asks for the country, state and city. Buyers see only the country. Stores that opened before this can add it once under **My store → Profile**.
- Seller Center → Sell creates an individual listing. The first submission requires a description. Admin → Shop → Approvals has the review conversation and decision for each listing. Listings already live at migration keep their approval. Changing the title, brand, region, platform, category or option identity returns a listing to draft. Pausing, changing the price and restocking keep approval. Deleted offers with orders retain their receipts.
- One shared USDT receiving address is configured under Admin → Wallet → Payments. Checkout requires payments enabled with a configured address. Instant delivery also requires the stable server-side `WALLET_SECRET`. One box holds one complete delivery. The server encrypts units and assigns them only when the payment transaction succeeds. Existing listings without saved units still need manual delivery. Prices are rounded to whole INR and converted for display.
- Account notices show recent changes. Admin → Users → Action history lists account, badge, store and listing changes recorded after migration.
- Approving a store only lets it sell. **Verified**, **Official seller**, **Premium seller** and **Best seller** are given by an admin, by hand, from **Stores → Badges** or the store page inside the signed-in panel.
- A storefront login gives no moderation access, even for an admin account. Sign in separately to the admin panel to manage products, stores, users and groups. The **Main site** view inside the panel uses the panel session.
- A suspended store and its products disappear, but it can still deliver the orders already paid for. A suspended account is signed out everywhere and its stores go with it; lifting it brings those stores back.
- Admin accounts can't be muted or suspended.

### Categories, support hours and deletion

- Only admins create categories, and a published offer needs one. Sellers apply under **My store → Categories**; admins approve, decline with a reason, chat or email from the **Categories** page.
- Support shows as online by hand or on a daily schedule (India time), set in **Support chat → Hours**. Each chat gets its own agent name, which can be changed for that chat.
- Sellers can delete a store and people can delete their account once their paid orders are finished. Order records and reviews stay, without the person's details.

### Daily operations

- The admin header keeps Overview, Orders, Escrow and Payments on the left, Support chat, Order chats, Chats and Mail on the right, and everything else in **Manage**. Overview starts with **Take action**: what still has to be set up (wallet, email, categories, backup key and so on), marked needed or optional, and gone once it is done. Then come distinct visiting browsers over seven days and users. **Payments** shows what is left with you, your profit after gas, and the gas money kept in USDT with the BNB it would buy; changing it into BNB is done by hand. Visits are recorded in hourly buckets.
- A visitor can have one pending or open support conversation per account or guest browser. Approve requests to begin messaging. Decline with an optional explanation, or close a conversation permanently. Pending and open threads expire after seven inactive days. A new request can reference a previous closed chat belonging to the same visitor.
- The red number on **Chats** in the header is the exact count of unread messages, on the web and on the phone, pushed live. Muted chats don't count.
- A seller can apply for additional stores from Seller Center. Each application has its own approval and question history. Approved stores appear on the seller's profile. Contact is off until enabled in that store's profile settings.
- **Manage → Home layout** previews 1440, 820 and 390 pixel widths. Home section order and visibility apply to all sizes. Banner height, slide crops, card sizing and product photo focus save by screen size. Grid widths are minimum widths. Card previews reuse catalog examples, including sample artwork if the shop is empty. Search a product to fine-tune its image on all card surfaces for that device. Click **Save layout** to publish.

## Good to know when changing things

**Tests.** Run them in `backend/market-backend` with `node --import tsx --test src/**/*.test.ts`. They use databases of their own in a temporary folder and never open your real data.

**Databases.** Migrations are written by hand (`drizzle/` and `drizzle-credentials/`, with an entry in their `meta/_journal.json`). The C++ server has none of its own: it uses what the market has prepared.

**Web app.**

- The profile is one list of folders everywhere: `web-app/src/lib/profileMenu.ts` for the shop and Chats' Settings, and a copy in the Android app's `SettingsScreen.kt`. Change both. What loads shows its own shape with a light passing over it (`chats/components/Skeleton`, `Skeleton.kt`); buttons and pulling down show the one ring (`Spinner.jsx`, `LoadingSpinner.kt`). The payout wallet has one copy for all pages (`lib/payoutWallet.ts`), and `me.changed` from the chat server tells every device that a name, photo or payout wallet changed.
- Vite allows one build per project at a time. The web app's build, its server part and the Android app's wallet run one after the other.
- `firstPage()` in `vite.config.ts` keeps everything the first page needs in one file. Split over several, the base styles would load last and undo what a page changes.
- Icons: solid shapes from Microsoft's Fluent UI System Icons (MIT) in `web-app/src/components/glyphs.ts`, their colours in `Icon.tsx`. The app's `res/drawable/ic_*.xml` hold the same paths; change both. Don't draw new ones by hand.
- The Support button never moves. Pages leave room for it instead: `--support-room` beside it, `--support-foot` under a page's end.
- Chats and the wallet are written without comments, semicolons and TypeScript, like the project they come from. The rest is TypeScript.

**Android app.**

- The page and the app talk through `web-app/src/lib/host.ts` and `ui/main/Shop.kt`. The app's own calls must send exactly the WebView's User-Agent (`Session.agent`): an admin session that turns up with another one is ended.
- `Session.agent` and `Session.jar` stay `lazy(LazyThreadSafetyMode.PUBLICATION)`; with a normal `lazy` the app locks up at the start.
- Both WebViews need `MATCH_PARENT` for width and height, or the page's `100dvh` is 0.
- A Compose `Dialog` is a window of its own: it hides the header and the Support button. Use a page (`Pane` in `MainScreen.kt`).
- Sizes in `dp` are scaled by `APP_SIZE_SCALE`. `Int.pageDp` gives the web app's real size.
