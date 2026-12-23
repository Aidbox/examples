const $ = (id) => document.getElementById(id);
const KINDS = { "score-alert": "Score alert", "assessment-due": "Due soon", "assessment-overdue": "Overdue" };

const element = (tag, className, text) => {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text ?? "";
  return node;
};

async function call(url, body) {
  const response = await fetch(url, body === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.status === 204 ? null : response.json();
}

async function fillSelect(select, url) {
  const people = await call(url);
  select.replaceChildren(...people.map((person) => new Option(person.name, person.id)));
  return people.length > 0;
}

async function loadInbox() {
  const practitioner = $("practitioner").value;
  const notifications = await call(`/api/practitioners/${practitioner}/notifications`);
  if (practitioner !== $("practitioner").value) return; // The user switched while this was loading.

  $("unread").textContent = notifications.filter((n) => !n.read).length;
  $("empty").hidden = notifications.length > 0;
  $("inbox").replaceChildren(...notifications.map((notification) => {
    const item = element("li", `${notification.kind} ${notification.read ? "read" : "unread"}`);
    const text = element("div", "text");
    text.append(
      element("span", "kind", KINDS[notification.kind]),
      element("strong", "", notification.patient),
      element("span", "", notification.text),
      element("time", "", new Date(notification.sent).toLocaleString()));
    item.append(text);
    if (!notification.read) {
      const button = element("button", "", "Mark as read");
      button.onclick = () => run(async () => {
        await call(`/api/practitioners/${practitioner}/notifications/${notification.id}/read`, {});
        await loadInbox();
      });
      item.append(button);
    }
    return item;
  }));
}

function toast(notification) {
  const node = element("div", `toast ${notification.kind}`);
  node.append(element("strong", "", `${KINDS[notification.kind]}: ${notification.patient}`), element("span", "", notification.text));
  $("toasts").append(node);
  setTimeout(() => node.remove(), 6000);
}

async function run(action) {
  try {
    $("result").textContent = (await action()) ?? "";
  } catch (error) {
    $("result").textContent = error.message;
  }
}

const connection = new signalR.HubConnectionBuilder().withUrl("/hub").withAutomaticReconnect().build();
let watched = null;

async function watch() {
  const next = $("practitioner").value;
  await connection.invoke("Watch", next, watched);
  watched = next;
  await loadInbox();
}

connection.on("notification", (notification) => {
  toast(notification);
  run(loadInbox);
});
connection.onreconnected(() => { watched = null; return run(watch); });

$("practitioner").onchange = () => run(watch);
$("assessment").onsubmit = (event) => {
  event.preventDefault();
  run(async () => {
    await call("/api/demo/assessments", { patientId: $("patient").value, score: Number($("score").value) });
    return "Assessment saved in Aidbox.";
  });
};
$("reminders").onsubmit = (event) => {
  event.preventDefault();
  run(async () => `Job finished. New notifications: ${(await call("/api/demo/run-reminders", {})).created}.`);
};

async function start() {
  try {
    if (await fillSelect($("practitioner"), "/api/practitioners")) {
      await fillSelect($("patient"), "/api/patients");
      if (connection.state === "Disconnected") await connection.start();
      await watch();
      $("result").textContent = "";
      return;
    }
  } catch { /* Aidbox is not ready. */ }
  $("result").textContent = "Waiting for Aidbox. Is it activated?";
  setTimeout(start, 3000);
}
start();
