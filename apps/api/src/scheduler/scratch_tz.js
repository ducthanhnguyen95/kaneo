const timeZone = "Asia/Ho_Chi_Minh";

// Midnight 00:05 in Vietnam is 2026-06-23T17:05:00.000Z (since GMT+7)
const now = new Date("2026-06-23T17:05:00.000Z");

const formatter = new Intl.DateTimeFormat("en-US", {
  timeZone,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  hour12: false,
});
const parts = formatter.formatToParts(now);
const hourFormatted = Number(parts.find((p) => p.type === "hour")?.value);
const minuteFormatted = Number(parts.find((p) => p.type === "minute")?.value);

const tzDate = new Date(now.toLocaleString("en-US", { timeZone }));

console.log("formatter parts:", parts);
console.log("hourFormatted:", hourFormatted);
console.log("minuteFormatted:", minuteFormatted);
console.log("tzDate.getHours():", tzDate.getHours());
console.log("tzDate.getMinutes():", tzDate.getMinutes());
console.log("tzDate.getDay():", tzDate.getDay());
