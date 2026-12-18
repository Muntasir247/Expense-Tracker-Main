<div align="center">
  <img src="assets/brand-logo.png" alt="Personal Expense Tracker Logo" width="84" height="84" />
  <h1>Personal Expense Tracker</h1>
  <p><strong>Track Expenses Easily</strong> — Real-time cash flow monitoring, dual-currency BDT ⇄ USD parity, multi-workspace ledgers, and isolated user accounts.</p>

  <p>
    <a href="https://personal-expense-tracker.xo.je/" target="_blank">
      <img src="https://img.shields.io/badge/Live_Demo-Visit_Site-10b981?style=for-the-badge" alt="Live Demo" />
    </a>
    <img src="https://img.shields.io/badge/PHP-8.x-777BB4?style=for-the-badge&logo=php&logoColor=white" alt="PHP" />
    <img src="https://img.shields.io/badge/JavaScript-ES6+-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black" alt="JavaScript" />
    <img src="https://img.shields.io/badge/Chart.js-Analytics-FF6384?style=for-the-badge&logo=chartdotjs&logoColor=white" alt="Chart.js" />
    <a href="LICENSE">
      <img src="https://img.shields.io/badge/License-MIT-blue?style=for-the-badge" alt="MIT License" />
    </a>
  </p>
</div>

---

## Screenshots

### Dashboard Overview & Collapsible Sidebar
![Dashboard Overview](assets/screenshots/dashboard-overview.png)

### Financial Trajectory Chart & Expense Ledger
![Analytics and Ledger](assets/screenshots/analytics-and-ledger.png)

---

## Features

- **Multi-User Account Isolation & Demo Sandbox**:
  - Sign up or sign in to sync your personal expenses, workspaces, and categories in a private server-side partition (`data/usr_<id>/`).
  - Passwords are stored using `password_hash()` / `password_verify()`, session tokens are validated via `X-Session-Token`, and direct HTTP access to `.json` data files is blocked via `.htaccess`.
  - Unauthenticated visitors can explore freely in **Demo Mode** backed by browser-local `localStorage` so visitors never overwrite each other's data.
  - Built-in IP-based rate limiting and payload size caps protect auth and save endpoints.
- **Dual-Currency Parity (BDT ⇄ USD)**:
  - Defaults to **BDT (`৳`)** with instant switching to **USD (`$`)** from the sidebar toggle.
  - Customize the exchange rate manually or fetch the live market `USD → BDT` rate with one click.
- **Multi-Workspace Pages**:
  - Organize expenses into separate ledgers (e.g., *Main Expenses*, *Personal*, *Business*) — create, rename, switch, or delete workspaces from the **Workspaces & Parity** modal.
- **Custom Category Management**:
  - Includes generalized defaults (*General*, *Food & Dining*, *Shopping*, *Bills & Utilities*, *Transport*, *Entertainment*, *Health*, *Business*, *Personal*) plus a **Manage Categories** modal to add or remove categories per account.
- **Financial Trajectory Analytics**:
  - Interactive **Chart.js** spline visualization tracking cumulative **Revenue**, **Outflow**, and **Net Balance** with one-click wave filters.
- **Cards & Pro Table Views + Search & Filters**:
  - Switch between **Cards** and **Pro Table** layouts, search in real time from the sidebar or filter bar, filter by category and date range, sort by date/profit/expense, and reset filters in one click.
- **Data Portability**:
  - Export any workspace to JSON or import an existing JSON backup at any time.
- **Responsive Design**:
  - Collapsible desktop icon-rail sidebar (`256px ↔ 84px`) and slide-in mobile/tablet navigation drawer.

---

## Tech Stack

- **Frontend**: HTML5, CSS3 (Responsive Dark UI), Vanilla JavaScript (ES6+), [Chart.js](https://www.chartjs.org/), [GSAP](https://greensock.com/gsap/), [Font Awesome 6](https://fontawesome.com/)
- **Backend**: PHP (`api.php` REST-style JSON API with file-based user partitioning & `LOCK_EX` writes)
- **Server Security**: Apache `.htaccess` rules blocking direct `.json` / `.lock` access

---

## Project Structure

```text
├── index.html          # Main application shell, modals, and developer footer
├── index.php           # No-cache entry wrapper for PHP hosting
├── style.css           # Responsive dark UI & collapsible sidebar styles
├── script.js           # Client state, Chart.js analytics, Demo sandbox & API client
├── api.php             # Auth, rate limiting, isolated user storage & category/page API
├── .htaccess           # Cache-control headers & JSON/lock file protection
├── deploy.py           # FTP deployment script with size verification
├── assets/             # App logo, favicons, and README screenshots
├── LICENSE             # MIT License
└── README.md           # Project documentation
```

---

## Local Setup

1. Clone the repository:
   ```bash
   git clone https://github.com/Muntasir247/Expense-Tracker-Main.git
   cd Expense-Tracker-Main
   ```
2. Start a local PHP server (PHP 8.0+ recommended):
   ```bash
   php -S localhost:8000
   ```
3. Open `http://localhost:8000` in your browser.

---

## Developer

**Muntasir Hossain**
- Portfolio: [https://muntasir-hossain.vercel.app/](https://muntasir-hossain.vercel.app/)
- GitHub: [https://github.com/Muntasir247](https://github.com/Muntasir247)

---

## License

This project is licensed under the [MIT License](LICENSE).
