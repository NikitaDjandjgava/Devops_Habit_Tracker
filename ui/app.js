const config = window.APP_CONFIG;
const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const weekdayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const form = document.getElementById("habit-form");
const message = document.getElementById("message");
const habitsElement = document.getElementById("habits");
const calendarGrid = document.querySelector(".calendar-grid");
const templates = new Map();
let currentMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let editingHabitId = null;
let reminderCheckPending = false;
let loadedHabits = [];
let publicDataByHabit = new Map();
const deliveredReminderKeys = new Set();
let reminderToastTimeout;

function showReminder(message) {
  const reminderStatus = document.getElementById("reminders");
  reminderStatus.textContent = message;
  reminderStatus.classList.add("reminder-toast-visible");
  window.clearTimeout(reminderToastTimeout);
  reminderToastTimeout = window.setTimeout(() => {
    reminderStatus.classList.remove("reminder-toast-visible");
  }, 8000);
}

function colorClass(color) {
  const colorIndices = {
    blue: 4,
    green: 0,
    teal: 7,
    purple: 2,
    orange: 1,
    red: 3,
    yellow: 5,
    gray: 6
  };
  return "habit-color-" + (colorIndices[color] ?? 0);
}

function updateTodayDate() {
  document.getElementById("today-date").textContent =
    new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date());
}

async function requestJson(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  let response;
  try {
    response = await fetch(url, {
      ...options,
      cache: "no-store",
      signal: controller.signal
    });
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("The request timed out. Please try again.");
    }
    if (error instanceof TypeError) {
      throw new Error("Could not reach the service. Check your connection and try again.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    let errorMessage = "The service returned an error (HTTP " + response.status + ").";
    try {
      const body = await response.json();
      if (typeof body.error === "string") {
        errorMessage = body.error;
      }
    } catch {
      // Keep the HTTP status message when an error response has no JSON body.
    }
    throw new Error(errorMessage);
  }
  if (response.status === 204) {
    return null;
  }
  try {
    return await response.json();
  } catch {
    throw new Error("The service returned an invalid response.");
  }
}

function fetchJson(url) {
  return requestJson(url);
}

function fetchJsonWithMethod(url, method, payload) {
  const options = { method: method };
  if (payload !== undefined) {
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(payload);
  }
  return requestJson(url, options);
}

function localDateKey(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
}

function localDateTime() {
  const now = new Date();
  return localDateKey(now) + "T" +
    String(now.getHours()).padStart(2, "0") + ":" +
    String(now.getMinutes()).padStart(2, "0");
}

function selectedDays() {
  return Array.from(form.querySelectorAll('input[name="days_of_week"]:checked'))
    .map((input) => Number(input.value));
}

function setSelectedDays(days) {
  const selected = new Set(days);
  form.querySelectorAll('input[name="days_of_week"]').forEach((input) => {
    input.checked = selected.has(Number(input.value));
  });
}

function scheduleLabel(days) {
  if (days.length === 7) {
    return "Every day";
  }
  return days.map((day) => dayNames[day]).join(", ");
}

function makeButton(label, className, handler) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  button.addEventListener("click", handler);
  return button;
}

function renderHabit(habit, details) {
  const card = document.createElement("article");
  card.className = "habit-card " + colorClass(habit.color);
  if (habit.color) {
    card.dataset.color = habit.color;
  }

  const symbol = document.createElement("div");
  symbol.className = "habit-symbol";
  symbol.setAttribute("aria-hidden", "true");
  symbol.textContent = "✳";
  card.appendChild(symbol);

  const content = document.createElement("div");
  content.className = "habit-details";
  const title = document.createElement("h3");
  title.textContent = habit.name;
  content.appendChild(title);

  const meta = document.createElement("div");
  meta.className = "habit-meta";
  const cadence = document.createElement("span");
  cadence.className = "cadence-tag";
  cadence.textContent = habit.days_of_week.length === 7 ? "Every day" : "Weekly";
  const time = document.createElement("span");
  time.textContent = habit.time_of_day;
  meta.append(cadence, time);
  content.appendChild(meta);

  const schedule = document.createElement("div");
  schedule.className = "habit-schedule";
  const days = document.createElement("span");
  days.textContent = scheduleLabel(habit.days_of_week);
  const reminder = document.createElement("span");
  if (habit.alert_type === "custom") {
    const hours = habit.alert_offset_minutes / 60;
    const duration = hours % 1 === 0
      ? hours + "h"
      : habit.alert_offset_minutes + "m";
    reminder.textContent = duration + " before";
  } else {
    reminder.textContent = habit.alert_type === "15_before" ? "15m before" : "At time";
  }
  schedule.append(days, reminder);
  content.appendChild(schedule);

  const summary = document.createElement("p");
  summary.className = "habit-summary";
  summary.textContent = details.summary
    ? "Streak: " + details.summary.streak +
      " · Best weekday: " + (details.summary.best_weekday || "none") +
      " · Milestones: " + details.summary.milestones.length
    : details.summaryError || "Insights unavailable.";
  content.appendChild(summary);

  const todayIndex = (new Date().getDay() + 6) % 7;
  const publicData = details.publicData;
  const checkedToday = publicData &&
    publicData.checkin_dates.includes(localDateKey(new Date()));
  const isScheduledToday = habit.days_of_week.includes(todayIndex);
  if (checkedToday) {
    card.classList.add("habit-card-done");
  }
  const checkIn = makeButton(
    checkedToday ? "Done today" : isScheduledToday ? "Check in" : "Not scheduled today",
    "check-button" + (checkedToday ? " check-button-done" : ""),
    async () => {
      try {
        await fetchJsonWithMethod(
          config.habitsUrl + "/habits/" + habit.id + "/checkins",
          "POST",
          { date: localDateKey(new Date()) }
        );
        message.textContent = "Check-in saved.";
        await loadHabits();
      } catch (error) {
        message.textContent = error.message;
      }
    }
  );
  checkIn.disabled = !isScheduledToday || checkedToday;
  const actions = document.createElement("div");
  actions.className = "habit-actions";
  actions.appendChild(checkIn);
  actions.appendChild(makeButton("Edit", "edit-button", () => beginEdit(habit)));
  actions.appendChild(makeButton("Delete", "danger-button", async () => {
    if (!window.confirm('Delete "' + habit.name + '" and all its check-ins? This cannot be undone.')) {
      return;
    }
    try {
      await fetchJsonWithMethod(config.habitsUrl + "/habits/" + habit.id, "DELETE");
      message.textContent = "Habit deleted.";
      await loadHabits();
    } catch (error) {
      message.textContent = error.message;
    }
  }));
  card.appendChild(content);
  card.appendChild(actions);
  return card;
}

function beginEdit(habit) {
  editingHabitId = habit.id;
  document.getElementById("habit-name").value = habit.name;
  setSelectedDays(habit.days_of_week);
  document.getElementById("habit-time").value = habit.time_of_day;
  document.getElementById("alert-type").value = habit.alert_type;
  if (habit.alert_type === "custom") {
    const offset = habit.alert_offset_minutes;
    const amountInput = document.getElementById("alert-amount");
    const unitInput = document.getElementById("alert-unit");
    if (offset % 60 === 0 && offset <= 1440) {
      unitInput.value = "hours";
      amountInput.value = String(offset / 60);
    } else {
      unitInput.value = "minutes";
      amountInput.value = String(offset);
    }
  }
  updateCustomAlertFields();
  document.getElementById("form-title").textContent = "Edit habit";
  document.getElementById("save-habit").textContent = "Save changes";
  document.getElementById("cancel-edit").hidden = false;
  document.querySelector('[data-view="today-view"]').click();
  document.getElementById("habit-dialog").showModal();
  document.getElementById("habit-name").focus();
}

function resetHabitForm() {
  form.reset();
  setSelectedDays([0, 1, 2, 3, 4]);
  editingHabitId = null;
  document.getElementById("template-status").textContent = "";
  updateCustomAlertFields();
  document.getElementById("form-title").textContent = "Add a habit";
  document.getElementById("save-habit").textContent = "Add habit";
  document.getElementById("cancel-edit").hidden = true;
}

function updateCustomAlertFields() {
  const custom = document.getElementById("alert-type").value === "custom";
  const fields = document.getElementById("custom-alert-fields");
  fields.hidden = !custom;
  document.getElementById("alert-amount").required = custom;
  document.getElementById("alert-amount").max =
    document.getElementById("alert-unit").value === "hours" ? "24" : "1440";
}

function habitPayload() {
  const payload = {
    name: document.getElementById("habit-name").value.trim(),
    days_of_week: selectedDays(),
    time_of_day: document.getElementById("habit-time").value,
    alert_type: document.getElementById("alert-type").value
  };
  if (payload.alert_type === "custom") {
    payload.alert_amount = Number(document.getElementById("alert-amount").value);
    payload.alert_unit = document.getElementById("alert-unit").value;
  }
  return payload;
}

function setActiveView(viewId) {
  document.querySelectorAll("[data-view]").forEach((button) => {
    const active = button.dataset.view === viewId;
    button.setAttribute("aria-pressed", String(active));
    button.classList.toggle("nav-item-active", active);
  });
  document.getElementById("today-view").hidden = viewId !== "today-view";
  document.getElementById("calendar-view").hidden = viewId !== "calendar-view";
  document.getElementById("breadcrumb-title").textContent =
    viewId === "calendar-view" ? "Calendar" : "Today";
  if (viewId === "calendar-view") {
    renderCalendar();
  }
}

function renderProgress() {
  const today = new Date();
  const todayKey = localDateKey(today);
  const weekday = (today.getDay() + 6) % 7;
  const scheduled = loadedHabits.filter((habit) => habit.days_of_week.includes(weekday));
  const completed = scheduled.filter((habit) => {
    const data = publicDataByHabit.get(habit.id);
    return data && data.checkin_dates.includes(todayKey);
  }).length;
  const percentage = scheduled.length ? Math.round((completed / scheduled.length) * 100) : 0;
  document.getElementById("progress-count").textContent = String(completed);
  document.getElementById("scheduled-count").textContent = String(scheduled.length);
  document.getElementById("progress-percent").textContent = percentage + "%";
  document.getElementById("progress-ring").style.setProperty("--progress", String(percentage));
  document.getElementById("progress-ring").setAttribute("aria-valuenow", String(percentage));
  document.getElementById("progress-copy").textContent =
    scheduled.length === 1 ? "habit completed today" : "habits completed today";
  document.getElementById("progress-caption").textContent = scheduled.length
    ? completed === scheduled.length ? "Every scheduled habit is complete." : "Keep building your daily rhythm."
    : "No habits scheduled for today.";
}

function renderTimeline() {
  const timeline = document.getElementById("today-timeline");
  timeline.replaceChildren();
  const todayIndex = (new Date().getDay() + 6) % 7;
  const scheduled = loadedHabits
    .filter((habit) => habit.days_of_week.includes(todayIndex))
    .sort((left, right) => left.time_of_day.localeCompare(right.time_of_day));
  for (let hour = 0; hour < 24; hour += 1) {
    const row = document.createElement("div");
    row.className = "timeline-row";
    row.dataset.hour = String(hour);
    if (hour === new Date().getHours()) {
      row.classList.add("timeline-row-now");
    }
    const label = document.createElement("span");
    label.className = "timeline-hour";
    label.textContent = String(hour).padStart(2, "0") + ":00";
    row.appendChild(label);

    const events = document.createElement("div");
    events.className = "timeline-events";
    scheduled.filter((habit) => Number(habit.time_of_day.slice(0, 2)) === hour)
      .forEach((habit) => {
        const event = document.createElement("span");
        event.className = "timeline-event " + colorClass(habit.color);
        event.textContent = habit.time_of_day + " " + habit.name;
        const details = publicDataByHabit.get(habit.id);
        if (details && details.checkin_dates.includes(localDateKey(new Date()))) {
          event.classList.add("timeline-event-done");
        }
        events.appendChild(event);
      });
    row.appendChild(events);
    timeline.appendChild(row);
  }
}

function renderCalendar() {
  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();
  document.getElementById("month-title").textContent =
    new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(currentMonth);
  const status = document.getElementById("calendar-status");
  const failed = loadedHabits.some((habit) => !publicDataByHabit.has(habit.id));
  status.textContent = failed ? "Some habit schedule details could not be loaded." : "";
  calendarGrid.replaceChildren();
  dayNames.forEach((day, index) => {
    const heading = document.createElement("div");
    heading.className = "calendar-weekday";
    heading.setAttribute("role", "columnheader");
    heading.setAttribute("aria-label", weekdayNames[index]);
    heading.textContent = day;
    calendarGrid.appendChild(heading);
  });

  const startOffset = (new Date(year, month, 1).getDay() + 6) % 7;
  const gridStart = new Date(year, month, 1 - startOffset);
  for (let index = 0; index < 42; index += 1) {
    const date = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + index);
    const key = localDateKey(date);
    const cell = document.createElement("div");
    cell.className = "calendar-day";
    cell.setAttribute("role", "gridcell");
    if (date.getMonth() !== month) {
      cell.classList.add("calendar-day-outside");
    }
    if (key === localDateKey(new Date())) {
      cell.classList.add("calendar-day-today");
    }
    const number = document.createElement("span");
    number.className = "calendar-date";
    number.textContent = String(date.getDate());
    cell.appendChild(number);

    loadedHabits.forEach((habit) => {
      const details = publicDataByHabit.get(habit.id);
      if (!details || !details.scheduled_weekdays.includes((date.getDay() + 6) % 7)) {
        return;
      }
      const entry = document.createElement("span");
      entry.className = "calendar-habit " + colorClass(habit.color);
      entry.textContent = habit.time_of_day + " " + habit.name;
      if (details.checkin_dates.includes(key)) {
        entry.classList.add("calendar-habit-done");
        entry.setAttribute("aria-label", habit.name + " completed");
      }
      cell.appendChild(entry);
    });
    calendarGrid.appendChild(cell);
  }
}

async function loadTemplates() {
  const select = document.getElementById("habit-template");
  const status = document.getElementById("template-status");
  try {
    const items = await fetchJson(config.habitsUrl + "/habits/templates");
    if (!Array.isArray(items)) {
      throw new Error("The habits service returned an invalid template list.");
    }
    items.forEach((template) => {
      templates.set(String(template.id), template);
      const option = document.createElement("option");
      option.value = String(template.id);
      option.textContent = template.name;
      select.appendChild(option);
    });
  } catch (error) {
    status.textContent = "Templates unavailable: " + error.message;
  }
}

async function loadHabits() {
  const retry = document.getElementById("retry");
  message.textContent = "Loading habits...";
  retry.hidden = true;
  habitsElement.replaceChildren();
  try {
    const habits = await fetchJson(config.habitsUrl + "/habits");
    if (!Array.isArray(habits)) {
      throw new Error("The habits service returned an invalid list.");
    }
    loadedHabits = habits;
    const results = await Promise.all(habits.map(async (habit) => {
      const [summaryResult, publicResult] = await Promise.allSettled([
        fetchJson(config.insightsUrl + "/insights/" + habit.id + "/summary"),
        fetchJson(config.habitsUrl + "/habits/" + habit.id + "/public")
      ]);
      return {
        habit: habit,
        summary: summaryResult.status === "fulfilled" ? summaryResult.value : null,
        summaryError: summaryResult.status === "rejected" ? summaryResult.reason.message : null,
        publicData: publicResult.status === "fulfilled" ? publicResult.value : null
      };
    }));
    publicDataByHabit = new Map();
    document.getElementById("habit-count").textContent = String(habits.length);
    results.forEach((details) => {
      if (details.publicData) {
        publicDataByHabit.set(details.habit.id, details.publicData);
      }
      habitsElement.appendChild(renderHabit(details.habit, details));
    });
    if (!habits.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.innerHTML = '<span class="empty-illustration" aria-hidden="true">✳</span>' +
        "<h3>A fresh start begins here</h3><p>Add a habit to begin building your routine.</p>";
      empty.appendChild(makeButton("Add your first habit", "add-button", () => openHabitDialog()));
      habitsElement.appendChild(empty);
    }
    message.textContent = "";
    renderProgress();
    renderTimeline();
    renderCalendar();
  } catch (error) {
    message.textContent = error.message;
    retry.hidden = false;
  }
}

async function checkReminders() {
  if (document.visibilityState !== "visible" || reminderCheckPending) {
    return;
  }
  reminderCheckPending = true;
  try {
    const reminders = await fetchJson(
      config.habitsUrl + "/habits/reminders?now=" + encodeURIComponent(localDateTime())
    );
    reminders.forEach((reminder) => {
      const key = [reminder.id || reminder.habit_id || reminder.name, reminder.date, reminder.time].join(":");
      if (deliveredReminderKeys.has(key)) {
        return;
      }
      deliveredReminderKeys.add(key);
      const text = reminder.name + " is due at " + reminder.time + ".";
      showReminder(text);
      if ("Notification" in window && Notification.permission === "granted") {
        try {
          new Notification("HabitTracker reminder", { body: text });
        } catch (error) {
          console.error("Could not display browser notification.", error);
          showReminder(text + " Browser notification could not be displayed.");
        }
      }
    });
  } catch (error) {
    showReminder("Reminders unavailable: " + error.message);
  } finally {
    reminderCheckPending = false;
  }
}

function openHabitDialog() {
  resetHabitForm();
  document.getElementById("habit-dialog").showModal();
  document.getElementById("habit-name").focus();
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (selectedDays().length === 0) {
    message.textContent = "Select at least one day for this habit.";
    return;
  }
  const method = editingHabitId === null ? "POST" : "PUT";
  const url = editingHabitId === null
    ? config.habitsUrl + "/habits"
    : config.habitsUrl + "/habits/" + editingHabitId;
  try {
    await fetchJsonWithMethod(url, method, habitPayload());
    message.textContent = editingHabitId === null ? "Habit added." : "Habit updated.";
    document.getElementById("habit-dialog").close();
    await loadHabits();
  } catch (error) {
    message.textContent = error.message;
  }
});

document.getElementById("retry").addEventListener("click", loadHabits);
document.getElementById("cancel-edit").addEventListener("click", () => {
  document.getElementById("habit-dialog").close();
});
document.getElementById("open-habit-form").addEventListener("click", openHabitDialog);
document.querySelector("[data-close-dialog]").addEventListener("click", () => {
  document.getElementById("habit-dialog").close();
});
document.getElementById("habit-dialog").addEventListener("click", (event) => {
  if (event.target === event.currentTarget) {
    event.currentTarget.close();
  }
});
document.getElementById("habit-dialog").addEventListener("close", resetHabitForm);
document.getElementById("enable-reminders").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (!("Notification" in window)) {
    button.textContent = "In-app reminders on";
    showReminder("Browser notifications are unavailable. In-app reminders will still appear.");
    return;
  }
  try {
    const permission = await Notification.requestPermission();
    button.textContent = permission === "granted" ? "Reminders enabled" : "In-app reminders on";
  } catch (error) {
    button.textContent = "In-app reminders on";
    console.error("Could not request browser notification permission.", error);
    showReminder("Browser notification permission could not be requested. In-app reminders remain on.");
  }
});
document.getElementById("apply-template").addEventListener("click", () => {
  const template = templates.get(document.getElementById("habit-template").value);
  if (!template) {
    document.getElementById("template-status").textContent = "Choose a template first.";
    return;
  }
  document.getElementById("habit-name").value = template.name;
  setSelectedDays(template.cadence === "daily" ? [0, 1, 2, 3, 4, 5, 6] : [0]);
  document.getElementById("template-status").textContent =
    "Template filled in. Review the schedule and save the habit.";
  document.getElementById("habit-name").focus();
});
document.getElementById("alert-type").addEventListener("change", updateCustomAlertFields);
document.getElementById("alert-unit").addEventListener("change", (event) => {
  const amount = document.getElementById("alert-amount");
  amount.max = event.target.value === "hours" ? "24" : "1440";
  if (Number(amount.value) > Number(amount.max)) {
    amount.value = amount.max;
  }
});
document.querySelectorAll("[data-view]").forEach((button) => {
  button.addEventListener("click", () => setActiveView(button.dataset.view));
});
document.getElementById("previous-month").addEventListener("click", () => {
  currentMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1);
  renderCalendar();
});
document.getElementById("next-month").addEventListener("click", () => {
  currentMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1);
  renderCalendar();
});
document.getElementById("current-month").addEventListener("click", () => {
  currentMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  renderCalendar();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    checkReminders();
  }
});

document.getElementById("habits-nav").addEventListener("click", () => {
  setActiveView("today-view");
  document.getElementById("habit-list").scrollIntoView({ behavior: "smooth", block: "start" });
});
updateTodayDate();
loadHabits();
loadTemplates();
checkReminders();
setInterval(checkReminders, 15000);
