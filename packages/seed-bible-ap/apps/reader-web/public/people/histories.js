const search = document.querySelector("#search");
if (search) {
  search.closest("label").hidden = false;
  const groups = document.querySelectorAll(".directory");
  function filterNames() {
    const query = search.value.trim().toLocaleLowerCase();
    let total = 0;
    for (const group of groups) {
      let matches = 0;
      for (const row of group.querySelectorAll("li")) {
        row.hidden = !row.dataset.name.includes(query);
        if (!row.hidden) matches++;
      }
      group.hidden = matches === 0;
      total += matches;
    }
    document.querySelector("#no-results").hidden = total > 0;
  }
  search.addEventListener("input", filterNames);
  window.addEventListener("pageshow", filterNames);
}
const absences = document.querySelector("#absences");
if (absences) {
  absences.closest("label").hidden = false;
  function filterEvents() {
    for (const event of document.querySelectorAll(".event")) {
      event.hidden = absences.checked && event.dataset.absent !== "true";
    }
  }
  absences.addEventListener("change", filterEvents);
  window.addEventListener("pageshow", filterEvents);
}

function openLinkedReading() {
  const fragment = window.location.hash.slice(1);
  if (fragment.startsWith("c-")) {
    const candidate = document.getElementById(fragment);
    if (!candidate) return;
    const book = candidate.closest("details");
    if (book) book.open = true;
    for (const evidence of candidate.querySelectorAll("details")) {
      evidence.open = true;
    }
    candidate.scrollIntoView();
    return;
  }
  if (!fragment.startsWith("reading-")) return;
  const reading = document.getElementById(fragment)?.querySelector("details");
  if (reading) reading.open = true;
}
openLinkedReading();
window.addEventListener("hashchange", openLinkedReading);
