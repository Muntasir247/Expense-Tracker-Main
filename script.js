class ExpenseManager {
  constructor() {
    this.expenses = [];
    this.currentEditId = null;
    this.isBDT = true;
    this.exchangeRate = 130;
    this.pages = [];
    this.categories = [
      "General",
      "Food & Dining",
      "Shopping",
      "Bills & Utilities",
      "Transport",
      "Entertainment",
      "Health",
      "Business",
      "Personal",
    ];
    this.authToken = localStorage.getItem('expense_tracker_auth_token') || null;
    this.currentUser = { name: 'Demo', email: 'demo@guest.com', isDemo: true };
    this.currentPageId = localStorage.getItem('active_expense_page') || '';
    this.currentView = localStorage.getItem("expense_tracker_view") || "grid";
    this.authMode = "signin";
  }

  // Centralized API fetch with session token & automatic stale-session recovery
  async apiFetch(url, options = {}) {
    options.headers = options.headers || {};
    if (this.authToken) {
      options.headers['X-Session-Token'] = this.authToken;
    }
    const res = await fetch(url, options);
    if (res.status === 401 && this.authToken) {
      // Session expired or invalidated on server; clear stale token and fall back to Demo
      this.authToken = null;
      localStorage.removeItem('expense_tracker_auth_token');
      localStorage.removeItem('active_expense_page');
      this.currentUser = { name: 'Demo', email: 'demo@guest.com', isDemo: true };
      this.currentPageId = '';
      this.expenses = [];
      this.updateProfileUI();
      this.showToast('Session expired. Switched to Demo mode.', 'info');
    }
    return res;
  }

  async init() {
    try {
      await this.loadData();
    } catch (e) {
      console.error("loadData failed", e);
    }
    this.bindEvents();
    this.updateViewButtons();
    this.setTodayDate();
    this.render();
    this.updateSummary();
    this.updateHeroInfo();
    this.updateChart();
    this.initCardTilt();
    this.initEntranceAnimations();
    this.updateProfileUI();

    // Prompt login on first visit if user is not signed in
    if (this.currentUser?.isDemo && !sessionStorage.getItem("demo_prompt_dismissed")) {
      setTimeout(() => {
        if (this.currentUser?.isDemo) {
          this.openAuthModal();
        }
      }, 350);
    }
  }

  getDemoState() {
    try {
      const raw = localStorage.getItem("expense_tracker_demo_state");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.pages) && parsed.pageData) {
          return parsed;
        }
      }
    } catch (e) {}
    return null;
  }

  saveDemoState(state) {
    try {
      localStorage.setItem("expense_tracker_demo_state", JSON.stringify(state));
    } catch (e) {
      console.warn("Failed to persist demo state locally", e);
    }
  }

  // Load data from server (or local Demo sandbox if not signed in)
  async loadData() {
    try {
      if (!this.authToken) {
        const localDemo = this.getDemoState();
        if (localDemo) {
          this.pages = localDemo.pages;
          this.categories = Array.isArray(localDemo.categories) && localDemo.categories.length
            ? localDemo.categories
            : this.getDefaultCategories();
          if (!this.currentPageId || !this.pages.find((p) => p.id === this.currentPageId)) {
            this.currentPageId = this.pages[0]?.id || "default";
          }
          localStorage.setItem("active_expense_page", this.currentPageId);
          const pageObj = localDemo.pageData[this.currentPageId] || {
            expenses: [],
            settings: { isBDT: true, exchangeRate: 130 },
          };
          this.expenses = pageObj.expenses || [];
          this.isBDT = pageObj.settings?.isBDT !== undefined ? Boolean(pageObj.settings.isBDT) : true;
          this.exchangeRate = pageObj.settings?.exchangeRate || 130;
          this.currentUser = { name: "Demo", email: "demo@guest.com", isDemo: true };
          this.updateProfileUI();
        }
      }

      if (this.authToken || !this.getDemoState()) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        const url = "api.php" + (this.currentPageId ? "?page=" + encodeURIComponent(this.currentPageId) : "");
        let res = await this.apiFetch(url, { signal: controller.signal });
        if (res.status === 401 && !this.authToken) {
          res = await this.apiFetch("api.php", { signal: controller.signal });
        }
        clearTimeout(timeout);
        const data = await res.json();
        this.pages = data.pages || [];
        if (Array.isArray(data.categories) && data.categories.length > 0) {
          this.categories = data.categories;
        }
        this.expenses = data.expenses || [];
        if (data.currentPageId) {
          this.currentPageId = data.currentPageId;
        } else if (this.pages.length > 0 && (!this.currentPageId || !this.pages.find(p => p.id === this.currentPageId))) {
          this.currentPageId = this.pages[0].id;
        }
        localStorage.setItem('active_expense_page', this.currentPageId);
        if (data.settings) {
          this.isBDT = data.settings.isBDT !== undefined ? Boolean(data.settings.isBDT) : true;
          this.exchangeRate = data.settings.exchangeRate || 130;
        } else {
          this.isBDT = true;
        }
        if (data.user) {
          this.currentUser = data.user;
          this.updateProfileUI();
        }
        // Seed local Demo sandbox once from server's clean Demo state
        if (this.currentUser?.isDemo && !this.getDemoState()) {
          this.saveDemoState({
            pages: this.pages,
            categories: this.categories,
            pageData: {
              [this.currentPageId]: {
                expenses: this.expenses,
                settings: { isBDT: this.isBDT, exchangeRate: this.exchangeRate },
              },
            },
          });
        }
      }
    } catch (e) {
      console.error("Failed to load data from server", e);
      this.expenses = [];
    }

    try {
      const toggle = document.getElementById("currencyToggle");
      if (toggle) toggle.checked = this.isBDT;
      const rateInput = document.getElementById("exchangeRate");
      if (rateInput) rateInput.value = this.exchangeRate;
      this.updateCurrencySymbols();
      this.renderPageSelect();
      this.renderCategoryOptions();
    } catch (e) {
      console.error("Failed to update UI after load", e);
    }
  }

  // Save settings to server
  saveSettings() {
    this.saveData();
  }

  // Save data to server (or localStorage when in Demo mode)
  async saveData() {
    if (this.currentUser?.isDemo || !this.authToken) {
      const state = this.getDemoState() || {
        pages: this.pages.length ? this.pages : [{ id: "default", name: "Main Expenses" }],
        categories: this.categories,
        pageData: {},
      };
      state.pages = this.pages;
      state.categories = this.categories;
      state.pageData[this.currentPageId || "default"] = {
        expenses: this.expenses,
        settings: { isBDT: this.isBDT, exchangeRate: this.exchangeRate },
      };
      this.saveDemoState(state);
      return;
    }
    try {
      const res = await this.apiFetch("api.php?page=" + encodeURIComponent(this.currentPageId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expenses: this.expenses,
          settings: { isBDT: this.isBDT, exchangeRate: this.exchangeRate },
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        this.showToast(errData.error || "Failed to save data", "error");
      }
    } catch (e) {
      console.error("Failed to save data", e);
      this.showToast("Failed to save data", "error");
    }
  }

  // Set today's date as default
  setTodayDate() {
    const today = new Date().toISOString().split("T")[0];
    document.getElementById("date").value = today;
  }

  // Update currency symbols
  updateCurrencySymbols() {
    const symbols = document.querySelectorAll(".currency-symbol");
    const symbol = this.isBDT ? "৳" : "$";
    symbols.forEach((el) => (el.textContent = symbol));

    // Toggle body class for currency label highlighting
    document.body.classList.toggle("bdt", this.isBDT);
  }

  // Convert currency
  convertCurrency(amount, toBDT = null) {
    if (toBDT === null) {
      toBDT = this.isBDT;
    }
    if (toBDT) {
      return amount * this.exchangeRate;
    }
    return amount;
  }

  // Format currency with current settings
  formatCurrency(amount) {
    const convertedAmount = this.convertCurrency(amount);
    const symbol = this.isBDT ? "৳" : "$";
    const locale = this.isBDT ? "en-BD" : "en-US";

    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: this.isBDT ? "BDT" : "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
      .format(convertedAmount)
      .replace(symbol, symbol + " ");
  }

  // Update all currency displays
  updateAllCurrencyDisplays() {
    this.updateCurrencySymbols();
    this.render();
    this.updateSummary();
    this.showToast(`Currency changed to ${this.isBDT ? "BDT" : "USD"}`, "info");
  }

  // Calculate profit
  calculateProfit(expense, returns) {
    return returns - expense;
  }

  // Show toast notification with icon and spring entrance
  showToast(message, type = "info") {
    const toast = document.getElementById("toast");
    if (!toast) return;

    let iconHtml = '<i class="fas fa-circle-info"></i>';
    if (type === "success") iconHtml = '<i class="fas fa-circle-check"></i>';
    if (type === "error") iconHtml = '<i class="fas fa-triangle-exclamation"></i>';

    toast.innerHTML = `${iconHtml} <span>${this.escapeHtml(message)}</span>`;
    toast.className = `toast ${type}`;

    if (this._toastTimer) clearTimeout(this._toastTimer);

    toast.classList.add("show");

    this._toastTimer = setTimeout(() => {
      toast.classList.remove("show");
    }, 3200);
  }

  // Validate and sanitize input
  validateInput(value, type = "text") {
    if (type === "number") {
      const num = parseFloat(value);
      return isNaN(num) ? 0 : Math.max(0, num);
    }
    if (type === "text") {
      return value.trim().substring(0, 100); // Limit text length
    }
    return value;
  }

  // Switch between Grid Cards and Pro Table view
  switchView(view) {
    this.currentView = view;
    try {
      localStorage.setItem("expense_tracker_view", view);
    } catch (e) {}
    this.updateViewButtons();
    this.render();
  }

  // Update view toggle button states
  updateViewButtons() {
    const gridBtn = document.getElementById("viewGridBtn");
    const tableBtn = document.getElementById("viewTableBtn");
    if (gridBtn && tableBtn) {
      gridBtn.classList.toggle("active", this.currentView === "grid");
      tableBtn.classList.toggle("active", this.currentView === "table");
    }
  }

  // Fetch real-time market exchange rate from public API
  async fetchLiveExchangeRate() {
    const btn = document.getElementById("fetchRateBtn");
    if (btn) btn.classList.add("spinning");
    try {
      this.showToast("Fetching live USD ⇄ BDT rate...", "info");
      const res = await fetch("https://open.er-api.com/v6/latest/USD");
      if (!res.ok) throw new Error("Network response was not ok");
      const data = await res.json();
      if (data && data.rates && data.rates.BDT) {
        const liveRate = parseFloat(data.rates.BDT.toFixed(2));
        this.exchangeRate = liveRate;
        const rateInput = document.getElementById("exchangeRate");
        if (rateInput) rateInput.value = liveRate;
        this.saveSettings();
        this.updateHeroInfo();
        if (this.isBDT) {
          this.updateAllCurrencyDisplays();
        }
        this.showToast(`Live Rate Synced: 1 USD = ${liveRate} BDT`, "success");
      } else {
        throw new Error("BDT rate missing from response");
      }
    } catch (err) {
      console.error("Live exchange rate fetch failed", err);
      this.showToast("Could not fetch live rate. Please set manually.", "error");
    } finally {
      if (btn) btn.classList.remove("spinning");
    }
  }

  // Create high-density Pro Table HTML
  createExpenseTable(expenses) {
    const rows = expenses
      .map((expense, index) => {
        const category = expense.category || "General";
        const catSlug = category.toLowerCase().replace(/[^a-z0-9]/g, "-");
        const profitClass = expense.profit >= 0 ? "" : "loss";
        const profitSymbol = expense.profit >= 0 ? "+" : "";
        const formattedDate = this.formatLocalDate(expense.date);

        return `
          <tr data-id="${expense.id}" class="stagger-item" style="--stagger-i: ${index};">
            <td class="table-title-cell" title="${this.escapeHtml(expense.title)}">
              ${this.escapeHtml(expense.title)}
            </td>
            <td>
              <span class="category-chip cat-${catSlug}">${this.escapeHtml(category)}</span>
            </td>
            <td class="table-date-cell">${formattedDate}</td>
            <td class="table-num-cell text-right">${this.formatCurrency(expense.expense)}</td>
            <td class="table-num-cell text-right">${this.formatCurrency(expense.return)}</td>
            <td class="text-right">
              <span class="table-profit-badge ${profitClass}">
                ${profitSymbol}${this.formatCurrency(expense.profit)}
              </span>
            </td>
            <td class="text-center">
              <div class="table-actions-cell">
                <button class="table-btn-icon edit-icon" title="Edit" onclick="expenseManager.openEditModal('${expense.id}')">
                  <i class="fas fa-pen"></i>
                </button>
                <button class="table-btn-icon delete-icon" title="Delete" onclick="expenseManager.deleteExpense('${expense.id}')">
                  <i class="fas fa-trash"></i>
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    return `
      <table class="expenses-pro-table">
        <thead>
          <tr>
            <th>Title</th>
            <th>Category</th>
            <th>Date</th>
            <th class="text-right">Expense</th>
            <th class="text-right">Return</th>
            <th class="text-right">Net Profit</th>
            <th class="text-center">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
        </tbody>
      </table>
    `;
  }

  // Add new expense (with partial form support & category)
  addExpense(title, date, expense, returns, category = "General") {
    // Validate and sanitize inputs
    const validatedTitle = this.validateInput(title, "text");
    const validatedCategory = (category || "General").trim();
    let validatedExpense = this.validateInput(expense, "number");
    let validatedReturns = this.validateInput(returns, "number");
    const validatedDate = date || new Date().toISOString().split("T")[0];

    // Convert BDT to USD for storage if in BDT mode
    if (this.isBDT) {
      const rate = this.exchangeRate > 0 ? this.exchangeRate : 130;
      validatedExpense = validatedExpense / rate;
      validatedReturns = validatedReturns / rate;
    }

    // Handle partial form submission
    const expenseValue = validatedExpense || 0;
    const returnValue = validatedReturns || 0;
    const profit = this.calculateProfit(expenseValue, returnValue);

    const newExpense = {
      id: this.generateId(),
      title: validatedTitle || "Untitled Expense",
      category: validatedCategory,
      date: validatedDate,
      expense: expenseValue,
      return: returnValue,
      profit: profit,
      createdAt: new Date().toISOString(),
    };

    this.expenses.unshift(newExpense);
    this.saveExpenses();
    this.render();
    this.updateSummary();
    this.showToast("Expense added successfully!", "success");
  }

  // Update existing expense (with category)
  updateExpense(id, title, date, expense, returns, category = null) {
    const index = this.expenses.findIndex((e) => e.id === id);
    if (index !== -1) {
      // Validate and sanitize inputs - handle empty strings as 0
      const validatedTitle = this.validateInput(title, "text");
      const validatedCategory =
        category !== null ? category : this.expenses[index].category || "General";
      const validatedExpense =
        expense === "" || expense === null
          ? 0
          : this.validateInput(expense, "number");
      const validatedReturns =
        returns === "" || returns === null
          ? 0
          : this.validateInput(returns, "number");
      const validatedDate = date || this.expenses[index].date;

      // Always use the validated values (even if 0)
      const expenseValue = validatedExpense;
      const returnValue = validatedReturns;
      const profit = this.calculateProfit(expenseValue, returnValue);

      this.expenses[index] = {
        ...this.expenses[index],
        title: validatedTitle || this.expenses[index].title,
        category: validatedCategory,
        date: validatedDate,
        expense: expenseValue,
        return: returnValue,
        profit: profit,
        updatedAt: new Date().toISOString(),
      };

      this.saveExpenses();
      this.render();
      this.updateSummary();
      this.showToast("Expense updated successfully!", "success");
    }
  }

  // Delete expense with smooth exit animation
  async deleteExpense(id) {
    const confirmed = await this.showDialog({
      title: "Delete Expense",
      icon: "fa-trash-alt",
      message: "Are you sure you want to delete this expense? This action cannot be undone.",
      confirmText: "Delete",
      isDanger: true,
    });
    if (confirmed) {
      const cardEl = document.querySelector(`[data-id="${id}"]`);
      if (cardEl && typeof gsap !== "undefined") {
        gsap.to(cardEl, {
          scale: 0.82,
          opacity: 0,
          y: -14,
          duration: 0.28,
          ease: "power2.in",
          onComplete: () => {
            this.expenses = this.expenses.filter((e) => e.id !== id);
            this.saveExpenses();
            this.render();
            this.updateSummary();
            this.showToast("Expense deleted successfully!", "info");
          }
        });
      } else {
        this.expenses = this.expenses.filter((e) => e.id !== id);
        this.saveExpenses();
        this.render();
        this.updateSummary();
        this.showToast("Expense deleted successfully!", "info");
      }
    }
  }

  // Get filtered and sorted expenses
  getFilteredExpenses() {
    let filtered = [...this.expenses];

    // Search filter
    const searchTerm = document
      .getElementById("searchInput")
      .value.toLowerCase();
    if (searchTerm) {
      filtered = filtered.filter((expense) =>
        expense.title.toLowerCase().includes(searchTerm),
      );
    }

    // Category filter
    const categoryFilter = document.getElementById("categoryFilter")?.value || "all";
    if (categoryFilter && categoryFilter !== "all") {
      filtered = filtered.filter(
        (expense) => (expense.category || "General") === categoryFilter,
      );
    }

    // Date range filter
    const dateFrom = document.getElementById("dateFrom").value;
    const dateTo = document.getElementById("dateTo").value;
    if (dateFrom) {
      filtered = filtered.filter((expense) => expense.date >= dateFrom);
    }
    if (dateTo) {
      filtered = filtered.filter((expense) => expense.date <= dateTo);
    }

    // Sort
    const sortBy = document.getElementById("sortSelect").value;
    switch (sortBy) {
      case "newest":
        filtered.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        break;
      case "oldest":
        filtered.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
        break;
      case "date-asc":
        filtered.sort((a, b) => new Date(a.date) - new Date(b.date));
        break;
      case "date-desc":
        filtered.sort((a, b) => new Date(b.date) - new Date(a.date));
        break;
      case "highest-profit":
        filtered.sort((a, b) => b.profit - a.profit);
        break;
      case "highest-expense":
        filtered.sort((a, b) => b.expense - a.expense);
        break;
    }

    return filtered;
  }

  // Render expense cards with smooth stagger entrance
  render() {
    const container = document.getElementById("expensesContainer");
    const noExpenses = document.getElementById("noExpenses");
    const filtered = this.getFilteredExpenses();

    if (filtered.length === 0) {
      container.innerHTML = "";
      noExpenses.style.display = "block";
      if (typeof gsap !== "undefined") {
        gsap.fromTo(noExpenses, { opacity: 0, scale: 0.95 }, { opacity: 1, scale: 1, duration: 0.35, ease: "power2.out" });
      }
      return;
    }

    noExpenses.style.display = "none";
    if (this.currentView === "table") {
      container.className = "expenses-table-wrapper";
      container.innerHTML = this.createExpenseTable(filtered);
    } else {
      container.className = "expenses-grid";
      container.innerHTML = filtered
        .map((expense, idx) => this.createExpenseCard(expense, idx))
        .join("");
      this.initCardTilt();
    }

    this.animateCardsEntrance();
  }

  // Create expense card HTML
  createExpenseCard(expense, index = 0) {
    const profitClass = expense.profit >= 0 ? "" : "loss";
    const profitSymbol = expense.profit >= 0 ? "+" : "";
    const formattedDate = this.formatLocalDate(expense.date);

    const category = expense.category || "General";
    const catSlug = category.toLowerCase().replace(/[^a-z0-9]/g, "-");

    return `
      <div class="expense-card stagger-item" data-id="${expense.id}" style="--stagger-i: ${index};" data-tilt data-tilt-max="6" data-tilt-glare data-tilt-max-glare="0.12">
        <div class="card-top-row">
          <span class="category-chip cat-${catSlug}">${this.escapeHtml(category)}</span>
          <div class="expense-date">${formattedDate}</div>
        </div>
        <h3>${this.escapeHtml(expense.title)}</h3>
        <div class="expense-details">
          <p>
            <span class="label">Expense:</span>
            <span class="value">${this.formatCurrency(expense.expense)}</span>
          </p>
          <p>
            <span class="label">Return:</span>
            <span class="value">${this.formatCurrency(expense.return)}</span>
          </p>
          <p class="profit-row">
            <span class="label">Profit:</span>
            <span class="profit ${profitClass}">${profitSymbol}${this.formatCurrency(expense.profit)}</span>
          </p>
        </div>
        <div class="expense-actions">
          <button class="btn-edit" onclick="expenseManager.openEditModal('${expense.id}')">
            <i class="fas fa-edit"></i> Edit
          </button>
          <button class="btn-delete" onclick="expenseManager.deleteExpense('${expense.id}')">
            <i class="fas fa-trash"></i> Delete
          </button>
        </div>
      </div>
    `;
  }

  // Initialize 3D Card Tilt with specular glare
  initCardTilt() {
    if (typeof VanillaTilt === "undefined") return;
    try {
      const cards = document.querySelectorAll(
        ".kpi-card, .expense-card, .hero-showcase-card",
      );
      VanillaTilt.init(cards, {
        max: 8,
        speed: 400,
        glare: true,
        "max-glare": 0.16,
        scale: 1.02,
        perspective: 900,
      });
    } catch (e) {
      console.warn("Card tilt init failed", e);
    }
  }

  // Orchestrated GSAP Page Entrance Sequence
  initEntranceAnimations() {
    if (typeof gsap === "undefined") return;

    if (this._hasRunEntrance) return;
    this._hasRunEntrance = true;

    const tl = gsap.timeline({ defaults: { ease: "power3.out" } });

    tl.fromTo(".app-sidebar, .mobile-topbar", 
      { opacity: 0 }, 
      { opacity: 1, duration: 0.45 }
    );

    tl.fromTo([".hero-editorial-title", ".hero-editorial-subtitle"], 
      { y: 20, opacity: 0 }, 
      { y: 0, opacity: 1, duration: 0.55, stagger: 0.08 }, 
      "-=0.3"
    );

    tl.fromTo(".monument-balance-container", 
      { y: 30, scale: 0.96, opacity: 0 }, 
      { y: 0, scale: 1, opacity: 1, duration: 0.75, ease: "power3.out" }, 
      "-=0.35"
    );

    tl.fromTo(".satellite-card", 
      { y: 22, opacity: 0, scale: 0.96 }, 
      { y: 0, opacity: 1, scale: 1, duration: 0.55, stagger: 0.08, ease: "back.out(1.2)" }, 
      "-=0.45"
    );

    tl.fromTo(".analytics-chart-card", 
      { y: 26, opacity: 0 }, 
      { y: 0, opacity: 1, duration: 0.6 }, 
      "-=0.35"
    );

    tl.fromTo(".filter-glass-section", 
      { y: 18, opacity: 0 }, 
      { y: 0, opacity: 1, duration: 0.5 }, 
      "-=0.3"
    );
  }

  // Smooth Staggered Reveal for Cards or Table Rows
  animateCardsEntrance() {
    if (typeof gsap === "undefined") return;
    const items = document.querySelectorAll(".expense-card, .expenses-pro-table tbody tr");
    if (!items.length) return;

    gsap.fromTo(items, 
      { opacity: 0, y: 16, scale: 0.98 }, 
      { 
        opacity: 1, 
        y: 0, 
        scale: 1, 
        duration: 0.4, 
        stagger: Math.min(0.035, 0.6 / items.length), 
        ease: "power2.out",
        overwrite: "auto"
      }
    );
  }

  // Smooth Counter Roll-up Animation (GSAP Powered with RAF Fallback)
  animateCount(elementId, targetValue, isCurrency = true) {
    const el = document.getElementById(elementId);
    if (!el) return;

    const prevValue = el._currentValue !== undefined ? el._currentValue : 0;
    el._currentValue = targetValue;

    if (Math.abs(targetValue - prevValue) < 0.001) {
      if (isCurrency) {
        el.textContent = this.formatCurrency(targetValue);
      } else {
        const sign = targetValue > 0 ? "+" : "";
        el.textContent = `${sign}${targetValue.toFixed(1)}%`;
      }
      return;
    }

    if (typeof gsap !== "undefined") {
      if (el._countTween) el._countTween.kill();
      const obj = { val: prevValue };
      el._countTween = gsap.to(obj, {
        val: targetValue,
        duration: 0.85,
        ease: "power3.out",
        onUpdate: () => {
          if (isCurrency) {
            el.textContent = this.formatCurrency(obj.val);
          } else {
            const sign = obj.val > 0 ? "+" : "";
            el.textContent = `${sign}${obj.val.toFixed(1)}%`;
          }
        },
        onComplete: () => {
          if (isCurrency) {
            el.textContent = this.formatCurrency(targetValue);
          } else {
            const sign = targetValue > 0 ? "+" : "";
            el.textContent = `${sign}${targetValue.toFixed(1)}%`;
          }
          el._countTween = null;
        }
      });
      return;
    }

    const start = prevValue;
    const change = targetValue - start;
    const startTime = performance.now();
    const duration = 650;
    const easeOut = (t) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t));

    const step = (now) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const current = start + change * easeOut(progress);

      if (isCurrency) {
        el.textContent = this.formatCurrency(current);
      } else {
        const sign = current > 0 ? "+" : "";
        el.textContent = `${sign}${current.toFixed(1)}%`;
      }

      if (progress < 1) {
        requestAnimationFrame(step);
      } else {
        if (isCurrency) {
          el.textContent = this.formatCurrency(targetValue);
        } else {
          const sign = targetValue > 0 ? "+" : "";
          el.textContent = `${sign}${targetValue.toFixed(1)}%`;
        }
      }
    };

    requestAnimationFrame(step);
  }

  // Update Hero section telemetric tags (no-op after meta strip removal)
  updateHeroInfo() {}

  // ==========================================================================
  // Visual Financial Analytics Chart (Chart.js)
  // ==========================================================================
    updateChart() {
    const canvas = document.getElementById("performanceChart");
    const noData = document.getElementById("noChartData");
    if (!canvas || typeof Chart === "undefined") return;

    if (!this.expenses || this.expenses.length === 0) {
      canvas.style.display = "none";
      if (noData) noData.style.display = "flex";
      if (this.chartInstance) {
        this.chartInstance.destroy();
        this.chartInstance = null;
      }
      return;
    }

    canvas.style.display = "block";
    if (noData) noData.style.display = "none";

    // Sort transactions chronologically
    const sorted = [...this.expenses].sort(
      (a, b) => this.parseLocalDate(a.date) - this.parseLocalDate(b.date),
    );

    const labels = [];
    const cumulativeReturns = [];
    const cumulativeExpenses = [];
    const cumulativeProfits = [];
    let runReturn = 0;
    let runExpense = 0;
    let runProfit = 0;

    sorted.forEach((item) => {
      const d = this.parseLocalDate(item.date);
      const label = d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      });
      labels.push(label);

      const ret = this.convertCurrency(item.return || 0);
      const exp = this.convertCurrency(item.expense || 0);
      const prf = this.convertCurrency(item.profit || (item.return - item.expense) || 0);

      runReturn += ret;
      runExpense += exp;
      runProfit += prf;

      cumulativeReturns.push(parseFloat(runReturn.toFixed(2)));
      cumulativeExpenses.push(parseFloat(runExpense.toFixed(2)));
      cumulativeProfits.push(parseFloat(runProfit.toFixed(2)));
    });

    const symbol = this.isBDT ? "৳" : "$";
    const ctx = canvas.getContext("2d");

    // Luminous Ethereal Vertical Gradients
    const emeraldGradient = ctx.createLinearGradient(0, 0, 0, 320);
    emeraldGradient.addColorStop(0, "rgba(0, 245, 160, 0.38)");
    emeraldGradient.addColorStop(0.5, "rgba(0, 245, 160, 0.08)");
    emeraldGradient.addColorStop(1, "rgba(0, 245, 160, 0.0)");

    const cyanGradient = ctx.createLinearGradient(0, 0, 0, 320);
    cyanGradient.addColorStop(0, "rgba(56, 189, 248, 0.32)");
    cyanGradient.addColorStop(0.5, "rgba(56, 189, 248, 0.06)");
    cyanGradient.addColorStop(1, "rgba(56, 189, 248, 0.0)");

    const violetGradient = ctx.createLinearGradient(0, 0, 0, 320);
    violetGradient.addColorStop(0, "rgba(168, 85, 247, 0.32)");
    violetGradient.addColorStop(0.5, "rgba(168, 85, 247, 0.06)");
    violetGradient.addColorStop(1, "rgba(168, 85, 247, 0.0)");

    // Determine which datasets to show based on filter mode
    const mode = this.chartFilterMode || "all";
    const datasets = [];

    if (mode === "all" || mode === "revenue") {
      datasets.push({
        label: "Cumulative Revenue",
        data: cumulativeReturns,
        borderColor: "#00F5A0",
        backgroundColor: emeraldGradient,
        borderWidth: 3.2,
        pointBackgroundColor: "#07090E",
        pointBorderColor: "#00F5A0",
        pointBorderWidth: 3,
        pointRadius: sorted.length > 25 ? 3 : 5.5,
        pointHoverRadius: 9,
        pointHoverBackgroundColor: "#00F5A0",
        pointHoverBorderColor: "#FFFFFF",
        pointHoverBorderWidth: 3,
        tension: 0.45,
        cubicInterpolationMode: "monotone",
        fill: true,
      });
    }

    if (mode === "all" || mode === "expense") {
      datasets.push({
        label: "Cumulative Outflow",
        data: cumulativeExpenses,
        borderColor: "#38bdf8",
        backgroundColor: cyanGradient,
        borderWidth: 2.8,
        pointBackgroundColor: "#07090E",
        pointBorderColor: "#38bdf8",
        pointBorderWidth: 3,
        pointRadius: sorted.length > 25 ? 3 : 5.5,
        pointHoverRadius: 9,
        pointHoverBackgroundColor: "#38bdf8",
        pointHoverBorderColor: "#FFFFFF",
        pointHoverBorderWidth: 3,
        tension: 0.45,
        cubicInterpolationMode: "monotone",
        fill: true,
      });
    }

    if (mode === "all" || mode === "profit") {
      datasets.push({
        label: "Net Capital Trajectory",
        data: cumulativeProfits,
        borderColor: "#a855f7",
        backgroundColor: violetGradient,
        borderWidth: 2.6,
        borderDash: mode === "all" ? [4, 4] : [],
        pointBackgroundColor: "#07090E",
        pointBorderColor: "#a855f7",
        pointBorderWidth: 3,
        pointRadius: sorted.length > 25 ? 2.5 : 5,
        pointHoverRadius: 8.5,
        pointHoverBackgroundColor: "#a855f7",
        pointHoverBorderColor: "#FFFFFF",
        pointHoverBorderWidth: 3,
        tension: 0.45,
        cubicInterpolationMode: "monotone",
        fill: true,
      });
    }

    const chartConfig = {
      type: "line",
      data: {
        labels: labels,
        datasets: datasets,
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: {
          duration: 750,
          easing: "easeOutQuart",
        },
        interaction: {
          mode: "index",
          intersect: false,
        },
        plugins: {
          legend: {
            display: false,
          },
          tooltip: {
            backgroundColor: "rgba(12, 16, 26, 0.96)",
            titleColor: "#F1F5F9",
            bodyColor: "#94A3B8",
            borderColor: "rgba(0, 255, 136, 0.25)",
            borderWidth: 1,
            padding: 14,
            cornerRadius: 12,
            titleFont: {
              family: "'Plus Jakarta Sans', sans-serif",
              size: 13,
              weight: "700",
            },
            bodyFont: {
              family: "'Plus Jakarta Sans', sans-serif",
              size: 12,
            },
            callbacks: {
              label: (context) => {
                const val = context.parsed.y;
                return ` ${context.dataset.label}: ${symbol}${val.toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: {
              color: "rgba(255, 255, 255, 0.04)",
              drawBorder: false,
            },
            ticks: {
              color: "#64748B",
              font: {
                family: "'Plus Jakarta Sans', sans-serif",
                size: 11,
              },
              maxRotation: 0,
              maxTicksLimit: 9,
            },
          },
          y: {
            grid: {
              color: "rgba(255, 255, 255, 0.04)",
              drawBorder: false,
            },
            ticks: {
              color: "#64748B",
              font: {
                family: "'Plus Jakarta Sans', sans-serif",
                size: 11,
              },
              callback: (val) => {
                if (Math.abs(val) >= 1000) {
                  return symbol + (val / 1000).toFixed(1) + "k";
                }
                return symbol + val;
              },
            },
          },
        },
      },
    };

    if (this.chartInstance) {
      this.chartInstance.data = chartConfig.data;
      this.chartInstance.options = chartConfig.options;
      this.chartInstance.update();
    } else {
      this.chartInstance = new Chart(canvas, chartConfig);
    }
  }

  // Update summary dashboard
  // Update summary dashboard
  updateSummary() {
    const totalExpenses = this.expenses.reduce((sum, e) => sum + e.expense, 0);
    const totalReturns = this.expenses.reduce((sum, e) => sum + e.return, 0);
    const totalProfit = this.expenses.reduce((sum, e) => sum + e.profit, 0);

    // Smooth Animated Counter Roll-ups
    this.animateCount("totalExpenses", totalExpenses, true);
    this.animateCount("totalReturns", totalReturns, true);
    this.animateCount("totalProfit", totalProfit, true);

    // Update ROI / Margin with animation
    const roi = totalExpenses > 0 ? (totalProfit / totalExpenses) * 100 : 0;
    this.animateCount("roiMargin", roi, false);

    // Update Monumental Profit Badge
    const profitBadge = document.getElementById("profitBadge");
    const profitContainer = document.getElementById("profitKpiCard");

    if (totalProfit >= 0) {
      if (profitContainer) profitContainer.classList.remove("profit-negative");
      if (profitBadge) {
        profitBadge.className = "monument-badge";
        profitBadge.innerHTML = `<i class="fas fa-arrow-trend-up"></i> <span id="profitMarginText">+${roi.toFixed(1)}% NET SURPLUS</span>`;
      }
    } else {
      if (profitContainer) profitContainer.classList.add("profit-negative");
      if (profitBadge) {
        profitBadge.className = "monument-badge badge-deficit";
        profitBadge.innerHTML = `<i class="fas fa-arrow-trend-down"></i> <span id="profitMarginText">${roi.toFixed(1)}% NET DEFICIT</span>`;
      }
    }

    const statusText = document.getElementById("profitStatusText");
    if (statusText) {
      statusText.innerHTML = totalProfit >= 0
        ? '<i class="fas fa-coins text-emerald"></i> Real-time cumulative balance across active transactions'
        : '<i class="fas fa-triangle-exclamation text-rose"></i> Current expenditure exceeds returns across active ledger';
    }

    this.updateHeroInfo();
    this.updateChart();

    // Update Transaction Count in satellite card
    const countEl = document.getElementById("totalCount");
    if (countEl) {
      countEl.innerHTML = `<i class="fas fa-list-check"></i> ${this.expenses.length} item${this.expenses.length === 1 ? "" : "s"} recorded`;
    }
  }


  // Open add expense modal with fluid spring reveal
  openAddModal() {
    const modal = document.getElementById("addExpenseModal");
    if (modal) {
      modal.style.display = "flex";
      requestAnimationFrame(() => modal.classList.add("show"));
      this.setTodayDate();
      setTimeout(() => {
        document.getElementById("title")?.focus();
      }, 50);
    }
  }

  // Close add expense modal
  closeAddModal() {
    const modal = document.getElementById("addExpenseModal");
    if (modal) {
      modal.classList.remove("show");
      setTimeout(() => { modal.style.display = "none"; }, 250);
    }
  }

  // Open edit modal with fluid spring reveal
  openEditModal(id) {
    const expense = this.expenses.find((e) => e.id === id);
    if (expense) {
      this.currentEditId = id;
      document.getElementById("editId").value = id;
      document.getElementById("editTitle").value = expense.title;
      document.getElementById("editDate").value = expense.date;

      // Convert expense and return to currently selected currency for display in edit form
      const displayExpense = this.isBDT
        ? (expense.expense * this.exchangeRate).toFixed(2)
        : expense.expense.toFixed(2);
      const displayReturn = this.isBDT
        ? (expense.return * this.exchangeRate).toFixed(2)
        : expense.return.toFixed(2);

      document.getElementById("editExpense").value = displayExpense;
      document.getElementById("editReturn").value = displayReturn;

      const editCat = document.getElementById("editCategory");
      if (editCat) {
        editCat.value = expense.category || "General";
      }

      const modal = document.getElementById("editModal");
      if (modal) {
        modal.style.display = "flex";
        requestAnimationFrame(() => modal.classList.add("show"));
      }
    }
  }

  // Close edit modal
  closeEditModal() {
    const modal = document.getElementById("editModal");
    if (modal) {
      modal.classList.remove("show");
      setTimeout(() => { modal.style.display = "none"; }, 250);
    }
    this.currentEditId = null;
  }

  // Parse YYYY-MM-DD as local date to avoid UTC off-by-one shifts
  parseLocalDate(dateStr) {
    if (!dateStr || typeof dateStr !== "string") return new Date();
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
    if (match) {
      return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    }
    const parsed = new Date(dateStr);
    return isNaN(parsed.getTime()) ? new Date() : parsed;
  }

  formatLocalDate(dateStr) {
    return this.parseLocalDate(dateStr).toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  // Escape HTML & attribute quotes to prevent XSS
  escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = String(text ?? "");
    return div.innerHTML
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Generate unique ID
  generateId() {
    return Date.now().toString(36) + Math.random().toString(36).substr(2);
  }

  // Save expenses to server
  saveExpenses() {
    this.saveData();
  }

  // Export data to JSON
  exportData() {
    const data = {
      expenses: this.expenses,
      settings: {
        isBDT: this.isBDT,
        exchangeRate: this.exchangeRate,
      },
      exportDate: new Date().toISOString(),
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `expense-data-${new Date().toISOString().split("T")[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    this.showToast("Data exported successfully!", "success");
  }

  // Import data from JSON
  importData(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = JSON.parse(e.target.result);

        // Validate data structure
        if (data.expenses && Array.isArray(data.expenses)) {
          // Backup current data
          const backup = {
            expenses: [...this.expenses],
            settings: { isBDT: this.isBDT, exchangeRate: this.exchangeRate },
          };

          // Import normalized expenses
          this.expenses = data.expenses.map((item) => {
            const exp = Math.max(0, parseFloat(item.expense) || 0);
            const ret = Math.max(0, parseFloat(item.return) || 0);
            return {
              id: item.id || this.generateId(),
              title: this.validateInput(String(item.title || "Untitled Expense"), "text") || "Untitled Expense",
              category: String(item.category || "General").trim() || "General",
              date: item.date || new Date().toISOString().split("T")[0],
              expense: exp,
              return: ret,
              profit: this.calculateProfit(exp, ret),
              createdAt: item.createdAt || new Date().toISOString(),
            };
          });

          // Import settings if available
          if (data.settings) {
            this.isBDT = data.settings.isBDT !== undefined ? Boolean(data.settings.isBDT) : true;
            this.exchangeRate = parseFloat(data.settings.exchangeRate) || 130;
            const toggle = document.getElementById("currencyToggle");
            if (toggle) toggle.checked = this.isBDT;
            const rateInput = document.getElementById("exchangeRate");
            if (rateInput) rateInput.value = this.exchangeRate;
            this.updateCurrencySymbols();
          }

          this.saveData();
          this.render();
          this.updateSummary();

          this.showToast(
            `Imported ${data.expenses.length} expenses successfully!`,
            "success",
          );
        } else {
          throw new Error("Invalid data format");
        }
      } catch (error) {
        this.showToast(
          "Failed to import data. Please check the file format.",
          "error",
        );
        console.error("Import error:", error);
      }
    };

    reader.readAsText(file);
  }

  // Clear all data
  async clearAllData() {
    const confirmed = await this.showDialog({
      title: "Clear All Page Data",
      icon: "fa-triangle-exclamation",
      message: "Are you sure you want to delete all expenses on this page? This action cannot be undone.",
      confirmText: "Clear All",
      isDanger: true,
    });
    if (confirmed) {
      this.expenses = [];
      this.saveExpenses();
      this.render();
      this.updateSummary();
      this.showToast("All data cleared successfully!", "info");
    }
  }

  // ===== Page Management =====

  renderPageSelect() {
    const sel = document.getElementById("pageSelect");
    const current = this.currentPageId;
    if (sel) {
      sel.innerHTML = this.pages
        .map(
          (p) =>
            `<option value="${p.id}"${p.id === current ? " selected" : ""}>${this.escapeHtml(p.name)}</option>`,
        )
        .join("");
    }

    // Update Custom Workspace Dropdown
    const dropdownMenu = document.getElementById("pageDropdownMenu");
    const dropdownLabel = document.getElementById("pageDropdownLabel");
    const activePage = this.pages.find((p) => p.id === current) || this.pages[0];

    if (dropdownLabel && activePage) {
      dropdownLabel.textContent = activePage.name;
    }

    if (dropdownMenu) {
      dropdownMenu.innerHTML = this.pages
        .map(
          (p) => `
            <div class="custom-dropdown-item${p.id === current ? " active" : ""}" data-page-id="${p.id}">
              <span class="item-text">
                <i class="fas fa-folder item-icon"></i>
                ${this.escapeHtml(p.name)}
              </span>
              <i class="fas fa-check item-check"></i>
            </div>
          `
        )
        .join("");

      dropdownMenu.querySelectorAll(".custom-dropdown-item").forEach((item) => {
        item.addEventListener("click", (e) => {
          e.stopPropagation();
          const pageId = item.getAttribute("data-page-id");
          if (pageId) {
            this.switchPage(pageId);
            const container = document.getElementById("pageCustomDropdown");
            if (container) container.classList.remove("open");
            const trigger = document.getElementById("pageDropdownTrigger");
            if (trigger) trigger.setAttribute("aria-expanded", "false");
          }
        });
      });
    }
  }

  initCustomDropdowns() {
    const trigger = document.getElementById("pageDropdownTrigger");
    const dropdown = document.getElementById("pageCustomDropdown");
    if (!trigger || !dropdown) return;

    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = dropdown.classList.toggle("open");
      trigger.setAttribute("aria-expanded", isOpen ? "true" : "false");
    });

    document.addEventListener("click", (e) => {
      if (!dropdown.contains(e.target)) {
        dropdown.classList.remove("open");
        trigger.setAttribute("aria-expanded", "false");
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && dropdown.classList.contains("open")) {
        dropdown.classList.remove("open");
        trigger.setAttribute("aria-expanded", "false");
      }
    });
  }

  async switchPage(pageId) {
    if (pageId === this.currentPageId) return;
    this.currentPageId = pageId;
    localStorage.setItem('active_expense_page', pageId);
    await this.loadData();
    this.render();
    this.updateSummary();
    this.updateChart();
    this.initCardTilt();
  }

  async createPage(name) {
    name = name.trim();
    if (!name) {
      this.showToast("Please enter a page name", "error");
      return;
    }
    if (this.currentUser?.isDemo || !this.authToken) {
      const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "") + "_" + Date.now().toString(36);
      this.pages.push({ id, name, createdAt: new Date().toISOString() });
      const state = this.getDemoState() || { pages: this.pages, categories: this.categories, pageData: {} };
      state.pages = this.pages;
      state.pageData[id] = { expenses: [], settings: { isBDT: this.isBDT, exchangeRate: this.exchangeRate } };
      this.saveDemoState(state);
      this.renderPageSelect();
      this.showToast(`Page "${name}" created!`, "success");
      return;
    }
    try {
      const res = await this.apiFetch("api.php?action=create_page", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (data.success) {
        this.pages = data.pages;
        this.renderPageSelect();
        this.showToast(`Page "${name}" created!`, "success");
      } else {
        this.showToast(data.error || "Failed to create page", "error");
      }
    } catch {
      this.showToast("Failed to create page", "error");
    }
  }

  async renamePage(pageId, name) {
    name = name.trim();
    if (!name) {
      this.showToast("Please enter a page name", "error");
      return;
    }
    if (this.currentUser?.isDemo || !this.authToken) {
      const target = this.pages.find((p) => p.id === pageId);
      if (target) target.name = name;
      const state = this.getDemoState();
      if (state) {
        state.pages = this.pages;
        this.saveDemoState(state);
      }
      this.renderPageSelect();
      if (pageId === this.currentPageId) this.showToast(`Page renamed to "${name}"`, "success");
      return;
    }
    try {
      const res = await this.apiFetch("api.php?action=rename_page", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pageId, name }),
      });
      const data = await res.json();
      if (data.success) {
        this.pages = data.pages;
        this.renderPageSelect();
        if (pageId === this.currentPageId) {
          this.showToast(`Page renamed to "${name}"`, "success");
        }
      } else {
        this.showToast(data.error || "Failed to rename page", "error");
      }
    } catch {
      this.showToast("Failed to rename page", "error");
    }
  }

  async deletePage(pageId) {
    if (pageId === "default") {
      this.showToast("Cannot delete the default page", "error");
      return;
    }
    const page = this.pages.find((p) => p.id === pageId);
    const confirmed = await this.showDialog({
      title: "Delete Workspace",
      icon: "fa-trash-alt",
      message: `Are you sure you want to delete "${page ? page.name : pageId}" and all its recorded expenses?`,
      confirmText: "Delete Workspace",
      isDanger: true,
    });
    if (!confirmed) return;
    if (this.currentUser?.isDemo || !this.authToken) {
      if (this.pages.length <= 1) {
        this.showToast("Cannot delete the only remaining page", "error");
        return;
      }
      this.pages = this.pages.filter((p) => p.id !== pageId);
      const state = this.getDemoState();
      if (state) {
        state.pages = this.pages;
        delete state.pageData[pageId];
        this.saveDemoState(state);
      }
      if (this.currentPageId === pageId) {
        this.currentPageId = this.pages[0]?.id || "default";
        localStorage.setItem("active_expense_page", this.currentPageId);
        await this.loadData();
        this.render();
        this.updateSummary();
        this.updateChart();
      } else {
        this.renderPageSelect();
      }
      this.showToast("Page deleted", "info");
      return;
    }
    try {
      const res = await this.apiFetch("api.php?action=delete_page", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pageId }),
      });
      const data = await res.json();
      if (data.success) {
        this.pages = data.pages;
        if (this.currentPageId === pageId) {
          this.currentPageId = this.pages[0]?.id || "default";
          localStorage.setItem('active_expense_page', this.currentPageId);
          await this.loadData();
          this.render();
          this.updateSummary();
          this.updateChart();
        } else {
          this.renderPageSelect();
        }
        this.showToast("Page deleted", "info");
      } else {
        this.showToast(data.error || "Failed to delete page", "error");
      }
    } catch {
      this.showToast("Failed to delete page", "error");
    }
  }

  // Bind event listeners
  bindEvents() {
    // Chart filter pills
    try {
      document.querySelectorAll(".chart-filter-pill").forEach((pill) => {
        pill.addEventListener("click", (e) => {
          document.querySelectorAll(".chart-filter-pill").forEach((p) => p.classList.remove("active"));
          pill.classList.add("active");
          this.chartFilterMode = pill.getAttribute("data-mode") || "all";
          this.updateChart();
        });
      });
    } catch (e) {
      console.error("bind chartFilterPill", e);
    }



    this.initCustomDropdowns();
    // Form submission
    try {
      const el = document.getElementById("expenseForm");
      if (el)
        el.addEventListener("submit", (e) => {
          e.preventDefault();
          const title = document.getElementById("title").value;
          const date = document.getElementById("date").value;
          const expense = document.getElementById("expense").value;
          const returns = document.getElementById("return").value;
          const category = document.getElementById("category")?.value || "General";

          // Allow partial form submission - only title is required
          if (title || expense || returns) {
            this.addExpense(title, date, expense, returns, category);
            e.target.reset();
            this.setTodayDate(); // Reset to today's date
            this.closeAddModal();
          }
        });
    } catch (e) {
      console.error("bind expenseForm", e);
    }

    // Edit form submission
    try {
      const el = document.getElementById("editForm");
      if (el)
        el.addEventListener("submit", (e) => {
          e.preventDefault();
          const id = document.getElementById("editId").value;
          const title = document.getElementById("editTitle").value;
          const date = document.getElementById("editDate").value;

          // Get values from form and convert back to USD if in BDT mode
          let expense =
            parseFloat(document.getElementById("editExpense").value) || 0;
          let returns =
            parseFloat(document.getElementById("editReturn").value) || 0;

          // Convert back to USD for storage if currently in BDT mode
          if (this.isBDT) {
            const rate = this.exchangeRate > 0 ? this.exchangeRate : 130;
            expense = expense / rate;
            returns = returns / rate;
          }

          const category =
            document.getElementById("editCategory")?.value || "General";

          if (id) {
            this.updateExpense(id, title, date, expense, returns, category);
            this.closeEditModal();
          }
        });
    } catch (e) {
      console.error("bind editForm", e);
    }

    // Currency toggle
    try {
      const currencyToggle = document.getElementById("currencyToggle");
      const slider = document.querySelector(".slider");

      if (currencyToggle && slider) {
        slider.addEventListener("click", () => {
          currencyToggle.checked = !currencyToggle.checked;
          const event = new Event("change", { bubbles: true });
          currencyToggle.dispatchEvent(event);
        });

        currencyToggle.addEventListener("change", (e) => {
          console.log("Toggle changed to:", e.target.checked);
          this.isBDT = e.target.checked;
          this.saveSettings();
          this.updateAllCurrencyDisplays();
        });
      } else {
        console.error("Currency toggle elements not found");
      }
    } catch (e) {
      console.error("bind currencyToggle", e);
    }

    // Exchange rate change
    try {
      const el = document.getElementById("exchangeRate");
      if (el)
        el.addEventListener("input", (e) => {
          const rate = parseFloat(e.target.value);
          if (rate > 0 && rate <= 10000) {
            this.exchangeRate = rate;
            this.saveSettings();
            this.updateHeroInfo();
            if (this.isBDT) {
              this.updateAllCurrencyDisplays();
            }
          } else if (rate <= 0) {
            e.target.value = this.exchangeRate;
            this.showToast("Exchange rate must be greater than 0", "error");
          } else {
            this.showToast("Exchange rate seems too high", "error");
          }
        });
    } catch (e) {
      console.error("bind exchangeRate", e);
    }

    // Modal close and open buttons
    try {
      document.getElementById("openAddModalBtn")?.addEventListener("click", () => {
        this.closeSidebar();
        this.openAddModal();
      });
      document.getElementById("mobileAddModalBtn")?.addEventListener("click", () => {
        this.closeSidebar();
        this.openAddModal();
      });
      document.getElementById("emptyAddBtn")?.addEventListener("click", () => {
        this.openAddModal();
      });
      document.getElementById("closeAddModal")?.addEventListener("click", () => {
        this.closeAddModal();
      });
      document.getElementById("cancelAdd")?.addEventListener("click", () => {
        this.closeAddModal();
      });
      document.getElementById("addExpenseModal")?.addEventListener("click", (e) => {
        if (e.target === e.currentTarget) {
          this.closeAddModal();
        }
      });

      document.getElementById("closeEditModal")?.addEventListener("click", () => {
        this.closeEditModal();
      });
    } catch (e) {
      console.error("bind modal controls", e);
    }

    try {
      const el = document.getElementById("cancelEdit");
      if (el)
        el.addEventListener("click", () => {
          this.closeEditModal();
        });
    } catch (e) {
      console.error("bind cancelEdit", e);
    }

    // Close modal on outside click
    try {
      const el = document.getElementById("editModal");
      if (el)
        el.addEventListener("click", (e) => {
          if (e.target === e.currentTarget) {
            this.closeEditModal();
          }
        });
    } catch (e) {
      console.error("bind editModal", e);
    }

    // Search and filter
    try {
      document
        .getElementById("searchInput")
        ?.addEventListener("input", () => {
          this.render();
        });
    } catch (e) {
      console.error("bind searchInput", e);
    }
    try {
      document
        .getElementById("dateFrom")
        ?.addEventListener("input", () => {
          this.render();
        });
    } catch (e) {
      console.error("bind dateFrom", e);
    }
    try {
      document
        .getElementById("dateTo")
        ?.addEventListener("input", () => {
          this.render();
        });
    } catch (e) {
      console.error("bind dateTo", e);
    }
    try {
      document
        .getElementById("sortSelect")
        ?.addEventListener("change", () => {
          this.render();
        });
    } catch (e) {
      console.error("bind sortSelect", e);
    }

    // Category filter change
    try {
      document
        .getElementById("categoryFilter")
        ?.addEventListener("change", () => {
          this.render();
        });
    } catch (e) {
      console.error("bind categoryFilter", e);
    }

    // View Switcher (Cards vs Table)
    try {
      document.getElementById("viewGridBtn")?.addEventListener("click", () => {
        this.switchView("grid");
      });
      document.getElementById("viewTableBtn")?.addEventListener("click", () => {
        this.switchView("table");
      });
    } catch (e) {
      console.error("bind view switcher", e);
    }

    // Live Exchange Rate Fetcher
    try {
      document
        .getElementById("fetchRateBtn")
        ?.addEventListener("click", () => {
          this.fetchLiveExchangeRate();
        });
    } catch (e) {
      console.error("bind fetchRateBtn", e);
    }

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      try {
        if (e.key === "Escape") {
          if (document.getElementById("workspaceModal")?.classList.contains("show")) {
            this.closeSimpleModal("workspaceModal");
          }
          if (document.getElementById("dataModal")?.classList.contains("show")) {
            this.closeSimpleModal("dataModal");
          }
          if (document.getElementById("categoryModal")?.classList.contains("show")) {
            this.closeCategoryModal();
          }
          if (document.getElementById("editModal")?.classList.contains("show")) {
            this.closeEditModal();
          }
          if (document.getElementById("addExpenseModal")?.classList.contains("show")) {
            this.closeAddModal();
          }
          this.closeSidebar();
        }

        if ((e.ctrlKey || e.metaKey) && e.key === "n") {
          e.preventDefault();
          this.openAddModal();
        }

        if ((e.ctrlKey || e.metaKey) && e.key === "e") {
          e.preventDefault();
          this.exportData();
        }

        if ((e.ctrlKey || e.metaKey) && e.key === "i") {
          e.preventDefault();
          document.getElementById("importBtn")?.click();
        }

        if ((e.ctrlKey || e.metaKey) && e.key === "d") {
          e.preventDefault();
          this.clearAllData();
        }

        if ((e.ctrlKey || e.metaKey) && e.key === "/") {
          e.preventDefault();
          document.getElementById("searchInput")?.focus();
        }
      } catch (err) {
        console.error("keydown handler", err);
      }
    });

    // Form validation
    try {
      document
        .querySelectorAll('input[type="number"]')
        .forEach((input) => {
          input.addEventListener("input", (e) => {
            if (e.target.value < 0) {
              e.target.value = 0;
            }
          });
        });
    } catch (e) {
      console.error("bind number validation", e);
    }

    // Export/Import functionality
    try {
      document
        .getElementById("exportBtn")
        ?.addEventListener("click", () => {
          this.exportData();
        });
    } catch (e) {
      console.error("bind exportBtn", e);
    }
    try {
      document
        .getElementById("importBtn")
        ?.addEventListener("change", (e) => {
          const file = e.target.files[0];
          if (file) {
            this.importData(file);
          }
          e.target.value = "";
        });
    } catch (e) {
      console.error("bind importBtn", e);
    }
    try {
      document
        .getElementById("clearBtn")
        ?.addEventListener("click", () => {
          this.clearAllData();
        });
    } catch (e) {
      console.error("bind clearBtn", e);
    }

    // Page select change
    try {
      document
        .getElementById("pageSelect")
        ?.addEventListener("change", (e) => {
          this.switchPage(e.target.value);
        });
    } catch (e) {
      console.error("bind pageSelect", e);
    }

    // New page button
    try {
      document
        .getElementById("newPageBtn")
        ?.addEventListener("click", async () => {
          const name = await this.showDialog({
            title: "Create New Workspace",
            icon: "fa-folder-plus",
            message: "Enter a name for your new expense workspace:",
            isPrompt: true,
            placeholder: "e.g. Personal, Business, Travel...",
            confirmText: "Create",
          });
          if (name) this.createPage(name);
        });
    } catch (e) {
      console.error("bind newPageBtn", e);
    }

    // Rename page button
    try {
      document
        .getElementById("renamePageBtn")
        ?.addEventListener("click", async () => {
          const page = this.pages.find(
            (p) => p.id === this.currentPageId,
          );
          const name = await this.showDialog({
            title: "Rename Workspace",
            icon: "fa-pen-to-square",
            message: "Enter a new name for this workspace:",
            isPrompt: true,
            defaultValue: page ? page.name : "",
            placeholder: "Workspace name",
            confirmText: "Save Name",
          });
          if (name)
            this.renamePage(this.currentPageId, name);
        });
    } catch (e) {
      console.error("bind renamePageBtn", e);
    }

    // Delete page button
    try {
      document
        .getElementById("deletePageBtn")
        ?.addEventListener("click", () => {
          this.deletePage(this.currentPageId);
        });
    } catch (e) {
      console.error("bind deletePageBtn", e);
    }

    document.getElementById("resetFiltersBtn")?.addEventListener("click", () => {
      this.resetFilters();
      this.render();
      this.showToast("Filters reset", "info");
    });

    document.getElementById("bannerSignInBtn")?.addEventListener("click", () => {
      this.openAuthModal();
    });

    // Sidebar drawer, icon-rail collapse, search sync, & modal bindings
    try {
      const sidebar = document.getElementById("appSidebar");
      const collapseBtn = document.getElementById("sidebarCollapseBtn");
      const toggleBtn = document.getElementById("sidebarToggleBtn");
      const closeBtn = document.getElementById("sidebarCloseBtn");
      const backdrop = document.getElementById("sidebarBackdrop");

      // Restore desktop collapsed state
      if (localStorage.getItem("expense_tracker_sidebar_collapsed") === "true") {
        sidebar?.classList.add("collapsed");
        document.body.classList.add("sidebar-collapsed");
      }

      collapseBtn?.addEventListener("click", () => {
        const isCollapsed = sidebar?.classList.toggle("collapsed");
        document.body.classList.toggle("sidebar-collapsed", Boolean(isCollapsed));
        localStorage.setItem("expense_tracker_sidebar_collapsed", String(Boolean(isCollapsed)));
      });

      toggleBtn?.addEventListener("click", () => this.openSidebar());
      closeBtn?.addEventListener("click", () => this.closeSidebar());
      backdrop?.addEventListener("click", () => this.closeSidebar());

      // Sidebar search sync
      const sidebarSearchBox = document.getElementById("sidebarSearchBox");
      const sidebarSearchInput = document.getElementById("sidebarSearchInput");
      const mainSearchInput = document.getElementById("searchInput");

      sidebarSearchBox?.addEventListener("click", () => {
        if (sidebar?.classList.contains("collapsed")) {
          sidebar.classList.remove("collapsed");
          document.body.classList.remove("sidebar-collapsed");
          localStorage.setItem("expense_tracker_sidebar_collapsed", "false");
          setTimeout(() => sidebarSearchInput?.focus(), 150);
        }
      });

      sidebarSearchInput?.addEventListener("input", (e) => {
        if (mainSearchInput) {
          mainSearchInput.value = e.target.value;
          this.render();
        }
      });

      mainSearchInput?.addEventListener("input", (e) => {
        if (sidebarSearchInput && sidebarSearchInput.value !== e.target.value) {
          sidebarSearchInput.value = e.target.value;
        }
      });

      // Nav scroll links
      document.getElementById("navDashboardBtn")?.addEventListener("click", () => {
        this.closeSidebar();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });

      document.getElementById("navAnalyticsBtn")?.addEventListener("click", () => {
        this.closeSidebar();
        document.querySelector(".analytics-chart-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });

      // Workspaces & Rate modal
      document.getElementById("openWorkspaceModalBtn")?.addEventListener("click", () => {
        this.closeSidebar();
        this.openSimpleModal("workspaceModal");
      });
      document.getElementById("closeWorkspaceModal")?.addEventListener("click", () => this.closeSimpleModal("workspaceModal"));
      document.getElementById("doneWorkspaceBtn")?.addEventListener("click", () => this.closeSimpleModal("workspaceModal"));
      document.getElementById("workspaceModal")?.addEventListener("click", (e) => {
        if (e.target === e.currentTarget) this.closeSimpleModal("workspaceModal");
      });

      // Data & Backup modal
      document.getElementById("openDataModalBtn")?.addEventListener("click", () => {
        this.closeSidebar();
        this.openSimpleModal("dataModal");
      });
      document.getElementById("closeDataModal")?.addEventListener("click", () => this.closeSimpleModal("dataModal"));
      document.getElementById("doneDataBtn")?.addEventListener("click", () => this.closeSimpleModal("dataModal"));
      document.getElementById("dataModal")?.addEventListener("click", (e) => {
        if (e.target === e.currentTarget) this.closeSimpleModal("dataModal");
      });

      const openCatBtn = document.getElementById("openCategoryModalBtn");
      const closeCatBtn = document.getElementById("closeCategoryModal");
      const doneCatBtn = document.getElementById("doneCategoryBtn");
      const catModal = document.getElementById("categoryModal");
      const catForm = document.getElementById("categoryForm");

      openCatBtn?.addEventListener("click", () => {
        this.closeSidebar();
        this.openCategoryModal();
      });
      closeCatBtn?.addEventListener("click", () => this.closeCategoryModal());
      doneCatBtn?.addEventListener("click", () => this.closeCategoryModal());
      catModal?.addEventListener("click", (e) => {
        if (e.target === catModal) this.closeCategoryModal();
      });
      catForm?.addEventListener("submit", (e) => {
        e.preventDefault();
        const input = document.getElementById("newCategoryInput");
        if (input && input.value.trim()) {
          this.addCategory(input.value.trim());
          input.value = "";
        }
      });
    } catch (e) {
      console.error("bind sidebar & categories", e);
    }

    // Profile Management & Authentication bindings
    try {
      const chipBtn = document.getElementById("profileChipBtn");
      const chipWrap = document.getElementById("profileChipWrap");
      const openModalBtn = document.getElementById("openAuthModalBtn");
      const closeModalBtn = document.getElementById("closeAuthModalBtn");
      const cancelAuthBtn = document.getElementById("cancelAuthBtn");
      const authModal = document.getElementById("authModal");
      const tabSignIn = document.getElementById("tabSignIn");
      const tabSignUp = document.getElementById("tabSignUp");
      const nameGroup = document.getElementById("nameGroup");
      const submitBtnText = document.getElementById("submitAuthBtnText");
      const authTitle = document.getElementById("authModalTitle");
      const authForm = document.getElementById("authForm");
      const togglePwdBtn = document.getElementById("togglePwdBtn");
      const pwdInput = document.getElementById("authPasswordInput");
      const logoutBtn = document.getElementById("logoutBtn");

      // Toggle dropdown menu
      chipBtn?.addEventListener("click", (e) => {
        e.stopPropagation();
        chipWrap?.classList.toggle("open");
      });

      // Close dropdown when clicking outside
      document.addEventListener("click", (e) => {
        if (!chipWrap?.contains(e.target)) {
          chipWrap?.classList.remove("open");
        }
      });

      // Open Modal
      openModalBtn?.addEventListener("click", () => {
        this.openAuthModal();
      });

      // Close Modal
      closeModalBtn?.addEventListener("click", () => this.closeAuthModal());
      cancelAuthBtn?.addEventListener("click", () => this.closeAuthModal());
      authModal?.addEventListener("click", (e) => {
        if (e.target === authModal) this.closeAuthModal();
      });

      // Tabs
      tabSignIn?.addEventListener("click", () => {
        this.authMode = "signin";
        tabSignIn.classList.add("active");
        tabSignUp?.classList.remove("active");
        if (nameGroup) nameGroup.style.display = "none";
        if (submitBtnText) submitBtnText.textContent = "Sign In";
        if (authTitle) authTitle.textContent = "Sign In to Profile";
        if (pwdInput) pwdInput.removeAttribute("minlength");
        const err = document.getElementById("authErrorMsg");
        if (err) err.style.display = "none";
      });

      tabSignUp?.addEventListener("click", () => {
        this.authMode = "signup";
        tabSignUp.classList.add("active");
        tabSignIn?.classList.remove("active");
        if (nameGroup) nameGroup.style.display = "block";
        if (submitBtnText) submitBtnText.textContent = "Create Profile & Enter";
        if (authTitle) authTitle.textContent = "Create Dummy Profile";
        if (pwdInput) pwdInput.setAttribute("minlength", "6");
        const err = document.getElementById("authErrorMsg");
        if (err) err.style.display = "none";
      });

      // Toggle Password
      togglePwdBtn?.addEventListener("click", () => {
        if (!pwdInput) return;
        const isPwd = pwdInput.type === "password";
        pwdInput.type = isPwd ? "text" : "password";
        togglePwdBtn.innerHTML = isPwd ? '<i class="fas fa-eye-slash"></i>' : '<i class="fas fa-eye"></i>';
      });

      // Submit Auth Form
      authForm?.addEventListener("submit", (e) => {
        e.preventDefault();
        const email = document.getElementById("authEmailInput")?.value.trim();
        const password = document.getElementById("authPasswordInput")?.value;
        const name = document.getElementById("authNameInput")?.value.trim();

        if (this.authMode === "signup") {
          this.signup(email, password, name);
        } else {
          this.login(email, password);
        }
      });

      // Logout
      logoutBtn?.addEventListener("click", () => {
        this.logout();
      });

    } catch (e) {
      console.error("bind profileAuth", e);
    }
  }
  // ==========================================================================
  // Profile Management & Authentication System
  // ==========================================================================

  updateProfileUI() {
    const dispName = document.getElementById("profileDisplayName");
    const indicator = document.getElementById("profileStatusIndicator");
    const badgeText = document.getElementById("profileBadgeText");
    const emailText = document.getElementById("profileEmailText");
    const authAction = document.getElementById("authActionText");
    const logoutBtn = document.getElementById("logoutBtn");
    const syncBanner = document.getElementById("authSyncBanner");

    if (this.currentUser.isDemo) {
      if (syncBanner) syncBanner.style.display = "flex";
      if (dispName) dispName.textContent = "Demo";
      if (indicator) {
        indicator.className = "profile-status-indicator";
      }
      if (badgeText) {
        badgeText.textContent = "Guest Mode";
        badgeText.className = "profile-menu-badge";
      }
      if (emailText) emailText.textContent = "Demo Sandbox";
      if (authAction) authAction.textContent = "Switch / Sign In";
      if (logoutBtn) logoutBtn.style.display = "none";
    } else {
      if (syncBanner) syncBanner.style.display = "none";
      if (dispName) dispName.textContent = this.currentUser.name;
      if (indicator) {
        indicator.className = "profile-status-indicator status-active";
      }
      if (badgeText) {
        badgeText.textContent = "Personal Ledger Active";
        badgeText.className = "profile-menu-badge badge-authenticated";
      }
      if (emailText) emailText.textContent = this.currentUser.email;
      if (authAction) authAction.textContent = "Switch Profile";
      if (logoutBtn) logoutBtn.style.display = "flex";
    }
  }

  getDefaultCategories() {
    return [
      "General",
      "Food & Dining",
      "Shopping",
      "Bills & Utilities",
      "Transport",
      "Entertainment",
      "Health",
      "Business",
      "Personal",
    ];
  }

  resetFilters() {
    const search = document.getElementById("searchInput");
    const sidebarSearch = document.getElementById("sidebarSearchInput");
    const cat = document.getElementById("categoryFilter");
    const from = document.getElementById("dateFrom");
    const to = document.getElementById("dateTo");
    if (search) search.value = "";
    if (sidebarSearch) sidebarSearch.value = "";
    if (cat) cat.value = "all";
    if (from) from.value = "";
    if (to) to.value = "";
  }

  async login(email, password) {
    const errBox = document.getElementById("authErrorMsg");
    const submitBtn = document.getElementById("submitAuthBtn");
    if (errBox) errBox.style.display = "none";
    if (submitBtn) submitBtn.disabled = true;

    try {
      const res = await fetch("api.php?action=login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Login failed");
      }

      this.authToken = data.token;
      localStorage.setItem("expense_tracker_auth_token", data.token);
      localStorage.removeItem("active_expense_page");
      this.currentUser = data.user;
      this.currentPageId = '';
      this.expenses = [];
      this.categories = this.getDefaultCategories();
      this.resetFilters();

      await this.loadData();
      this.render();
      this.updateSummary();
      this.updateChart();
      this.initCardTilt();
      document.getElementById("authForm")?.reset();
      this.closeAuthModal();
      this.showToast("Welcome back, " + data.user.name + "!", "success");
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message;
        errBox.style.display = "block";
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  async signup(email, password, name) {
    const errBox = document.getElementById("authErrorMsg");
    const submitBtn = document.getElementById("submitAuthBtn");
    if (errBox) errBox.style.display = "none";
    if (submitBtn) submitBtn.disabled = true;

    try {
      const res = await fetch("api.php?action=signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, name })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Signup failed");
      }

      this.authToken = data.token;
      localStorage.setItem("expense_tracker_auth_token", data.token);
      localStorage.removeItem("active_expense_page");
      this.currentUser = data.user;
      this.currentPageId = '';
      this.expenses = [];
      this.categories = this.getDefaultCategories();
      this.resetFilters();

      await this.loadData();
      this.render();
      this.updateSummary();
      this.updateChart();
      this.initCardTilt();
      document.getElementById("authForm")?.reset();
      this.closeAuthModal();
      this.showToast("Profile created! You are now in your private sandbox.", "success");
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message;
        errBox.style.display = "block";
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  async logout() {
    try {
      await this.apiFetch("api.php?action=logout", { method: "POST" });
    } catch (e) {
      console.warn("Logout request failed", e);
    }
    this.authToken = null;
    localStorage.removeItem("expense_tracker_auth_token");
    localStorage.removeItem("active_expense_page");
    this.currentUser = { name: "Demo", email: "demo@guest.com", isDemo: true };
    this.currentPageId = '';
    this.expenses = [];
    this.categories = this.getDefaultCategories();
    this.resetFilters();
    
    const chipWrap = document.getElementById("profileChipWrap");
    if (chipWrap) chipWrap.classList.remove("open");

    await this.loadData();
    this.render();
    this.updateSummary();
    this.updateChart();
    this.initCardTilt();
    this.showToast("Logged out. Returned to Demo mode.", "info");
  }

  openAuthModal() {
    const modal = document.getElementById("authModal");
    const errBox = document.getElementById("authErrorMsg");
    if (errBox) errBox.style.display = "none";
    const chipWrap = document.getElementById("profileChipWrap");
    if (chipWrap) chipWrap.classList.remove("open");
    if (modal) {
      modal.style.display = "flex";
      requestAnimationFrame(() => modal.classList.add("show"));
    }
  }

  closeAuthModal() {
    const modal = document.getElementById("authModal");
    if (modal) {
      modal.classList.remove("show");
      setTimeout(() => { modal.style.display = "none"; }, 250);
    }
    if (this.currentUser?.isDemo) {
      sessionStorage.setItem("demo_prompt_dismissed", "1");
    }
  }

  // ==========================================================================
  // Responsive Sidebar Drawer & Category Management
  // ==========================================================================

  // Modern Glassmorphic Prompt / Confirm Dialog
  showDialog({
    title = "Confirm Action",
    icon = "fa-circle-info",
    message = "",
    isPrompt = false,
    defaultValue = "",
    placeholder = "",
    confirmText = "Confirm",
    isDanger = false,
  }) {
    return new Promise((resolve) => {
      const modal = document.getElementById("dialogModal");
      const titleEl = document.getElementById("dialogTitle");
      const msgEl = document.getElementById("dialogMessage");
      const inputGroup = document.getElementById("dialogInputGroup");
      const inputEl = document.getElementById("dialogInput");
      const confirmBtn = document.getElementById("confirmDialogBtn");
      const cancelBtn = document.getElementById("cancelDialogBtn");
      const closeBtn = document.getElementById("closeDialogModal");
      const form = document.getElementById("dialogForm");

      if (!modal || !form) {
        resolve(isPrompt ? null : false);
        return;
      }

      if (titleEl) {
        titleEl.innerHTML = `<i class="fas ${icon}"></i> <span>${this.escapeHtml(title)}</span>`;
      }
      if (msgEl) {
        msgEl.textContent = message;
        msgEl.style.display = message ? "block" : "none";
      }
      if (inputGroup && inputEl) {
        inputGroup.style.display = isPrompt ? "block" : "none";
        inputEl.value = defaultValue || "";
        inputEl.placeholder = placeholder || "";
        inputEl.required = isPrompt;
      }
      if (confirmBtn) {
        confirmBtn.textContent = confirmText;
        confirmBtn.className = isDanger ? "btn-primary btn-danger-solid" : "btn-primary";
      }

      const cleanup = (result) => {
        modal.classList.remove("show");
        setTimeout(() => { modal.style.display = "none"; }, 200);
        form.removeEventListener("submit", onSubmit);
        cancelBtn?.removeEventListener("click", onCancel);
        closeBtn?.removeEventListener("click", onCancel);
        modal.removeEventListener("click", onBackdrop);
        document.removeEventListener("keydown", onEsc);
        resolve(result);
      };

      const onSubmit = (e) => {
        e.preventDefault();
        if (isPrompt) {
          const val = inputEl ? inputEl.value.trim() : "";
          cleanup(val || null);
        } else {
          cleanup(true);
        }
      };

      const onCancel = () => cleanup(isPrompt ? null : false);
      const onBackdrop = (e) => {
        if (e.target === modal) onCancel();
      };
      const onEsc = (e) => {
        if (e.key === "Escape") onCancel();
      };

      form.addEventListener("submit", onSubmit);
      cancelBtn?.addEventListener("click", onCancel);
      closeBtn?.addEventListener("click", onCancel);
      modal.addEventListener("click", onBackdrop);
      document.addEventListener("keydown", onEsc);

      modal.style.display = "flex";
      requestAnimationFrame(() => modal.classList.add("show"));
      setTimeout(() => {
        if (isPrompt && inputEl) {
          inputEl.focus();
          inputEl.select();
        } else {
          confirmBtn?.focus();
        }
      }, 40);
    });
  }

  openSimpleModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
      modal.style.display = "flex";
      requestAnimationFrame(() => modal.classList.add("show"));
    }
  }

  closeSimpleModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
      modal.classList.remove("show");
      setTimeout(() => { modal.style.display = "none"; }, 250);
    }
  }

  openSidebar() {
    const sidebar = document.getElementById("appSidebar");
    const backdrop = document.getElementById("sidebarBackdrop");
    const toggleBtn = document.getElementById("sidebarToggleBtn");
    sidebar?.classList.add("open");
    backdrop?.classList.add("open");
    toggleBtn?.setAttribute("aria-expanded", "true");
  }

  closeSidebar() {
    const sidebar = document.getElementById("appSidebar");
    const backdrop = document.getElementById("sidebarBackdrop");
    const toggleBtn = document.getElementById("sidebarToggleBtn");
    sidebar?.classList.remove("open");
    backdrop?.classList.remove("open");
    toggleBtn?.setAttribute("aria-expanded", "false");
  }

  renderCategoryOptions() {
    const filterEl = document.getElementById("categoryFilter");
    const addEl = document.getElementById("category");
    const editEl = document.getElementById("editCategory");

    const currentFilter = filterEl ? filterEl.value : "all";
    const currentAdd = addEl ? addEl.value : "General";
    const currentEdit = editEl ? editEl.value : "General";

    const optionsHtml = this.categories
      .map((cat) => `<option value="${this.escapeHtml(cat)}">${this.escapeHtml(cat)}</option>`)
      .join("");

    if (filterEl) {
      filterEl.innerHTML = `<option value="all">All Categories</option>` + optionsHtml;
      filterEl.value = this.categories.includes(currentFilter) ? currentFilter : "all";
    }
    if (addEl) {
      addEl.innerHTML = optionsHtml;
      addEl.value = this.categories.includes(currentAdd) ? currentAdd : "General";
    }
    if (editEl) {
      editEl.innerHTML = optionsHtml;
      editEl.value = this.categories.includes(currentEdit) ? currentEdit : "General";
    }
  }

  renderCategoryList() {
    const listEl = document.getElementById("categoryList");
    if (!listEl) return;

    listEl.innerHTML = this.categories
      .map((cat) => {
        const isDefault = cat.toLowerCase() === "general";
        const catSlug = cat.toLowerCase().replace(/[^a-z0-9]/g, "-");
        return `
          <div class="category-list-item">
            <div class="category-item-left">
              <span class="category-chip cat-${catSlug}">${this.escapeHtml(cat)}</span>
            </div>
            ${
              isDefault
                ? `<span class="category-default-tag">Default</span>`
                : `<button type="button" class="btn-delete-cat" data-cat="${this.escapeHtml(cat)}" title="Delete category">
                    <i class="fas fa-trash"></i>
                   </button>`
            }
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll(".btn-delete-cat").forEach((btn) => {
      btn.addEventListener("click", () => {
        const catName = btn.getAttribute("data-cat");
        if (catName) this.deleteCategory(catName);
      });
    });
  }

  openCategoryModal() {
    this.renderCategoryList();
    const modal = document.getElementById("categoryModal");
    if (modal) {
      modal.style.display = "flex";
      requestAnimationFrame(() => modal.classList.add("show"));
      setTimeout(() => document.getElementById("newCategoryInput")?.focus(), 50);
    }
  }

  closeCategoryModal() {
    const modal = document.getElementById("categoryModal");
    if (modal) {
      modal.classList.remove("show");
      setTimeout(() => { modal.style.display = "none"; }, 250);
    }
  }

  async addCategory(name) {
    if (this.currentUser?.isDemo || !this.authToken) {
      const trimmed = name.trim().slice(0, 40);
      if (!trimmed) return;
      if (this.categories.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
        this.showToast("Category already exists", "error");
        return;
      }
      this.categories.push(trimmed);
      this.saveData();
      this.renderCategoryOptions();
      this.renderCategoryList();
      this.showToast(`Category "${trimmed}" added!`, "success");
      return;
    }
    try {
      const res = await this.apiFetch("api.php?action=add_category", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        this.showToast(data.error || "Could not add category", "error");
        return;
      }
      this.categories = data.categories;
      this.renderCategoryOptions();
      this.renderCategoryList();
      this.showToast(`Category "${name}" added!`, "success");
    } catch (e) {
      console.error("addCategory failed", e);
      this.showToast("Failed to add category", "error");
    }
  }

  async deleteCategory(name) {
    const confirmed = await this.showDialog({
      title: "Delete Category",
      icon: "fa-trash-alt",
      message: `Delete category "${name}"? Existing expenses will keep their label.`,
      confirmText: "Delete",
      isDanger: true,
    });
    if (!confirmed) return;
    if (this.currentUser?.isDemo || !this.authToken) {
      this.categories = this.categories.filter((c) => c.toLowerCase() !== name.toLowerCase());
      this.saveData();
      this.renderCategoryOptions();
      this.renderCategoryList();
      this.render();
      this.showToast(`Category "${name}" deleted`, "info");
      return;
    }
    try {
      const res = await this.apiFetch("api.php?action=delete_category", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        this.showToast(data.error || "Could not delete category", "error");
        return;
      }
      this.categories = data.categories;
      this.renderCategoryOptions();
      this.renderCategoryList();
      this.render();
      this.showToast(`Category "${name}" deleted`, "info");
    } catch (e) {
      console.error("deleteCategory failed", e);
      this.showToast("Failed to delete category", "error");
    }
  }
}

// Initialize the application
const expenseManager = new ExpenseManager();
expenseManager.init();
