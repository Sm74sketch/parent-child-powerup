# Parent & Child Cards — Trello Power-Up (Complete Package)

A complete, GitHub Pages-ready Trello Power-Up that creates parent-child card hierarchies, promotes child cards across boards and lists, uploads file attachments, provides a top-bar **Jobs table** overview modal with custom SVG icons, and returns completed child cards back inside their parent card.

## Included Files (15 Total)
- `manifest.json` — Power-Up manifest with custom SVG icon and all 7 capabilities enabled.
- `index.html` — Main iframe connector loaded by Trello.
- `client.js` — Registers `board-buttons` (top header link), `card-back-section`, `card-buttons`, `card-badges`, settings, and authorization.
- `board-table.html` — Full-screen **Jobs table** modal triggered by the top-bar header button.
- `section.html` & `section.js` — Card-back UI to create child cards, view parent links, and click **Completed** to return child cards inside their parent.
- `move.html` — Popup to move a child card to any open Trello board and list.
- `attach.html` — Popup to upload local file attachments directly onto a child card.
- `settings.html` & `auth.html` — API Key configuration and one-click Trello OAuth authorization.
- `icon-hierarchy-white.svg` & `icon-hierarchy-dark.svg` — Custom parent-child hierarchy icons for dark and light headers/cards.
- `icon-table-white.svg` & `icon-table-dark.svg` — Custom table/grid icons for the top-bar **Jobs table** button.
- `README.md` — Deployment and setup guide.

## Setup Instructions
1. Extract this ZIP archive and upload all 15 files into the **root** directory of a public GitHub repository.
2. Enable **GitHub Pages** (`Settings > Pages > Deploy from a branch > main / (root)`).
3. In `https://trello.com/power-ups/admin`, create a Power-Up pointing to `https://<username>.github.io/<repo-name>/index.html`.
4. Under **Capabilities**, toggle on: `Authorization status`, `Show authorization`, `Show settings`, `Board buttons`, `Card buttons`, `Card back section`, and `Card badges`.
5. Under **API Key**, generate a key and add `https://<username>.github.io` to **Allowed Origins**.
6. Add the Power-Up to your Trello board under **Power-Ups > Custom**, open any card, click **Setup / Authorize Hierarchy**, save your API Key, and authorize your account.
